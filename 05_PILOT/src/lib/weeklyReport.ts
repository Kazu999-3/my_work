/**
 * Pilot 指示文34: 週間レポートカード用の純粋集計ロジック。
 *
 * - 週の区切りは JST 月曜 00:00:00 始まり。
 * - soloq_match_history（ソロキューのみ）から今週・先週の成績とチャンピオン別成績を集計。
 * - soloq_lp_history から今週（月〜日）の日別LP推移と今週LP増減・目標までの残り・到達見込みを算出。
 *   スナップショットが無い日は null のまま保持し、補完・捏造を行わない。
 */

const JST_OFFSET_MS = 9 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

const TIER_BASE: Record<string, number> = {
  IRON: 0,
  BRONZE: 400,
  SILVER: 800,
  GOLD: 1200,
  PLATINUM: 1600,
  EMERALD: 2000,
  DIAMOND: 2400,
  MASTER: 2800,
  GRANDMASTER: 2800,
  CHALLENGER: 2800,
};
const DIV_OFFSET: Record<string, number> = { IV: 0, III: 100, II: 200, I: 300 };
const APEX = new Set(['MASTER', 'GRANDMASTER', 'CHALLENGER']);

export interface JstWeekRange {
  thisWeekStartIso: string;
  thisWeekStartMs: number;
  thisWeekStartDate: string; // YYYY-MM-DD (月曜)
  thisWeekEndDate: string;   // YYYY-MM-DD (日曜)
  lastWeekStartIso: string;
  lastWeekStartMs: number;
  lastWeekStartDate: string;
  thisWeekDates: { date: string; dayLabel: string }[];
}

export interface SoloqMatchRow {
  game_start_timestamp: string;
  win: boolean;
  champion: string | null;
  kills: number | null;
  deaths: number | null;
  assists: number | null;
}

export interface WeekPerformance {
  games: number;
  wins: number;
  losses: number;
  winRate: number | null;
  avgKda: number | null;
  avgKills: number | null;
  avgDeaths: number | null;
  avgAssists: number | null;
}

export interface WeeklyChampionStat {
  champion: string;
  games: number;
  wins: number;
  losses: number;
  winRate: number;
}

export interface WeeklyMatchSummary {
  thisWeek: WeekPerformance;
  lastWeek: WeekPerformance;
  diff: {
    games: number;
    winRate: number | null;
    avgKda: number | null;
  };
  champions: WeeklyChampionStat[];
}

export interface LpHistoryRow {
  snapshot_date: string;
  abs_lp: number;
  tier?: string | null;
  division?: string | null;
  lp?: number | null;
}

export interface DailyLpPoint {
  date: string;
  dayLabel: string;
  absLp: number | null;
  rankLabel: string | null;
}

export interface WeeklyRankProgress {
  currentRankLabel: string | null;
  currentAbsLp: number | null;
  weeklyLpDelta: number | null;
  weeklyLpBaseDate: string | null;
  weeklyLpLatestDate: string | null;
  dailyPoints: DailyLpPoint[];
  targetTierLabel: string;
  targetAbsLp: number | null;
  remainingLp: number | null;
  projection: {
    reached: boolean;
    lpPerDay: number | null;
    days: number | null;
    reachDate: string | null;
    gamesNeeded: number | null;
    insufficientTrend: boolean;
  } | null;
}

export function toAbsLp(tier: string, division?: string | null, lp: number = 0): number | null {
  const t = (tier || '').trim().toUpperCase();
  const base = TIER_BASE[t];
  if (base === undefined) return null;
  if (APEX.has(t)) return base + (Number(lp) || 0);
  const div = (division || 'IV').trim().toUpperCase();
  const offset = DIV_OFFSET[div] ?? 0;
  return base + offset + (Number(lp) || 0);
}

export function parseTargetTierToAbsLp(rawTargetTier: string | null | undefined): { label: string; absLp: number | null } {
  const raw = String(rawTargetTier || '').trim();
  if (!raw) return { label: '未設定', absLp: null };
  const parts = raw.toUpperCase().split(/\s+/).filter(Boolean);
  const tier = parts[0];
  const div = parts[1] || 'IV';
  const absLp = toAbsLp(tier, div, 0);
  if (absLp === null) return { label: raw, absLp: null };
  const label = APEX.has(tier) ? tier : `${tier} ${div}`;
  return { label, absLp };
}

