/**
 * 4. 対面JG別の勝率・指標
 * 対面ジャングラーごとの戦績（勝率）と序盤15分以内の被キル率を決定的に集計する純粋関数モジュール。
 */

export interface JgMatchupSample {
  matchId: string;
  enemyJgChampion: string | null | undefined;
  isWin: boolean;
  /** 序盤15分以内の総デス数 */
  earlyDeaths15m: number;
  /** 序盤15分以内に敵JGにキルされた回数 */
  earlyKilledByEnemyJg15m: number;
  /** 15分時点のゴールド差（任意） */
  goldDiff15m?: number | null;
}

export interface EnemyJgMatchupStat {
  enemyChampion: string;
  games: number;
  wins: number;
  losses: number;
  winRate: number;
  /** 序盤15分以内に1回以上デスした試合の割合 (%) */
  earlyDeathMatchRate: number;
  /** 序盤15分以内の平均デス数 */
  avgEarlyDeaths15m: number;
  /** 序盤15分以内に敵JGにキルされた試合の割合 (%) */
  earlyKilledByJgMatchRate: number;
  avgGoldDiff15m: number | null;
  summaryLine: string;
}

export interface JgMatchupStatsReport {
  hasData: boolean;
  totalGames: number;
  stats: EnemyJgMatchupStat[];
  summaryLine: string;
}

export function aggregateEnemyJgMatchups(samples: JgMatchupSample[]): JgMatchupStatsReport {
  const valid = samples.filter(
    (s) => typeof s.enemyJgChampion === 'string' && s.enemyJgChampion.trim().length > 0,
  );

  if (valid.length === 0) {
    return {
      hasData: false,
      totalGames: 0,
      stats: [],
      summaryLine: '対面JG別戦績: データなし',
    };
  }

  const byEnemy = new Map<string, JgMatchupSample[]>();
  for (const s of valid) {
    const key = s.enemyJgChampion!.trim();
    const list = byEnemy.get(key) ?? [];
    list.push(s);
    byEnemy.set(key, list);
  }

  const stats: EnemyJgMatchupStat[] = [];
  for (const [enemyChampion, list] of byEnemy.entries()) {
    const games = list.length;
    const wins = list.filter((x) => x.isWin).length;
    const losses = games - wins;
    const winRate = Math.round((wins / games) * 100);
    const earlyDeathMatches = list.filter((x) => x.earlyDeaths15m > 0).length;
    const earlyDeathMatchRate = Math.round((earlyDeathMatches / games) * 100);
    const avgEarlyDeaths15m = Number(
      (list.reduce((a, x) => a + x.earlyDeaths15m, 0) / games).toFixed(2),
    );
    const earlyKilledByJgMatches = list.filter((x) => x.earlyKilledByEnemyJg15m > 0).length;
    const earlyKilledByJgMatchRate = Math.round((earlyKilledByJgMatches / games) * 100);

    const goldDiffs = list
      .map((x) => x.goldDiff15m)
      .filter((g): g is number => typeof g === 'number' && Number.isFinite(g));
    const avgGoldDiff15m =
      goldDiffs.length > 0
        ? Math.round(goldDiffs.reduce((a, b) => a + b, 0) / goldDiffs.length)
        : null;

    const gdText =
      avgGoldDiff15m != null
        ? ` / 15mG差 ${avgGoldDiff15m >= 0 ? '+' : ''}${avgGoldDiff15m}`
        : '';

    stats.push({
      enemyChampion,
      games,
      wins,
      losses,
      winRate,
      earlyDeathMatchRate,
      avgEarlyDeaths15m,
      earlyKilledByJgMatchRate,
      avgGoldDiff15m,
      summaryLine: `vs ${enemyChampion}: ${wins}勝${losses}敗 (${winRate}%) / 序盤被キル率 ${earlyDeathMatchRate}% (対JG ${earlyKilledByJgMatchRate}%, 平均${avgEarlyDeaths15m}デス)${gdText}`,
    });
  }

  stats.sort((a, b) => b.games - a.games || a.winRate - b.winRate);

  return {
    hasData: true,
    totalGames: valid.length,
    stats,
    summaryLine: `対面JG別戦績: 計${valid.length}戦 (${stats.length}種) / 最多対面 ${stats[0].enemyChampion} (${stats[0].winRate}%)`,
  };
}
