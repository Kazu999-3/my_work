export const RANK_TIERS: Record<string, number> = {
  IRON: 1,
  BRONZE: 2,
  SILVER: 3,
  GOLD: 4,
  PLATINUM: 5,
  EMERALD: 6,
  DIAMOND: 7,
  MASTER: 8,
  GRANDMASTER: 9,
  CHALLENGER: 10,
};

export function getRankTier(rankStr: string | null | undefined): number | null {
  if (!rankStr) return null;
  const u = rankStr.toUpperCase();
  for (const [k, v] of Object.entries(RANK_TIERS)) {
    if (u.includes(k)) return v;
  }
  return null;
}
