import championGankDict from '@/data/champion_gank_dict.json';
import { JG_MATCHUP_PROFILES } from '@/data/jg_matchups';
import { detectChampionArchetype, getPresetBuildDetails } from '@/lib/archetype';
import { translateItem } from '@/lib/itemTranslator';
import { localizeCoachText } from '@/lib/localizeCoachText';
import { getChampionJaName as getSummaryJaName } from '@/app/_champions/champDisplayHelper';
import type { LiveRosterEntry } from '@/app/coach/ScoutTab';
import type { ChampionDetail } from '@/app/_champions/types';

import { normalizeRiotIdString } from '@/lib/pilotProfile';

export const PREGAME_POLL_INTERVAL_MS = 30_000;

/**
 * メイン Riot ID とサブ Riot ID 一覧から、重複を除いた有効なスキャン対象IDリストを返す。
 */
export function buildScanRiotIds(
  primaryRiotId: string | null | undefined,
  subRiotIds?: readonly string[] | null
): string[] {
  const result: string[] = [];
  const seen = new Set<string>();
  const pushIfValid = (raw: unknown) => {
    const norm = normalizeRiotIdString(raw);
    if (!norm) return;
    const key = norm.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    result.push(norm);
  };
  pushIfValid(primaryRiotId);
  if (Array.isArray(subRiotIds)) {
    for (const sub of subRiotIds) {
      pushIfValid(sub);
    }
  }
  return result;
}

/**
 * Pilot 指示文35: /pregame の自動検出ポーリングを稼働させるべきか判定する純粋関数。
 * - Riot ID 読み込み済み かつ 有効な「名前#タグ」が1件以上登録済み（メインまたはサブ）
 * - まだライブ試合が未検出（検出成功で自動停止）
 * - ユーザーが自動検出を有効にしている
 * - ブラウザタブが表示中（非表示時は停止し、復帰時に再開）
 */
export function shouldRunPregamePolling(params: {
  riotIdLoaded: boolean;
  riotId: string;
  subRiotIds?: readonly string[];
  isLiveActive: boolean;
  pollingEnabled: boolean;
  isTabHidden: boolean;
}): boolean {
  const targets = buildScanRiotIds(params.riotId, params.subRiotIds);
  if (!params.riotIdLoaded || targets.length === 0) return false;
  if (params.isLiveActive) return false;
  if (!params.pollingEnabled) return false;
  if (params.isTabHidden) return false;
  return true;
}

export interface ChampionGankProfile {
  hasHardCC: boolean;
  hasSoftCC: boolean;
  hasMobility: boolean;
  hardCC: string[];
  softCC: string[];
  mobility: string[];
}

export interface GankLaneReport {
  lane: 'TOP' | 'MID' | 'BOT';
  laneLabel: string;
  allyChamp: string;
  enemyChamp: string;
  allyChamps: string[];
  enemyChamps: string[];
  status: '狙い目' | '普通' | '危険' | 'データ不足（未判定）';
  statusColor: 'green' | 'yellow' | 'red' | 'gray';
  reason: string;
  missingDataNotes: string[];
}

export type RelatedIntelStage = 'pair' | 'enemy' | 'self';

export interface RelatedIntelItem {
  id: string | number;
  title: string;
  type: 'article' | 'video';
  url?: string;
  matchStage: RelatedIntelStage;
  stageLabel: '対面特化' | '敵JG関連' | '自チャンプ関連';
}

export interface PregameBriefData {
  myChamp: string;
  enemyChamp: string;
  isLiveDetected: boolean;
  riotIdUsed: string;
  // 1. ヘッダー情報
  header: {
    myChampJa: string;
    enemyChampJa: string;
  };
  // 2. 対面の要点（最重要3点）
  matchupPoints: string[];
  // 3. 序盤プラン
  earlyPlan: {
    planType: string;
    badge: string;
    summary: string;
    steps: string[];
    // SPEC 67 #69: 何をもとにした判断かを1行で示す（根拠が無い場合は一般的な目安と明示）
    basis: string;
  };
  // 4. ガンク判断パネル（3レーン）
  gankLanes: GankLaneReport[];
  // 5. 敵JGの警戒タイミング
  enemyAlert: {
    spikes: string[];
    invadeRisk: string;
    keySkills: string[];
  };
  // 6. 自分のビルド・ルーン要点
  myBuild: {
    firstCore: string;
    coreItems: string[];
    runes: string;
    skillOrder: string;
  };
  // 7. 関連資料
  relatedIntel: RelatedIntelItem[];
}

