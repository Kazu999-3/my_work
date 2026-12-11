/**
 * SPEC 55: 成長判定（効果量 / Cohen's d）
 * 直近N試合 vs その前N試合を「平均差 ÷ 合算標準偏差」の効果量で比較する純粋関数モジュール。
 * - 片側8試合未満: データ不足
 * - 効果量 > +0.25: 成長
 * - 効果量 < -0.25: 悪化
 * - -0.25 〜 +0.25: 停滞
 * - 低いほど良い指標（デス数など）は符号反転して判定
 */

export const GROWTH_DEFAULT_WINDOW = 10;
export const GROWTH_MIN_SIDE_GAMES = 8;
export const GROWTH_EFFECT_THRESHOLD = 0.25;

export type GrowthStatus = 'growing' | 'stagnant' | 'declining' | 'insufficient';

export interface GrowthMatchSample {
  win: boolean;
  kills: number;
  deaths: number;
  assists: number;
  gameDuration: number; // seconds
  visionScore: number;
  totalMinionsKilled: number;
  neutralMinionsKilled: number;
  teamKills: number;
  turretTakedowns?: number | null;
}

export interface GrowthMetricResult {
  key: string;
  label: string;
  unit: string;
  lowerIsBetter: boolean;
  status: GrowthStatus;
  statusLabel: string;
  effectSize: number | null;
  recentMean: number | null;
  previousMean: number | null;
  recentCount: number;
  previousCount: number;
  digits: number;
}

export interface GrowthAssessmentReport {
  windowSize: number;
  minSideGames: number;
  threshold: number;
  totalMatchesAvailable: number;
  recentGamesCount: number;
  previousGamesCount: number;
  metrics: GrowthMetricResult[];
  summary: {
    growingCount: number;
    stagnantCount: number;
    decliningCount: number;
    insufficientCount: number;
  };
}

function roundTo(val: number, digits: number): number {
  const f = 10 ** digits;
  return Math.round(val * f) / f;
}

function mean(values: number[]): number {
  return values.reduce((a, b) => a + b, 0) / values.length;
}

function sampleVariance(values: number[], avg: number): number {
  if (values.length < 2) return 0;
  const sq = values.reduce((acc, v) => acc + (v - avg) ** 2, 0);
  return sq / (values.length - 1);
}

/**
 * 2群（直近群・前期群）から効果量（Cohen's d）と判定を算出する
 */
export function evaluateMetricEffectSize(params: {
  key: string;
  label: string;
  unit: string;
  lowerIsBetter: boolean;
  digits: number;
  recentValues: number[];
  previousValues: number[];
  minSideGames?: number;
  threshold?: number;
}): GrowthMetricResult {
  const {
    key,
    label,
    unit,
    lowerIsBetter,
    digits,
    recentValues,
    previousValues,
    minSideGames = GROWTH_MIN_SIDE_GAMES,
    threshold = GROWTH_EFFECT_THRESHOLD,
  } = params;

  const n1 = recentValues.length;
  const n2 = previousValues.length;
  const recentMean = n1 > 0 ? roundTo(mean(recentValues), digits) : null;
  const previousMean = n2 > 0 ? roundTo(mean(previousValues), digits) : null;

  if (n1 < minSideGames || n2 < minSideGames) {
    return {
      key,
      label,
      unit,
      lowerIsBetter,
      status: 'insufficient',
      statusLabel: 'データ不足',
      effectSize: null,
      recentMean,
      previousMean,
      recentCount: n1,
      previousCount: n2,
      digits,
    };
  }

  const m1 = mean(recentValues);
  const m2 = mean(previousValues);
  const v1 = sampleVariance(recentValues, m1);
  const v2 = sampleVariance(previousValues, m2);
  const pooledVar = ((n1 - 1) * v1 + (n2 - 1) * v2) / Math.max(1, n1 + n2 - 2);
  const pooledSd = Math.sqrt(Math.max(0, pooledVar));

  let rawD = 0;
  if (pooledSd > 1e-9) {
    rawD = (m1 - m2) / pooledSd;
  } else if (Math.abs(m1 - m2) > 1e-9) {
    rawD = m1 > m2 ? 1 : -1;
  }

  // 低いほど良い指標（デス数など）は符号を反転して「改善がプラス」になるよう揃える
  const d = roundTo(lowerIsBetter ? -rawD : rawD, 2);

  let status: GrowthStatus = 'stagnant';
  let statusLabel = '停滞';
  if (d > threshold) {
    status = 'growing';
    statusLabel = '成長';
  } else if (d < -threshold) {
    status = 'declining';
    statusLabel = '悪化';
  }

  return {
    key,
    label,
    unit,
    lowerIsBetter,
    status,
    statusLabel,
    effectSize: d,
    recentMean,
    previousMean,
    recentCount: n1,
    previousCount: n2,
    digits,
  };
}

