/**
 * 再生時刻付きミス集（MVP）: 決定論的照合ロジック（LLM追加コスト0）
 *
 * - 自分の実戦死亡シーン（coach_analyses.death_timeline / VodReviewPoint）を状況タグ＋時間帯へ正規化
 * - 第1優先: knowledge_cards（active・videoId/timestampSec付き）
 * - 第2補完: personal_knowledge（承認済みYouTube記事内の [▶ MM:SS](https://youtu.be/...) 時刻リンク）
 * - 出さない勇気: 閾値未満の無関係動画は無理に出さない（0件を返す）
 */

import type { KnowledgeCard, TimePhase } from './knowledgeCard';
import type { SituationTag } from './vodPhase2';
import type { VodReviewPoint } from './postgameJgMetrics';

export type NormalizedMistakeRole = 'TOP' | 'JUNGLE' | 'MID' | 'ADC' | 'SUP';

export interface DeathTimelineEntry {
  min: number;
  phase?: string;
  killer?: string;
  nearbyFightKills?: number;
  isIsolated?: boolean | null;
  nearestAllyDistance?: number | null;
  matchClassification?: string;
  teamGoldDiffAtDeath?: number;
}

export interface CoachAnalysisForMistake {
  match_id: string;
  champion: string;
  enemy_champion: string | null;
  role: string | null;
  win: boolean;
  deaths: number;
  created_at?: string | null;
  played_at?: string | null;
  death_timeline?: DeathTimelineEntry[] | null;
  weaknesses?: string[] | null;
}

export interface LibraryKnowledgeRow {
  id: number | string;
  title: string;
  source_url: string | null;
  tags: string[] | null;
  content: string | null;
}

export interface MistakeScene {
  id: string;
  matchId: string;
  champion: string;
  enemyChampion: string | null;
  role: NormalizedMistakeRole;
  win: boolean;
  playedAt: string | null;
  deathMinute: number;
  deathTimeLabel: string;
  killer: string | null;
  timePhase: TimePhase;
  situationTags: SituationTag[];
  reasonBadges: string[];
  severityScore: number;
}

export interface LibraryTimestampClip {
  id: string;
  articleId: number | string;
  articleTitle: string;
  excerpt: string;
  videoId: string;
  timestampSec: number;
  timestampLabel: string;
  youtubeUrl: string;
  tags: string[];
  inferredTags: SituationTag[];
  inferredTimePhase: TimePhase;
}

export interface MatchedExplanationClip {
  id: string;
  sourceKind: 'knowledge_card' | 'library_timestamp';
  cardId?: string;
  articleId?: number | string;
  title: string;
  actionTrigger?: string;
  videoId: string;
  timestampSec: number;
  timestampLabel: string;
  youtubeUrl: string;
  situationTag: SituationTag | null;
  matchReasons: string[];
  score: number;
  metrics?: {
    helpfulCount: number;
    missCount: number;
    knownCount: number;
    effectiveScore: number;
  };
}

export interface MistakeClipPair {
  scene: MistakeScene;
  clips: MatchedExplanationClip[];
}

export const SITUATION_TAG_LABELS: Record<SituationTag, string> = {
  early_death: '序盤デス',
  rapid_death: '連続・孤立デス',
  gank_response: 'ガンク対応',
  wave_management: 'ウェーブ管理',
  object_setup: 'オブジェクト戦',
  tempo_conversion: 'テンポ転換',
  teamfight_positioning: '集団戦立ち位置',
  build_choice: 'ビルド選択',
  matchup_trade: '対面トレード',
  macro_rotation: 'マクロ・サイド',
};

const ROLE_ALIASES: Record<NormalizedMistakeRole, string[]> = {
  TOP: ['top', 'トップ', 'トップレーン'],
  JUNGLE: ['jungle', 'jg', 'ジャングル', 'ジャングラー'],
  MID: ['mid', 'middle', 'ミッド', 'ミッドレーン'],
  ADC: ['adc', 'bot', 'bottom', 'ボット', 'ボットレーン', 'マークスマン'],
  SUP: ['sup', 'support', 'utility', 'サポート'],
};