// 49.88MB の JSON をクライアントに静的バンドルしないため、API 取得済みの1体分だけをキャッシュする
const championDetailCache = new Map<string, ChampionDetail>();
const gankChampionsMap = (championGankDict as unknown as {
  champions: Record<string, ChampionGankProfile>;
}).champions;

export function registerChampionDetails(details: Record<string, ChampionDetail>): void {
  for (const [k, v] of Object.entries(details)) {
    if (v) {
      championDetailCache.set(k, v);
      championDetailCache.set(k.toLowerCase(), v);
    }
  }
}

export function hasChampionDetailCached(champId: string): boolean {
  if (!champId) return false;
  const trimmed = champId.trim();
  return championDetailCache.has(trimmed) || championDetailCache.has(trimmed.toLowerCase());
}

export function getChampionGankProfile(champId: string): ChampionGankProfile | null {
  if (!champId) return null;
  const trimmed = champId.trim();
  if (!trimmed) return null;
  if (gankChampionsMap[trimmed]) return gankChampionsMap[trimmed];
  const lower = trimmed.toLowerCase();
  const foundKey = Object.keys(gankChampionsMap).find((k) => k.toLowerCase() === lower);
  return foundKey ? gankChampionsMap[foundKey] : null;
}

export function resolveChampionDetail(champId: string): ChampionDetail | null {
  if (!champId) return null;
  const trimmed = champId.trim();
  return championDetailCache.get(trimmed) || championDetailCache.get(trimmed.toLowerCase()) || null;
}

export function getChampionJaName(champId: string): string {
  const d = resolveChampionDetail(champId);
  if (d?.jpName) return d.jpName;
  return getSummaryJaName(champId) || champId;
}

export interface PersonalMatchupMemo {
  date: string;
  text: string;
}

const PERSONAL_MEMO_HEADER_RE = /^【本人のメモ\s*\(([^)]+)\)】\s*$/;
const OTHER_SECTION_HEADER_RE = /^(?:【[^】]+】|##\s*【記事】|---+\s*$)/;

// Pilot 指示文33: matchup_sentinel に混入した過去の分析エラー文言を表示側で弾くためのパターン
const MATCHUP_ERROR_LINE_PATTERNS: RegExp[] = [
  /分析中に一時的なエラーが発生した/,
  /次はもっとうまくやってみせるよ/,
  /^(?:❌\s*)?エラーが発生しました/,
  /^情報不足のため判断できません[。.]?$/,
];

/**
 * matchup_sentinel.strategy 内の1行が、過去の分析失敗時に混入したエラー文言かどうかを判定する。
 * 正常な戦術要点には一致させず、表示側ガード専用として /mypool と /pregame で共有する（SPEC 33）。
 */
export function isMatchupErrorLine(line: string | null | undefined): boolean {
  const s = String(line || '').trim();
  if (!s) return false;
  return MATCHUP_ERROR_LINE_PATTERNS.some((re) => re.test(s));
}

/**
 * matchup_sentinel.strategy から「【本人のメモ (日付)】」ブロックだけを抽出し、
 * 新しい順（末尾が最新）で最大 maxCount 件返す。
 * 汎用の対面要点とは混ぜずに「あなたのメモ」として区別表示するために使う（SPEC 27）。
 */
export function extractPersonalMatchupMemos(
  sentinelStrategy?: string | null,
  maxCount = 2
): PersonalMatchupMemo[] {
  if (!sentinelStrategy || !sentinelStrategy.trim() || maxCount <= 0) return [];

  const lines = sentinelStrategy.replace(/\r\n/g, '\n').split('\n');
  const found: PersonalMatchupMemo[] = [];
  let currentDate: string | null = null;
  let buffer: string[] = [];

  const flush = () => {
    if (currentDate !== null) {
      const body = buffer.join('\n').trim();
      if (body) found.push({ date: currentDate, text: body });
      currentDate = null;
      buffer = [];
    }
  };

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    const personalMatch = trimmed.match(PERSONAL_MEMO_HEADER_RE);
    if (personalMatch) {
      flush();
      currentDate = personalMatch[1].trim();
      continue;
    }
    if (currentDate !== null) {
      if (OTHER_SECTION_HEADER_RE.test(trimmed)) {
        flush();
      } else {
        buffer.push(rawLine);
      }
    }
  }
  flush();

  // 追記順（古い→新しい）なので末尾が最新。新しい順に maxCount 件を返す
  return found.reverse().slice(0, maxCount);
}

