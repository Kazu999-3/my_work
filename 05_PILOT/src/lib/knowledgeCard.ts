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
 * 自動降格ルール: missCount >= 3 かつ helpful率 < 20% の場合は demoted へ降格
 */
export function shouldDemoteKnowledgeCard(metrics: KnowledgeCardMetrics): boolean {
  if (metrics.missCount < 3) return false;
  const total = metrics.helpfulCount + metrics.missCount;
  if (total === 0) return false;
  return metrics.helpfulCount / total < 0.2;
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
  const effectiveScore = computeEffectiveScore(nextMetricsBase);
  const nextMetrics: KnowledgeCardMetrics = {
    ...nextMetricsBase,
    effectiveScore,
  };
  const nextStatus: KnowledgeCardStatus =
    card.status === 'archived'
      ? 'archived'
      : shouldDemoteKnowledgeCard(nextMetrics)
        ? 'demoted'
        : 'active';

  return {
    ...card,
    metrics: nextMetrics,
    status: nextStatus,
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
 * APIからカードを取得し localStorage にキャッシュする。
 * 取得失敗時はキャッシュへフォールバック（2026-12-24 決定: localStorageは残す）。
 */
export async function fetchKnowledgeCardsCached(championId?: string): Promise<KnowledgeCard[]> {
  try {
    const qs = championId ? `?championId=${encodeURIComponent(championId)}` : '';
    const res = await fetch(`/api/knowledge-cards${qs}`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = (await res.json()) as { cards?: KnowledgeCard[] };
    const cards = Array.isArray(data.cards) ? data.cards : [];
    if (cards.length > 0) saveKnowledgeCardsToStorage(cards);
    return cards.length > 0 ? cards : loadKnowledgeCardsFromStorage();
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
  }).catch(() => {});
}
