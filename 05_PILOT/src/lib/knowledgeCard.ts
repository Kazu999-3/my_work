/**
 * Pilot Phase 3a-1: Knowledge Card スキーマ・評価ログ基盤
 * 5接続先（試合後・ミッション・試合前・辞典・オーバーレイ）へ供給する単一共通スキーマと純粋関数群。
 */

import type { KnowledgeCategory, SituationTag } from './vodPhase2';

export type TimePhase = 'early' | 'mid' | 'late' | 'all'; // 0-14m / 14-25m / 25m+
export type KnowledgeCardStatus = 'active' | 'demoted' | 'archived';
export type KnowledgeFeedbackType = 'helpful' | 'miss' | 'known';

export interface KnowledgeCardSource {
  videoId: string;
  timestampSec: number;
  timestampLabel: string; // "MM:SS"
  originalQuote?: string;
  translatedQuote?: string;
}

export interface KnowledgeCardMetrics {
  confidenceScore: number; // Stage 2 抽出時の初期確信度 (0.0 - 1.0)
  helpfulCount: number; // 「刺さった」数
  missCount: number; // 「ズレた」数
  knownCount: number; // 「既知」数
  recurrenceBeforeRate: number | null; // ピン留め前5〜10試合の再発率
  recurrenceAfterRate: number | null; // ピン留め後5〜10試合の再発率
  effectiveScore: number; // 逆流統合スコア (0.0 - 1.0)
}

export interface KnowledgeCard {
  id: string;
  category: KnowledgeCategory;
  championId: string; // DataDragon ID (例: "JarvanIV")
  enemyChampionId: string | null; // 対面指定なし(汎用)の場合は null
  role: 'TOP' | 'JUNGLE' | 'MID' | 'ADC' | 'SUP';
  situationTag: SituationTag;
  targetEntities: string[];
  timePhase: TimePhase;

  // 思考・判断の構造化コア
  ruleSummary: string; // 1行結論
  condition: string; // 前提条件（いつ・誰に・どんな状況で）
  exception: string | null; // 例外条件（〜の場合は除く）
  actionTrigger: string; // 試合前/中用の思考トリガー1行

  source: KnowledgeCardSource;
  metrics: KnowledgeCardMetrics;
  status: KnowledgeCardStatus;
  updatedAt: string;
}

