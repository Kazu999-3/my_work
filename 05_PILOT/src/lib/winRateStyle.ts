/**
 * SPEC 53: 全画面共通の勝率色・小数表記・ティア凡例ヘルパー。
 *
 * ルール:
 * - 50.0% 以上 = 緑 (emerald)
 * - 50.0% 未満 = 赤 (rose)
 * - 値なし / NaN = 灰 (zinc)
 */

export function getWinRateTextClass(winRate: number | null | undefined): string {
  if (typeof winRate !== 'number' || !Number.isFinite(winRate)) {
    return 'text-zinc-400';
  }
  return winRate >= 50 ? 'text-emerald-400' : 'text-rose-400';
}

export function getWinRateBadgeClass(winRate: number | null | undefined): string {
  if (typeof winRate !== 'number' || !Number.isFinite(winRate)) {
    return 'bg-zinc-900/70 text-zinc-400 border-zinc-700/70';
  }
  return winRate >= 50
    ? 'bg-emerald-950/45 text-emerald-300 border-emerald-700/60'
    : 'bg-rose-950/45 text-rose-300 border-rose-700/60';
}

/** 勝率を統一フォーマット（既定: 小数1桁）で整形する */
export function formatWinRate(winRate: number | null | undefined, digits: 0 | 1 = 1): string {
  if (typeof winRate !== 'number' || !Number.isFinite(winRate)) return '—';
  return `${winRate.toFixed(digits)}%`;
}

export const TIER_COLOR_LEGEND: { tier: string; label: string; badgeCls: string }[] = [
  { tier: 'S+', label: '最強 (T1)', badgeCls: 'bg-amber-500/20 text-amber-300 border-amber-500/50' },
  { tier: 'S', label: '強 (T1)', badgeCls: 'bg-amber-500/15 text-amber-300 border-amber-600/40' },
  { tier: 'A', label: '有力 (T2)', badgeCls: 'bg-emerald-500/15 text-emerald-300 border-emerald-600/40' },
  { tier: 'B', label: '標準 (T3)', badgeCls: 'bg-sky-500/15 text-sky-300 border-sky-600/40' },
  { tier: 'C', label: '控えめ (T4)', badgeCls: 'bg-zinc-800 text-zinc-300 border-zinc-700' },
  { tier: 'D', label: '不遇 (T5)', badgeCls: 'bg-rose-950/50 text-rose-300 border-rose-800/60' },
];
