/**
 * KTMデジタルトレカ Phase 1 (MVP) 純粋ロジック
 * - 選手実測スタッツからの ATK / DEF / SPD / CONDITION 算出
 * - パック開封抽選（1パック3枚 / 300コイン）
 * - 錬金フュージョン（同レア3枚 + 100コイン → 1ランク上確定）
 */

/** 管理者限定プレビューフラグ（全員公開時は false に変更するだけ） */
export const CARDS_ADMIN_ONLY = true;

export const CARD_PACK_COST = 300;
export const CARD_PACK_SIZE = 3;
export const CARD_FUSION_COST = 100;
export const CARD_FUSION_REQUIRED_COUNT = 3;

export const CARD_RARITIES = ['N', 'R', 'SR', 'SSR', 'UR'] as const;
export type CardRarity = (typeof CARD_RARITIES)[number];

export type CardCondition = 'hot' | 'normal' | 'cold';

export const RARITY_WEIGHTS: Record<CardRarity, number> = {
  N: 55,
  R: 27,
  SR: 12,
  SSR: 5,
  UR: 1,
};

export const FOIL_BASE_CHANCE = 0.1; // 10%

export const RARITY_ORDER: Record<CardRarity, number> = {
  N: 1,
  R: 2,
  SR: 3,
  SSR: 4,
  UR: 5,
};

export const NEXT_RARITY: Partial<Record<CardRarity, CardRarity>> = {
  N: 'R',
  R: 'SR',
  SR: 'SSR',
  SSR: 'UR',
};

export interface PlayerCardCatalogItem {
  playerId: number;
  playerName: string;
  mainRole: string;
  highestRank: string;
  mmr: number;
  totalGames: number;
  winRate: number;
  avgKda: number;
  atk: number;
  def: number;
  spd: number;
  overall: number;
  condition: CardCondition;
  recentWins: number;
  recentGames: number;
  /** 最多使用チャンピオン（トレカ背景のLoL公式アート用） */
  signatureChamp: string | null;
}

export interface UserCardRow {
  id?: number;
  owner_discord_id: string;
  player_id: number;
  player_name: string;
  rarity: CardRarity;
  is_foil: boolean;
  quantity: number;
  obtained_at?: string;
}

export interface DrawnCard {
  playerId: number;
  playerName: string;
  rarity: CardRarity;
  isFoil: boolean;
}

export interface MatchStatSample {
  isWin: boolean;
  kills: number | null;
  deaths: number | null;
  assists: number | null;
  damage: number | null;
  championName?: string | null;
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.round(val)));
}

/**
 * 選手の実測データ（MMR・直近試合スタッツ）からトレカ用ステータスを算出する純粋関数。
 */
