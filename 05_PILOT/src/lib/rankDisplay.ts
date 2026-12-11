/**
 * SPEC 54: 英語ランク表記・内部LP数値（absLp）を利用者向けの日本語ランク表記へ変換するヘルパー
 * 例: "EMERALD IV" -> "エメラルドIV", "GOLD IV 77LP" -> "ゴールドIV 77LP", 1277 -> "ゴールドIV 77LP"
 */

const TIER_JA_MAP: Record<string, string> = {
  IRON: 'アイアン',
  BRONZE: 'ブロンズ',
  SILVER: 'シルバー',
  GOLD: 'ゴールド',
  PLATINUM: 'プラチナ',
  EMERALD: 'エメラルド',
  DIAMOND: 'ダイアモンド',
  MASTER: 'マスター',
  GRANDMASTER: 'グランドマスター',
  CHALLENGER: 'チャレンジャー',
  UNRANKED: 'アンランク',
};

const TIER_ORDER = ['IRON', 'BRONZE', 'SILVER', 'GOLD', 'PLATINUM', 'EMERALD', 'DIAMOND'] as const;
const DIV_ORDER = ['IV', 'III', 'II', 'I'] as const;

export function formatRankJa(raw?: string | null): string {
  if (!raw) return '';
  let result = String(raw).trim();
  for (const [en, ja] of Object.entries(TIER_JA_MAP)) {
    const re = new RegExp(`\\b${en}\\b`, 'gi');
    result = result.replace(re, ja);
  }
  // "エメラルド IV" -> "エメラルドIV" のようにティアとディビジョンの空白を詰めて見やすくする
  result = result.replace(/(アイアン|ブロンズ|シルバー|ゴールド|プラチナ|エメラルド|ダイアモンド)\s+(IV|III|II|I)\b/g, '$1$2');
  return result;
}

export function formatAbsLpToRankJa(absLp: number, rankLabel?: string | null): string {
  if (rankLabel && rankLabel.trim()) {
    return formatRankJa(rankLabel);
  }
  if (!Number.isFinite(absLp) || absLp < 0) {
    return `${absLp}LP`;
  }
  const rounded = Math.round(absLp);
  if (rounded >= 2800) {
    return `マスター ${rounded - 2800}LP`;
  }
  const tierIdx = Math.min(TIER_ORDER.length - 1, Math.floor(rounded / 400));
  const remInTier = rounded - tierIdx * 400;
  const divIdx = Math.min(3, Math.floor(remInTier / 100));
  const lp = remInTier - divIdx * 100;
  const tierJa = TIER_JA_MAP[TIER_ORDER[tierIdx]];
  return `${tierJa}${DIV_ORDER[divIdx]} ${lp}LP`;
}
