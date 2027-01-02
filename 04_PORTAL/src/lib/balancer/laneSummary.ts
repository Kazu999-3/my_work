/**
 * 参加中（is_active && !is_spectator_fixed）メンバーの第1希望レーン内訳を集計する純粋関数。
 * チーム分け実行前に「JG希望0人・MID希望4人」などの偏りを1行で確認するために使う。
 */

export const SUMMARY_LANES = ['TOP', 'JG', 'MID', 'ADC', 'SUP', 'ALL'] as const;
export type SummaryLaneKey = (typeof SUMMARY_LANES)[number];

export interface LanePreferenceSummary {
  total: number;
  counts: Record<SummaryLaneKey, number>;
  /** 希望者が0人の実レーン（TOP/JG/MID/ADC/SUP のみ。ALL は対象外） */
  missingLanes: Array<'TOP' | 'JG' | 'MID' | 'ADC' | 'SUP'>;
  /** 希望者が3人以上に集中している実レーン */
  crowdedLanes: Array<'TOP' | 'JG' | 'MID' | 'ADC' | 'SUP'>;
}

const LANE_ALIAS: Record<string, SummaryLaneKey> = {
  TOP: 'TOP',
  JG: 'JG',
  JUNGLE: 'JG',
  MID: 'MID',
  MIDDLE: 'MID',
  ADC: 'ADC',
  BOT: 'ADC',
  BOTTOM: 'ADC',
  SUP: 'SUP',
  SUPPORT: 'SUP',
  ALL: 'ALL',
  FILL: 'ALL',
  ANY: 'ALL',
};

const CORE_LANES: Array<'TOP' | 'JG' | 'MID' | 'ADC' | 'SUP'> = ['TOP', 'JG', 'MID', 'ADC', 'SUP'];

export function normalizePrimaryLane(raw?: unknown): SummaryLaneKey {
  if (typeof raw !== 'string') return 'ALL';
  const key = raw.toUpperCase().trim();
  return LANE_ALIAS[key] || 'ALL';
}

export function summarizeActiveLanePreferences(
  players: Array<{
    is_active?: boolean;
    is_spectator_fixed?: boolean;
    role_preferences?: { primary?: string | null } | null;
  }>,
): LanePreferenceSummary {
  const counts: Record<SummaryLaneKey, number> = {
    TOP: 0,
    JG: 0,
    MID: 0,
    ADC: 0,
    SUP: 0,
    ALL: 0,
  };

  let total = 0;
  for (const p of players || []) {
    if (!p?.is_active || p?.is_spectator_fixed) continue;
    total += 1;
    const lane = normalizePrimaryLane(p.role_preferences?.primary);
    counts[lane] += 1;
  }

  const missingLanes = total > 0 ? CORE_LANES.filter((lane) => counts[lane] === 0) : [];
  const crowdedLanes = CORE_LANES.filter((lane) => counts[lane] >= 3);

  return { total, counts, missingLanes, crowdedLanes };
}
