/**
 * 診断品質の判定（SPEC 78）。
 * 勝率の誤差（Wilson 95%信頼区間）と母数不足の表示文を決定的に返す。
 */

export const DIAGNOSIS_MIN_GAMES = 50;
export const CHAMPION_MIN_GAMES = 20;

const Z_95 = 1.96;

export interface WinRateInterval {
  games: number;
  wins: number;
  winRate: number | null;
  ciLow: number | null;
  ciHigh: number | null;
  /** 区間が50%を跨ぐ＝勝ち越し/負け越しを断定できない */
  inconclusive: boolean;
}

export function winRateInterval(games: number, wins: number): WinRateInterval {
  if (games <= 0) {
    return { games, wins, winRate: null, ciLow: null, ciHigh: null, inconclusive: true };
  }
  const p = wins / games;
  const z2 = Z_95 * Z_95;
  const denom = 1 + z2 / games;
  const center = (p + z2 / (2 * games)) / denom;
  const margin = (Z_95 * Math.sqrt((p * (1 - p)) / games + z2 / (4 * games * games))) / denom;
  const ciLow = Math.round(Math.max(0, center - margin) * 1000) / 10;
  const ciHigh = Math.round(Math.min(1, center + margin) * 1000) / 10;
  return {
    games,
    wins,
    winRate: Math.round(p * 1000) / 10,
    ciLow,
    ciHigh,
    inconclusive: ciLow <= 50 && ciHigh >= 50,
  };
}

export interface SampleAdequacy {
  adequate: boolean;
  games: number;
  required: number;
  /** あと何戦で成立するか（成立済みは0） */
  remaining: number;
  label: string;
}

export function overallAdequacy(games: number): SampleAdequacy {
  const remaining = Math.max(0, DIAGNOSIS_MIN_GAMES - games);
  return {
    adequate: remaining === 0,
    games,
    required: DIAGNOSIS_MIN_GAMES,
    remaining,
    label: remaining === 0
      ? `${games}戦で診断成立`
      : `参考値（${games}戦・あと${remaining}戦で診断成立）`,
  };
}

export function championAdequacy(games: number): SampleAdequacy {
  const remaining = Math.max(0, CHAMPION_MIN_GAMES - games);
  return {
    adequate: remaining === 0,
    games,
    required: CHAMPION_MIN_GAMES,
    remaining,
    label: remaining === 0 ? `${games}戦` : `${games}戦・参考値`,
  };
}

export function intervalLabel(iv: WinRateInterval): string {
  if (iv.winRate === null || iv.ciLow === null || iv.ciHigh === null) return 'データなし';
  const base = `勝率${iv.winRate}%（95%区間 ${iv.ciLow}〜${iv.ciHigh}%）`;
  return iv.inconclusive ? `${base}・断定できない` : base;
}
