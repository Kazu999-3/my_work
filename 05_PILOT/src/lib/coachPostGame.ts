/**
 * 試合後振り返り(コーチ)の中核ロジック。
 *
 * 元々は api/coach/analyze/route.ts の mode==='post' 内にのみ実装されており、
 * ポータル画面で「🔍 試合後」ボタンを手動で押した時にしか実行されなかった。
 * そのため「傾向」タブが集計する coach_analyses テーブルは、ユーザーが
 * 毎回ボタンを押さない限り一切データが増えなかった。
 * 日次Cron(api/cron/soloq-coach)からも同じロジックを呼べるよう、この関数として
 * 切り出す（HTTP経由の内部呼び出しにすると認証・ベースURL解決が余計に複雑になるため、
 * 同一ランタイム内の直接importで共有する）。
 */
import { supabase as supabaseClient } from './supabaseClient';
import { fetchPuuidByRiotId, fetchRankedSoloMatchIds, fetchMatchDetails, fetchMatchTimeline } from './riot';
import { coachQueueGroupOf } from './coachQueueHelper';
import { getChampionSearchVariations } from './championNames';
import { getChampionKnowledge } from './championKnowledge';
import { callGemini as callPilotGemini } from './geminiClient';
import { analyzeSpatialContext, SpatialEvent } from './mapCoordinates';
import { evaluateDeathIsolationFromFrame } from './fightPositionVerifier';
import { getPlayerStylePromptContext } from './playerStyleProfile';
import {
  getDefensiveItemsAtTimestamp,
  calcHpPercent,
  buildBuildAuditBlock,
  type TimelineItemEvent,
} from './coachBuildContext';
import {
  extractEarlyJungleRoute,
  auditObjectivePrep,
  summarizeRecurringHabits,
} from './coachTimelineAudit';
import {
  computeEarlyLaneDeathsBy15m,
  evaluateObjectiveContests,
  analyzeDeathGroundings,
  summarizeDeathQuality,
  buildGroundingPromptSection,
  validateAndCleanPostGameReview,
  type EarlyLaneDeaths15m,
  type ObjectiveContestEvaluation,
  type DeathGroundingInfo,
  type DeathQualitySummary,
  type ReviewViolation,
} from './coachReviewGrounding';
import {
  classifyMatchFromMatchData,
  getClassificationReviewGuidance,
  type MatchClassificationCategory,
  type MatchClassificationResult,
} from './matchClassification';
import {
  buildLaneGoldBreakdownBlock,
  deriveLowInvolvementAction,
} from './coachLaneGoldBreakdown';

const supabase = supabaseClient!;

async function callGemini(prompt: string): Promise<string> {
  return callPilotGemini(prompt, {
    temperature: 0.25,
    maxOutputTokens: 4096, // 2026-10-20: 2048 だと振り返りが見出しの途中で止まる回があった
  });
}

const sanitizeOrToken = (s: string) => s.replace(/[,()%*\\]/g, '').trim();

async function searchKnowledge(keywords: string[]): Promise<string> {
  if (keywords.length === 0) return '';
  const expandedKeywords = keywords
    .flatMap((k) => getChampionSearchVariations(k))
    .map(sanitizeOrToken)
    .filter(Boolean);
  if (expandedKeywords.length === 0) return '';

  const champOr = expandedKeywords.map((k) => `champion.ilike.%${k}%`).join(',');
  const { data: champData } = await supabase
    .from('personal_knowledge')
    .select('title, content, champion, tags')
    .or(champOr)
    .or('tags.is.null,tags.not.cs.{__DELETED__}')
    .not('content', 'is', null)
    .order('created_at', { ascending: false })
    .limit(5);
  const championMatches = champData || [];

  const textOr = expandedKeywords
    .flatMap((kw) => [`title.ilike.%${kw}%`, `content.ilike.%${kw}%`])
    .join(',');
  const { data: textMatches } = await supabase
    .from('personal_knowledge')
    .select('title, content, champion, tags')
    .or(textOr)
    .or('tags.is.null,tags.not.cs.{__DELETED__}')
    .not('content', 'is', null)
    .order('created_at', { ascending: false })
    .limit(5);

  const seen = new Set<string>();
  const merged = [...championMatches, ...(textMatches || [])].filter((d) => {
    if (seen.has(d.title)) return false;
    seen.add(d.title);
    return (d.content || '').length > 30;
  }).slice(0, 6);

  if (merged.length === 0) return '';
  return merged
    .map((d) => {
      const isArchived = d.tags?.includes('__DELETED__') ? ' (マージ済アーカイブ)' : '';
      return `【${d.title}】${d.champion && d.champion !== 'Unknown' ? ` (対象: ${d.champion})` : ''}${isArchived}\n${(d.content || '').slice(0, 600)}`;
    })
    .join('\n\n---\n\n');
}

async function searchMatchupSentinel(champion: string, enemyChampion?: string | null): Promise<string> {
  const variations = getChampionSearchVariations(champion).map(sanitizeOrToken).filter(Boolean);
  const enemyVariations = enemyChampion
    ? getChampionSearchVariations(enemyChampion).map(sanitizeOrToken).filter(Boolean)
    : [];

  let exactMatchupText = '';
  if (variations.length > 0 && enemyVariations.length > 0) {
    const champQueries = variations.map((v) => `champion.ilike.%${v}%`).join(',');
    const enemyQueries = enemyVariations.map((v) => `enemy.ilike.%${v}%`).join(',');
    const { data: exactRows } = await supabase
      .from('matchup_sentinel')
      .select('title, strategy, champion, enemy')
      .or(champQueries)
      .or(enemyQueries)
      .not('strategy', 'eq', '')
      .not('strategy', 'is', null)
      .limit(2);
    if (exactRows && exactRows.length > 0) {
      exactMatchupText = exactRows
        .map((d) => `【${d.champion || champion} vs ${d.enemy || enemyChampion}】\n${(d.strategy || '').slice(0, 700)}`)
        .join('\n\n---\n\n');
    }
  }

  let globalText = '';
  try {
    const knowledge = await getChampionKnowledge(supabase, champion);
    if (knowledge.hasData) globalText = knowledge.text;
  } catch (e) {
    console.warn('[coachPostGame] getChampionKnowledge失敗、matchup_sentinel GLOBALにフォールバック:', e);
  }

  if (!globalText && variations.length > 0) {
    const champQueries = variations.map((v) => `champion.ilike.%${v}%`).join(',');
    const { data: globalData } = await supabase
      .from('matchup_sentinel')
      .select('title, strategy, champion, enemy')
      .or(champQueries)
      .or('enemy.eq.GLOBAL,matchup_id.ilike.%GLOBAL%')
      .not('strategy', 'eq', '')
      .not('strategy', 'is', null)
      .limit(2);
    if (globalData && globalData.length > 0) {
      globalText = globalData
        .map((d) => `【${d.champion || champion} (基本戦略)】\n${(d.strategy || '').slice(0, 600)}`)
        .join('\n\n---\n\n');
    }
  }

  const combined = [exactMatchupText, globalText].filter(Boolean).join('\n\n---\n\n');
  if (!combined) return '';
  return combined.length > 1400 ? `${combined.slice(0, 1400)}\n...（省略）` : combined;
}

async function fetchPowerSpikeContext(champion: string): Promise<string> {
  if (!champion) return '';
  const variations = getChampionSearchVariations(champion).map(sanitizeOrToken).filter(Boolean);
  if (variations.length === 0) return '';
  const orQuery = variations.map((v) => `champion.ilike.%${v}%`).join(',');

  const { data } = await supabase
    .from('champion_power_spikes')
    .select('champion, early_game_score, mid_game_score, late_game_score, peak_window, summary')
    .or(orQuery)
    .limit(1);

  if (!data || data.length === 0) return '';
  const s = data[0];
  const stars = (n: number) => '★'.repeat(Math.max(0, Math.min(5, n))) + '☆'.repeat(Math.max(0, 5 - n));
  return [
    `${s.champion} の時間帯別の強さ（5段階）:`,
    `- 序盤(1-9分): ${stars(s.early_game_score)}`,
    `- 中盤(10-20分): ${stars(s.mid_game_score)}`,
    `- 終盤(20分以降): ${stars(s.late_game_score)}`,
    s.peak_window ? `- ピーク: ${s.peak_window}` : '',
    s.summary ? `- 要約: ${s.summary}` : '',
  ].filter(Boolean).join('\n');
}

// DDragon アイテムキャッシュ
let cachedCompletedItemIds: Set<number> | null = null;
let cachedItemNames: Map<number, string> | null = null;