function formatJstYmd(jstDateObj: Date): string {
  const y = jstDateObj.getUTCFullYear();
  const m = String(jstDateObj.getUTCMonth() + 1).padStart(2, '0');
  const d = String(jstDateObj.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * 指定日時（既定は現在）を JST 月曜始まりで解釈し、今週・先週の境界と今週7日間の日付を返す。
 */
export function getJstWeekRange(now: Date = new Date()): JstWeekRange {
  const jstNow = new Date(now.getTime() + JST_OFFSET_MS);
  const dow = jstNow.getUTCDay(); // 0=日, 1=月, ..., 6=土
  const diffFromMonday = (dow + 6) % 7;

  const mondayJst = new Date(
    Date.UTC(jstNow.getUTCFullYear(), jstNow.getUTCMonth(), jstNow.getUTCDate() - diffFromMonday, 0, 0, 0, 0),
  );
  const thisWeekStartMs = mondayJst.getTime() - JST_OFFSET_MS;
  const lastWeekStartMs = thisWeekStartMs - 7 * DAY_MS;
  const lastMondayJst = new Date(mondayJst.getTime() - 7 * DAY_MS);
  const sundayJst = new Date(mondayJst.getTime() + 6 * DAY_MS);

  const DAY_LABELS = ['月', '火', '水', '木', '金', '土', '日'];
  const thisWeekDates = DAY_LABELS.map((dayLabel, idx) => ({
    date: formatJstYmd(new Date(mondayJst.getTime() + idx * DAY_MS)),
    dayLabel,
  }));

  return {
    thisWeekStartIso: new Date(thisWeekStartMs).toISOString(),
    thisWeekStartMs,
    thisWeekStartDate: formatJstYmd(mondayJst),
    thisWeekEndDate: formatJstYmd(sundayJst),
    lastWeekStartIso: new Date(lastWeekStartMs).toISOString(),
    lastWeekStartMs,
    lastWeekStartDate: formatJstYmd(lastMondayJst),
    thisWeekDates,
  };
}

function computePerformance(rows: SoloqMatchRow[]): WeekPerformance {
  if (rows.length === 0) {
    return {
      games: 0,
      wins: 0,
      losses: 0,
      winRate: null,
      avgKda: null,
      avgKills: null,
      avgDeaths: null,
      avgAssists: null,
    };
  }

  let wins = 0;
  let sumK = 0;
  let sumD = 0;
  let sumA = 0;
  let kdaCount = 0;

  for (const r of rows) {
    if (r.win) wins += 1;
    if (typeof r.kills === 'number' && typeof r.deaths === 'number' && typeof r.assists === 'number') {
      sumK += r.kills;
      sumD += r.deaths;
      sumA += r.assists;
      kdaCount += 1;
    }
  }

  const games = rows.length;
  const losses = games - wins;
  const winRate = Number(((wins / games) * 100).toFixed(1));
  const avgKda = kdaCount > 0 ? Number(((sumK + sumA) / Math.max(1, sumD)).toFixed(2)) : null;

  return {
    games,
    wins,
    losses,
    winRate,
    avgKda,
    avgKills: kdaCount > 0 ? Number((sumK / kdaCount).toFixed(1)) : null,
    avgDeaths: kdaCount > 0 ? Number((sumD / kdaCount).toFixed(1)) : null,
    avgAssists: kdaCount > 0 ? Number((sumA / kdaCount).toFixed(1)) : null,
  };
}

/**
 * soloq_match_history の行から、今週・先週のソロQ成績・先週比・今週のチャンピオン別成績を集計する。
 */
export function summarizeWeeklyMatches(
  rows: SoloqMatchRow[],
  thisWeekStartMs: number,
  lastWeekStartMs: number,
): WeeklyMatchSummary {
  const thisWeekRows: SoloqMatchRow[] = [];
  const lastWeekRows: SoloqMatchRow[] = [];

  for (const row of rows) {
    const ts = new Date(row.game_start_timestamp).getTime();
    if (!Number.isFinite(ts)) continue;
    if (ts >= thisWeekStartMs) {
      thisWeekRows.push(row);
    } else if (ts >= lastWeekStartMs && ts < thisWeekStartMs) {
      lastWeekRows.push(row);
    }
  }

  const thisWeek = computePerformance(thisWeekRows);
  const lastWeek = computePerformance(lastWeekRows);

  const champMap = new Map<string, { games: number; wins: number }>();
  for (const r of thisWeekRows) {
    const champ = (r.champion || 'Unknown').trim() || 'Unknown';
    const cur = champMap.get(champ) || { games: 0, wins: 0 };
    cur.games += 1;
    if (r.win) cur.wins += 1;
    champMap.set(champ, cur);
  }

  const champions: WeeklyChampionStat[] = Array.from(champMap.entries())
    .map(([champion, s]) => ({
      champion,
      games: s.games,
      wins: s.wins,
      losses: s.games - s.wins,
      winRate: Number(((s.wins / s.games) * 100).toFixed(1)),
    }))
    .sort((a, b) => b.games - a.games || b.winRate - a.winRate);

  return {
    thisWeek,
    lastWeek,
    diff: {
      games: thisWeek.games - lastWeek.games,
      winRate:
        thisWeek.winRate !== null && lastWeek.winRate !== null
          ? Number((thisWeek.winRate - lastWeek.winRate).toFixed(1))
          : null,
      avgKda:
        thisWeek.avgKda !== null && lastWeek.avgKda !== null
          ? Number((thisWeek.avgKda - lastWeek.avgKda).toFixed(2))
          : null,
    },
    champions,
  };
}

/**
 * soloq_lp_history・現在ランク・目標ティアから、今週の日別LP推移（欠損日はnull）・
 * 今週LP増減・目標までの残りLP・到達見込み（RankGoalCardと同等式）を算出する。
 */
export function summarizeWeeklyLpProgress(params: {
  lpRows: LpHistoryRow[];
  weekRange: JstWeekRange;
  currentRankLabel: string | null;
  currentAbsLp: number | null;
  targetTierRaw: string;
  now?: Date;
}): WeeklyRankProgress {
  const { lpRows, weekRange, currentRankLabel, currentAbsLp, targetTierRaw, now = new Date() } = params;

  const sorted = [...lpRows]
    .filter((r) => r && r.snapshot_date && Number.isFinite(Number(r.abs_lp)))
    .map((r) => ({
      snapshot_date: r.snapshot_date,
      abs_lp: Number(r.abs_lp),
      tier: r.tier || null,
      division: r.division || null,
      lp: typeof r.lp === 'number' ? r.lp : null,
    }))
    .sort((a, b) => a.snapshot_date.localeCompare(b.snapshot_date));

  const byDate = new Map(sorted.map((r) => [r.snapshot_date, r]));

  // 今週7日間（月〜日）の実測値のみを配置（無い日は null で補完しない）
  const dailyPoints: DailyLpPoint[] = weekRange.thisWeekDates.map(({ date, dayLabel }) => {
    const rec = byDate.get(date);
    if (!rec) return { date, dayLabel, absLp: null, rankLabel: null };
    const rankLabel =
      rec.tier && rec.division && rec.lp !== null
        ? `${rec.tier} ${rec.division} (${rec.lp}LP)`
        : rec.tier && rec.lp !== null
        ? `${rec.tier} (${rec.lp}LP)`
        : `${rec.abs_lp}`;
    return {
      date,
      dayLabel,
      absLp: rec.abs_lp,
      rankLabel,
    };
  });

  // 今週LP増減の算出
  const inWeek = sorted.filter(
    (r) => r.snapshot_date >= weekRange.thisWeekStartDate && r.snapshot_date <= weekRange.thisWeekEndDate,
  );
  const beforeWeek = sorted.filter((r) => r.snapshot_date < weekRange.thisWeekStartDate);

  let weeklyLpDelta: number | null = null;
  let weeklyLpBaseDate: string | null = null;
  let weeklyLpLatestDate: string | null = null;

  if (inWeek.length >= 2) {
    const first = inWeek[0];
    const last = inWeek[inWeek.length - 1];
    weeklyLpDelta = last.abs_lp - first.abs_lp;
    weeklyLpBaseDate = first.snapshot_date;
    weeklyLpLatestDate = last.snapshot_date;
  } else if (inWeek.length === 1 && beforeWeek.length >= 1) {
    const prev = beforeWeek[beforeWeek.length - 1];
    const last = inWeek[0];
    weeklyLpDelta = last.abs_lp - prev.abs_lp;
    weeklyLpBaseDate = prev.snapshot_date;
    weeklyLpLatestDate = last.snapshot_date;
  }

  const parsedTarget = parseTargetTierToAbsLp(targetTierRaw);
  const effectiveCurrentAbs =
    currentAbsLp !== null
      ? currentAbsLp
      : sorted.length > 0
      ? sorted[sorted.length - 1].abs_lp
      : null;

  const remainingLp =
    parsedTarget.absLp !== null && effectiveCurrentAbs !== null
      ? parsedTarget.absLp - effectiveCurrentAbs
      : null;

  // 到達見込み（RankGoalCard / /api/coach/goal と同一の傾き計算）
  let projection: WeeklyRankProgress['projection'] = null;
  if (remainingLp !== null) {
    let lpPerDay: number | null = null;
    if (sorted.length >= 2) {
      const first = sorted[0];
      const last = sorted[sorted.length - 1];
      const daySpan = Math.max(
        1,
        Math.round((new Date(last.snapshot_date).getTime() - new Date(first.snapshot_date).getTime()) / DAY_MS),
      );
      lpPerDay = Number(((last.abs_lp - first.abs_lp) / daySpan).toFixed(1));
    }

    if (remainingLp <= 0) {
      projection = {
        reached: true,
        lpPerDay,
        days: 0,
        reachDate: null,
        gamesNeeded: 0,
        insufficientTrend: false,
      };
    } else if (lpPerDay !== null && lpPerDay > 0) {
      const days = Math.ceil(remainingLp / lpPerDay);
      projection = {
        reached: false,
        lpPerDay,
        days,
        reachDate: new Date(now.getTime() + days * DAY_MS).toISOString().slice(0, 10),
        gamesNeeded: Math.ceil(remainingLp / 20),
        insufficientTrend: false,
      };
    } else {
      projection = {
        reached: false,
        lpPerDay,
        days: null,
        reachDate: null,
        gamesNeeded: Math.ceil(remainingLp / 20),
        insufficientTrend: true,
      };
    }
  }

  return {
    currentRankLabel,
    currentAbsLp: effectiveCurrentAbs,
    weeklyLpDelta,
    weeklyLpBaseDate,
    weeklyLpLatestDate,
    dailyPoints,
    targetTierLabel: parsedTarget.label,
    targetAbsLp: parsedTarget.absLp,
    remainingLp,
    projection,
  };
}