/**
 * 最新順の試合配列から「直近N試合 vs その前N試合」の成長判定レポートを作成する
 */
export function calculateGrowthAssessment(
  matchesNewestFirst: GrowthMatchSample[],
  windowSize: number = GROWTH_DEFAULT_WINDOW,
  role?: string,
): GrowthAssessmentReport {
  const recent = matchesNewestFirst.slice(0, windowSize);
  const previous = matchesNewestFirst.slice(windowSize, windowSize * 2);
  const isSupport = (role || '').toUpperCase() === 'UTILITY' || (role || '').toUpperCase() === 'SUPPORT';

  const extract = (list: GrowthMatchSample[], fn: (m: GrowthMatchSample) => number | null): number[] =>
    list.map(fn).filter((v): v is number => v !== null && Number.isFinite(v));

  const metricDefs: {
    key: string;
    label: string;
    unit: string;
    lowerIsBetter: boolean;
    digits: number;
    getter: (m: GrowthMatchSample) => number | null;
  }[] = [
    {
      key: 'winRate',
      label: '勝率',
      unit: '%',
      lowerIsBetter: false,
      digits: 1,
      getter: (m) => (m.win ? 100 : 0),
    },
    {
      key: 'kda',
      label: 'KDA',
      unit: '',
      lowerIsBetter: false,
      digits: 2,
      getter: (m) => (m.kills + m.assists) / Math.max(1, m.deaths),
    },
    {
      key: 'deaths',
      label: 'デス数',
      unit: '回',
      lowerIsBetter: true,
      digits: 1,
      getter: (m) => m.deaths,
    },
    ...(!isSupport
      ? [
          {
            key: 'csPerMin',
            label: '分間CS',
            unit: '/分',
            lowerIsBetter: false,
            digits: 1,
            getter: (m: GrowthMatchSample) =>
              (m.totalMinionsKilled + m.neutralMinionsKilled) / Math.max(1, m.gameDuration / 60),
          },
        ]
      : []),
    {
      key: 'killParticipation',
      label: 'キル関与率',
      unit: '%',
      lowerIsBetter: false,
      digits: 1,
      getter: (m) => (m.teamKills > 0 ? ((m.kills + m.assists) / m.teamKills) * 100 : null),
    },
    {
      key: 'visionPerMin',
      label: '分間視界スコア',
      unit: '/分',
      lowerIsBetter: false,
      digits: 2,
      getter: (m) => m.visionScore / Math.max(1, m.gameDuration / 60),
    },
    {
      key: 'turretTakedowns',
      label: 'タワー関与数',
      unit: '本',
      lowerIsBetter: false,
      digits: 1,
      getter: (m) => (typeof m.turretTakedowns === 'number' ? m.turretTakedowns : null),
    },
  ];

  const metrics = metricDefs.map((def) =>
    evaluateMetricEffectSize({
      key: def.key,
      label: def.label,
      unit: def.unit,
      lowerIsBetter: def.lowerIsBetter,
      digits: def.digits,
      recentValues: extract(recent, def.getter),
      previousValues: extract(previous, def.getter),
    }),
  );

  const summary = {
    growingCount: metrics.filter((m) => m.status === 'growing').length,
    stagnantCount: metrics.filter((m) => m.status === 'stagnant').length,
    decliningCount: metrics.filter((m) => m.status === 'declining').length,
    insufficientCount: metrics.filter((m) => m.status === 'insufficient').length,
  };

  return {
    windowSize,
    minSideGames: GROWTH_MIN_SIDE_GAMES,
    threshold: GROWTH_EFFECT_THRESHOLD,
    totalMatchesAvailable: matchesNewestFirst.length,
    recentGamesCount: recent.length,
    previousGamesCount: previous.length,
    metrics,
    summary,
  };
}