async function getCompletedItemMetadata(): Promise<{ completedIds: Set<number>; itemNames: Map<number, string> }> {
  if (cachedCompletedItemIds && cachedItemNames) {
    return { completedIds: cachedCompletedItemIds, itemNames: cachedItemNames };
  }
  try {
    // ⚠️ 2026-09-29 是正: ここは独自に versions.json を叩き、`res.ok` を確認せず、
    // 失敗時のフォールバックが **'14.1.1'（約2年前）** だった。その版のアイテムデータは
    // 現行と大きく異なるため、DDragonが一時的に落ちた際に**古い装備情報で講評を出す**恐れがあった。
    // `res.ok` 確認・配列検証・キャッシュを持つ `ddragonClient` に寄せる（フォールバック値も一元化）。
    const { getLatestPatch } = await import('./ddragonClient');
    const latest = await getLatestPatch();
    const itemRes = await fetch(`https://ddragon.leagueoflegends.com/cdn/${latest}/data/ja_JP/item.json`, {
      signal: AbortSignal.timeout(15_000),
    });
    if (!itemRes.ok) throw new Error(`DDragon item.json HTTP ${itemRes.status}`);
    const itemData = await itemRes.json();
    const completed = new Set<number>();
    const names = new Map<number, string>();

    for (const [idStr, info] of Object.entries(itemData.data || {})) {
      const id = Number(idStr);
      const item: any = info;
      names.set(id, item.name || `Item_${id}`);

      if (item.into && item.into.length > 0) continue; // 素材アイテムは除外
      const totalGold = item.gold?.total || 0;
      if (totalGold < 2400) continue; // 廉価品や消耗品は除外
      if (item.tags?.includes('Boots') || item.tags?.includes('Consumable')) continue; // ブーツ・消費アイテム除外
      if (item.maps && item.maps['11'] === false) continue; // サモナーズリフト以外専用は除外

      completed.add(id);
    }
    cachedCompletedItemIds = completed;
    cachedItemNames = names;
    return { completedIds: completed, itemNames: names };
  } catch (e) {
    console.warn('[coachPostGame] DDragon item data fetch failed, using fallback:', e);
    return { completedIds: new Set<number>(), itemNames: new Map<number, string>() };
  }
}

export interface JungleTimingComparison {
  champion: string;
  actualFirstCoreSec: number | null;
  actualFirstCoreName: string | null;
  dictAvgFirstCoreSec: number | null;
  firstCoreDiffSec: number | null;
  actualSecondCoreSec: number | null;
  actualSecondCoreName: string | null;
  dictAvgSecondCoreSec: number | null;
  secondCoreDiffSec: number | null;
  dictFastestClearSec: number | null;
  earlyJungleCsAt5Min: number | null;
  summary: string;
}

export interface WorstDeathInfo {
  min: number;
  sec: number;
  phase: string;
  killer: string;
  impactScore: number;
  areaName: string;
  teamGoldDiffAtDeath: number | null;
  reason: string;
  lesson: string;
}

export interface RecallEfficiencyInfo {
  grade: 'S' | 'A' | 'B' | 'C';
  avgRecallGold: number;
  unspentGoldOver1500Events: { min: number; gold: number; summary: string }[];
  summary: string;
}

export interface VisionStatsInput {
  championName: string;
  visionScore?: number;
  wardsPlaced?: number;
  wardsKilled?: number;
  visionWardsBoughtInGame?: number;
}

/**
 * Pilot 指示文45: 根拠のない断定を防ぐための厳格ルール。
 * 数値だけでなく「入力データに無い事実全般」の断定と、データ不在テーマの改善アクション採用を禁止する。
 */
export const POST_GAME_GROUNDING_RULES = `【事実・数値の厳格ルール（厳守）】
1. 数値（%・秒・ゴールド・CS・視界スコア・ワード数・オブジェクト数等）は下に示したものだけを使うこと。示していない指標（KP@15、時間帯別の値など）を作らないこと。主張および評価語（「テンポ」「最適」「有効」「重要」「効率」「優れて」「慎重」等）を使う場合は、必ず同じ文中に根拠となる実数値（G・%・/min・個数・平均との時間差等）を併記すること。数値根拠を伴わない感想ベースの評価表現は書かないこと。
2. 入力データに無い事実全般を断定しないこと（「〜していなかった」「〜に固執した」「〜が不足していた」など、入力データから直接裏づけできない行動・姿勢・意図の断定を禁止する）。
3. データが存在しないテーマ（ワードの設置場所、ディープワードの有無・不足、防衛的/攻撃的な視界の姿勢など）は、本文での断定も、改善アクション・次戦アクション（JSONの actionItems を含む）への採用も一切行わないこと。触れる必要がある場合は「データなし」と明記すること。
4. 視界に言及する場合は、必ず【視界データ（試合データの実測）】に示された実数値（視界スコア・ワード設置数・ワード破壊数・コントロールワード購入数および対面比較）を根拠として明記すること。
5. オブジェクト（ドラゴン・グラブ・ヘラルド・バロン・タワー）に言及する場合は、試合全体の獲得数（【チーム状況】の味方-敵）と15分までの序盤イベントを混同せず、試合全体の数値を【チーム状況】の実数値と完全に一致させること。
6. オブジェクト争奪の可否は【オブジェクト争奪可否の決定的判定】に従うこと。「争えなかった」と判定されたオブジェクトについては、本人の視界不足・位置取りミス・セットアップ不足の責任として書かないこと。
7. デスの記述は【デス詳細ファクト】に従い、ソロキル（関与1人）を複数人表現（「囲まれた」「人数不利」等）にせず、HP高（70%以上）または帰還挟み等でHP不明のデスにHP管理助言（「HPを最大維持」等）を出さないこと。
8. 試合分類は【試合分類（数値根拠による決定的判定）】の確定結果（拾い勝ち／不可抗力負け／勝負試合）に従い、根拠数値なしに別の分類へ言い換えないこと。`;

/**
 * 自分と対面（JGなら敵JG）の視界実測データ比較ブロックを組み立てる。
 */
export function buildVisionComparisonBlock(
  me: VisionStatsInput,
  enemy: VisionStatsInput | null | undefined,
  gameMins: number,
  isJungle: boolean
): string {
  const safeMins = gameMins > 0 ? gameMins : 1;
  const myScore = Number(me.visionScore) || 0;
  const myPlaced = Number(me.wardsPlaced) || 0;
  const myKilled = Number(me.wardsKilled) || 0;
  const myCw = Number(me.visionWardsBoughtInGame) || 0;
  const myVpm = (myScore / safeMins).toFixed(2);
  const oppRoleLabel = isJungle ? '敵JG' : '対面';

  const formatDiff = (mine: number, theirs: number) => {
    const diff = mine - theirs;
    return `${diff >= 0 ? '+' : ''}${diff}`;
  };

  if (!enemy) {
    return [
      `・視界スコア: 自分(${me.championName}) ${myScore} (${myVpm}/分)（${oppRoleLabel}データなし）`,
      `・ワード設置数: 自分 ${myPlaced}本（${oppRoleLabel}データなし）`,
      `・ワード破壊数: 自分 ${myKilled}本（${oppRoleLabel}データなし）`,
      `・コントロールワード購入数: 自分 ${myCw}本（${oppRoleLabel}データなし）`,
      `※ワードの設置場所（自陣/敵陣・ディープワードの有無・視界の姿勢）のデータは存在しない。`,
    ].join('\n');
  }

  const oppScore = Number(enemy.visionScore) || 0;
  const oppPlaced = Number(enemy.wardsPlaced) || 0;
  const oppKilled = Number(enemy.wardsKilled) || 0;
  const oppCw = Number(enemy.visionWardsBoughtInGame) || 0;
  const oppVpm = (oppScore / safeMins).toFixed(2);

  return [
    `・視界スコア: 自分(${me.championName}) ${myScore} (${myVpm}/分) vs ${oppRoleLabel}(${enemy.championName}) ${oppScore} (${oppVpm}/分) [差 ${formatDiff(myScore, oppScore)}]`,
    `・ワード設置数: 自分 ${myPlaced}本 vs ${oppRoleLabel} ${oppPlaced}本 [差 ${formatDiff(myPlaced, oppPlaced)}]`,
    `・ワード破壊数: 自分 ${myKilled}本 vs ${oppRoleLabel} ${oppKilled}本 [差 ${formatDiff(myKilled, oppKilled)}]`,
    `・コントロールワード購入数: 自分 ${myCw}本 vs ${oppRoleLabel} ${oppCw}本 [差 ${formatDiff(myCw, oppCw)}]`,
    `※ワードの設置場所（自陣/敵陣・ディープワードの有無・視界の姿勢）のデータは存在しない。`,
  ].join('\n');
}

export interface PostGameReviewResult {
  result: {
    win: boolean;
    champion: string;
    enemyChampion: string | null;
    role: string;
    queueId?: number;
    kda: string;
    kdaRatio: string;
    csPerMin: string;
    visionPerMin: string;
    damage: number;
    gameDuration: string;
  };
  weaknesses: string[];
  deathTimeline: string[];
  advice: string;
  focus: string | null;
  focusAchieved: boolean | null;
  matchId: string;
  champion: string;
  turningPoints?: string[];
  rootCauses?: string[];
  actionItems?: { action: string; why: string }[];
  mapEvents?: SpatialEvent[];
  timingComparison?: JungleTimingComparison | null;
  worstDeath?: WorstDeathInfo | null;
  recallEfficiency?: RecallEfficiencyInfo | null;
  objectiveContests?: ObjectiveContestEvaluation[];
  earlyLaneDeaths15m?: EarlyLaneDeaths15m | null;
  deathGroundings?: DeathGroundingInfo[];
  matchClassification?: MatchClassificationResult;
  /** SPEC 75: 15分時点（15分前に終わった試合は最終フレーム）のレーン別対面ゴールド差。取れない場合は空配列。 */
  laneGoldAt15?: { role: string; ally: string; enemy: string; diff: number; isMe: boolean }[];
  laneGoldMinute?: number | null;
  validationSummary?: {
    initialViolations: ReviewViolation[];
    retried: boolean;
    finalViolations: ReviewViolation[];
  };
}

