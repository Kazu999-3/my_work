/**
 * 数時間以内の連続ランク（同一セッション）における連敗直後の勝率を計測する純粋関数。
 *
 * - 入力は soloq_match_history の列名（game_start_timestamp, win 等）に準拠。
 * - 前試合終了から次試合開始までが閾値（既定3時間）以内であれば同一セッションとみなす。
 * - サンプル数が少ない条件でも補完・推測せず、そのままの試合数・勝数・勝率を返す。
 */

export interface LossStreakMatchRow {
  game_start_timestamp: string;
  win: boolean;
  queue_type?: string | null;
  queue_id?: number | null;
  game_end_timestamp?: string | null;
  game_duration?: number | null;
}

export interface ConditionWinRate {
  games: number;
  wins: number;
  /** 勝率（%、小数点第1位まで）。試合数0の場合は null */
  winRate: number | null;
}

export interface LossStreakStatsResult {
  totalGames: number;
  maxGapMs: number;
  /** 同一セッション内で2連敗した直後の次試合 */
  after2Losses: ConditionWinRate;
  /** 2連敗直後でない試合（連敗なし・1敗直後・3連敗以上直後・セッション初戦） */
  notAfter2Losses: ConditionWinRate;
  /** 同一セッション内で1敗した直後の次試合 */
  after1Loss: ConditionWinRate;
  /** 同一セッション内で3連敗以上した直後の次試合 */
  after3PlusLosses: ConditionWinRate;
}

export interface LossStreakStatsOptions {
  /** 前試合終了から次試合開始までの最大許容間隔（時間）。既定 3 */
  maxGapHours?: number;
  /** 指定した場合、queue_type が一致する試合のみを対象とする */
  queueType?: string;
}

const DEFAULT_MAX_GAP_HOURS = 3;
const HOUR_MS = 60 * 60 * 1000;

function toConditionWinRate(games: number, wins: number): ConditionWinRate {
  return {
    games,
    wins,
    winRate: games > 0 ? Math.round((wins / games) * 1000) / 10 : null,
  };
}

function resolveEndMs(row: LossStreakMatchRow, startMs: number): number {
  if (row.game_end_timestamp) {
    const endMs = new Date(row.game_end_timestamp).getTime();
    if (Number.isFinite(endMs) && endMs >= startMs) {
      return endMs;
    }
  }
  if (typeof row.game_duration === 'number' && Number.isFinite(row.game_duration) && row.game_duration >= 0) {
    return startMs + row.game_duration * 1000;
  }
  return startMs;
}

export function calculateLossStreakStats(
  matches: LossStreakMatchRow[],
  options: LossStreakStatsOptions = {}
): LossStreakStatsResult {
  const maxGapHours =
    typeof options.maxGapHours === 'number' && Number.isFinite(options.maxGapHours) && options.maxGapHours >= 0
      ? options.maxGapHours
      : DEFAULT_MAX_GAP_HOURS;
  const maxGapMs = maxGapHours * HOUR_MS;

  const filtered = options.queueType
    ? matches.filter((m) => m.queue_type === options.queueType)
    : matches;

  const sorted = filtered
    .map((row) => ({
      row,
      startMs: new Date(row.game_start_timestamp).getTime(),
    }))
    .filter((item) => Number.isFinite(item.startMs))
    .sort((a, b) => a.startMs - b.startMs);

  let after2Games = 0;
  let after2Wins = 0;
  let notAfter2Games = 0;
  let notAfter2Wins = 0;
  let after1Games = 0;
  let after1Wins = 0;
  let after3PlusGames = 0;
  let after3PlusWins = 0;

  let prevEndMs: number | null = null;
  let lossStreak = 0;

  for (const { row, startMs } of sorted) {
    const isSameSession = prevEndMs !== null && startMs - prevEndMs <= maxGapMs;
    if (!isSameSession) {
      lossStreak = 0;
    }

    const won = Boolean(row.win);

    if (lossStreak === 2) {
      after2Games++;
      if (won) after2Wins++;
    } else {
      notAfter2Games++;
      if (won) notAfter2Wins++;
    }

    if (lossStreak === 1) {
      after1Games++;
      if (won) after1Wins++;
    } else if (lossStreak >= 3) {
      after3PlusGames++;
      if (won) after3PlusWins++;
    }

    lossStreak = won ? 0 : lossStreak + 1;
    prevEndMs = resolveEndMs(row, startMs);
  }

  return {
    totalGames: sorted.length,
    maxGapMs,
    after2Losses: toConditionWinRate(after2Games, after2Wins),
    notAfter2Losses: toConditionWinRate(notAfter2Games, notAfter2Wins),
    after1Loss: toConditionWinRate(after1Games, after1Wins),
    after3PlusLosses: toConditionWinRate(after3PlusGames, after3PlusWins),
  };
}
