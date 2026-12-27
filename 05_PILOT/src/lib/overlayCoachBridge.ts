import { computeTrendAggregates } from './coachTrends';
import { MISSION_METRIC_BY_KEY, type MissionMetricKey } from './missionLoop';

/** 5分（300秒）未満はリメイク・極端な早期終了として同期スキップ */
export const REMAKE_SKIP_SEC = 300;

export interface BridgeWeaknessItem {
  label: string;
  count: number;
  weightedScore: number;
}

export interface BridgeMissionSummary {
  id?: string | number | null;
  metric: string;
  label: string;
  target: number;
  unit: string;
  baseline: number | null;
  role: string | null;
  actionRule: string | null;
  summaryLine: string;
}

export interface BridgeNextMatchRule {
  title: string;
  actionRule: string;
  savedAt: string | null;
}

export function isRemakeDuration(gameTimeSec: unknown): boolean {
  if (gameTimeSec === null || gameTimeSec === undefined || gameTimeSec === '') return false;
  const n = Number(gameTimeSec);
  if (!Number.isFinite(n) || n < 0) return false;
  return n < REMAKE_SKIP_SEC;
}

/**
 * coach_analyses の直近行から、試合分類の重み（不可抗力負け0.35等）を加味した
 * 「自分の悪癖トップN」を抽出する。データ0件なら空配列を返す（推測で埋めない）。
 */
export function extractTopWeaknesses(analyses: any[], limit = 3): BridgeWeaknessItem[] {
  if (!Array.isArray(analyses) || analyses.length === 0 || limit <= 0) return [];
  const agg = computeTrendAggregates(analyses);
  return agg.topWeaknesses.slice(0, limit).map((w) => ({
    label: w.label,
    count: w.rawCount,
    weightedScore: w.weightedScore,
  }));
}

/**
 * matchup_sentinel.strategy から HUD 向けに最大 N 行の確定メモを抽出する。
 * 「あなたのメモ」「振り返り」「実戦メモ」等の本人追記を優先し、無ければ本文の箇条書きを使う。
 */
export function extractMatchupNotesFromStrategy(
  strategy: string | null | undefined,
  maxLines = 3,
): string[] {
  if (!strategy || typeof strategy !== 'string' || maxLines <= 0) return [];
  const rawLines = strategy
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith('#') && !l.startsWith('---'));

  if (rawLines.length === 0) return [];

  const personalLines: string[] = [];
  const generalLines: string[] = [];

  for (const line of rawLines) {
    const cleaned = line
      .replace(/^[-*•・]+\s*/, '')
      .replace(/\*\*/g, '')
      .trim();
    if (cleaned.length < 4) continue;
    const clipped = cleaned.length > 72 ? `${cleaned.slice(0, 71)}…` : cleaned;
    if (/【(振り返り|実戦メモ|あなたのメモ|メモ)/.test(cleaned)) {
      personalLines.push(clipped);
    } else {
      generalLines.push(clipped);
    }
  }

  // 本人の最新メモ（末尾ほど新しい傾向）を優先し、不足分を汎用要点で補完
  const picked: string[] = [];
  const seen = new Set<string>();
  const ordered = [...personalLines.reverse(), ...generalLines];
  for (const item of ordered) {
    if (seen.has(item)) continue;
    seen.add(item);
    picked.push(item);
    if (picked.length >= maxLines) break;
  }
  return picked;
}

/**
 * coach_missions の active レコードを HUD 向けの 1行サマリーへ整形する。
 */
export function formatBridgeMission(row: any): BridgeMissionSummary | null {
  if (!row || typeof row !== 'object' || !row.metric) return null;
  const metricKey = String(row.metric) as MissionMetricKey;
  const def = MISSION_METRIC_BY_KEY[metricKey];
  const targetNum = Number(row.target);
  if (!Number.isFinite(targetNum)) return null;

  const label = def ? def.label : metricKey;
  const unit = def ? def.unit : '';
  const targetStr = def && def.digits > 0 ? targetNum.toFixed(def.digits) : String(Math.round(targetNum));
  const actionRule =
    typeof row.action_rule === 'string' && row.action_rule.trim()
      ? row.action_rule.trim()
      : def?.focus || null;

  return {
    id: row.id ?? null,
    metric: metricKey,
    label,
    target: targetNum,
    unit,
    baseline: row.baseline != null && Number.isFinite(Number(row.baseline)) ? Number(row.baseline) : null,
    role: typeof row.role === 'string' ? row.role : null,
    actionRule,
    summaryLine: `${label} ${targetStr}${unit}`,
  };
}

export function normalizeNextMatchRuleForBridge(raw: unknown): BridgeNextMatchRule | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const actionRule = typeof obj.actionRule === 'string' ? obj.actionRule.trim() : '';
  if (!actionRule) return null;
  const title = typeof obj.title === 'string' && obj.title.trim() ? obj.title.trim() : '次戦ルール';
  const savedAt = typeof obj.savedAt === 'string' && obj.savedAt.trim() ? obj.savedAt.trim() : null;
  return { title, actionRule, savedAt };
}