/**
 * matchup_sentinel.strategy から「【本人のメモ (...)】」ブロックを除去したテキストを返す。
 * 汎用の「対面の要点3点」に本人のメモが混入しないようにする（SPEC 27）。
 */
export function stripPersonalMatchupMemos(sentinelStrategy?: string | null): string {
  if (!sentinelStrategy || !sentinelStrategy.trim()) return '';

  const lines = sentinelStrategy.replace(/\r\n/g, '\n').split('\n');
  const kept: string[] = [];
  let skipping = false;

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (PERSONAL_MEMO_HEADER_RE.test(trimmed)) {
      skipping = true;
      continue;
    }
    if (skipping) {
      if (OTHER_SECTION_HEADER_RE.test(trimmed)) {
        skipping = false;
        kept.push(rawLine);
      }
      continue;
    }
    kept.push(rawLine);
  }

  return kept.join('\n').trim();
}

/**
 * 2. 対面の要点：敵JGとのマッチアップ知識から最重要3点
 */
export function extractKeyMatchupPoints(
  myChampId: string,
  enemyChampId: string,
  sentinelStrategy?: string | null
): string[] {
  const points: string[] = [];

  const cleanPointText = (raw: string): string => {
    let s = String(raw || '').trim();
    // 先頭の箇条書き記号・番号・接続詞始まりを除去
    s = s.replace(
      /^(?:[・\-\*•\d]+[\.\)）]?\s*|また[、,\s]|さらに[、,\s]|そして[、,\s]|なお[、,\s]|ただし[、,\s]|しかし[、,\s]|一方で[、,\s]|そのため[、,\s]|加えて[、,\s])+/g,
      ''
    ).trim();
    const firstPeriod = s.indexOf('。');
    if (firstPeriod > 0 && firstPeriod <= 140) {
      s = s.slice(0, firstPeriod + 1);
    }
    return localizeCoachText(s).trim();
  };

  const isCompleteSentence = (s: string, minLen = 6): boolean => {
    if (!s || s.length < minLen) return false;
    // 読点や接続助詞で途切れた断片を除外
    if (/[、,]$/.test(s)) return false;
    if (/(?:また|さらに|そして|しかし|ただし|なお)$/.test(s)) return false;
    return true;
  };

  // ① matchup_sentinel の直接メモがあれば最優先（ただし「本人のメモ」と分析エラー文言は除外）
  const genericStrategy = stripPersonalMatchupMemos(sentinelStrategy);
  if (genericStrategy) {
    const lines = genericStrategy
      .split(/\n+/)
      .map((l) => l.trim())
      .filter((l) => l && !OTHER_SECTION_HEADER_RE.test(l) && !isMatchupErrorLine(l))
      .map((l) => cleanPointText(l))
      .filter((l) => isCompleteSentence(l));
    for (const l of lines) {
      if (points.length < 3) points.push(l);
    }
  }

  // ② 敵JGのプロファイル（JG_MATCHUP_PROFILES）
  const enemyProf = JG_MATCHUP_PROFILES[enemyChampId];
  if (enemyProf) {
    const specificAdvice = enemyProf.adviceList?.find(
      (a) => a.myChampId.toLowerCase() === myChampId.toLowerCase()
    );
    if (specificAdvice && points.length < 3) {
      points.push(localizeCoachText(`【対面法則】${specificAdvice.headline}（${specificAdvice.keyRule}）`));
    }
    if (enemyProf.coreWeakness && points.length < 3) {
      points.push(localizeCoachText(`【敵JGの急所】${enemyProf.coreWeakness}`));
    }
  }

