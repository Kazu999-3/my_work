import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { calculateLossStreakStats, type LossStreakMatchRow } from '../lossStreakStats';

describe('calculateLossStreakStats', () => {
  it('同一セッション内の1敗・2連敗・3連敗直後の勝率を正しく集計する', () => {
    const matches: LossStreakMatchRow[] = [
      // 1戦目(敗) -> lossStreak=1
      { game_start_timestamp: '2026-12-01T10:00:00Z', win: false, game_duration: 1800, queue_type: 'RANKED_SOLO_5x5' },
      // 2戦目(敗): 1敗直後 -> lossStreak=2
      { game_start_timestamp: '2026-12-01T11:00:00Z', win: false, game_duration: 1800, queue_type: 'RANKED_SOLO_5x5' },
      // 3戦目(敗): 2連敗直後 -> lossStreak=3
      { game_start_timestamp: '2026-12-01T12:00:00Z', win: false, game_duration: 1800, queue_type: 'RANKED_SOLO_5x5' },
      // 4戦目(勝): 3連敗直後 -> lossStreak=0
      { game_start_timestamp: '2026-12-01T13:00:00Z', win: true, game_duration: 1800, queue_type: 'RANKED_SOLO_5x5' },
    ];

    const res = calculateLossStreakStats(matches);
    assert.equal(res.totalGames, 4);
    assert.deepEqual(res.after1Loss, { games: 1, wins: 0, winRate: 0 });
    assert.deepEqual(res.after2Losses, { games: 1, wins: 0, winRate: 0 });
    assert.deepEqual(res.after3PlusLosses, { games: 1, wins: 1, winRate: 100 });
    // 2連敗直後でない試合: 1戦目(敗), 2戦目(敗), 4戦目(勝) -> 3戦1勝
    assert.deepEqual(res.notAfter2Losses, { games: 3, wins: 1, winRate: 33.3 });
  });

  it('前試合終了から3時間を超えるとセッションがリセットされる', () => {
    const matches: LossStreakMatchRow[] = [
      { game_start_timestamp: '2026-12-01T10:00:00Z', win: false, game_duration: 1800 }, // 終了 10:30
      { game_start_timestamp: '2026-12-01T11:00:00Z', win: false, game_duration: 1800 }, // 終了 11:30 (2連敗)
      // 11:30 から 3時間01分後 (14:31) -> セッション切れ
      { game_start_timestamp: '2026-12-01T14:31:00Z', win: true, game_duration: 1800 },
    ];

    const res = calculateLossStreakStats(matches);
    assert.deepEqual(res.after2Losses, { games: 0, wins: 0, winRate: null });
    assert.deepEqual(res.notAfter2Losses, { games: 3, wins: 1, winRate: 33.3 });
  });

  it('maxGapHours 引数でセッション閾値を変更できる', () => {
    const matches: LossStreakMatchRow[] = [
      { game_start_timestamp: '2026-12-01T10:00:00Z', win: false },
      { game_start_timestamp: '2026-12-01T11:00:00Z', win: false },
      { game_start_timestamp: '2026-12-01T15:00:00Z', win: true }, // 4時間後
    ];

    const res = calculateLossStreakStats(matches, { maxGapHours: 5 });
    assert.deepEqual(res.after2Losses, { games: 1, wins: 1, winRate: 100 });
  });

  it('queueType 指定で対象キューのみ集計し、未ソート入力も時系列順に処理する', () => {
    const matches: LossStreakMatchRow[] = [
      { game_start_timestamp: '2026-12-01T12:00:00Z', win: true, queue_type: 'RANKED_SOLO_5x5' },
      { game_start_timestamp: '2026-12-01T11:30:00Z', win: false, queue_type: 'ARAM' }, // 除外されるべき
      { game_start_timestamp: '2026-12-01T11:00:00Z', win: false, queue_type: 'RANKED_SOLO_5x5' },
      { game_start_timestamp: '2026-12-01T10:00:00Z', win: false, queue_type: 'RANKED_SOLO_5x5' },
    ];

    const res = calculateLossStreakStats(matches, { queueType: 'RANKED_SOLO_5x5' });
    assert.equal(res.totalGames, 3);
    assert.deepEqual(res.after2Losses, { games: 1, wins: 1, winRate: 100 });
  });

  it('空配列の場合はすべて0件・winRate nullを返す', () => {
    const res = calculateLossStreakStats([]);
    assert.equal(res.totalGames, 0);
    assert.deepEqual(res.after2Losses, { games: 0, wins: 0, winRate: null });
    assert.deepEqual(res.notAfter2Losses, { games: 0, wins: 0, winRate: null });
    assert.deepEqual(res.after1Loss, { games: 0, wins: 0, winRate: null });
    assert.deepEqual(res.after3PlusLosses, { games: 0, wins: 0, winRate: null });
  });
});