export interface KnowledgeFeedbackLog {
  id: string;
  cardId: string;
  matchId?: string;
  feedbackType: KnowledgeFeedbackType;
  createdAt: string;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * 1クリック評価スコア（ベイズ平滑化により初期値0.50、外れ提示ペナルティ重め）
 */
export function computeFeedbackScore(
  helpfulCount: number,
  knownCount: number,
  missCount: number
): number {
  const raw =
    (helpfulCount * 1.0 + knownCount * 0.3 - missCount * 1.5 + 2.0) /
    (helpfulCount + knownCount + missCount + 4.0);
  return clamp(raw, 0, 1);
}

/**
 * 再発率改善デルタ（0.0 - 1.0 に正規化、データ不足時は中立 0.5）
 */
export function computeNormalizedRecurrenceImprovement(
  beforeRate: number | null,
  afterRate: number | null
): number {
  if (beforeRate === null || afterRate === null) return 0.5;
  const improvement = clamp((beforeRate - afterRate) / Math.max(beforeRate, 0.1), -1.0, 1.0);
  return (improvement + 1.0) / 2.0;
}

/**
 * 逆流統合スコア（effectiveScore）を算出する
 */
export function computeEffectiveScore(metrics: Omit<KnowledgeCardMetrics, 'effectiveScore'>): number {
  const feedbackScore = computeFeedbackScore(
    metrics.helpfulCount,
    metrics.knownCount,
    metrics.missCount
  );
  const normalizedImprovement = computeNormalizedRecurrenceImprovement(
    metrics.recurrenceBeforeRate,
    metrics.recurrenceAfterRate
  );
  const score =
    0.25 * clamp(metrics.confidenceScore, 0, 1) +
    0.5 * feedbackScore +
    0.25 * normalizedImprovement;
  return Number(clamp(score, 0, 1).toFixed(4));
}

/**
 * SPEC 62 §3.1: 品質ゲート閾値（初期値。評価ログ30件到達後に分布を見て調整する。
 * 閾値そのものをデータから自動で書き換える仕組みは作らない）
 */
export const KNOWLEDGE_CARD_QUALITY_GATE = {
  demoteMinMissCount: 3,
  demoteMaxHelpfulRate: 0.2,
  promoteMinHelpfulCount: 2,
  promoteMinEffectiveScore: 0.5,
  archiveCandidateMinMissCount: 5,
  feedbackLogReadyCount: 30,
} as const;

/**
 * 自動降格ルール: missCount >= 3 かつ helpful率 < 20% の場合は demoted へ降格
 */
export function shouldDemoteKnowledgeCard(
  metrics: Pick<KnowledgeCardMetrics, 'helpfulCount' | 'missCount'>
): boolean {
  if (metrics.missCount < KNOWLEDGE_CARD_QUALITY_GATE.demoteMinMissCount) return false;
  const total = metrics.helpfulCount + metrics.missCount;
  if (total === 0) return false;
  return metrics.helpfulCount / total < KNOWLEDGE_CARD_QUALITY_GATE.demoteMaxHelpfulRate;
}

export interface KnowledgeCardFeedbackCounts {
  helpfulCount: number;
  missCount: number;
  knownCount: number;
}

export interface KnowledgeCardQualityGateResult {
  nextStatus: KnowledgeCardStatus;
  nextMetrics: KnowledgeCardMetrics;
  reasons: string[];
  countsReconciled: boolean;
  archiveCandidate: boolean;
  changed: boolean;
}

/**
 * SPEC 62 §3.2: 品質ゲート判定。入力カードは変更しない。
 * logCounts（knowledge_card_feedback の集計）が渡され総数1件以上ならログを正として
 * カウントを是正する。ログ0件で metrics にカウントがある場合は判別できないため
 * 是正せず counts_drift_unexplained を付ける。
 * demoted→active の昇格には helpful 2件以上＋effectiveScore 0.5 以上の根拠が要り、
 * miss / known だけでは昇格しない。archived は不変。
 */
export function evaluateKnowledgeCardQualityGate(
  card: KnowledgeCard,
  logCounts?: KnowledgeCardFeedbackCounts | null
): KnowledgeCardQualityGateResult {
  const reasons: string[] = [];
  if (card.status === 'archived') {
    return {
      nextStatus: 'archived',
      nextMetrics: card.metrics,
      reasons: ['archived_immutable'],
      countsReconciled: false,
      archiveCandidate: false,
      changed: false,
    };
  }

  let counts: KnowledgeCardFeedbackCounts = {
    helpfulCount: card.metrics.helpfulCount,
    missCount: card.metrics.missCount,
    knownCount: card.metrics.knownCount,
  };
  let countsReconciled = false;
  if (logCounts) {
    const logTotal = logCounts.helpfulCount + logCounts.missCount + logCounts.knownCount;
    const metricsTotal = counts.helpfulCount + counts.missCount + counts.knownCount;
    if (logTotal > 0) {
      if (
        logCounts.helpfulCount !== counts.helpfulCount ||
        logCounts.missCount !== counts.missCount ||
        logCounts.knownCount !== counts.knownCount
      ) {
        counts = { ...logCounts };
        countsReconciled = true;
        reasons.push('counts_reconciled_from_log');
      }
    } else if (metricsTotal > 0) {
      reasons.push('counts_drift_unexplained');
    }
  }

  const nextMetricsBase = { ...card.metrics, ...counts };
  const nextMetrics: KnowledgeCardMetrics = {
    ...nextMetricsBase,
    effectiveScore: computeEffectiveScore(nextMetricsBase),
  };

  let nextStatus: KnowledgeCardStatus;
  if (shouldDemoteKnowledgeCard(counts)) {
    nextStatus = 'demoted';
    reasons.push('demote_miss_rate');
  } else if (card.status === 'demoted') {
    const promotable =
      counts.helpfulCount >= KNOWLEDGE_CARD_QUALITY_GATE.promoteMinHelpfulCount &&
      counts.helpfulCount > counts.missCount &&
      nextMetrics.effectiveScore >= KNOWLEDGE_CARD_QUALITY_GATE.promoteMinEffectiveScore;
    nextStatus = promotable ? 'active' : 'demoted';
    reasons.push(
      promotable ? 'promote_helpful_evidence' : 'stay_demoted_insufficient_evidence'
    );
  } else {
    nextStatus = 'active';
  }

  const archiveCandidate =
    counts.missCount >= KNOWLEDGE_CARD_QUALITY_GATE.archiveCandidateMinMissCount &&
    counts.helpfulCount === 0;
  if (archiveCandidate) reasons.push('archive_candidate');

  const changed =
    nextStatus !== card.status ||
    countsReconciled ||
    nextMetrics.effectiveScore !== card.metrics.effectiveScore;

  return { nextStatus, nextMetrics, reasons, countsReconciled, archiveCandidate, changed };
}

export interface KnowledgeCardQualitySummary {
  totalCards: number;
  statusCounts: Record<KnowledgeCardStatus, number>;
  feedbackLogTotal: number;
  feedbackLogCounts: KnowledgeCardFeedbackCounts;
  /** 評価ログ30件到達＝閾値逆流調整の開始条件（SPEC 62 §6） */
  feedbackLogReady: boolean;
  changes: { cardId: string; fromStatus: KnowledgeCardStatus; result: KnowledgeCardQualityGateResult }[];
  driftUnexplainedCount: number;
  archiveCandidateCount: number;
}

/**
 * SPEC 62 §3.4: バッチ報告用の集計。logs は knowledge_card_feedback の
 * { card_id, feedback_type } 相当（camelCase 化済み）を渡す。
 */
export function summarizeKnowledgeCardQuality(
  cards: KnowledgeCard[],
  logs: { cardId: string; feedbackType: KnowledgeFeedbackType }[]
): KnowledgeCardQualitySummary {
  const countsByCard = new Map<string, KnowledgeCardFeedbackCounts>();
  const feedbackLogCounts: KnowledgeCardFeedbackCounts = {
    helpfulCount: 0,
    missCount: 0,
    knownCount: 0,
  };
  for (const log of logs) {
    const counts =
      countsByCard.get(log.cardId) ??
      { helpfulCount: 0, missCount: 0, knownCount: 0 };
    if (log.feedbackType === 'helpful') {
      counts.helpfulCount++;
      feedbackLogCounts.helpfulCount++;
    } else if (log.feedbackType === 'miss') {
      counts.missCount++;
      feedbackLogCounts.missCount++;
    } else if (log.feedbackType === 'known') {
      counts.knownCount++;
      feedbackLogCounts.knownCount++;
    }
    countsByCard.set(log.cardId, counts);
  }

  const statusCounts: Record<KnowledgeCardStatus, number> = {
    active: 0,
    demoted: 0,
    archived: 0,
  };
  const changes: KnowledgeCardQualitySummary['changes'] = [];
  let driftUnexplainedCount = 0;
  let archiveCandidateCount = 0;
  for (const card of cards) {
    statusCounts[card.status]++;
    const result = evaluateKnowledgeCardQualityGate(
      card,
      countsByCard.get(card.id) ?? { helpfulCount: 0, missCount: 0, knownCount: 0 }
    );
    if (result.reasons.includes('counts_drift_unexplained')) driftUnexplainedCount++;
    if (result.archiveCandidate) archiveCandidateCount++;
    if (result.changed) {
      changes.push({ cardId: card.id, fromStatus: card.status, result });
    }
  }

  return {
    totalCards: cards.length,
    statusCounts,
    feedbackLogTotal: logs.length,
    feedbackLogCounts,
    feedbackLogReady:
      logs.length >= KNOWLEDGE_CARD_QUALITY_GATE.feedbackLogReadyCount,
    changes,
    driftUnexplainedCount,
    archiveCandidateCount,
  };
}

/**
 * 1クリック評価をカードへ適用し、effectiveScore と status を更新する
 */
export function applyKnowledgeCardFeedback(
  card: KnowledgeCard,
  feedbackType: KnowledgeFeedbackType,
  nowIso: string = new Date().toISOString()
): KnowledgeCard {
  const nextMetricsBase = {
    ...card.metrics,
    helpfulCount: card.metrics.helpfulCount + (feedbackType === 'helpful' ? 1 : 0),
    missCount: card.metrics.missCount + (feedbackType === 'miss' ? 1 : 0),
    knownCount: card.metrics.knownCount + (feedbackType === 'known' ? 1 : 0),
  };
  // SPEC 62 §3.3: status 決定は品質ゲートに委ねる。
  // demoted カードは miss / known では昇格せず、helpful の根拠が要る。
  const gate = evaluateKnowledgeCardQualityGate({
    ...card,
    metrics: { ...nextMetricsBase, effectiveScore: card.metrics.effectiveScore },
  });

  return {
    ...card,
    metrics: gate.nextMetrics,
    status: gate.nextStatus,
    updatedAt: nowIso,
  };
}

/**
 * ① 試合後（Post-Game）向け厳格AND検索:
 * championId 一致 AND situationTag 一致 AND timePhase 一致（または 'all'）
 * 最大2件、同一 situationTag は1件に制限。曖昧時は0件を返す。
 */
export function queryPostGameCards(
  cards: KnowledgeCard[],
  params: {
    championId: string;
    situationTags: SituationTag[];
    timePhase: TimePhase;
  }
): KnowledgeCard[] {
  if (!params.championId || params.situationTags.length === 0) return [];
  const tagSet = new Set(params.situationTags);

  const candidates = cards
    .filter(
      (c) =>
        c.status === 'active' &&
        c.championId === params.championId &&
        tagSet.has(c.situationTag) &&
        (c.timePhase === params.timePhase || c.timePhase === 'all')
    )
    .sort((a, b) => {
      if (b.metrics.effectiveScore !== a.metrics.effectiveScore) {
        return b.metrics.effectiveScore - a.metrics.effectiveScore;
      }
      const netA = a.metrics.helpfulCount - a.metrics.missCount;
      const netB = b.metrics.helpfulCount - b.metrics.missCount;
      if (netB !== netA) return netB - netA;
      return a.source.timestampSec - b.source.timestampSec;
    });

  const selected: KnowledgeCard[] = [];
  const usedTags = new Set<SituationTag>();
  for (const card of candidates) {
    if (usedTags.has(card.situationTag)) continue;
    usedTags.add(card.situationTag);
    selected.push(card);
    if (selected.length >= 2) break;
  }
  return selected;
}

/**
 * ③ 試合前（30秒チェック）向け厳格AND検索:
 * championId 一致 AND (enemyChampionId 一致 OR null) AND active
 * build / matchup / decision_reason の3軸から各最大1件（合計最大3件）を選定。
 */
export function queryPreGameCards(
  cards: KnowledgeCard[],
  params: {
    championId: string;
    enemyChampionId?: string | null;
  }
): KnowledgeCard[] {
  if (!params.championId) return [];

  const candidates = cards.filter(
    (c) =>
      c.status === 'active' &&
      c.championId === params.championId &&
      (c.enemyChampionId === null ||
        (params.enemyChampionId != null && c.enemyChampionId === params.enemyChampionId))
  );

  const categories: KnowledgeCategory[] = ['matchup', 'build', 'decision_reason'];
  const result: KnowledgeCard[] = [];

  for (const category of categories) {
    const best = candidates
      .filter((c) => c.category === category)
      .sort((a, b) => {
        const exactA = params.enemyChampionId && a.enemyChampionId === params.enemyChampionId ? 1 : 0;
        const exactB = params.enemyChampionId && b.enemyChampionId === params.enemyChampionId ? 1 : 0;
        if (exactB !== exactA) return exactB - exactA;
        return b.metrics.effectiveScore - a.metrics.effectiveScore;
      })[0];

    if (best) result.push(best);
  }

  return result;
}

/**
 * ④ チャンピオン辞典向け検索:
 * championId 一致のカードを active と demoted に分けて返す。
 */
export function queryBibleCards(
  cards: KnowledgeCard[],
  championId: string
): { active: KnowledgeCard[]; demoted: KnowledgeCard[] } {
  if (!championId) return { active: [], demoted: [] };
  const matched = cards
    .filter((c) => c.championId === championId && c.status !== 'archived')
    .sort((a, b) => b.metrics.effectiveScore - a.metrics.effectiveScore);
  return {
    active: matched.filter((c) => c.status === 'active'),
    demoted: matched.filter((c) => c.status === 'demoted'),
  };
}

/** 集約グループの根拠1件（どの動画の何分何秒か） */
export interface KnowledgeCardEvidence {
  cardId: string;
  videoId: string;
  timestampSec: number;
  timestampLabel: string; // "MM:SS"
}

/** SPEC 60: 辞典の表示時集約グループ。代表カードを表示・評価対象とし、根拠は全件残す */
export interface AggregatedKnowledgeCard {
  representative: KnowledgeCard;
  members: KnowledgeCard[];
  evidence: KnowledgeCardEvidence[];
}

// article_pipeline.py:_norm_compare_text と同じ正規化（小文字化＋空白・句読点・記号除去）
function normalizeCompareText(text: string): string {
  return (text || '')
    .toLowerCase()
    .replace(/[\s。、,.・!！?？「」『』（）()[\]【】→➔>:/\-_]+/g, '');
}

function charBigrams(text: string): Set<string> {
  const s = normalizeCompareText(text);
  if (s.length < 2) return s ? new Set([s]) : new Set();
  const out = new Set<string>();
  for (let i = 0; i < s.length - 1; i++) out.add(s.slice(i, i + 2));
  return out;
}

function jaccardSimilarity(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let intersection = 0;
  for (const v of a) if (b.has(v)) intersection++;
  const union = a.size + b.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

/**
 * SPEC 60 §4.2: 辞典集約の類似判定。
 * 同一 championId × situationTag × status（archived 除外）が前提。
 * 時刻条件（120秒以内）は同一動画内のみ。別動画・videoId 欠落時は時刻で弾かない。
 */
function isSimilarBibleCard(a: KnowledgeCard, b: KnowledgeCard): boolean {
  if (a.championId !== b.championId) return false;
  if (a.situationTag !== b.situationTag) return false;
  if (a.status !== b.status || a.status === 'archived') return false;

  const videoA = a.source.videoId;
  const videoB = b.source.videoId;
  if (videoA && videoB && videoA === videoB) {
    if (Math.abs(a.source.timestampSec - b.source.timestampSec) > 120) return false;
  }

  const claimA = normalizeCompareText(a.ruleSummary);
  const claimB = normalizeCompareText(b.ruleSummary);
  if (claimA && claimB) {
    if (claimA === claimB) return true;
    const [shorter, longer] =
      claimA.length <= claimB.length ? [claimA, claimB] : [claimB, claimA];
    if (shorter.length >= 12 && longer.includes(shorter)) return true;
  }
  if (jaccardSimilarity(charBigrams(a.ruleSummary), charBigrams(b.ruleSummary)) >= 0.45) {
    return true;
  }
  if (jaccardSimilarity(charBigrams(a.actionTrigger), charBigrams(b.actionTrigger)) >= 0.55) {
    return true;
  }
  return false;
}

function compareRepresentativeOrder(a: KnowledgeCard, b: KnowledgeCard): number {
  if (b.metrics.effectiveScore !== a.metrics.effectiveScore) {
    return b.metrics.effectiveScore - a.metrics.effectiveScore;
  }
  const netA = a.metrics.helpfulCount - a.metrics.missCount;
  const netB = b.metrics.helpfulCount - b.metrics.missCount;
  if (netB !== netA) return netB - netA;
  if (a.source.timestampSec !== b.source.timestampSec) {
    return a.source.timestampSec - b.source.timestampSec;
  }
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/**
 * SPEC 60 §4: 辞典向け表示時集約（B1、DB変更なし）。
 * 代表（effectiveScore 最高）との類似判定のみでグループ化し、推移的連鎖を防ぐ。
 * 入力配列は変更しない。
 */
export function aggregateBibleCards(cards: KnowledgeCard[]): AggregatedKnowledgeCard[] {
  const candidates = cards
    .filter((c) => c.status !== 'archived')
    .sort(compareRepresentativeOrder);

  const groups: { representative: KnowledgeCard; members: KnowledgeCard[] }[] = [];
  for (const card of candidates) {
    const group = groups.find((g) => isSimilarBibleCard(g.representative, card));
    if (group) {
      group.members.push(card);
    } else {
      groups.push({ representative: card, members: [card] });
    }
  }

  return groups.map((g) => ({
    representative: g.representative,
    members: g.members,
    evidence: g.members
      .map((m) => ({
        cardId: m.id,
        videoId: m.source.videoId,
        timestampSec: m.source.timestampSec,
        timestampLabel: m.source.timestampLabel,
      }))
      .sort((a, b) => {
        if (a.videoId !== b.videoId) return a.videoId < b.videoId ? -1 : 1;
        if (a.timestampSec !== b.timestampSec) return a.timestampSec - b.timestampSec;
        return a.cardId < b.cardId ? -1 : a.cardId > b.cardId ? 1 : 0;
      }),
  }));
}

/**
 * ② ミッション（次戦1件）向け選定:
 * active なカードから最も有効スコアが高い1件を返す。対象がなければ null（出さない勇気）。
 */
export function selectMissionKnowledgeCard(
  cards: KnowledgeCard[],
  params: { championId?: string | null; situationTag?: SituationTag | null } = {}
): KnowledgeCard | null {
  const active = cards.filter((c) => c.status === 'active');
  if (active.length === 0) return null;

  const filtered = active.filter((c) => {
    if (params.championId && c.championId !== params.championId) return false;
    if (params.situationTag && c.situationTag !== params.situationTag) return false;
    return true;
  });

  const pool = filtered.length > 0 ? filtered : [];
  if (pool.length === 0) return null;

  return [...pool].sort((a, b) => b.metrics.effectiveScore - a.metrics.effectiveScore)[0] ?? null;
}

const KNOWLEDGE_CARDS_STORAGE_KEY = 'pilot_knowledge_cards_v1';

export function loadKnowledgeCardsFromStorage(): KnowledgeCard[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(KNOWLEDGE_CARDS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as KnowledgeCard[]) : [];
  } catch {
    return [];
  }
}

export function saveKnowledgeCardsToStorage(cards: KnowledgeCard[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(KNOWLEDGE_CARDS_STORAGE_KEY, JSON.stringify(cards));
  } catch {}
}

/** knowledge_cards テーブルの行（snake_case）→ KnowledgeCard */
export interface KnowledgeCardRow {
  id: string;
  category: KnowledgeCard['category'];
  champion_id: string;
  enemy_champion_id: string | null;
  role: KnowledgeCard['role'];
  situation_tag: KnowledgeCard['situationTag'];
  target_entities: string[] | null;
  time_phase: TimePhase;
  rule_summary: string;
  condition: string;
  exception: string | null;
  action_trigger: string;
  source: KnowledgeCardSource;
  metrics: KnowledgeCardMetrics;
  status: KnowledgeCardStatus;
  updated_at: string;
}

export function knowledgeCardFromRow(row: KnowledgeCardRow): KnowledgeCard {
  return {
    id: row.id,
    category: row.category,
    championId: row.champion_id,
    enemyChampionId: row.enemy_champion_id,
    role: row.role,
    situationTag: row.situation_tag,
    targetEntities: row.target_entities ?? [],
    timePhase: row.time_phase,
    ruleSummary: row.rule_summary,
    condition: row.condition,
    exception: row.exception,
    actionTrigger: row.action_trigger,
    source: row.source,
    metrics: row.metrics,
    status: row.status,
    updatedAt: row.updated_at,
  };
}

/**
 * SPEC 60 §6: 取得範囲（championId × statuses）だけを置換するスコープ付きマージ。
 * スコープ外のキャッシュ（他チャンピオン・要求外status）は保持し、
 * スコープ内で取得結果に無いカードは除去する。入力配列は変更しない。
 */
export function mergeKnowledgeCardCache(
  cached: KnowledgeCard[],
  fetched: KnowledgeCard[],
  scope: { championId?: string; statuses: KnowledgeCardStatus[] }
): KnowledgeCard[] {
  const fetchedById = new Map(fetched.map((c) => [c.id, c]));
  const statusSet = new Set(scope.statuses);
  const kept = cached.filter((c) => {
    if (fetchedById.has(c.id)) return false;
    const inScope =
      (!scope.championId || c.championId === scope.championId) && statusSet.has(c.status);
    return !inScope;
  });
  return [...kept, ...fetchedById.values()];
}

/**
 * APIからカードを取得し localStorage にキャッシュする。
 * 取得失敗時はキャッシュへフォールバック（2026-12-24 決定: localStorageは残す）。
 * championId 指定時は部分集合で全体を上書きせず、取得範囲だけをマージ置換する（SPEC 60 §6）。
 * statuses 既定は ['active']。辞典は ['active', 'demoted'] を指定する。
 */
export async function fetchKnowledgeCardsCached(
  championId?: string,
  options?: { statuses?: KnowledgeCardStatus[] }
): Promise<KnowledgeCard[]> {
  const statuses = options?.statuses?.length ? options.statuses : ['active' as const];
  try {
    const params = new URLSearchParams();
    if (championId) params.set('championId', championId);
    if (!(statuses.length === 1 && statuses[0] === 'active')) {
      params.set('status', statuses.join(','));
    }
    const qs = params.toString();
    const res = await fetch(`/api/knowledge-cards${qs ? `?${qs}` : ''}`, {
    signal: AbortSignal.timeout(10_000),
  });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = (await res.json()) as { cards?: KnowledgeCard[] };
    const cards = Array.isArray(data.cards) ? data.cards : [];
    // 空応答でキャッシュを消さない（Supabase未設定時も 200 {cards: []} のため）
    if (cards.length === 0) return loadKnowledgeCardsFromStorage();
    const merged = mergeKnowledgeCardCache(loadKnowledgeCardsFromStorage(), cards, {
      championId,
      statuses: [...statuses],
    });
    saveKnowledgeCardsToStorage(merged);
    return merged;
  } catch {
    return loadKnowledgeCardsFromStorage();
  }
}

/** 評価をサーバーへ送る（失敗してもローカル適用は維持される想定で握りつぶす） */
export function postKnowledgeCardFeedback(
  cardId: string,
  feedbackType: KnowledgeFeedbackType,
  matchId?: string
): void {
  fetch('/api/knowledge-cards/feedback', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ cardId, feedbackType, matchId }),
    signal: AbortSignal.timeout(10_000),
  }).catch(() => {});
}
