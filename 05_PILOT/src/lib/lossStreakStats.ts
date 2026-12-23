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
  /** 95%信頼区間（Wilson区間）の下限（%、小数点第1位まで）。試合数0の場合は null */
  ciLow: number | null;
  /** 95%信頼区間（Wilson区間）の上限（%、小数点第1位まで）。試合数0の場合は null */
  ciHigh: number | null;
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
  /** 同一セッション内で通算1敗した直後の次試合（連敗不問） */
  sessionAfter1Loss: ConditionWinRate;
  /** 同一セッション内で通算2敗した直後の次試合（連敗不問） */
  sessionAfter2Losses: ConditionWinRate;
  /** 同一セッション内で通算3敗した直後の次試合（連敗不問） */
  sessionAfter3Losses: ConditionWinRate;
  /** 同一セッション内で直近3試合が負け→勝ち→負け（LWL）の直後の次試合 */
  afterLWL: ConditionWinRate;
}

export interface LossStreakStatsOptions {
  /** 前試合終了から次試合開始までの最大許容間隔（時間）。既定 3 */
  maxGapHours?: number;
  /** 指定した場合、queue_type が一致する試合のみを対象とする */
  queueType?: string;
}

const DEFAULT_MAX_GAP_HOURS = 3;
const HOUR_MS = 60 * 60 * 1000;
const Z_95 = 1.96;

function wilsonConfidenceInterval(games: number, wins: number): { ciLow: number | null; ciHigh: number | null } {
  if (games <= 0) {
    return { ciLow: null, ciHigh: null };
  }
  const p = wins / games;
  const z2 = Z_95 * Z_95;
  const denom = 1 + z2 / games;
  const center = (p + z2 / (2 * games)) / denom;
  const margin = (Z_95 * Math.sqrt((p * (1 - p)) / games + z2 / (4 * games * games))) / denom;
  const low = Math.max(0, center - margin);
  const high = Math.min(1, center + margin);
  return {
    ciLow: Math.round(low * 1000) / 10,
    ciHigh: Math.round(high * 1000) / 10,
  };
}

function toConditionWinRate(games: number, wins: number): ConditionWinRate {
  const { ciLow, ciHigh } = wilsonConfidenceInterval(games, wins);
  return {
    games,
    wins,
    winRate: games > 0 ? Math.round((wins / games) * 1000) / 10 : null,
    ciLow,
    ciHigh,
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
  let sessionAfter1Games = 0;
  let sessionAfter1Wins = 0;
  let sessionAfter2Games = 0;
  let sessionAfter2Wins = 0;
  let sessionAfter3Games = 0;
  let sessionAfter3Wins = 0;
  let afterLWLGames = 0;
  let afterLWLWins = 0;

  let prevEndMs: number | null = null;
  let lossStreak = 0;
  let sessionLosses = 0;
  let recentResults: boolean[] = [];

  for (const { row, startMs } of sorted) {
    const isSameSession = prevEndMs !== null && startMs - prevEndMs <= maxGapMs;
    if (!isSameSession) {
      lossStreak = 0;
      sessionLosses = 0;
      recentResults = [];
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

    if (sessionLosses === 1) {
      sessionAfter1Games++;
      if (won) sessionAfter1Wins++;
    } else if (sessionLosses === 2) {
      sessionAfter2Games++;
      if (won) sessionAfter2Wins++;
    } else if (sessionLosses === 3) {
      sessionAfter3Games++;
      if (won) sessionAfter3Wins++;
    }

    if (
      recentResults.length === 3 &&
      recentResults[0] === false &&
      recentResults[1] === true &&
      recentResults[2] === false
    ) {
      afterLWLGames++;
      if (won) afterLWLWins++;
    }

    lossStreak = won ? 0 : lossStreak + 1;
    if (!won) {
      sessionLosses++;
    }
    recentResults.push(won);
    if (recentResults.length > 3) {
      recentResults.shift();
    }
    prevEndMs = resolveEndMs(row, startMs);
  }

  return {
    totalGames: sorted.length,
    maxGapMs,
    after2Losses: toConditionWinRate(after2Games, after2Wins),
    notAfter2Losses: toConditionWinRate(notAfter2Games, notAfter2Wins),
    after1Loss: toConditionWinRate(after1Games, after1Wins),
    after3PlusLosses: toConditionWinRate(after3PlusGames, after3PlusWins),
    sessionAfter1Loss: toConditionWinRate(sessionAfter1Games, sessionAfter1Wins),
    sessionAfter2Losses: toConditionWinRate(sessionAfter2Games, sessionAfter2Wins),
    sessionAfter3Losses: toConditionWinRate(sessionAfter3Games, sessionAfter3Wins),
    afterLWL: toConditionWinRate(afterLWLGames, afterLWLWins),
  };
}
