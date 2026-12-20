/**
 * SPEC 56 (高3): 視界スコア/分の定義・母集団・目標値を画面間で統一する共通ヘルパー
 * - 目標値は「目標ランク・同ロールの実測平均」を最優先で使用
 * - 実測平均が未取得の場合のみロール別フォールバック（JG 1.0 / SUP 2.0 / 他 0.8）を返す
 */

export const VISION_PER_MIN_DEFINITION = '視界スコア ÷ 試合時間（分）（対象期間の試合平均）';

export const VISION_TARGET_BY_ROLE: Record<string, number> = {
  JUNGLE: 1.0,
  JG: 1.0,
  UTILITY: 2.0,
  SUPPORT: 2.0,
  SUP: 2.0,
  TOP: 0.8,
  MIDDLE: 0.8,
  MID: 0.8,
  BOTTOM: 0.8,
  ADC: 0.8,
  BOT: 0.8,
};

export function getVisionPerMinTarget(
  role?: string | null,
  benchmarkVisionPerMin?: number | null,
  benchmarkLabel?: string | null,
): { target: number; sourceLabel: string } {
  if (typeof benchmarkVisionPerMin === 'number' && Number.isFinite(benchmarkVisionPerMin) && benchmarkVisionPerMin > 0) {
    const val = Number(benchmarkVisionPerMin.toFixed(2));
    return {
      target: val,
      sourceLabel: benchmarkLabel ? `${benchmarkLabel}平均 ${val}/分` : `目標ランク平均 ${val}/分`,
    };
  }
  const key = (role || 'JUNGLE').toUpperCase();
  const fallback = VISION_TARGET_BY_ROLE[key] ?? 1.0;
  return {
    target: fallback,
    sourceLabel: `ロール基準目安 ${fallback.toFixed(1)}/分`,
  };
}

export interface VisionBreakdownMatchRecord {
  matchId: string;
  champion?: string;
  visionScore: number;
  gameDurationSec: number;
  wardsPlaced: number;
  wardsKilled: number;
  controlWardsBought: number;
}

export interface VisionBreakdownTrendEntry {
  matchId: string;
  champion?: string;
  visionPerMin: number;
  wardsPlaced: number;
  wardsKilled: number;
  controlWardsBought: number;
}

export interface VisionBreakdownTrendResult {
  hasData: boolean;
  sampleMatches: number;
  avgVisionPerMin: number | null;
  avgWardsPlaced: number | null;
  avgWardsKilled: number | null;
  avgControlWards: number | null;
  entries: VisionBreakdownTrendEntry[];
  summaryLine: string;
}

export function buildVisionBreakdownTrend(
  records: VisionBreakdownMatchRecord[],
  limit = 10,
): VisionBreakdownTrendResult {
  const sliced = (records || []).slice(0, Math.max(1, limit));
  if (sliced.length === 0) {
    return {
      hasData: false,
      sampleMatches: 0,
      avgVisionPerMin: null,
      avgWardsPlaced: null,
      avgWardsKilled: null,
      avgControlWards: null,
      entries: [],
      summaryLine: '視界内訳推移: データなし',
    };
  }

  const entries: VisionBreakdownTrendEntry[] = sliced.map((r) => {
    const mins = Math.max(1, (r.gameDurationSec || 0) / 60);
    return {
      matchId: r.matchId,
      champion: r.champion,
      visionPerMin: Number(((r.visionScore || 0) / mins).toFixed(2)),
      wardsPlaced: r.wardsPlaced || 0,
      wardsKilled: r.wardsKilled || 0,
      controlWardsBought: r.controlWardsBought || 0,
    };
  });

  const n = entries.length;
  const avgVisionPerMin = Number((entries.reduce((a, e) => a + e.visionPerMin, 0) / n).toFixed(2));
  const avgWardsPlaced = Number((entries.reduce((a, e) => a + e.wardsPlaced, 0) / n).toFixed(1));
  const avgWardsKilled = Number((entries.reduce((a, e) => a + e.wardsKilled, 0) / n).toFixed(1));
  const avgControlWards = Number((entries.reduce((a, e) => a + e.controlWardsBought, 0) / n).toFixed(1));

  return {
    hasData: true,
    sampleMatches: n,
    avgVisionPerMin,
    avgWardsPlaced,
    avgWardsKilled,
    avgControlWards,
    entries,
    summaryLine: `視界内訳(直近${n}戦): ${avgVisionPerMin}/分 (設置${avgWardsPlaced} / 破壊${avgWardsKilled} / ピンク${avgControlWards})`,
  };
}