// SPEC 56: 対面と無関係な他チャンピオン（Jinx/Zeri等）の言及や途中切れ断片を除外して安全な1文を選ぶ
const UNRELATED_SAMPLE_CHAMPS_RE = /\b(Jinx|Zeri|Vayne|Kaisa|Kai'Sa|Ezreal|Caitlyn|Lucian|Smolder)\b|ジンクス|ゼリ|ヴェイン/i;

function pickCleanFactLine(lines: string[], myId: string, enemyId: string): string | null {
  const allowSet = new Set([myId.toLowerCase(), enemyId.toLowerCase()]);
  for (const raw of lines) {
    const cleaned = cleanPointText(raw).replace(/^【[^】]+】\s*/, '').trim();
    if (!isCompleteSentence(cleaned, 10)) continue;
    // 途中切れ（句点・括弧閉じで終わらず不自然に短い断片）や無関係チャンプ言及を回避
    const m = cleaned.match(UNRELATED_SAMPLE_CHAMPS_RE);
    if (m && !allowSet.has(m[0].toLowerCase())) continue;
    return cleaned;
  }
  return null;
}

  // ③ 自分の詳細 facts
  const myDetail = resolveChampionDetail(myChampId);
  if (myDetail?.facts?.weaknesses && myDetail.facts.weaknesses.length > 0 && points.length < 3) {
    const w = pickCleanFactLine(myDetail.facts.weaknesses, myChampId, enemyChampId);
    if (w) points.push(`【自陣の隙】${w}`);
  }

  // ④ 敵の詳細 facts
  const enemyDetail = resolveChampionDetail(enemyChampId);
  if (enemyDetail?.facts?.strengths && enemyDetail.facts.strengths.length > 0 && points.length < 3) {
    const s = pickCleanFactLine(enemyDetail.facts.strengths, myChampId, enemyChampId);
    if (s) points.push(`【敵の強み】${s}`);
  }

  // 不足時のフォールバック
  if (points.length === 0) {
    points.push('対面固有の登録メモはありません。敵主要スキルのCDとLv3/Lv6スパイクを意識して立ち回りましょう。');
  }

  return points.slice(0, 3);
}

/**
 * 3. 序盤プラン：EarlyJunglePathingCardのロジック再利用
 */
