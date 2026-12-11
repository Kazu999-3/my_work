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
