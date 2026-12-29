/**
 * プレイヤーカルテ「今月の成長ハイライト（脱MMR依存）」純粋ロジック
 * - MMRの上下に左右されず、直近30日 vs 前30日（または今月のベスト実績）から
 *   ポジティブな成長・安定指標を最大3件抽出する。
 */

export interface GrowthMatchRecord {
  date?: string | null;
  role?: string | null;
  champion?: string | null;
  kills?: number | null;
  deaths?: number | null;
  assists?: number | null;
  isWin?: boolean;
}

export interface GrowthHighlightItem {
  id: string;
  badge: string;
  title: string;
  detail: string;
  tone: 'emerald' | 'sky' | 'amber' | 'violet';
}

export interface MonthlyGrowthReport {
  recentGames: number;
  prevGames: number;
  highlights: GrowthHighlightItem[];
}

function safeNum(v: unknown): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

function summarizeBucket(rows: GrowthMatchRecord[]) {
  const games = rows.length;
  if (games === 0) {
    return { games: 0, wins: 0, winRate: 0, avgDeaths: 0, avgKda: 0, topChamp: null as null | { name: string; games: number; wins: number; winRate: number } };
  }
  let wins = 0;
  let sumK = 0;
  let sumD = 0;
  let sumA = 0;
  const champMap = new Map<string, { games: number; wins: number }>();

  for (const r of rows) {
    if (r.isWin) wins++;
    sumK += safeNum(r.kills);
    sumD += safeNum(r.deaths);
    sumA += safeNum(r.assists);
    const c = (r.champion || '').trim();
    if (c && c !== 'Unknown') {
      const prev = champMap.get(c) || { games: 0, wins: 0 };
      prev.games += 1;
      if (r.isWin) prev.wins += 1;
      champMap.set(c, prev);
    }
  }

  let topChamp: { name: string; games: number; wins: number; winRate: number } | null = null;
  for (const [name, v] of champMap.entries()) {
    if (!topChamp || v.games > topChamp.games || (v.games === topChamp.games && v.wins > topChamp.wins)) {
      topChamp = { name, games: v.games, wins: v.wins, winRate: Math.round((v.wins / v.games) * 100) };
    }
  }

  const avgDeaths = Number((sumD / games).toFixed(1));
  const avgKda = Number(((sumK + sumA) / Math.max(1, sumD)).toFixed(2));
  const winRate = Math.round((wins / games) * 100);
  return { games, wins, winRate, avgDeaths, avgKda, topChamp };
}

/**
 * 試合履歴から直近30日 vs 前30日の成長ハイライトを最大3件算出する。
 */
export function computeMonthlyGrowthHighlights(
  history: GrowthMatchRecord[],
  nowMs: number = Date.now()
): MonthlyGrowthReport {
  const valid = (history || []).filter((h) => h && h.date && Number.isFinite(new Date(h.date).getTime()));
  const day30 = 30 * 24 * 60 * 60 * 1000;
  const recentCutoff = nowMs - day30;
  const prevCutoff = nowMs - day30 * 2;

  const recentRows = valid.filter((h) => new Date(h.date!).getTime() >= recentCutoff);
  const prevRows = valid.filter((h) => {
    const t = new Date(h.date!).getTime();
    return t >= prevCutoff && t < recentCutoff;
  });

  const recent = summarizeBucket(recentRows);
  const prev = summarizeBucket(prevRows);
  const highlights: GrowthHighlightItem[] = [];

  if (recent.games === 0) {
    return { recentGames: 0, prevGames: prev.games, highlights: [] };
  }

  // 1. 平均デス数の改善（先月比で0.3以上減少）
  if (prev.games >= 2 && recent.games >= 2) {
    const deathDiff = Number((prev.avgDeaths - recent.avgDeaths).toFixed(1));
    if (deathDiff >= 0.3) {
      highlights.push({
        id: 'deaths_down',
        badge: '安定感UP',
        title: `平均デス -${deathDiff} 減少`,
        detail: `先月 ${prev.avgDeaths} → 今月 ${recent.avgDeaths}（無理なデスが減っています）`,
        tone: 'emerald',
      });
    }

    // 2. KDAの改善（先月比で+0.2以上上昇）
    const kdaDiff = Number((recent.avgKda - prev.avgKda).toFixed(2));
    if (kdaDiff >= 0.2) {
      highlights.push({
        id: 'kda_up',
        badge: '貢献度UP',
        title: `平均KDA +${kdaDiff.toFixed(2)} 上昇`,
        detail: `先月 ${prev.avgKda.toFixed(2)} → 今月 ${recent.avgKda.toFixed(2)}（キル関与と生存の質が向上）`,
        tone: 'sky',
      });
    }

    // 3. 勝率の改善（先月比+5%以上）
    const wrDiff = recent.winRate - prev.winRate;
    if (wrDiff >= 5) {
      highlights.push({
        id: 'winrate_up',
        badge: '勝率UP',
        title: `勝率 +${wrDiff}% アップ`,
        detail: `先月 ${prev.winRate}% → 今月 ${recent.winRate}%（${recent.wins}勝${recent.games - recent.wins}敗）`,
        tone: 'amber',
      });
    }
  }

  // 4. 得意チャンプの好調（直近30日で2戦以上・勝率50%以上）
  if (highlights.length < 3 && recent.topChamp && recent.topChamp.games >= 2 && recent.topChamp.winRate >= 50) {
    highlights.push({
      id: 'top_champ',
      badge: '主力好調',
      title: `${recent.topChamp.name} 勝率 ${recent.topChamp.winRate}%`,
      detail: `今月 ${recent.topChamp.games}戦 ${recent.topChamp.wins}勝（軸になるチャンプが育っています）`,
      tone: 'violet',
    });
  }

  // 5. フォールバック（先月データがない・数値が横ばいでも「今月のベスト実績」を必ずポジティブに提示）
  if (highlights.length < 3) {
    let bestKdaRow: GrowthMatchRecord | null = null;
    let bestKdaVal = -1;
    for (const r of recentRows) {
      const kda = (safeNum(r.kills) + safeNum(r.assists)) / Math.max(1, safeNum(r.deaths));
      if (kda > bestKdaVal) {
        bestKdaVal = kda;
        bestKdaRow = r;
      }
    }
    if (bestKdaRow && bestKdaVal >= 2.0) {
      highlights.push({
        id: 'best_game',
        badge: '今月ベスト',
        title: `${bestKdaRow.champion || '得意チャンプ'} で KDA ${bestKdaVal.toFixed(1)}`,
        detail: `${safeNum(bestKdaRow.kills)}/${safeNum(bestKdaRow.deaths)}/${safeNum(bestKdaRow.assists)} の好パフォーマンスを記録`,
        tone: 'sky',
      });
    }
  }

  if (highlights.length < 3) {
    highlights.push({
      id: 'active_streak',
      badge: '継続プレイ',
      title: `直近30日で ${recent.games}試合 参戦`,
      detail: `平均デス ${recent.avgDeaths} ／ 平均KDA ${recent.avgKda.toFixed(2)}（場数がそのまま実力になります）`,
      tone: 'emerald',
    });
  }

  return {
    recentGames: recent.games,
    prevGames: prev.games,
    highlights: highlights.slice(0, 3),
  };
}