export function getEarlyJunglePlan(
  myChampId: string,
  enemyChampId: string,
  myClearSec?: number | null,
  enemyClearSec?: number | null
): PregameBriefData['earlyPlan'] {
  const myDetail = resolveChampionDetail(myChampId);
  const enemyDetail = resolveChampionDetail(enemyChampId);

  const myArchetype = detectChampionArchetype(myChampId, myDetail?.tags || [], myDetail?.info, '', 'JG');
  const enemyArchetype = detectChampionArchetype(enemyChampId, enemyDetail?.tags || [], enemyDetail?.info, '', 'JG');

  const mySpikeEarly = myArchetype === 'ad_assassin' || myArchetype === 'ad_fighter' ? 4 : 3;
  const enemySpikeEarly = enemyArchetype === 'ad_assassin' || enemyArchetype === 'ad_fighter' ? 4 : 3;

  const isEarlyStronger = mySpikeEarly > enemySpikeEarly;
  const isEarlyWeaker = mySpikeEarly < enemySpikeEarly;
  const hasBothClearTimes = myClearSec != null && enemyClearSec != null;
  const isFasterClear = hasBothClearTimes ? (myClearSec! < enemyClearSec!) : false;

  let planType = '2:55 スカトル勝負型';
  let badge = '⚔️ スカトル勝負';
  let summary = '';
  const steps: string[] = [];
  // SPEC 67 #69: 判断の根拠を分岐ごとに正直に書く。
  // 強弱判定はタイプ分類（アサシン／ファイター系かどうか）だけの粗い比較で、
  // 対面の実測データではない。クリア時間は実測（champion_jungle_timing_agg 由来）が
  // 取れた場合のみ根拠として使える。
  let basis =
    '根拠：両者のタイプ分類（アサシン／ファイター系かどうか）だけで序盤の強さを比べた一般的な目安です。対面の実測データに基づく判断ではありません。';

  if (isEarlyStronger) {
    planType = '2:55 スカトル勝負型';
    badge = '⚔️ スカトル勝負';
    summary = `Lv3タイマン有利。同サイドの2:55スカトルで交戦狙い。`;
    steps.push('敵JGと同サイド終わりの周回（敵赤予想ならボット側スタート）。');
    steps.push('2:55スカトル遭遇時はレーン主導権を見て強気に交戦。');
    steps.push('確保後は隣接レーンへLv4ガンクか敵陣侵入。');
  } else if (isEarlyWeaker) {
    planType = '逆サイド回避・ファーム型';
    badge = '🛡️ 逆サイド回避';
    summary = `序盤タイマン不利。逆サイドスカトルを安全確保しLv6先行。`;
    steps.push('敵JGと逆サイド終わりの周回で序盤衝突を回避。');
    steps.push('2:55スカトルは逆側を安全確保し、無理な交戦を回避。');
    steps.push('フルクリア後は即リコール（靴＋素材購入）でテンポ維持。');
  } else {
    planType = isFasterClear ? '2:55 スカトル先着型' : 'レーン主導権連動型';
    badge = isFasterClear ? '⚡ スカトル先着有利' : '⚖️ 状況対応';
    summary = isFasterClear
      ? `クリア速度で先行。2:55スカトルに先着して視界・有利トレード確保。`
      : `味方レーンの押し込み状況に合わせてスカトル争奪を判断。`;
    basis = hasBothClearTimes
      ? `根拠：タイプ分類では互角のため、実測の最速フルクリア時間（自分 約${Math.round(myClearSec!)}秒／敵 約${Math.round(enemyClearSec!)}秒）の比較をもとにした目安です。`
      : '根拠：タイプ分類では互角で、クリア時間の実測データも取得できていないため、一般的な目安です。';
    steps.push('最速フルクリアで2:55前の河合流を目指す。');
    steps.push('2:50時点で隣接レーンの寄りを確認し、不利なら逆スカトルへ反転。');
    steps.push('スカトル確保後、HP8割以上ならガンク・削れていれば即リコール。');
  }

  return { planType, badge, summary, steps, basis };
}

/**
 * 4. ガンク判断パネル：TOP/MID/BOT
 * SPEC 26: DataDragon英語版のスキル説明文から機械分類した CC・移動性能辞書を用い、
 * 単純ルール（味方ハードCC有無 × 敵移動手段有無）で判定し、根拠を1行で明示する。
 * BOTレーンは2人合算で見る。相性勝率は使わない。辞書未登録時は「データ不足（未判定）」。
 */
