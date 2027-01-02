export interface MyChampionWinRate {
  games: number;
  wins: number;
  losses: number;
  winRate: number;
}

export interface SoloqMatchWinRow {
  champion: string | null;
  win: boolean | null;
}

/**
 * soloq_match_history の行配列からチャンピオン別の試合数・勝敗・勝率を集計する。
 * キーはチャンピオンIDの小文字（例: "leesin", "jarvaniv"）。
 */
export function aggregateMyChampionWinRates(
  rows: SoloqMatchWinRow[] | null | undefined
): Record<string, MyChampionWinRate> {
  if (!Array.isArray(rows) || rows.length === 0) return {};

  const acc = new Map<string, { games: number; wins: number }>();
  for (const r of rows) {
    const rawChamp = String(r?.champion || '').trim();
    if (!rawChamp) continue;
    const key = rawChamp.toLowerCase();
    const cur = acc.get(key) || { games: 0, wins: 0 };
    cur.games += 1;
    if (r?.win) cur.wins += 1;
    acc.set(key, cur);
  }

  const out: Record<string, MyChampionWinRate> = {};
  for (const [key, v] of acc.entries()) {
    const winRate = v.games > 0 ? Math.round((v.wins / v.games) * 1000) / 10 : 0;
    out[key] = {
      games: v.games,
      wins: v.wins,
      losses: v.games - v.wins,
      winRate,
    };
  }
  return out;
}

/**
 * チャンピオンID（例: "LeeSin"）から自分の勝率レコードを安全に引く。
 * Riot API の表記揺れ（"FiddleSticks" / "Wukong" 等）も吸収する。
 */
export function lookupMyChampionWinRate(
  map: Record<string, MyChampionWinRate> | null | undefined,
  champId: string | null | undefined
): MyChampionWinRate | null {
  if (!map || !champId) return null;
  const lower = champId.trim().toLowerCase();
  if (map[lower]) return map[lower];
  if (lower === 'monkeyking' && map['wukong']) return map['wukong'];
  if (lower === 'fiddlesticks' && map['fiddlesticks']) return map['fiddlesticks'];
  return null;
}