/** 許可対象外のキュー（例: ノーマル取得に混入した ARAM 等）をAI消費なしでスキップするための専用エラー */
export class SkippedQueueError extends Error {
  queueId: number | undefined;
  constructor(queueId: number | undefined) {
    super(`対象外キュー (queueId=${queueId ?? 'unknown'}) のため分析をスキップしました`);
    this.name = 'SkippedQueueError';
    this.queueId = queueId;
  }
}

/**
 * 直近(または指定)の試合を分析し、coach_analysesへ構造化保存する。
 * matchIdを省略すると「一番最新のランクソロ試合」を対象にする(手動ボタンと同じ挙動)。
 * 指定すると、その特定の試合を対象にする(Cronが未分析分を1件ずつ処理するのに使う)。
 * gameName/tagLine/puuid を指定すると、サブアカウント（例: Kazu#4036 のノーマル）も対象にできる。
 */
export async function runPostGameReview(opts: {
  matchId?: string;
  focus?: string;
  gameName?: string;
  tagLine?: string;
  puuid?: string;
  allowedQueueIds?: Set<number>;
} = {}): Promise<PostGameReviewResult> {
  const apiKey = process.env.RIOT_API_KEY!;
  const gameName = opts.gameName || process.env.RIOT_GAME_NAME!;
  const tagLine = opts.tagLine || process.env.RIOT_TAG_LINE!;
  if (!apiKey || (!opts.puuid && (!gameName || !tagLine))) {
    throw new Error('Riot API環境変数が未設定です。');
  }

  const puuid = opts.puuid || await fetchPuuidByRiotId(gameName, tagLine, apiKey);

  let targetMatchId = opts.matchId;
  if (!targetMatchId) {
    const matchIds = await fetchRankedSoloMatchIds(puuid, apiKey, 1);
    if (!matchIds.length) throw new Error('ランクソロの試合データが見つかりません。');
    targetMatchId = matchIds[0];
  }

  const match = await fetchMatchDetails(targetMatchId, apiKey);
  if (opts.allowedQueueIds && (typeof match.queueId !== 'number' || !opts.allowedQueueIds.has(match.queueId))) {
    throw new SkippedQueueError(match.queueId);
  }
  const me = match.participants.find((p: any) => p.puuid === puuid);
  if (!me) throw new Error('自分のデータが見つかりません。');

  const gameMins = match.gameDuration / 60;
  const csPerMin = ((me.totalMinionsKilled + me.neutralMinionsKilled) / gameMins).toFixed(1);
  const visionPerMin = (me.visionScore / gameMins).toFixed(2);
  const kda = me.deaths === 0 ? 'Perfect' : ((me.kills + me.assists) / me.deaths).toFixed(2);

  const lane = (me.lane || 'JUNGLE').toUpperCase();
  let targetCs = 6.0;
  let targetVision = 0.7;
  let isSupport = false;

  if (lane === 'JUNGLE') {
    targetCs = 5.0;
    targetVision = 0.8;
  } else if (lane === 'UTILITY' || lane === 'SUPPORT') {
    targetCs = 1.2;
    targetVision = 1.4;
    isSupport = true;
  } else if (lane === 'MIDDLE' || lane === 'MID' || lane === 'TOP') {
    targetCs = 6.5;
    targetVision = 0.5;
  } else if (lane === 'BOTTOM' || lane === 'ADC') {
    targetCs = 7.2;
    targetVision = 0.4;
  }

  let weaknesses: string[] = [];
  const csVal = parseFloat(csPerMin);
  const visVal = parseFloat(visionPerMin);

  if (isSupport) {
    if (csVal > targetCs) weaknesses.push(`CS/min ${csPerMin} (サポートにしてはCSを取りすぎています: 目標 ${targetCs}以下)`);
  } else {
    if (csVal < targetCs) weaknesses.push(`CS/min ${csPerMin} (目標: ${targetCs}以上)`);
  }
  if (visVal < targetVision) weaknesses.push(`Vision/min ${visionPerMin} (目標: ${targetVision}以上)`);
  if (kda !== 'Perfect' && parseFloat(kda) < 2.0) weaknesses.push(`KDA ${kda} (目標: 2.0以上)`);

  const myPosition = me.lane || lane;
  const enemyLaner = match.participants.find((p: any) => p.teamId !== me.teamId && p.lane === myPosition);

  const deathTimeline: string[] = [];
  const deathEvents: {
    min: number;
    phase: string;
    killer: string;
    teamGoldDiffAtDeath: number | null;
    nearbyFightKills: number;
    isIsolated: boolean | null;
    nearestAllyDistance: number | null;
    matchClassification?: MatchClassificationCategory;
  }[] = [];
  const turningPoints: { min: number; deltaGold: number; summary: string }[] = [];
  const recallTrips: { min: number; items: string[]; goldSpent: number }[] = [];
  const mapEvents: SpatialEvent[] = [];
  const earlyLv1to6Events: string[] = [];
  const myItemPurchases: { timestamp: number; sec: number; min: number; itemId: number; itemName: string }[] = [];
  let resolvedItemNames = new Map<number, string>();
  let myJungleCsAt5Min: number | null = null;
  let worstDeath: WorstDeathInfo | null = null;
  let recallEfficiency: RecallEfficiencyInfo | null = null;
  let earlyRouteSummary: ReturnType<typeof extractEarlyJungleRoute> = null;
  let objectivePrepEvents: ReturnType<typeof auditObjectivePrep> = [];
  let earlyLaneDeaths15m: EarlyLaneDeaths15m | null = null;
  let objectiveContests: ObjectiveContestEvaluation[] = [];
  let deathGroundings: DeathGroundingInfo[] = [];
  let deathQualitySummary: DeathQualitySummary | undefined;
  // ★ 2026-10-08: チーム状況。以前は自分と対面の数字しか渡しておらず、「味方のどのレーンが負けていたか」を AI が知らなかった
  const laneGoldAt15: { role: string; ally: string; enemy: string; diff: number; isMe: boolean }[] = [];
  let laneGoldMinute: number | null = null;
  let fetchedTimeline: any = null;

  try {
    const timeline = await fetchMatchTimeline(targetMatchId, apiKey);
    fetchedTimeline = timeline;
    const participants: any[] = timeline?.info?.participants || [];
    const myParticipantId = participants.find((p) => p.puuid === puuid)?.participantId;
    const participantIdToChampion = new Map<number, string>();
    const participantIdToTeam = new Map<number, number>();
    participants.forEach((p) => {
      const matchParticipant = match.participants.find((mp: any) => mp.puuid === p.puuid);
      if (matchParticipant?.championName) participantIdToChampion.set(p.participantId, matchParticipant.championName);
      if (matchParticipant?.teamId) participantIdToTeam.set(p.participantId, matchParticipant.teamId);
    });

    const { completedIds: completedItemIds, itemNames: ddragonItemNames } = await getCompletedItemMetadata();
    resolvedItemNames = ddragonItemNames;

    if (myParticipantId) {
      const frames: any[] = timeline?.info?.frames || [];
      if (lane === 'JUNGLE') {
        earlyRouteSummary = extractEarlyJungleRoute(frames, myParticipantId, me.teamId);
      }
      objectivePrepEvents = auditObjectivePrep(frames, myParticipantId, me.teamId);
      const allKillTimestamps: number[] = [];
      const timelineItemEvents: TimelineItemEvent[] = [];
      const allKillRecords: {
        timestamp: number;
        killerTeam: number | undefined;
        victimTeam: number | undefined;
        victimId: number;
        victimChamp: string;
      }[] = [];
      const rawDeaths: {
        timestamp: number;
        min: number;
        sec: number;
        phase: string;
        killerId: number;
        killer: string;
        teamGoldDiffAtDeath: number | null;
        pos?: { x: number; y: number };
        deathPos?: { x: number; y: number };
        spatialInfo?: ReturnType<typeof analyzeSpatialContext>;
        wasFarmingMyJungle: boolean;
        myHpPct: number | null;
        killerHpPct: number | null;
      }[] = [];
      let previousTeamGoldDiff: number | null = null;
      let prevMyJungleCs: number | null = null;

      for (let fIdx = 0; fIdx < frames.length; fIdx++) {
        const frame = frames[fIdx];
        const min = Math.floor(frame.timestamp / 60000);
        let currentTeamGoldDiff: number | null = null;

        const pFrames = frame.participantFrames || {};
        const goldEntries = Object.keys(pFrames);

        // 5分フレームのJG CS記録
        const curMyJungleCs: number | null = pFrames[String(myParticipantId)]?.jungleMinionsKilled ?? null;
        const gainedJungleCsThisMin = prevMyJungleCs !== null && curMyJungleCs !== null && curMyJungleCs > prevMyJungleCs;
        if (min === 5 && myJungleCsAt5Min === null && curMyJungleCs !== null) {
          myJungleCsAt5Min = curMyJungleCs;
        }

        // 同フレームにおける全参加者の位置情報リスト
        const allParticipantsPositions: { participantId: number; teamId: number; pos: { x: number; y: number } }[] = [];
        if (goldEntries.length > 0) {
          let myTeamGold = 0;
          let enemyTeamGold = 0;
          for (const pidStr of goldEntries) {
            const pid = Number(pidStr);
            const gold = pFrames[pidStr]?.totalGold || 0;
            const pPos = pFrames[pidStr]?.position;
            const team = participantIdToTeam.get(pid);
            if (team === me.teamId) myTeamGold += gold;
            else if (team !== undefined) enemyTeamGold += gold;

            if (pPos && team !== undefined) {
              allParticipantsPositions.push({ participantId: pid, teamId: team, pos: pPos });
            }
          }
          currentTeamGoldDiff = myTeamGold - enemyTeamGold;

          // ターニングポイント検知: 1分間でゴールド差が1200以上急激に悪化/好転した瞬間
          if (previousTeamGoldDiff !== null && currentTeamGoldDiff !== null) {
            const diffChange = currentTeamGoldDiff - previousTeamGoldDiff;
            if (diffChange <= -1200) {
              turningPoints.push({
                min,
                deltaGold: diffChange,
                summary: `${min}分: チームゴールド差が ${diffChange}G 急落（集団戦敗北または複数キル献上・オブジェクト喪失の可能性）`,
              });
            } else if (diffChange >= 1200) {
              turningPoints.push({
                min,
                deltaGold: diffChange,
                summary: `${min}分: チームゴールド差が +${diffChange}G 急伸（大きな有利獲得）`,
              });
            }
          }
          previousTeamGoldDiff = currentTeamGoldDiff;
        }

        for (const ev of frame.events || []) {
          const evMin = Math.floor(ev.timestamp / 60000);
          const evSec = Math.floor((ev.timestamp % 60000) / 1000);

          if (
            ev.type === 'ITEM_PURCHASED' ||
            ev.type === 'ITEM_SOLD' ||
            ev.type === 'ITEM_DESTROYED' ||
            ev.type === 'ITEM_UNDO'
          ) {
            timelineItemEvents.push({
              type: ev.type,
              timestamp: ev.timestamp,
              participantId: ev.participantId,
              itemId: ev.itemId,
              beforeId: ev.beforeId,
              afterId: ev.afterId,
            });
          }

          if (ev.type === 'ITEM_PURCHASED' && ev.participantId === myParticipantId) {
            if (completedItemIds.has(ev.itemId)) {
              myItemPurchases.push({
                timestamp: ev.timestamp,
                sec: Math.floor(ev.timestamp / 1000),
                min: evMin,
                itemId: ev.itemId,
                itemName: ddragonItemNames.get(ev.itemId) || `Item #${ev.itemId}`,
              });
            }
          } else if (ev.type === 'CHAMPION_KILL') {
            allKillTimestamps.push(ev.timestamp);
            const killerChamp = participantIdToChampion.get(ev.killerId) || '敵';
            const victimChamp = participantIdToChampion.get(ev.victimId) || '味方';
            allKillRecords.push({
              timestamp: ev.timestamp,
              killerTeam: participantIdToTeam.get(ev.killerId),
              victimTeam: participantIdToTeam.get(ev.victimId),
              victimId: ev.victimId,
              victimChamp,
            });
            const evPos = ev.position || pFrames[String(ev.victimId)]?.position;

            let spatialInfo: ReturnType<typeof analyzeSpatialContext> | undefined = undefined;
            if (evPos && allParticipantsPositions.length > 0) {
              spatialInfo = analyzeSpatialContext({
                eventPos: evPos,
                myParticipantId,
                myTeamId: me.teamId,
                allParticipantsPositions,
              });
            }

            if (ev.victimId === myParticipantId) {
              const phase = evMin <= 10 ? '序盤' : evMin <= 20 ? '中盤' : '終盤';
              // Riot Timeline は frames[fIdx].events（例: 17:00〜17:59）の後に frames[fIdx].participantFrames（18:00）が記録されるため、
              // イベント発生前のHPを取るには直前フレーム frames[fIdx - 1] を参照する。
              const preEventPFrames = fIdx > 0 ? (frames[fIdx - 1]?.participantFrames || pFrames) : pFrames;
              const myFrameStats = preEventPFrames[String(myParticipantId)]?.championStats;
              const killerFrameStats = preEventPFrames[String(ev.killerId)]?.championStats;
              const validDeathPos =
                ev.position &&
                typeof ev.position.x === 'number' &&
                typeof ev.position.y === 'number' &&
                Number.isFinite(ev.position.x) &&
                Number.isFinite(ev.position.y)
                  ? { x: ev.position.x, y: ev.position.y }
                  : undefined;
              rawDeaths.push({
                timestamp: ev.timestamp,
                min: evMin,
                sec: evSec,
                phase,
                killerId: ev.killerId,
                killer: killerChamp,
                teamGoldDiffAtDeath: currentTeamGoldDiff,
                pos: evPos,
                deathPos: validDeathPos,
                spatialInfo,
                wasFarmingMyJungle: Boolean(gainedJungleCsThisMin && spatialInfo?.isInMyJungle),
                myHpPct: calcHpPercent(myFrameStats?.health, myFrameStats?.healthMax),
                killerHpPct: calcHpPercent(killerFrameStats?.health, killerFrameStats?.healthMax),
              });

              if (evPos) {
                mapEvents.push({
                  min: evMin,
                  sec: evSec,
                  timestamp: ev.timestamp,
                  type: 'DEATH',
                  position: evPos,
                  areaName: spatialInfo?.areaName || '不明エリア',
                  isolationLevel: spatialInfo?.isolationLevel || 'CLOSE',
                  closestAllyDistance: spatialInfo?.closestAllyDistance ?? null,
                  alliesCountNearby: spatialInfo?.alliesCountNearby ?? 0,
                  enemiesCountNearby: spatialInfo?.enemiesCountNearby ?? 0,
                  summary: `${evMin}分${evSec}秒: ${killerChamp}に討伐 (${spatialInfo?.areaName || ''})`,
                  killer: killerChamp,
                });
              }
            } else if (ev.killerId === myParticipantId) {
              if (evPos) {
                mapEvents.push({
                  min: evMin,
                  sec: evSec,
                  timestamp: ev.timestamp,
                  type: 'KILL',
                  position: evPos,
                  areaName: spatialInfo?.areaName || '不明エリア',
                  isolationLevel: spatialInfo?.isolationLevel || 'CLOSE',
                  closestAllyDistance: spatialInfo?.closestAllyDistance ?? null,
                  alliesCountNearby: spatialInfo?.alliesCountNearby ?? 0,
                  enemiesCountNearby: spatialInfo?.enemiesCountNearby ?? 0,
                  summary: `${evMin}分${evSec}秒: ${victimChamp}をキル (${spatialInfo?.areaName || ''})`,
                  victim: victimChamp,
                });
              }
            }

            // Lv1〜6(〜8分)のJG関連重要交戦
            if (evMin <= 8) {
              const locStr = spatialInfo ? ` [場所: ${spatialInfo.areaName}]` : '';
              if (ev.victimId === myParticipantId) {
                earlyLv1to6Events.push(`${evMin}分${evSec}秒: 【被キル】${killerChamp}に討伐${locStr}`);
              } else if (ev.killerId === myParticipantId) {
                earlyLv1to6Events.push(`${evMin}分${evSec}秒: 【キル獲得】${victimChamp}をキル${locStr}`);
              }
            }
          } else if (ev.type === 'ELITE_MONSTER_KILL') {
            const objMin = Math.floor(ev.timestamp / 60000);
            const killerTeam = ev.killerTeamId === me.teamId ? '味方' : '敵';
            const mName = ev.monsterType || ev.monsterSubType || '中立モンスター';
            if (objMin <= 15) {
              earlyLv1to6Events.push(`${objMin}分: 【${mName}】${killerTeam}が獲得`);
            }
            if (ev.position) {
              mapEvents.push({
                min: objMin,
                sec: evSec,
                timestamp: ev.timestamp,
                type: 'OBJECTIVE',
                position: ev.position,
                areaName: ev.position.y > 7500 ? '👾 バロン/グラブピット' : '🐉 ドラゴンピット',
                isolationLevel: 'CLOSE',
                closestAllyDistance: null,
                alliesCountNearby: 0,
                enemiesCountNearby: 0,
                summary: `${objMin}分: ${killerTeam}が${mName}を獲得`,
                objName: mName,
              });
            }
          }
        }
        if (curMyJungleCs !== null) prevMyJungleCs = curMyJungleCs;
      }

      // SPEC 57: 15分までの味方レーン別デス数、オブジェクト争奪可否、デス詳細ファクト（関与人数・HP鮮度・帰還）を決定的に算出
      earlyLaneDeaths15m = computeEarlyLaneDeathsBy15m(frames, match.participants, participants, me.teamId);
      objectiveContests = evaluateObjectiveContests({
        frames,
        matchParticipants: match.participants,
        timelineParticipants: participants,
        myTeamId: me.teamId,
      });
      deathGroundings = analyzeDeathGroundings({
        frames,
        myParticipantId,
        participantIdToChampion,
        timelineItemEvents,
        itemNames: resolvedItemNames,
      });
      const allyParticipantIds = new Set<number>(
        Array.from(participantIdToTeam.entries())
          .filter(([, tid]) => tid === me.teamId)
          .map(([pid]) => pid),
      );
      deathQualitySummary = summarizeDeathQuality({
        frames,
        myParticipantId,
        myTeamId: me.teamId,
        deathGroundings,
        allyParticipantIds,
      });

      if (me.deaths >= 7 && deathQualitySummary) {
        const qualityReasons: string[] = [];
        if (deathQualitySummary.isolatedDeaths > 0) {
          qualityReasons.push(`孤立${deathQualitySummary.isolatedDeaths}回`);
        }
        if (deathQualitySummary.consecutiveDeaths150s > 0) {
          qualityReasons.push(`連続デス${deathQualitySummary.consecutiveDeaths150s}回`);
        }
        if (deathQualitySummary.objectiveLossesAfterDeath90s > 0) {
          qualityReasons.push(`直後喪失${deathQualitySummary.objectiveLossesAfterDeath90s}回`);
        }
        if (qualityReasons.length > 0) {
          weaknesses.push(`デスの質 (${qualityReasons.join('・')})`);
        }
      }

      const FIGHT_WINDOW_MS = 20000;
      const PRIOR_ALLY_DEATH_WINDOW_MS = 30000;
      const TRADE_WINDOW_MS = 15000;
      let topWorstDeath: WorstDeathInfo | null = null;
      let maxImpactScore = -1;

      for (const d of rawDeaths) {
        const nearbyFightKills = Math.max(
          0,
          allKillTimestamps.filter((t) => Math.abs(t - d.timestamp) <= FIGHT_WINDOW_MS).length - 1
        );
        const priorAllyDeaths = allKillRecords
          .filter(
            (k) =>
              k.victimTeam === me.teamId &&
              k.victimId !== myParticipantId &&
              k.timestamp < d.timestamp &&
              d.timestamp - k.timestamp <= PRIOR_ALLY_DEATH_WINDOW_MS,
          )
          .map((k) => ({
            champ: k.victimChamp,
            secBefore: Math.max(1, Math.round((d.timestamp - k.timestamp) / 1000)),
          }));
        const allyTradeKills = allKillRecords.filter(
          (k) => k.killerTeam === me.teamId && Math.abs(k.timestamp - d.timestamp) <= TRADE_WINDOW_MS,
        ).length;

        const isInvadedInMyJungle = Boolean(d.spatialInfo?.isInMyJungle && (d.wasFarmingMyJungle || priorAllyDeaths.length > 0));
        const isGoodTradeDeath = allyTradeKills >= 2;
        const killerDefItems = getDefensiveItemsAtTimestamp(
          timelineItemEvents,
          d.killerId,
          d.timestamp,
          ddragonItemNames,
        );

        const contextTags: string[] = [];
        if (d.myHpPct !== null || d.killerHpPct !== null) {
          const myHpStr = d.myHpPct !== null ? `自分直前HP${d.myHpPct}%` : '';
          const killerHpStr = d.killerHpPct !== null ? `${d.killer}直前HP${d.killerHpPct}%` : '';
          const defStr = killerDefItems.length > 0 ? `(当時耐久装備: ${killerDefItems.join(', ')})` : '';
          contextTags.push([myHpStr, `${killerHpStr}${defStr}`].filter(Boolean).join(' vs '));
        } else if (killerDefItems.length > 0) {
          contextTags.push(`${d.killer}当時耐久装備: ${killerDefItems.join(', ')}`);
        }
        if (d.wasFarmingMyJungle) {
          contextTags.push('直前まで自陣JGファーム中');
        }
        if (priorAllyDeaths.length > 0) {
          contextTags.push(
            `直前に味方死亡(${priorAllyDeaths.map((a) => `${a.secBefore}秒前:${a.champ}`).join('・')})`,
          );
        }
        if (isInvadedInMyJungle) {
          contextTags.push('自陣ジャングルへの敵インベード被弾');
        } else if (isGoodTradeDeath) {
          contextTags.push(`集団戦トレードデス(前後15秒に味方が${allyTradeKills}キル獲得)`);
        }

        const isolationEval = d.deathPos
          ? evaluateDeathIsolationFromFrame({
              frames,
              timestampMs: d.timestamp,
              deathPos: d.deathPos,
              myParticipantId,
              myTeamId: me.teamId,
            })
          : null;
        const isIsolatedDeath: boolean | null = isolationEval ? isolationEval.isIsolated : null;
        const nearestAllyDistance: number | null = isolationEval ? isolationEval.nearestAllyDistance : null;

        const fightNote = contextTags.length > 0
          ? ` [${contextTags.join(' / ')}]`
          : nearbyFightKills > 0
            ? `、前後20秒以内に他に${nearbyFightKills}件のキルが発生(集団戦の最中)`
            : isIsolatedDeath === true
              ? nearestAllyDistance != null
                ? `、味方最寄りまで距離${nearestAllyDistance}（完全孤立）`
                : '、味方圏外（完全孤立）'
              : '、味方近傍での被キャッチ';

        const locNote = d.spatialInfo ? `【${d.spatialInfo.areaName}】(周囲味方${d.spatialInfo.alliesCountNearby}人/敵${d.spatialInfo.enemiesCountNearby}人)` : '';
        const dg = deathGroundings.find((g) => g.timestamp === d.timestamp);
        const dgNote = dg ? ` | ${dg.summaryLine}` : '';
        deathTimeline.push(`${d.min}分${d.sec}秒(${d.phase}): ${d.killer}に討伐 ${locNote}${d.teamGoldDiffAtDeath !== null ? `（総ゴールド差: ${d.teamGoldDiffAtDeath >= 0 ? '+' : ''}${d.teamGoldDiffAtDeath}G）` : ''}${fightNote}${dgNote}`);
        deathEvents.push({
          min: d.min,
          phase: d.phase,
          killer: d.killer,
          teamGoldDiffAtDeath: d.teamGoldDiffAtDeath,
          nearbyFightKills,
          isIsolated: isIsolatedDeath,
          nearestAllyDistance,
        });

        // ワースト1デスのスコアリング (1〜100点)
        let impactScore = 20;
        const reasons: string[] = [];
        const lessons: string[] = [];

        if (isInvadedInMyJungle) {
          impactScore += 25;
          reasons.push('味方デス後に自陣ジャングルでファーム継続中、敵のインベードを受けて討伐');
          lessons.push('味方が落ちた直後は敵JGが自陣へ侵入してくるため、キャンプを中断して即座に撤退・別サイドへ切り替える');
        } else if (isIsolatedDeath === true) {
          impactScore += 30;
          reasons.push('味方から大きく離れた孤立位置での被キャッチ');
          lessons.push('視界のない敵陣深部への単独進入を控え、味方の寄れる範囲でアクションを起こす');
        }
        if (d.phase === '中盤') {
          impactScore += 20;
          reasons.push('ドラゴン・ヘラルドが絡む重要時間帯でのデス');
          lessons.push('中盤の重要オブジェクト沸き45秒前は被弾リスクを下げ、リコールと川の視界確保を徹底');
        }
        if (d.teamGoldDiffAtDeath !== null && d.teamGoldDiffAtDeath > 1000 && !isGoodTradeDeath) {
          impactScore += 25;
          reasons.push('味方有利時（リード時）のシャットダウンゴールド献上');
          lessons.push('有利時ほど焦って深追いせず、オブジェクト確定獲得で安全に差を広げる');
        }
        if (nearbyFightKills === 0 && !isGoodTradeDeath) {
          impactScore += 10;
          reasons.push('味方のトレードキルが発生しなかった無駄死に');
          lessons.push('人数不利（1v多）になる危険ゾーンを察知して事前に下がる');
        }
        if (isGoodTradeDeath) {
          impactScore = Math.max(5, impactScore - 15);
        }

        if (impactScore > maxImpactScore) {
          maxImpactScore = impactScore;
          topWorstDeath = {
            min: d.min,
            sec: d.sec,
            phase: d.phase,
            killer: d.killer,
            impactScore: Math.min(100, impactScore),
            areaName: d.spatialInfo?.areaName || 'リバー周辺',
            teamGoldDiffAtDeath: d.teamGoldDiffAtDeath,
            reason: reasons.join('、') || '立ち回りの隙を突かれた被討伐',
            lesson: lessons[0] || '次の試合では同様のシチュエーションでの位置取りに注意する',
          };
        }
      }

      worstDeath = topWorstDeath;

      // レーン別の対面ゴールド差（15分。15分前に終わった試合は最後のフレーム）
      const goldFrame = frames.find((f: any) => Math.floor(f.timestamp / 60000) === 15) || frames[frames.length - 1];
      if (goldFrame?.participantFrames) {
        laneGoldMinute = Math.floor(goldFrame.timestamp / 60000);
        const pidByPuuid = new Map<string, number>();
        participants.forEach((tp: any) => pidByPuuid.set(tp.puuid, tp.participantId));
        const goldOf = (mp: any) => {
          const pid = pidByPuuid.get(mp.puuid);
          return pid ? (goldFrame.participantFrames[String(pid)]?.totalGold ?? null) : null;
        };
        const ROLE_JA: Record<string, string> = { TOP: 'TOP', JUNGLE: 'JG', MIDDLE: 'MID', BOTTOM: 'ADC', UTILITY: 'SUP' };
        for (const ally of match.participants.filter((mp: any) => mp.teamId === me.teamId)) {
          const opp = match.participants.find((mp: any) => mp.teamId !== me.teamId && mp.lane === ally.lane);
          const ag = goldOf(ally);
          const eg = opp ? goldOf(opp) : null;
          if (ag === null || eg === null || !opp) continue;
          laneGoldAt15.push({
            role: ROLE_JA[String(ally.lane).toUpperCase()] || String(ally.lane),
            ally: ally.championName,
            enemy: opp.championName,
            diff: ag - eg,
            isMe: ally.puuid === me.puuid,
          });
        }
      }

      // リコール効率 ＆ 1500G抱え落ち診断の集計
      const unspent1500Events: { min: number; gold: number; summary: string }[] = [];
      const recallGoldList: number[] = [];

      for (let fIdx = 0; fIdx < frames.length; fIdx++) {
        const frame = frames[fIdx];
        const min = Math.floor(frame.timestamp / 60000);
        const myFrame = frame.participantFrames?.[String(myParticipantId)];
        const currentGold = myFrame?.currentGold ?? 0;

        if (currentGold >= 1500) {
          unspent1500Events.push({
            min,
            gold: currentGold,
            summary: `${min}分時点: ${currentGold.toLocaleString()}G を未消費のまま戦闘継続`,
          });
        }
      }

      const totalItemsPurchased = myItemPurchases.length;
      const totalGold = me.goldEarned || 0;
      const avgRecallGold = totalItemsPurchased > 0 && totalGold > 0 ? Math.round(totalGold / Math.max(1, totalItemsPurchased + 2)) : 1100;
      
      const unspentCount = unspent1500Events.length;
      let grade: 'S' | 'A' | 'B' | 'C' = 'S';
      let summaryText = '適正なタイミングでリコールし、ゴールドを装備パワーへ効率よく変換できています。';

      if (unspentCount >= 4) {
        grade = 'C';
        summaryText = '1500G以上の抱え落ちが頻発しています。オブジェクト前やパワースパイク直前にリコールして装備を整えましょう。';
      } else if (unspentCount >= 2) {
        grade = 'B';
        summaryText = '中盤に1500G以上を持ったまま交戦した場面がありました。ファーム一段落後の即時リコールを意識してください。';
      } else if (unspentCount === 1) {
        grade = 'A';
        summaryText = 'リコールタイミングは概ね良好です。1500Gを超える前に一度ベースへ戻る意識を持つとさらに安定します。';
      }

      recallEfficiency = {
        grade,
        avgRecallGold,
        unspentGoldOver1500Events: unspent1500Events.slice(0, 3),
        summary: summaryText,
      };
    }
  } catch (e) {
    console.warn('[coachPostGame] タイムライン取得に失敗（続行）:', e);
  }

  // チャンピオン辞典のタイミング基準データ（champion_jungle_timing_agg）を取得
  let timingComparison: JungleTimingComparison | null = null;
  const formatSec = (sec: number | null) => {
    if (sec === null || isNaN(sec)) return '未計測';
    const m = Math.floor(sec / 60);
    const s = Math.round(sec % 60);
    return `${m}:${String(s).padStart(2, '0')}`;
  };

  try {
    const { data: timingRow } = await supabase
      .from('champion_jungle_timing_agg')
      .select('avg_first_core_sec, avg_second_core_sec, external_fastest_clear_sec')
      .ilike('champion', me.championName)
      .maybeSingle();

    const actual1st = myItemPurchases[0] || null;
    const actual2nd = myItemPurchases[1] || null;
    const actual1stSec = actual1st ? actual1st.sec : null;
    const actual2ndSec = actual2nd ? actual2nd.sec : null;
    const dict1stSec = timingRow?.avg_first_core_sec ?? null;
    const dict2ndSec = timingRow?.avg_second_core_sec ?? null;
    const dictClearSec = timingRow?.external_fastest_clear_sec ?? null;

    const firstDiff = (actual1stSec !== null && dict1stSec !== null) ? (actual1stSec - dict1stSec) : null;
    const secondDiff = (actual2ndSec !== null && dict2ndSec !== null) ? (actual2ndSec - dict2ndSec) : null;

    const lines: string[] = [];
    if (dictClearSec) {
      lines.push(`・最速フルクリア基準: ${formatSec(dictClearSec)} (junglepedia基準)`);
    }
    if (actual1stSec !== null && dict1stSec !== null) {
      const diffStr = firstDiff !== null ? (firstDiff > 0 ? `+${formatSec(firstDiff)}遅延 ⚠️` : `${formatSec(Math.abs(firstDiff))}先行 ⚡`) : '';
      lines.push(`・1stコア [${actual1st?.itemName}]: 実測 ${formatSec(actual1stSec)} (辞典平均: ${formatSec(dict1stSec)} ➔ ${diffStr})`);
    } else if (actual1stSec !== null) {
      lines.push(`・1stコア [${actual1st?.itemName}]: 実測 ${formatSec(actual1stSec)}`);
    }
    if (actual2ndSec !== null && dict2ndSec !== null) {
      const diffStr = secondDiff !== null ? (secondDiff > 0 ? `+${formatSec(secondDiff)}遅延 ⚠️` : `${formatSec(Math.abs(secondDiff))}先行 ⚡`) : '';
      lines.push(`・2ndコア [${actual2nd?.itemName}]: 実測 ${formatSec(actual2ndSec)} (辞典平均: ${formatSec(dict2ndSec)} ➔ ${diffStr})`);
    } else if (actual2ndSec !== null) {
      lines.push(`・2ndコア [${actual2nd?.itemName}]: 実測 ${formatSec(actual2ndSec)}`);
    }
    if (myJungleCsAt5Min !== null) {
      lines.push(`・5分時点のジャングルCS: ${myJungleCsAt5Min} CS (初動ファーム指標)`);
    }

    timingComparison = {
      champion: me.championName,
      actualFirstCoreSec: actual1stSec,
      actualFirstCoreName: actual1st?.itemName || null,
      dictAvgFirstCoreSec: dict1stSec,
      firstCoreDiffSec: firstDiff,
      actualSecondCoreSec: actual2ndSec,
      actualSecondCoreName: actual2nd?.itemName || null,
      dictAvgSecondCoreSec: dict2ndSec,
      secondCoreDiffSec: secondDiff,
      dictFastestClearSec: dictClearSec,
      earlyJungleCsAt5Min: myJungleCsAt5Min,
      summary: lines.join('\n'),
    };
  } catch (e) {
    console.warn('[coachPostGame] timing comparison calculation failed:', e);
  }

  const knowledgeCtx = await searchKnowledge([
    me.championName,
    ...(enemyLaner ? [enemyLaner.championName] : []),
    ...weaknesses.slice(0, 2).map((w) => w.split(' ')[0]),
  ]);
  const matchupCtx = await searchMatchupSentinel(me.championName, enemyLaner?.championName).catch(() => '');

  const [mySpikePost, enemySpikePost, pastAnalysesRes, nextRuleRes] = await Promise.all([
    fetchPowerSpikeContext(me.championName).catch(() => ''),
    enemyLaner ? fetchPowerSpikeContext(enemyLaner.championName).catch(() => '') : Promise.resolve(''),
    // SPEC 65: 再発弱点の参照は今回と同じキューグループ（ソロQ／フレックス／ノーマル）だけに絞り、
    // ノーマルの弱点をランクの振り返りに混ぜない（逆も同様）。多めに取ってから絞る。
    supabase
      .from('coach_analyses')
      .select('win, weaknesses, champion, death_timeline, queue_id')
      .eq('puuid', puuid)
      .neq('match_id', targetMatchId)
      .order('created_at', { ascending: false })
      .limit(30),
    opts.focus
      ? Promise.resolve({ data: null })
      : supabase.from('ktm_settings').select('value').eq('key', 'pilot_next_match_rule').maybeSingle(),
  ]);
  const spikeBlockPost = [mySpikePost, enemySpikePost].filter(Boolean).join('\n\n');
  const currentQueueGroup = coachQueueGroupOf(typeof match.queueId === 'number' ? match.queueId : null);
  const sameGroupPastAnalyses = (((pastAnalysesRes as any)?.data || []) as any[])
    .filter((r) => coachQueueGroupOf(typeof r.queue_id === 'number' ? r.queue_id : null) === currentQueueGroup)
    .slice(0, 10);
  const recurringHabits = summarizeRecurringHabits(sameGroupPastAnalyses);
  const rawRuleValue = (nextRuleRes as any)?.data?.value;
  const savedRuleText = rawRuleValue?.actionRule
    ? String(rawRuleValue.actionRule).trim()
    : rawRuleValue?.rule
      ? String(rawRuleValue.rule).trim()
      : '';

  const focus = opts.focus || savedRuleText || undefined;
  const isJungle = lane === 'JUNGLE';

  // ★ 2026-10-08: チーム状況のブロック。数値はすべて試合データ（match / timeline）から
  const allies = match.participants.filter((mp: any) => mp.teamId === me.teamId);
  const enemies = match.participants.filter((mp: any) => mp.teamId !== me.teamId);
  const sum = (arr: any[], k: string) => arr.reduce((t, x) => t + (Number(x[k]) || 0), 0);
  const myTeamObj = match.teams?.find((t: any) => t.teamId === me.teamId)?.objectives || {};
  const enemyTeamObj = match.teams?.find((t: any) => t.teamId !== me.teamId)?.objectives || {};
  const objLine = (key: string, label: string) =>
    `${label} ${myTeamObj?.[key]?.kills ?? 0}-${enemyTeamObj?.[key]?.kills ?? 0}`;
  const teamBlock = [
    `・チームのキル/デス: 味方 ${sum(allies, 'kills')}キル・${sum(allies, 'deaths')}デス / 敵 ${sum(enemies, 'kills')}キル・${sum(enemies, 'deaths')}デス`,
    `・オブジェクト（味方-敵）: ${[objLine('dragon', 'ドラゴン'), objLine('horde', 'グラブ'), objLine('riftHerald', 'ヘラルド'), objLine('baron', 'バロン'), objLine('tower', 'タワー')].join(' / ')}`,
    laneGoldAt15.length
      ? `・${laneGoldMinute}分時点の各レーンの対面とのゴールド差: ` +
        laneGoldAt15.map((l) => `${l.role} ${l.ally}${l.isMe ? '(自分)' : ''} vs ${l.enemy} ${l.diff >= 0 ? '+' : ''}${l.diff}G`).join(' / ')
      : '',
    `・味方の成績: ` + allies.map((a: any) => `${a.championName}${a.puuid === me.puuid ? '(自分)' : ''} ${a.kills}/${a.deaths}/${a.assists}`).join(' / '),
  ].filter(Boolean).join('\n');

  const matchClassification = classifyMatchFromMatchData({
    match,
    timeline: fetchedTimeline,
    myPuuid: puuid,
    earlyLaneDeaths15m,
  });

  // DBスキーマを変更せずに後段の弱点集計・履歴表示へ確定分類を引き継ぐ
  for (const ev of deathEvents) {
    ev.matchClassification = matchClassification.category;
  }

  const classificationGuidance = getClassificationReviewGuidance(matchClassification);

  const visionBlock = buildVisionComparisonBlock(me, enemyLaner, gameMins, isJungle);
  const groundingBlock = buildGroundingPromptSection({
    earlyLaneDeaths15m: earlyLaneDeaths15m ?? {
      total: 0,
      byLane: { TOP: 0, JG: 0, MID: 0, ADC: 0, SUP: 0 },
      summaryLine: '15分までの味方デス数: データなし',
    },
    objectiveContests,
    deathGroundings,
    deathQualitySummary,
  });
  const buildAuditBlock = buildBuildAuditBlock({
    me,
    enemyLaner,
    enemies,
    myItemPurchases,
    itemNames: resolvedItemNames,
  });

  const prompt = `あなたはLoLプロフェッショナルコーチです。特にジャングル（JG）の戦術理論、最序盤のルート選択、パワースパイク、オブジェクト判断、および連敗防止メンタルに精通しています。
以下の客観データを元に、抽象論を排して具体的に振り返り・添削を行ってください。
${POST_GAME_GROUNDING_RULES}

【プレイヤー情報】
・ロール: ${lane} ${isJungle ? '（※JGメインプレイヤー）' : '（※JGメインのプレイヤーが、対面の理解のためにこのレーンを練習中。このレーンの基本（ウェーブ管理・トレード・リコールのタイミング等）を優先して教えること）'}
・使用チャンピオン: ${me.championName} vs ${isJungle ? '敵JG' : '対面'}: ${enemyLaner ? enemyLaner.championName : '特定不可'}
・勝敗: ${me.win ? '✅ 勝利' : '❌ 敗北'}
・KDA: ${me.kills}/${me.deaths}/${me.assists} (比率: ${kda}) | ダメージ: ${me.damageDealtToChampions.toLocaleString()}
・CS/min: ${csPerMin} (JG基準: 5.5〜6.5/min。実績が基準上限以上の場合、CS/分を基準値へ引き上げる目標は出さないこと。実績を下回る数値目標は禁止) | Vision/min: ${visionPerMin} (JG目標: 0.8以上)

${String((me as any).riotIdGameName || gameName || '').toLowerCase() === 'kazurin' ? getPlayerStylePromptContext() : ''}

【チーム状況（試合データの実測）】
${teamBlock}

【試合分類（数値根拠による決定的判定）】
・${matchClassification.summaryLine}
${matchClassification.evidenceBadges.length > 0 ? `・根拠数値: ${matchClassification.evidenceBadges.join(' / ')}` : ''}
・自分の関与: KP（キル関与率）${matchClassification.evidence.selfKillParticipationPct != null ? `${matchClassification.evidence.selfKillParticipationPct}%` : 'データなし'} / 与ダメ割合 ${matchClassification.evidence.selfDamageSharePct != null ? `${matchClassification.evidence.selfDamageSharePct}%` : 'データなし'}
・振り返り指針: ${classificationGuidance}

${groundingBlock}

【視界データ（試合データの実測）】
${visionBlock}

【ビルド選択と相手装備（試合データの実測）】
${buildAuditBlock}

【弱点・課題特定】
${weaknesses.length > 0 ? weaknesses.map((w) => `・${w}`).join('\n') : '・特になし'}

${timingComparison?.summary ? `=== チャンピオン辞典の基準値 vs 今回の実績比較 ===\n${timingComparison.summary}\n` : ''}

【最序盤(Lv1〜8分)の重要イベント】
${earlyRouteSummary ? `・JG初動ルート実測: ${earlyRouteSummary.summaryLine}\n` : ''}${earlyLv1to6Events.length > 0 ? earlyLv1to6Events.map((e) => `・${e}`).join('\n') : '・目立った早期イベントなし'}

${objectivePrepEvents.length > 0 ? `【重要オブジェクト60秒前準備の実測】\n${objectivePrepEvents.map((o) => `・${o.min}分 ${o.objectiveName}(${o.killerTeam}獲得): ${o.prepMin}分時点 所持金${o.unspentGoldAtPrep ?? '?'}G / HP${o.hpPctAtPrep ?? '?'}%${o.warning ? ` ⚠️ ${o.warning}` : ''}`).join('\n')}\n` : ''}
${recurringHabits ? `【直近試合の反復悪癖メモリ（継続課題）】\n・${recurringHabits.summaryText}\n（※今回も同じ課題が再発していれば明確に指摘し、改善できていれば褒めること）\n` : ''}

【試合が壊れたターニングポイント】
${turningPoints.length > 0 ? turningPoints.map((tp) => `・${tp.summary}`).join('\n') : '・急激なゴールド差変動なし'}

【デス発生タイムライン】
${deathTimeline.length > 0 ? deathTimeline.map((d) => `・${d}`).join('\n') : '・デスなし'}

${spikeBlockPost ? `=== 時間帯別の強さ（パワースパイク）===\n${spikeBlockPost}\n` : ''}
${matchupCtx ? `=== ${me.championName} vs ${enemyLaner?.championName} 対面ナレッジ ===\n${matchupCtx}\n` : ''}
${knowledgeCtx ? `参考ナレッジ:\n${knowledgeCtx}\n` : ''}
${focus ? `\n=== この試合で意識すると宣言した「今日の焦点」===\n${focus}\n` : ''}

【コーチング指示】
以下の構成で日本語750字程度でアドバイスし、最後に必ずJSONブロックを出力してください:
0. ${me.win ? 'この試合は【勝利】です。「崩れた」「敗北した」とは書かず、勝因と「もっと楽に・早く勝てた点」を述べること。' : 'この試合は【敗北】です。'}【試合分類（数値根拠による決定的判定）】（${matchClassification.label}）と【チーム状況】を踏まえ、結果が自分の動きによるものか、他レーンの有利不利・事故によるものかを明確に分けて評価すること（${classificationGuidance}）。その際、【チーム状況】のレーン別ゴールド差を使い、どのレーンが勝っていた／負けていたかをレーン名と数値で具体的に述べること（集計値だけで済ませないこと。内訳が示されていない場合は推測せず「データなし」と書くこと）。
1. ${me.win ? '勝因' : '負けた根本要因'}と序盤〜中盤の数値分析: ${isJungle ? 'JG視点での最序盤(Lv1〜6)のルート・スカトル争奪・ガンク成否、および【チャンピオン辞典の基準タイム（フルクリアや1コア完成時間）との実測時間差】を数値で比較して評価すること' : '序盤のレーン主導権（CS・ゴールド差）とターニングポイント、アイテム完成時間の実測と基準比較'}。
2. ${isJungle ? '対面JGとのパワースパイク比較＆デス判断の検証: 自分と相手のどちらがどの時間帯に強かったか。デス発生時の直前HP％や相手当時の耐久装備を踏まえ、「仕掛け/バーストを狙ってよかった場面」と「ギブすべきだった場面」を具体的に切り分けること。なお、デス総数だけで弱点と断定することは禁止し、必ず【デスの質サマリー】の数値（孤立デス数・150秒以内連続デス回数・直後90秒以内オブジェクト喪失・ソロキル回数・交戦圏内デス数）を根拠に述べ、孤立デスおよび直後オブジェクト喪失の該当場面（時刻と最寄り味方距離・喪失オブジェクト）を本文中に一覧で明記すること。' : '対面とのレーン戦＆デス判断の検証: Lv2・Lv3・Lv6や最初のコア完成など、どちらがどの時間帯に強かったか。デス発生時の直前HP％や相手当時の耐久装備を踏まえ、仕掛けるべきだったか引くべきだったかを具体的に述べること。なお、デス総数だけで弱点と断定することは禁止し、必ず【デスの質サマリー】の数値を根拠に述べ、孤立デスおよび直後オブジェクト喪失の該当場面（時刻と最寄り味方距離・喪失オブジェクト）を本文中に一覧で明記すること。'}
3. ビルド選択の振り返り: 【ビルド選択と相手装備】の実測購入順・時刻と敵の耐久装備（MR靴・シールドボウ・デスダンス・ゾーニャ等の個数と所持者）を実数値で比較し、2nd/3rdコアの順序や代替アイテム案（バースト vs 貫通・継続火力・防御）の妥当性を根拠数値付きで検証すること（数値根拠なしに「最適」と断定しないこと）。
4. 次戦の修正アクション（1〜2点）: 次の試合ですぐ実践できる具体的な行動（※入力データに存在する根拠のみから選び、ワード設置場所・ディープワード等データ不在のテーマは採用しないこと）。KPが40%以下で関与が低い場合は、【チーム状況】のレーン別ゴールド差でリードしていたレーン側への合流など、内訳に基づく具体的な行動を根拠数値（KP・そのレーンのゴールド差）付きで含めること。
${focus ? `5. 今日の焦点の達成度: 「${focus}」を【達成】または【未達成】と明記した上で根拠を述べる。` : ''}

必ず末尾に以下のJSONを出力してください:
\`\`\`json
{
  "rootCauses": ["根本原因タグ1", "根本原因タグ2"],
  "actionItems": [
    { "action": "次戦で必ずやる具体的行動(30字以内)", "why": "その理由(40字以内)" }
  ]
}
\`\`\``;

  const parseReviewResponse = (rawText: string) => {
    let parsedAdvice = rawText;
    let parsedRootCauses: string[] = [];
    let parsedActionItems: { action: string; why: string }[] = [];
    try {
      const jsonMatch = rawText.match(/```json\s*([\s\S]*?)\s*```/) || rawText.match(/\{[\s\S]*"actionItems"[\s\S]*\}/);
      if (jsonMatch) {
        const parsed = JSON.parse(jsonMatch[1] || jsonMatch[0]);
        if (Array.isArray(parsed.rootCauses)) parsedRootCauses = parsed.rootCauses;
        if (Array.isArray(parsed.actionItems)) parsedActionItems = parsed.actionItems;
        parsedAdvice = rawText.replace(/```json[\s\S]*```/, '').trim();
      }
    } catch (e) {
      console.warn('[coachPostGame] JSON parsing fallback:', e);
    }
    return { advice: parsedAdvice, rootCauses: parsedRootCauses, actionItems: parsedActionItems };
  };

  const rawAdvice = await callGemini(prompt);
  let { advice, rootCauses, actionItems } = parseReviewResponse(rawAdvice);

  // SPEC 57: 生成後バリデーション（矛盾表現があれば1回だけ修正指示付きで再生成し、残存違反は決定的に除去）
  let validation = validateAndCleanPostGameReview({
    advice,
    rootCauses,
    actionItems,
    weaknesses,
    objectiveContests,
    deathGroundings,
  });
  const initialViolations = [...validation.violations];
  let retried = false;

  if (!validation.isValid && validation.violations.length > 0) {
    retried = true;
    const violationNotes = validation.violations.map((v) => `・${v.message}（該当: ${v.snippet}）`).join('\n');
    const retryPrompt = `${prompt}\n\n【重要: 前回出力の事実矛盾修正指示】\n前回の出力に以下の事実矛盾がありました。これらを完全に解消し、実数値根拠のみに基づいて書き直してください:\n${violationNotes}`;
    try {
      const retryRaw = await callGemini(retryPrompt);
      const retried = parseReviewResponse(retryRaw);
      const revalidated = validateAndCleanPostGameReview({
        advice: retried.advice,
        rootCauses: retried.rootCauses,
        actionItems: retried.actionItems,
        weaknesses,
        objectiveContests,
        deathGroundings,
      });
      advice = revalidated.cleanedAdvice;
      rootCauses = revalidated.cleanedRootCauses;
      actionItems = revalidated.cleanedActionItems;
      weaknesses = revalidated.cleanedWeaknesses;
      validation = revalidated;
    } catch (e) {
      console.warn('[coachPostGame] 再生成に失敗したため初回出力のクレンジング結果を採用:', e);
      advice = validation.cleanedAdvice;
      rootCauses = validation.cleanedRootCauses;
      actionItems = validation.cleanedActionItems;
      weaknesses = validation.cleanedWeaknesses;
    }
  } else {
    advice = validation.cleanedAdvice;
    rootCauses = validation.cleanedRootCauses;
    actionItems = validation.cleanedActionItems;
    weaknesses = validation.cleanedWeaknesses;
  }

  // SPEC 75: 関与が低い試合（KP40%以下）では、15分時点で最もリードしていたレーン側への
  // 合流を決定的に次戦アクションへ追加する（AI生成分に同じ趣旨があれば重複させない）。
  const lowInvolvementAction = deriveLowInvolvementAction({
    laneGold: laneGoldAt15,
    minute: laneGoldMinute,
    killParticipationPct: matchClassification.evidence.selfKillParticipationPct,
  });
  if (
    lowInvolvementAction &&
    !actionItems.some((a) => a?.action && String(a.action).includes('合流')) &&
    !advice.includes(lowInvolvementAction.action.slice(0, 12))
  ) {
    actionItems = [...actionItems, lowInvolvementAction];
  }

  // 次戦のアクションは JSON の中にしか無いことがある（本文が「以下の2点を徹底してください。」で終わる）。
  // JSON は保存も表示もしていなかったため、本文に無いアクションを末尾に書き足す（2026-10-20）
  const missingActions = actionItems.filter((a) => a?.action && !advice.includes(String(a.action).slice(0, 12)));
  if (missingActions.length > 0) {
    advice += `\n\n**次戦のアクション**\n${missingActions.map((a, i) => `${i + 1}. ${a.action}${a.why ? `（${a.why}）` : ''}`).join('\n')}`;
  }

  // SPEC 75: レーン別ゴールド差の内訳はAIが省略しても本文に残るよう決定的に追記する。
  // 取れない場合は「データなし」を明記し、どのレーンが勝っていたかを断定しない。
  advice += `\n\n${buildLaneGoldBreakdownBlock(laneGoldAt15, laneGoldMinute)}`;

  let focusAchieved: boolean | null = null;
  if (focus) {
    if (advice.includes('【達成】')) focusAchieved = true;
    else if (advice.includes('【未達成】')) focusAchieved = false;
  }

  const resolvedQueueId = typeof match.queueId === 'number' ? match.queueId : 420;

  try {
    const { error: upsertErr } = await supabase
      .from('coach_analyses')
      .upsert({
        puuid,
        match_id: targetMatchId,
        queue_id: resolvedQueueId,
        champion: me.championName,
        role: lane,
        enemy_champion: enemyLaner ? enemyLaner.championName : null,
        win: me.win,
        kills: me.kills,
        deaths: me.deaths,
        assists: me.assists,
        kda_ratio: kda === 'Perfect' ? null : parseFloat(kda),
        cs_per_min: parseFloat(csPerMin),
        vision_per_min: parseFloat(visionPerMin),
        death_timeline: deathEvents,
        weaknesses,
        focus: focus || null,
        focus_achieved: focusAchieved,
        advice,
        created_at: new Date().toISOString(),
      }, { onConflict: 'puuid,match_id' });
    if (upsertErr) {
      console.warn('[coachPostGame] coach_analysesへの構造化保存エラー（続行）:', upsertErr);
    }
  } catch (e) {
    console.warn('[coachPostGame] coach_analysesへの構造化保存に失敗（続行）:', e);
  }

  return {
    result: {
      win: me.win,
      champion: me.championName,
      enemyChampion: enemyLaner ? enemyLaner.championName : null,
      role: lane,
      queueId: resolvedQueueId,
      kda: `${me.kills}/${me.deaths}/${me.assists}`,
      kdaRatio: kda,
      csPerMin,
      visionPerMin,
      damage: me.damageDealtToChampions,
      gameDuration: Math.floor(gameMins) + '分',
    },
    weaknesses,
    deathTimeline,
    advice,
    focus: focus || null,
    focusAchieved,
    matchId: targetMatchId,
    champion: me.championName,
    turningPoints: turningPoints.map(t => t.summary),
    rootCauses,
    actionItems,
    mapEvents,
    timingComparison,
    worstDeath,
    recallEfficiency,
    objectiveContests,
    earlyLaneDeaths15m,
    deathGroundings,
    matchClassification,
    laneGoldAt15,
    laneGoldMinute,
    validationSummary: {
      initialViolations,
      retried,
      finalViolations: validation.violations,
    },
  };
}