export function evaluateGankLanes(
  lanes: {
    lane: 'TOP' | 'MID' | 'BOT';
    ally: string;
    enemy: string;
    allySup?: string;
    enemySup?: string;
    enemyParticipant?: any;
  }[]
): GankLaneReport[] {
  const LANE_LABELS: Record<string, string> = {
    TOP: 'TOP レーン',
    MID: 'MID レーン',
    BOT: 'BOT (ADC+SUP)',
  };

  return lanes.map(({ lane, ally, enemy, allySup, enemySup, enemyParticipant }) => {
    const allyChamps = (lane === 'BOT' ? [ally, allySup] : [ally])
      .map((c) => (c || '').trim())
      .filter(Boolean);
    const enemyChamps = (lane === 'BOT' ? [enemy, enemySup] : [enemy])
      .map((c) => (c || '').trim())
      .filter(Boolean);

    const allyProfiles = allyChamps.map((c) => ({ id: c, name: getChampionJaName(c), profile: getChampionGankProfile(c) }));
    const enemyProfiles = enemyChamps.map((c) => ({ id: c, name: getChampionJaName(c), profile: getChampionGankProfile(c) }));

    const missingNotes: string[] = [];
    if (allyChamps.length === 0) missingNotes.push('味方チャンピオン未指定');
    if (enemyChamps.length === 0) missingNotes.push('敵チャンピオン未指定');
    for (const a of allyProfiles) {
      if (!a.profile) missingNotes.push(`味方 ${a.id} がCC・移動辞書に未登録`);
    }
    for (const e of enemyProfiles) {
      if (!e.profile) missingNotes.push(`敵 ${e.id} がCC・移動辞書に未登録`);
    }

    // 辞書で分類できなかったチャンピオンが含まれる、または未指定の場合はデータ不足（未判定）
    const validAllies = allyProfiles.filter((a): a is { id: string; name: string; profile: ChampionGankProfile } => a.profile !== null);
    const validEnemies = enemyProfiles.filter((e): e is { id: string; name: string; profile: ChampionGankProfile } => e.profile !== null);

    if (
      allyChamps.length === 0 ||
      enemyChamps.length === 0 ||
      validAllies.length !== allyProfiles.length ||
      validEnemies.length !== enemyProfiles.length
    ) {
      const allyDisplay = allyChamps.map(getChampionJaName).join('＋') || '味方未設定';
      const enemyDisplay = enemyChamps.map(getChampionJaName).join('＋') || '敵未設定';
      return {
        lane,
        laneLabel: LANE_LABELS[lane],
        allyChamp: ally || '未指定',
        enemyChamp: enemy || '未指定',
        allyChamps,
        enemyChamps,
        status: 'データ不足（未判定）',
        statusColor: 'gray',
        reason:
          allyChamps.length > 0 && enemyChamps.length > 0
            ? `${allyDisplay} vs ${enemyDisplay}: 辞書未登録のため判定を停止。レーン状況を目視確認。`
            : '参加者情報が不足しています。',
        missingDataNotes: missingNotes,
      };
    }

    // BOT は2人合算（味方はどちらかにハードCCがあれば有り、敵はどちらかに移動手段があれば有り）
    const allyHardCCSources = validAllies
      .filter((a) => a.profile.hasHardCC)
      .map((a) => `${a.name}(${a.profile.hardCC.slice(0, 3).join('/')})`);
    const enemyMobilitySources = validEnemies
      .filter((e) => e.profile.hasMobility)
      .map((e) => `${e.name}(${e.profile.mobility.slice(0, 3).join('/')})`);

    const allyHasHardCC = allyHardCCSources.length > 0;
    const enemyHasMobility = enemyMobilitySources.length > 0;

    let status: GankLaneReport['status'];
    let statusColor: GankLaneReport['statusColor'];
    if (allyHasHardCC && !enemyHasMobility) {
      status = '狙い目';
      statusColor = 'green';
    } else if (!allyHasHardCC && enemyHasMobility) {
      status = '危険';
      statusColor = 'red';
    } else {
      status = '普通';
      statusColor = 'yellow';
    }

    const allyPart = allyHasHardCC
      ? `味方ハードCCあり[${allyHardCCSources.join('・')}]`
      : `味方ハードCCなし`;
    const enemyNames = validEnemies.map((e) => e.name).join('＋');
    const enemyPart = enemyHasMobility
      ? `敵移動手段あり[${enemyMobilitySources.join('・')}]`
      : `敵(${enemyNames})移動手段なし`;

    // 実測のライブ補足（ティルト・低勝率・OTP）があれば判定ルールは変えず末尾に参考追記
    let liveNote = '';
    if (enemyParticipant) {
      if (enemyParticipant.isTilted && enemyParticipant.consecutiveLosses) {
        liveNote = ` / 補足: 敵${enemyParticipant.consecutiveLosses}連敗中`;
      } else if (enemyParticipant.winRate != null && enemyParticipant.winRate <= 35) {
        liveNote = ` / 補足: 敵直近勝率${enemyParticipant.winRate}%`;
      } else if (enemyParticipant.isOtp && enemyParticipant.otpChampion === enemy) {
        liveNote = ` / 補足: 敵OTP注意`;
      }
    }

    return {
      lane,
      laneLabel: LANE_LABELS[lane],
      allyChamp: ally,
      enemyChamp: enemy,
      allyChamps,
      enemyChamps,
      status,
      statusColor,
      reason: `${allyPart} ／ ${enemyPart}${liveNote}`,
      missingDataNotes: [],
    };
  });
}