const SITUATION_KEYWORDS: Record<SituationTag, string[]> = {
  early_death: ['序盤', 'lv1', 'lv2', 'lv3', 'レベル2', 'レベル3', '1周目', 'ファーストクリア', 'スカトル', 'インベード', 'リバー', '初手'],
  rapid_death: ['孤立', '連続デス', '無理', '深追い', '死なない', '生存', '引き際', '視界なし', 'フェイスチェック', 'デス', '無謀'],
  gank_response: ['ガンク', 'カウンターガンク', '介入', 'カバー', '合わせ', '寄り', 'ジャングル介入'],
  wave_management: ['ウェーブ', 'フリーズ', 'スロープッシュ', 'クラッシュ', 'ミニオン', 'リバウンド', '押し込み'],
  object_setup: ['ドラゴン', 'ヘラルド', 'グラブ', 'バロン', 'アタカン', 'オブジェクト', 'ピット', '視界', 'スマイト'],
  tempo_conversion: ['テンポ', 'リコール', 'ファーム', 'カウンタージャングル', 'ターン', 'ルート', 'プッシュ'],
  teamfight_positioning: ['集団戦', '立ち位置', 'ポジショニング', 'エンゲージ', 'フォーカス', 'フロント', 'バックライン', 'チームファイト'],
  build_choice: ['ビルド', 'アイテム', 'ルーン', 'コア', 'ブーツ', '購入'],
  matchup_trade: ['対面', 'トレード', 'レーン戦', 'ダメージ交換', 'キルライン', 'オールイン', 'マッチアップ', 'レンジ'],
  macro_rotation: ['サイド', 'スプリット', 'ローテーション', 'マクロ', '合流', 'ミッド移譲'],
};

/** PILOT_DESIGN.md §6.3 に準拠したロール正規化 */
export function normalizeRoleForMistake(role: string | null | undefined): NormalizedMistakeRole {
  const upper = (role || '').trim().toUpperCase();
  if (upper === 'TOP') return 'TOP';
  if (upper === 'JUNGLE' || upper === 'JG' || upper === 'JUG') return 'JUNGLE';
  if (upper === 'MID' || upper === 'MIDDLE') return 'MID';
  if (upper === 'ADC' || upper === 'BOT' || upper === 'BOTTOM') return 'ADC';
  if (upper === 'SUP' || upper === 'SUPPORT' || upper === 'UTILITY') return 'SUP';
  return 'JUNGLE';
}

export function minuteToTimePhase(minute: number): TimePhase {
  if (minute <= 14) return 'early';
  if (minute <= 25) return 'mid';
  return 'late';
}

