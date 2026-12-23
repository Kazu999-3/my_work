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
    assert.deepEqual(res.after1Loss, { games: 1, wins: 0, winRate: 0, ciLow: 0, ciHigh: 79.3 });
    assert.deepEqual(res.after2Losses, { games: 1, wins: 0, winRate: 0, ciLow: 0, ciHigh: 79.3 });
    assert.deepEqual(res.after3PlusLosses, { games: 1, wins: 1, winRate: 100, ciLow: 20.7, ciHigh: 100 });
    // 2連敗直後でない試合: 1戦目(敗), 2戦目(敗), 4戦目(勝) -> 3戦1勝
    assert.deepEqual(res.notAfter2Losses, { games: 3, wins: 1, winRate: 33.3, ciLow: 6.1, ciHigh: 79.2 });
  });

  it('前試合終了から3時間を超えるとセッションがリセットされる', () => {
    const matches: LossStreakMatchRow[] = [
      { game_start_timestamp: '2026-12-01T10:00:00Z', win: false, game_duration: 1800 }, // 終了 10:30
      { game_start_timestamp: '2026-12-01T11:00:00Z', win: false, game_duration: 1800 }, // 終了 11:30 (2連敗)
      // 11:30 から 3時間01分後 (14:31) -> セッション切れ
      { game_start_timestamp: '2026-12-01T14:31:00Z', win: true, game_duration: 1800 },
    ];

    const res = calculateLossStreakStats(matches);
    assert.deepEqual(res.after2Losses, { games: 0, wins: 0, winRate: null, ciLow: null, ciHigh: null });
    assert.deepEqual(res.notAfter2Losses, { games: 3, wins: 1, winRate: 33.3, ciLow: 6.1, ciHigh: 79.2 });
  });

  it('maxGapHours 引数でセッション閾値を変更できる', () => {
    const matches: LossStreakMatchRow[] = [
      { game_start_timestamp: '2026-12-01T10:00:00Z', win: false },
      { game_start_timestamp: '2026-12-01T11:00:00Z', win: false },
      { game_start_timestamp: '2026-12-01T15:00:00Z', win: true }, // 4時間後
    ];

    const res = calculateLossStreakStats(matches, { maxGapHours: 5 });
    assert.deepEqual(res.after2Losses, { games: 1, wins: 1, winRate: 100, ciLow: 20.7, ciHigh: 100 });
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
    assert.deepEqual(res.after2Losses, { games: 1, wins: 1, winRate: 100, ciLow: 20.7, ciHigh: 100 });
  });

  it('空配列の場合はすべて0件・winRate nullを返す', () => {
    const res = calculateLossStreakStats([]);
    assert.equal(res.totalGames, 0);
    assert.deepEqual(res.after2Losses, { games: 0, wins: 0, winRate: null, ciLow: null, ciHigh: null });
    assert.deepEqual(res.notAfter2Losses, { games: 0, wins: 0, winRate: null, ciLow: null, ciHigh: null });
    assert.deepEqual(res.after1Loss, { games: 0, wins: 0, winRate: null, ciLow: null, ciHigh: null });
    assert.deepEqual(res.after3PlusLosses, { games: 0, wins: 0, winRate: null, ciLow: null, ciHigh: null });
    assert.deepEqual(res.sessionAfter1Loss, { games: 0, wins: 0, winRate: null, ciLow: null, ciHigh: null });
    assert.deepEqual(res.sessionAfter2Losses, { games: 0, wins: 0, winRate: null, ciLow: null, ciHigh: null });
    assert.deepEqual(res.sessionAfter3Losses, { games: 0, wins: 0, winRate: null, ciLow: null, ciHigh: null });
    assert.deepEqual(res.afterLWL, { games: 0, wins: 0, winRate: null, ciLow: null, ciHigh: null });
  });

  it('セッション内通算1敗・2敗・3敗直後（勝ちを挟む場合を含む）とLWL直後を集計する', () => {
    const matches: LossStreakMatchRow[] = [
      // 1戦目(敗): sessionLosses=0 -> 1, recent=[L]
      { game_start_timestamp: '2026-12-01T10:00:00Z', win: false, game_duration: 1800 },
      // 2戦目(勝): sessionAfter1Loss(勝) -> sessionLosses=1, recent=[L,W]
      { game_start_timestamp: '2026-12-01T11:00:00Z', win: true, game_duration: 1800 },
      // 3戦目(敗): sessionAfter1Loss(敗) -> sessionLosses=2, recent=[L,W,L]
      { game_start_timestamp: '2026-12-01T12:00:00Z', win: false, game_duration: 1800 },
      // 4戦目(勝): sessionAfter2Losses(勝) & afterLWL(勝) -> sessionLosses=2, recent=[W,L,W]
      { game_start_timestamp: '2026-12-01T13:00:00Z', win: true, game_duration: 1800 },
      // 5戦目(敗): sessionAfter2Losses(敗) -> sessionLosses=3, recent=[L,W,L]
      { game_start_timestamp: '2026-12-01T14:00:00Z', win: false, game_duration: 1800 },
      // 6戦目(敗): sessionAfter3Losses(敗) & afterLWL(敗) -> sessionLosses=4, recent=[W,L,L]
      { game_start_timestamp: '2026-12-01T15:00:00Z', win: false, game_duration: 1800 },
    ];

    const res = calculateLossStreakStats(matches);
    assert.deepEqual(res.sessionAfter1Loss, { games: 2, wins: 1, winRate: 50, ciLow: 9.5, ciHigh: 90.5 });
    assert.deepEqual(res.sessionAfter2Losses, { games: 2, wins: 1, winRate: 50, ciLow: 9.5, ciHigh: 90.5 });
    assert.deepEqual(res.sessionAfter3Losses, { games: 1, wins: 0, winRate: 0, ciLow: 0, ciHigh: 79.3 });
    assert.deepEqual(res.afterLWL, { games: 2, wins: 1, winRate: 50, ciLow: 9.5, ciHigh: 90.5 });
  });

  it('セッション切れで通算敗数とLWL履歴がリセットされる', () => {
    const matches: LossStreakMatchRow[] = [
      { game_start_timestamp: '2026-12-01T10:00:00Z', win: false, game_duration: 1800 }, // L
      { game_start_timestamp: '2026-12-01T11:00:00Z', win: true, game_duration: 1800 },  // W
      { game_start_timestamp: '2026-12-01T12:00:00Z', win: false, game_duration: 1800 }, // L (終了12:30, 通算2敗)
      // 12:30 から 3時間01分後 -> セッション切れ
      { game_start_timestamp: '2026-12-01T15:31:00Z', win: true, game_duration: 1800 },
    ];

    const res = calculateLossStreakStats(matches);
    assert.deepEqual(res.sessionAfter2Losses, { games: 0, wins: 0, winRate: null, ciLow: null, ciHigh: null });
    assert.deepEqual(res.afterLWL, { games: 0, wins: 0, winRate: null, ciLow: null, ciHigh: null });
  });

  it('76試合・33勝（勝率43.4%）のとき95%Wilson信頼区間が32.9〜54.6%になる', () => {
    const matches: LossStreakMatchRow[] = [];
    const baseMs = new Date('2026-12-01T00:00:00Z').getTime();
    let idx = 0;
    // 2連敗直後の試合を76回作る（各セット: L, L, 対象試合, W で連敗をリセット）
    for (let i = 0; i < 76; i++) {
      const targetWin = i < 33;
      matches.push({ game_start_timestamp: new Date(baseMs + idx++ * 1800_000).toISOString(), win: false, game_duration: 600 });
      matches.push({ game_start_timestamp: new Date(baseMs + idx++ * 1800_000).toISOString(), win: false, game_duration: 600 });
      matches.push({ game_start_timestamp: new Date(baseMs + idx++ * 1800_000).toISOString(), win: targetWin, game_duration: 600 });
      // 次のセットのために勝ちで連敗を切る（セッションも切る）
      idx += 10;
    }

    const res = calculateLossStreakStats(matches);
    assert.equal(res.after2Losses.games, 76);
    assert.equal(res.after2Losses.wins, 33);
    assert.equal(res.after2Losses.winRate, 43.4);
    assert.equal(res.after2Losses.ciLow, 32.9);
    assert.equal(res.after2Losses.ciHigh, 54.6);
  });
});