/**
 * 5. 敵JGの警戒タイミング
 */
export function getEnemyJgAlertTiming(
  enemyChampId: string
): PregameBriefData['enemyAlert'] {
  const detail = resolveChampionDetail(enemyChampId);
  const profile = JG_MATCHUP_PROFILES[enemyChampId];

  const spikes: string[] = [];
  let invadeRisk = profile?.invadeRisk || '中（標準的）';

  if (profile?.clearStyle) {
    spikes.push(`【周回傾向】${profile.clearStyle}`);
  }

  if (detail?.facts?.powerSpikes) {
    const rawLine = detail.facts.powerSpikes.split('\n')[0].replace(/^[・\s]+/, '').trim();
    const pIdx = rawLine.indexOf('。');
    const firstLine = pIdx > 0 && pIdx <= 140 ? rawLine.slice(0, pIdx + 1) : rawLine;
    spikes.push(`【スパイク】${firstLine}`);
  } else {
    spikes.push('【スパイク】Lv3（全スキル解禁）およびLv6（アルティメット習得時）に警戒。');
  }

  // 主要スキル
  const keySkills: string[] = [];
  if (detail?.spells) {
    detail.spells.forEach((s: any) => {
      if (s.name && (s.id.endsWith('Q') || s.id.endsWith('R') || s.id.endsWith('E'))) {
        const cd = s.cooldownBurn ? `CD: ${s.cooldownBurn}秒` : '';
        keySkills.push(`${s.name} (${s.id.slice(-1)}): ${cd}`);
      }
    });
  }

  return {
    spikes: spikes.slice(0, 2),
    invadeRisk,
    keySkills: keySkills.slice(0, 3),
  };
}

/**
 * 6. 自分のビルド・ルーン要点
 */
export function getMyBuildSummary(
  myChampId: string,
  customDict?: Record<string, string>
): PregameBriefData['myBuild'] {
  const detail = resolveChampionDetail(myChampId);
  const archetype = detectChampionArchetype(myChampId, detail?.tags || [], detail?.info, '', 'JG');

  // 実測ビルドがあれば優先
  const measured = detail?.facts?.measuredBuilds?.JG;
  const rawItems: string[] = measured?.core?.length
    ? measured.core.map((c: any) => c.name)
    : (detail?.facts?.trendItems || []);
  const coreItems = rawItems.map((it: string) => translateItem(it, customDict));

  const preset = getPresetBuildDetails(archetype, 'standard', rawItems, '', customDict, myChampId);

  const keystone = measured?.keystone?.name || detail?.facts?.trendRunes?.keystone || preset.runes || '電撃 / 征服者';
  const skillOrder = detail?.facts?.skillOrder?.join(' > ') || 'Q > E > W';

  return {
    firstCore: coreItems[0] || preset.firstCore || '標準1stコア',
    coreItems: coreItems.slice(0, 3),
    runes: keystone,
    skillOrder,
  };
}

/**
 * 7. 関連資料：ライブラリ・動画へのリンク（段階フォールバック）
 * 第1: 対面特化（ペア言及） → 第2: 敵JG単体 → 第3: 自チャンプ単体
 */