export function formatSecondsToLabel(sec: number): string {
  const safe = Math.max(0, Math.floor(sec));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function parseTimeLabelToSec(label: string): number {
  const parts = label
    .trim()
    .split(':')
    .map((p) => Number(p));
  if (parts.some((n) => !Number.isFinite(n) || n < 0)) return 0;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return 0;
}

export function extractYoutubeVideoId(url: string | null | undefined): string | null {
  if (!url) return null;
  const match = url.match(
    /(?:youtu\.be\/|youtube\.com\/(?:watch\?v=|shorts\/|embed\/))([A-Za-z0-9_-]{11})/
  );
  return match ? match[1] : null;
}

export function buildYoutubeTimestampUrl(videoId: string, timestampSec: number): string {
  const sec = Math.max(0, Math.floor(timestampSec));
  return `https://youtu.be/${videoId}?t=${sec}`;
}

/**
 * coach_analyses の death_timeline から振り返り優先度の高い死亡シーンを決定論的に抽出する。
 * 1試合あたり最大 maxPerMatch 件、全体で最大 maxTotal 件に絞る。
 */
export function extractMistakeScenesFromAnalyses(
  analyses: CoachAnalysisForMistake[],
  options: { maxPerMatch?: number; maxTotal?: number } = {}
): MistakeScene[] {
  const maxPerMatch = options.maxPerMatch ?? 3;
  const maxTotal = options.maxTotal ?? 15;
  const allScenes: { scene: MistakeScene; sortTime: number }[] = [];

  for (const row of analyses) {
    const timeline = Array.isArray(row.death_timeline) ? row.death_timeline : [];
    if (timeline.length === 0) continue;

    const role = normalizeRoleForMistake(row.role);
    const weaknessesText = (row.weaknesses || []).join(' ');
    const hasObjectiveLossWeakness = weaknessesText.includes('直後喪失');
    const sortTimestampRaw = row.played_at || row.created_at || null;
    const sortTimeParsed = sortTimestampRaw ? new Date(sortTimestampRaw).getTime() : 0;
    const sortTime = Number.isFinite(sortTimeParsed) ? sortTimeParsed : 0;

    const sorted = [...timeline]
      .filter((d) => typeof d?.min === 'number' && Number.isFinite(d.min) && d.min >= 0)
      .sort((a, b) => a.min - b.min);

    const perMatch: MistakeScene[] = [];
    for (let i = 0; i < sorted.length; i++) {
      const entry = sorted[i];
      const prev = i > 0 ? sorted[i - 1] : null;
      const min = Math.floor(entry.min);
      const timePhase = minuteToTimePhase(min);
      const isConfirmedIsolated = entry.isIsolated === true;
      const isLegacySolo = entry.isIsolated == null && entry.nearbyFightKills === 0;
      const isEarly = min <= 10;
      const isRapid = prev !== null && min - prev.min <= 3;
      const isBehind = typeof entry.teamGoldDiffAtDeath === 'number' && entry.teamGoldDiffAtDeath <= -2000;
      const isBigFight = typeof entry.nearbyFightKills === 'number' && entry.nearbyFightKills >= 3;

      const tags: SituationTag[] = [];
      const reasonBadges: string[] = [];
      let severity = 10;

      if (isConfirmedIsolated) {
        tags.push('rapid_death');
        reasonBadges.push('孤立デス');
        severity += 30;
      } else if (isLegacySolo) {
        tags.push('rapid_death');
        reasonBadges.push('単独デス');
        severity += 30;
      }
      if (isRapid) {
        if (!tags.includes('rapid_death')) tags.push('rapid_death');
        reasonBadges.push('連続デス');
        severity += 25;
      }
      if (isEarly) {
        tags.push('early_death');
        if (role === 'JUNGLE') {
          tags.push('gank_response');
        } else {
          tags.push('matchup_trade', 'wave_management');
        }
        reasonBadges.push('序盤デス');
        severity += 22;
      }
      if (isBigFight) {
        tags.push('teamfight_positioning');
        reasonBadges.push('集団戦デス');
        severity += 12;
      }
      if (hasObjectiveLossWeakness && min >= 5) {
        tags.push('object_setup');
        reasonBadges.push('オブジェクト影響');
        severity += 15;
      }
      if (isBehind) {
        tags.push('macro_rotation');
        reasonBadges.push(`不利状況(${entry.teamGoldDiffAtDeath}G)`);
        severity += 8;
      }
      if (tags.length === 0) {
        if (timePhase === 'early') tags.push('matchup_trade');
        else if (timePhase === 'mid') tags.push('macro_rotation');
        else tags.push('teamfight_positioning');
        reasonBadges.push(`${entry.phase || (timePhase === 'early' ? '序盤' : timePhase === 'mid' ? '中盤' : '終盤')}デス`);
      }

      // 敗戦試合はわずかに優先度上げ
      if (!row.win) severity += 5;

      perMatch.push({
        id: `${row.match_id}_d${i}_${min}`,
        matchId: row.match_id,
        champion: row.champion,
        enemyChampion: row.enemy_champion || null,
        role,
        win: row.win,
        playedAt: row.played_at || null,
        deathMinute: min,
        deathTimeLabel: `${String(min).padStart(2, '0')}:00`,
        killer: entry.killer || null,
        timePhase,
        situationTags: [...new Set(tags)],
        reasonBadges: reasonBadges.slice(0, 3),
        severityScore: severity,
      });
    }

    perMatch
      .sort((a, b) => b.severityScore - a.severityScore || a.deathMinute - b.deathMinute)
      .slice(0, maxPerMatch)
      .forEach((scene) => allScenes.push({ scene, sortTime }));
  }

  // 新しい試合を優先しつつ、同一試合内は重要度順（表示用 playedAt には created_at を入れない）
  allScenes.sort((a, b) => {
    if (b.sortTime !== a.sortTime) return b.sortTime - a.sortTime;
    return b.scene.severityScore - a.scene.severityScore;
  });

  return allScenes.slice(0, maxTotal).map((item) => item.scene);
}

/** VodReviewPoint を照合用の situationTags と timePhase へ決定論的に変換する */
export function mapVodPointToSituation(point: VodReviewPoint): {
  situationTags: SituationTag[];
  timePhase: TimePhase;
} {
  const minute = Math.floor(Math.max(0, point.timestampMs) / 60000);
  const timePhase = minuteToTimePhase(minute);
  switch (point.type) {
    case 'OBJECTIVE_DEATH':
      return { situationTags: ['object_setup', 'rapid_death'], timePhase };
    case 'RAPID_DEATH':
      return { situationTags: ['rapid_death', 'early_death'], timePhase };
    case 'FARM_LOSS_GANK':
      return { situationTags: ['tempo_conversion', 'gank_response'], timePhase };
    case 'HEAVY_GOLD_SWING':
      return { situationTags: ['teamfight_positioning', 'macro_rotation'], timePhase };
    case 'KILL_TO_OBJECTIVE':
      return { situationTags: ['tempo_conversion', 'object_setup'], timePhase };
    default:
      return { situationTags: ['macro_rotation'], timePhase };
  }
}

/** テキストから situationTag 群をキーワード辞書で決定論的に推定する */
export function inferSituationTagsFromText(text: string): SituationTag[] {
  const lower = text.toLowerCase();
  const matched: SituationTag[] = [];
  for (const [tag, keywords] of Object.entries(SITUATION_KEYWORDS) as [SituationTag, string[]][]) {
    if (keywords.some((kw) => lower.includes(kw))) {
      matched.push(tag);
    }
  }
  return matched;
}

function inferTimePhaseFromText(text: string): TimePhase {
  const lower = text.toLowerCase();
  if (lower.includes('序盤') || lower.includes('lv1') || lower.includes('lv2') || lower.includes('lv3') || lower.includes('1周目')) {
    return 'early';
  }
  if (lower.includes('終盤') || lower.includes('レイト') || lower.includes('バロン後')) {
    return 'late';
  }
  if (lower.includes('中盤') || lower.includes('ミッドゲーム') || lower.includes('サイド')) {
    return 'mid';
  }
  return 'all';
}

function cleanMarkdownExcerpt(line: string): string {
  return line
    .replace(/\[(?:▶\s*)?\d{1,2}:\d{2}(?::\d{2})?\]\([^)]*\)/g, '')
    .replace(/\[(?:▶\s*)?\d{1,2}:\d{2}(?::\d{2})?\]/g, '')
    .replace(/^#+\s*/, '')
    .replace(/^[-*•]\s*/, '')
    .replace(/\*\*/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * personal_knowledge 記事から [▶ MM:SS](https://youtu.be/<id>?t=<sec>) 等の時刻付きクリップを抽出する。
 */
export function extractTimestampClipsFromKnowledge(
  rows: LibraryKnowledgeRow[],
  options: { maxClipsPerArticle?: number } = {}
): LibraryTimestampClip[] {
  const maxPerArticle = options.maxClipsPerArticle ?? 8;
  const results: LibraryTimestampClip[] = [];
  const mdLinkRegex =
    /\[(?:▶\s*)?(\d{1,2}:\d{2}(?::\d{2})?)\]\((https?:\/\/(?:youtu\.be\/|www\.youtube\.com\/watch\?v=|youtube\.com\/watch\?v=)([A-Za-z0-9_-]{11})[^)]*)\)/;
  const plainTsRegex = /\[(?:▶\s*)?(\d{1,2}:\d{2}(?::\d{2})?)\]/;

  for (const row of rows) {
    const content = row.content || '';
    if (!content) continue;
    const articleVideoId = extractYoutubeVideoId(row.source_url);
    const lines = content.split(/\r?\n/);
    const seenSec = new Set<number>();
    let count = 0;

    for (const rawLine of lines) {
      if (count >= maxPerArticle) break;
      const line = rawLine.trim();
      if (!line || line.startsWith('>')) continue;

      let videoId: string | null = null;
      let timestampSec = 0;
      let timestampLabel = '';

      const mdMatch = line.match(mdLinkRegex);
      if (mdMatch) {
        timestampLabel = mdMatch[1];
        const urlStr = mdMatch[2];
        videoId = mdMatch[3];
        const tParam = urlStr.match(/[?&]t=(\d+)/);
        timestampSec = tParam ? Number(tParam[1]) : parseTimeLabelToSec(timestampLabel);
      } else if (articleVideoId) {
        const plainMatch = line.match(plainTsRegex);
        if (plainMatch) {
          timestampLabel = plainMatch[1];
          videoId = articleVideoId;
          timestampSec = parseTimeLabelToSec(timestampLabel);
        }
      }

      // 5秒未満はタイトル見出し等の誤爆になりやすいため除外
      if (!videoId || timestampSec < 5) continue;
      if (seenSec.has(timestampSec)) continue;

      const excerpt = cleanMarkdownExcerpt(line);
      if (excerpt.length < 6) continue;
      if (excerpt.includes('動画タイトル') || excerpt.includes('元動画情報')) continue;

      seenSec.add(timestampSec);
      count++;

      const combinedText = `${row.title} ${excerpt} ${(row.tags || []).join(' ')}`;
      results.push({
        id: `pk_${row.id}_${timestampSec}`,
        articleId: row.id,
        articleTitle: row.title,
        excerpt: excerpt.length > 110 ? `${excerpt.slice(0, 108)}…` : excerpt,
        videoId,
        timestampSec,
        timestampLabel: formatSecondsToLabel(timestampSec),
        youtubeUrl: buildYoutubeTimestampUrl(videoId, timestampSec),
        tags: row.tags || [],
        inferredTags: inferSituationTagsFromText(combinedText),
        inferredTimePhase: inferTimePhaseFromText(combinedText),
      });
    }
  }

  return results;
}

function textMatchesChampion(haystackLower: string, championId: string | null): boolean {
  if (!championId) return false;
  const normalized = championId.trim().toLowerCase();
  if (!normalized) return false;
  return haystackLower.includes(normalized);
}

function textMatchesRole(haystackLower: string, role: NormalizedMistakeRole): boolean {
  return ROLE_ALIASES[role].some((alias) => haystackLower.includes(alias));
}

/**
 * 二段構え決定論的照合:
 * ① knowledge_cards（active）優先
 * ② 不足分を personal_knowledge 時刻クリップで補完
 * 無関係な動画はスコア閾値で落とし、0件時は空配列を返す（出さない勇気）。
 */
export function matchClipsForContext(
  context: {
    champion: string;
    enemyChampion?: string | null;
    role: NormalizedMistakeRole;
    situationTags: SituationTag[];
    timePhase: TimePhase;
  },
  sources: {
    knowledgeCards: KnowledgeCard[];
    libraryClips: LibraryTimestampClip[];
  },
  options: { maxClips?: number } = {}
): MatchedExplanationClip[] {
  const maxClips = options.maxClips ?? 2;
  const tagSet = new Set(context.situationTags);
  const selected: MatchedExplanationClip[] = [];
  const usedVideoIds = new Set<string>();

  // ① 第1優先: knowledge_cards（active・時刻付き）
  const cardCandidates: MatchedExplanationClip[] = [];
  for (const card of sources.knowledgeCards) {
    if (card.status !== 'active') continue;
    if (!card.source?.videoId || !(card.source.timestampSec > 0)) continue;

    const champMatch = card.championId.toLowerCase() === context.champion.toLowerCase();
    const roleMatch = card.role === context.role;
    const tagMatch = tagSet.has(card.situationTag);
    const phaseMatch = card.timePhase === context.timePhase || card.timePhase === 'all';
    const enemyMatch = Boolean(
      context.enemyChampion &&
        card.enemyChampionId &&
        card.enemyChampionId.toLowerCase() === context.enemyChampion.toLowerCase()
    );

    if (!champMatch && !roleMatch) continue;
    // チャンプ不一致時は状況一致を必須にする（ロール一致だけでは無関係カードになるため）
    if (!champMatch && !tagMatch) continue;

    let score = 0;
    const reasons: string[] = [];
    if (champMatch) {
      score += 50;
      reasons.push('自チャンプ一致');
    } else if (roleMatch) {
      score += 20;
      reasons.push(`${context.role}共通`);
    }
    if (tagMatch) {
      score += 35;
      reasons.push(`状況: ${SITUATION_TAG_LABELS[card.situationTag]}`);
    }
    if (enemyMatch) {
      score += 25;
      reasons.push(`対面一致`);
    }
    if (phaseMatch) {
      score += 15;
    }

    // 最低閾値: チャンプ一致なら50以上、ロール一致のみなら55以上
    const minThreshold = champMatch ? 50 : 55;
    if (score < minThreshold) continue;

    // effectiveScore を最大+10点としてタイブレークに効かせる
    score += Math.round((card.metrics?.effectiveScore ?? 0.5) * 10);

    cardCandidates.push({
      id: `kc_${card.id}`,
      sourceKind: 'knowledge_card',
      cardId: card.id,
      title: card.ruleSummary,
      actionTrigger: card.actionTrigger,
      videoId: card.source.videoId,
      timestampSec: card.source.timestampSec,
      timestampLabel: card.source.timestampLabel || formatSecondsToLabel(card.source.timestampSec),
      youtubeUrl: buildYoutubeTimestampUrl(card.source.videoId, card.source.timestampSec),
      situationTag: card.situationTag,
      matchReasons: reasons,
      score,
      metrics: {
        helpfulCount: card.metrics.helpfulCount,
        missCount: card.metrics.missCount,
        knownCount: card.metrics.knownCount,
        effectiveScore: card.metrics.effectiveScore,
      },
    });
  }

  cardCandidates.sort((a, b) => b.score - a.score || a.timestampSec - b.timestampSec);
  for (const cand of cardCandidates) {
    if (selected.length >= maxClips) break;
    if (usedVideoIds.has(cand.videoId)) continue;
    usedVideoIds.add(cand.videoId);
    selected.push(cand);
  }

  if (selected.length >= maxClips) {
    return selected;
  }

  // ② 第2補完: personal_knowledge の [MM:SS] 時刻リンク
  const libCandidates: MatchedExplanationClip[] = [];
  for (const clip of sources.libraryClips) {
    if (usedVideoIds.has(clip.videoId)) continue;
    const haystack = `${clip.articleTitle} ${clip.excerpt} ${clip.tags.join(' ')}`.toLowerCase();
    const champMatch = textMatchesChampion(haystack, context.champion);
    const roleMatch = textMatchesRole(haystack, context.role);
    const enemyMatch = textMatchesChampion(haystack, context.enemyChampion || null);
    const overlapTags = clip.inferredTags.filter((t) => tagSet.has(t));

    if (!champMatch && !roleMatch) continue;
    if (overlapTags.length === 0 && !(champMatch && enemyMatch)) continue;

    let score = 0;
    const reasons: string[] = [];
    if (champMatch) {
      score += 45;
      reasons.push('自チャンプ一致');
    } else if (roleMatch) {
      score += 18;
      reasons.push(`${context.role}解説`);
    }
    if (overlapTags.length > 0) {
      score += 30 + Math.min(1, overlapTags.length - 1) * 10;
      reasons.push(`状況: ${SITUATION_TAG_LABELS[overlapTags[0]]}`);
    }
    if (enemyMatch) {
      score += 20;
      reasons.push('対面言及');
    }
    if (clip.inferredTimePhase === context.timePhase || clip.inferredTimePhase === 'all') {
      score += 8;
    }

    // 厳格閾値: 48点以上（自チャンプ一致+状況/対面、またはロール一致+状況一致）
    if (score < 48) continue;

    libCandidates.push({
      id: clip.id,
      sourceKind: 'library_timestamp',
      articleId: clip.articleId,
      title: clip.excerpt,
      actionTrigger: clip.articleTitle,
      videoId: clip.videoId,
      timestampSec: clip.timestampSec,
      timestampLabel: clip.timestampLabel,
      youtubeUrl: clip.youtubeUrl,
      situationTag: overlapTags[0] ?? null,
      matchReasons: reasons,
      score,
    });
  }

  libCandidates.sort((a, b) => b.score - a.score || a.timestampSec - b.timestampSec);
  for (const cand of libCandidates) {
    if (selected.length >= maxClips) break;
    if (usedVideoIds.has(cand.videoId)) continue;
    usedVideoIds.add(cand.videoId);
    selected.push(cand);
  }

  return selected;
}

/** 複数の死亡シーンに対し、一括で解説動画クリップを対にして返す */
export function buildMistakeClipPairs(
  scenes: MistakeScene[],
  sources: {
    knowledgeCards: KnowledgeCard[];
    libraryClips: LibraryTimestampClip[];
  },
  options: { maxClipsPerScene?: number } = {}
): MistakeClipPair[] {
  return scenes.map((scene) => ({
    scene,
    clips: matchClipsForContext(
      {
        champion: scene.champion,
        enemyChampion: scene.enemyChampion,
        role: scene.role,
        situationTags: scene.situationTags,
        timePhase: scene.timePhase,
      },
      sources,
      { maxClips: options.maxClipsPerScene ?? 2 }
    ),
  }));
}