export function computePlayerCardStats(input: {
  playerId: number;
  playerName: string;
  mainRole?: string | null;
  highestRank?: string | null;
  mmr?: number | null;
  matches: MatchStatSample[];
}): PlayerCardCatalogItem {
  const mmr = Number.isFinite(Number(input.mmr)) ? Number(input.mmr) : 1200;
  const matches = Array.isArray(input.matches) ? input.matches : [];
  const totalGames = matches.length;
  const wins = matches.filter((m) => m.isWin).length;
  const winRate = totalGames > 0 ? Math.round((wins / totalGames) * 100) : 50;

  let sumK = 0;
  let sumD = 0;
  let sumA = 0;
  let kdaCount = 0;
  let sumDmg = 0;
  let dmgCount = 0;
  const champCounts = new Map<string, number>();
  for (const m of matches) {
    if (m.kills != null && m.deaths != null && m.assists != null) {
      sumK += m.kills;
      sumD += m.deaths;
      sumA += m.assists;
      kdaCount++;
    }
    if (m.damage != null && m.damage > 0) {
      sumDmg += m.damage;
      dmgCount++;
    }
    const cname = typeof m.championName === 'string' ? m.championName.trim() : '';
    if (cname && cname !== 'Unknown' && cname !== '未選択') {
      champCounts.set(cname, (champCounts.get(cname) || 0) + 1);
    }
  }
  let signatureChamp: string | null = null;
  let maxChampCount = 0;
  for (const [cname, cnt] of champCounts.entries()) {
    if (cnt > maxChampCount) {
      maxChampCount = cnt;
      signatureChamp = cname;
    }
  }
  const avgKda = kdaCount > 0 ? Number(((sumK + sumA) / Math.max(1, sumD)).toFixed(2)) : 2.5;
  const avgDmg = dmgCount > 0 ? sumDmg / dmgCount : 18000;
  const avgDeaths = kdaCount > 0 ? sumD / kdaCount : 5.5;

  // MMR ベース (1000〜1900 → 45〜85)
  const mmrBase = ((mmr - 1000) / 900) * 40 + 45;
  // ATK: キャリー力（MMRベース + 与ダメージ + KDA）
  const atk = clamp(mmrBase + (avgDmg - 18000) / 1500 + (avgKda - 2.5) * 3.5, 35, 99);
  // DEF: 安定・耐久力（MMRベース + 低デス + 勝率）
  const def = clamp(mmrBase + (6 - avgDeaths) * 4 + (winRate - 50) * 0.25, 35, 99);
  // SPD: マクロ・活躍度（MMRベース + 勝率 + 場数ボーナス）
  const spd = clamp(mmrBase + (winRate - 50) * 0.35 + Math.min(8, totalGames * 0.3), 35, 99);
  const overall = clamp((atk + def + spd) / 3, 35, 99);

  // 直近5試合の調子（先頭が新しい順を想定）
  const recent = matches.slice(0, 5);
  const recentGames = recent.length;
  const recentWins = recent.filter((m) => m.isWin).length;
  let condition: CardCondition = 'normal';
  if (recentGames >= 3) {
    const recentRate = recentWins / recentGames;
    if (recentRate >= 0.7) condition = 'hot';
    else if (recentRate <= 0.3) condition = 'cold';
  }

  return {
    playerId: input.playerId,
    playerName: input.playerName,
    mainRole: (input.mainRole || 'ALL').toUpperCase(),
    highestRank: input.highestRank || 'UNRANKED',
    mmr: Math.round(mmr),
    totalGames,
    winRate,
    avgKda,
    atk,
    def,
    spd,
    overall,
    condition,
    recentWins,
    recentGames,
    signatureChamp,
  };
}

/** 0以上1未満の乱数からレアリティを1つ抽選する */
export function rollRarity(rng: () => number = Math.random): CardRarity {
  const total = CARD_RARITIES.reduce((acc, r) => acc + RARITY_WEIGHTS[r], 0);
  let cursor = rng() * total;
  for (const r of CARD_RARITIES) {
    cursor -= RARITY_WEIGHTS[r];
    if (cursor < 0) return r;
  }
  return 'N';
}

/** 選手プールから1パック（既定3枚）を抽選する */
export function drawCardPack(
  pool: Array<{ playerId: number; playerName: string }>,
  size: number = CARD_PACK_SIZE,
  rng: () => number = Math.random
): DrawnCard[] {
  if (!Array.isArray(pool) || pool.length === 0) return [];
  const results: DrawnCard[] = [];
  for (let i = 0; i < size; i++) {
    const picked = pool[Math.floor(rng() * pool.length)] || pool[0];
    const rarity = rollRarity(rng);
    const isFoil = rng() < FOIL_BASE_CHANCE;
    results.push({
      playerId: picked.playerId,
      playerName: picked.playerName,
      rarity,
      isFoil,
    });
  }
  return results;
}

/**
 * 錬金フュージョン: 指定レアリティから1ランク上のレアリティを返す（URは合成不可）。
 * 素材にFoilが含まれていた場合、Foil排出確率を引き上げる（10% → 40%）。
 */
export function resolveFusionResult(
  sourceRarity: CardRarity,
  pool: Array<{ playerId: number; playerName: string }>,
  hasFoilMaterial: boolean = false,
  rng: () => number = Math.random
): DrawnCard | null {
  const nextRarity = NEXT_RARITY[sourceRarity];
  if (!nextRarity || !Array.isArray(pool) || pool.length === 0) return null;
  const picked = pool[Math.floor(rng() * pool.length)] || pool[0];
  const foilChance = hasFoilMaterial ? 0.4 : FOIL_BASE_CHANCE;
  return {
    playerId: picked.playerId,
    playerName: picked.playerName,
    rarity: nextRarity,
    isFoil: rng() < foilChance,
  };
}