export function getRelatedIntelArticles(
  myChampId: string,
  enemyChampId: string
): RelatedIntelItem[] {
  const myDetail = resolveChampionDetail(myChampId);
  const enemyDetail = resolveChampionDetail(enemyChampId);
  const related: RelatedIntelItem[] = [];
  const seen = new Set<string>();

  const STAGE_LABELS: Record<RelatedIntelStage, RelatedIntelItem['stageLabel']> = {
    pair: '対面特化',
    enemy: '敵JG関連',
    self: '自チャンプ関連',
  };

  const pushUnique = (item: Omit<RelatedIntelItem, 'stageLabel'>) => {
    if (related.length >= 3) return;
    const key = `${item.type}:${item.id}:${item.url || ''}`;
    if (seen.has(key)) return;
    seen.add(key);
    related.push({
      ...item,
      stageLabel: STAGE_LABELS[item.matchStage],
    });
  };

  const buildKeywords = (champId: string, detail: ChampionDetail | null): string[] => {
    const kws: string[] = [];
    if (champId) kws.push(champId.toLowerCase());
    if (detail?.jpName) kws.push(detail.jpName.toLowerCase());
    return kws.filter((k) => k.length >= 2);
  };

  const matchesAny = (text: string, keywords: string[]): boolean => {
    const lower = text.toLowerCase();
    return keywords.some((k) => lower.includes(k));
  };

  const enemyKws = buildKeywords(enemyChampId, enemyDetail);
  const myKws = buildKeywords(myChampId, myDetail);

  const collectFromDetail = (
    detail: ChampionDetail | null,
    stage: RelatedIntelStage,
    filterKeywords?: string[]
  ) => {
    if (!detail) return;
    if (detail.libraryKnowledge) {
      for (const item of detail.libraryKnowledge) {
        const text = `${item.title} ${item.snippet || ''}`;
        if (!filterKeywords || matchesAny(text, filterKeywords)) {
          pushUnique({
            id: item.id,
            title: item.title,
            type: 'article',
            url: `/library?id=${item.id}`,
            matchStage: stage,
          });
        }
      }
    }
    if (detail.videoBibles) {
      for (const vb of detail.videoBibles) {
        const text = `${vb.title} ${vb.videoTitle || ''}`;
        if (!filterKeywords || matchesAny(text, filterKeywords)) {
          pushUnique({
            id: vb.id,
            title: vb.title || vb.videoTitle || '実戦解析動画',
            type: 'video',
            url: vb.videoUrl,
            matchStage: stage,
          });
        }
      }
    }
  };

  // 第1段階: ペア特化（自チャンプ資料で敵言及、または敵資料で自チャンプ言及）
  if (enemyKws.length > 0) collectFromDetail(myDetail, 'pair', enemyKws);
  if (myKws.length > 0) collectFromDetail(enemyDetail, 'pair', myKws);

  // 第2段階: 敵JG単体の記事・動画
  if (related.length < 3) {
    collectFromDetail(enemyDetail, 'enemy');
  }

  // 第3段階: 自チャンプ単体の記事・動画
  if (related.length < 3) {
    collectFromDetail(myDetail, 'self');
  }

  return related.slice(0, 3);
}

/**
 * 参加者リスト（LiveRosterEntry[]）から各レーンの顔ぶれを割り振る
 */
export function assignParticipantsToLanes(
  roster: LiveRosterEntry[],
  preferredRoles: Record<string, string> = {}
): { ally: Record<string, string>; enemy: Record<string, string> } {
  const assignTeam = (isEnemy: boolean) => {
    const team = roster.filter((p) => p.isEnemy === isEnemy);
    const jg = team.find((p) => p.isJungle);
    const laners = team.filter((p) => !p.isJungle);

    const assigned: Record<string, string> = {
      TOP: '',
      JG: jg?.champion || '',
      MID: '',
      BOT: '',
      SUP: '',
    };

    let remainingSlots: string[] = ['TOP', 'MID', 'BOT', 'SUP'];
    let remainingLaners = [...laners];

    // 1巡目: 希望ロールが空いていれば配置
    remainingLaners = remainingLaners.filter((l) => {
      const pref = preferredRoles[l.champion];
      if (pref && remainingSlots.includes(pref) && !assigned[pref]) {
        assigned[pref] = l.champion;
        remainingSlots = remainingSlots.filter((s) => s !== pref);
        return false;
      }
      return true;
    });

    // 2巡目: 残りを空きスロットへ
    remainingLaners.forEach((l, i) => {
      const slot = remainingSlots[i];
      if (slot) assigned[slot] = l.champion;
    });

    return assigned;
  };

  return {
    ally: assignTeam(false),
    enemy: assignTeam(true),
  };
}
