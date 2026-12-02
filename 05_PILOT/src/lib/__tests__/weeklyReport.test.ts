import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  getJstWeekRange,
  summarizeWeeklyMatches,
  summarizeWeeklyLpProgress,
  parseTargetTierToAbsLp,
} from '../weeklyReport';

describe('weeklyReport (Pilot 指示文34)', () => {
  it('getJstWeekRange: JST 月曜00:00始まりで今週・先週の境界と7日間を正確に算出する', () => {
    // 2026-12-02 13:30 JST (水曜) = 2026-12-02T04:30:00Z
    const wed = new Date('2026-12-02T04:30:00Z');
    const r = getJstWeekRange(wed);
    assert.equal(r.thisWeekStartDate, '2026-11-30'); // 月曜
    assert.equal(r.thisWeekEndDate, '2026-12-06');   // 日曜
    assert.equal(r.lastWeekStartDate, '2026-11-23'); // 先週月曜
    assert.equal(r.thisWeekStartIso, '2026-11-29T15:00:00.000Z'); // 11/30 00:00 JST
    assert.equal(r.thisWeekDates.length, 7);
    assert.equal(r.thisWeekDates[0].dayLabel, '月');
    assert.equal(r.thisWeekDates[6].dayLabel, '日');

    // 日曜夜 2026-12-06 23:30 JST (= 12/06 14:30Z) も同じ11/30始まり週に属する
    const sunNight = new Date('2026-12-06T14:30:00Z');
    assert.equal(getJstWeekRange(sunNight).thisWeekStartDate, '2026-11-30');
  });

  it('summarizeWeeklyMatches: 今週・先週の成績・先週比・チャンピオン別を集計し、0戦時はnullを返す', () => {
    const range = getJstWeekRange(new Date('2026-12-02T04:30:00Z'));
    const rows = [
      // 今週（11/30以降）: 3戦 2勝1敗
      { game_start_timestamp: '2026-12-01T12:00:00Z', win: true, champion: 'Zyra', kills: 6, deaths: 2, assists: 10 },
      { game_start_timestamp: '2026-12-01T13:00:00Z', win: false, champion: 'Zyra', kills: 2, deaths: 5, assists: 4 },
      { game_start_timestamp: '2026-12-02T01:00:00Z', win: true, champion: 'Vi', kills: 8, deaths: 3, assists: 6 },
      // 先週（11/23〜11/29）: 2戦 1勝1敗
      { game_start_timestamp: '2026-11-25T12:00:00Z', win: true, champion: 'Zyra', kills: 4, deaths: 4, assists: 8 },
      { game_start_timestamp: '2026-11-26T12:00:00Z', win: false, champion: 'Lillia', kills: 2, deaths: 6, assists: 4 },
      // 先々週（対象外）
      { game_start_timestamp: '2026-11-20T12:00:00Z', win: true, champion: 'Vi', kills: 10, deaths: 0, assists: 10 },
    ];

    const summary = summarizeWeeklyMatches(rows, range.thisWeekStartMs, range.lastWeekStartMs);
    assert.equal(summary.thisWeek.games, 3);
    assert.equal(summary.thisWeek.wins, 2);
    assert.equal(summary.thisWeek.winRate, 66.7);
    assert.equal(summary.thisWeek.avgKda, 3.6); // (16+20)/10
    assert.equal(summary.lastWeek.games, 2);
    assert.equal(summary.lastWeek.winRate, 50);
    assert.equal(summary.diff.games, 1);
    assert.equal(summary.diff.winRate, 16.7);
    assert.equal(summary.champions.length, 2);
    assert.equal(summary.champions[0].champion, 'Zyra');
    assert.equal(summary.champions[0].games, 2);

    // 記録なしケース
    const empty = summarizeWeeklyMatches([], range.thisWeekStartMs, range.lastWeekStartMs);
    assert.equal(empty.thisWeek.games, 0);
    assert.equal(empty.thisWeek.winRate, null);
    assert.equal(empty.diff.winRate, null);
  });

  it('summarizeWeeklyLpProgress: 欠損日はnullのまま補完せず、LP増減・目標残り・到達見込みを算出する', () => {
    const now = new Date('2026-12-02T04:30:00Z');
    const range = getJstWeekRange(now);

    const progress = summarizeWeeklyLpProgress({
      lpRows: [
        { snapshot_date: '2026-11-25', abs_lp: 1450, tier: 'GOLD', division: 'II', lp: 50 },
        { snapshot_date: '2026-11-30', abs_lp: 1500, tier: 'GOLD', division: 'I', lp: 0 },
        // 12/01 は欠損！
        { snapshot_date: '2026-12-02', abs_lp: 1542, tier: 'GOLD', division: 'I', lp: 42 },
      ],
      weekRange: range,
      currentRankLabel: 'GOLD I (42LP)',
      currentAbsLp: 1542,
      targetTierRaw: 'PLATINUM IV',
      now,
    });

    assert.equal(progress.weeklyLpDelta, 42);
    assert.equal(progress.weeklyLpBaseDate, '2026-11-30');
    assert.equal(progress.weeklyLpLatestDate, '2026-12-02');
    assert.equal(progress.remainingLp, 58); // 1600 - 1542
    assert.equal(progress.dailyPoints[0].absLp, 1500); // 月(11/30)
    assert.equal(progress.dailyPoints[1].absLp, null); // 火(12/01) 欠損はnull
    assert.equal(progress.dailyPoints[2].absLp, 1542); // 水(12/02)
    assert.equal(progress.dailyPoints[3].absLp, null); // 木以降もnull
    assert.ok(progress.projection && !progress.projection.reached && (progress.projection.days ?? 0) > 0);
  });

  it('parseTargetTierToAbsLp: 目標ティア文字列をabsLpへ変換する', () => {
    assert.deepEqual(parseTargetTierToAbsLp('PLATINUM IV'), { label: 'PLATINUM IV', absLp: 1600 });
    assert.deepEqual(parseTargetTierToAbsLp('Emerald IV'), { label: 'EMERALD IV', absLp: 2000 });
    assert.deepEqual(parseTargetTierToAbsLp('MASTER'), { label: 'MASTER', absLp: 2800 });
  });
});
