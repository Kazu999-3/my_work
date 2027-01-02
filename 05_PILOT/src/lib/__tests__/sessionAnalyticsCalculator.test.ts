import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getRoleConfig,
  calculateTargetRankGap,
  calculateRealSessionAnalytics,
  type RawMatchRecord,
  type MeasuredRankBenchmark,
} from '../sessionAnalyticsCalculator';

test('getRoleConfig - ロール別名と未知ロールを正しく正規化する', () => {
  assert.equal(getRoleConfig('JG').roleId, 'JUNGLE');
  assert.equal(getRoleConfig('MID').roleId, 'MIDDLE');
  assert.equal(getRoleConfig('ADC').roleId, 'BOTTOM');
  assert.equal(getRoleConfig('BOT').roleId, 'BOTTOM');
  assert.equal(getRoleConfig('SUP').roleId, 'UTILITY');
  assert.equal(getRoleConfig('UNKNOWN').roleId, 'JUNGLE');
});

test('calculateTargetRankGap - nullベンチマーク時はnull、SUP低CS時は注記を付ける', () => {
  const actual = {
    avgDeaths: 4.0,
    csPerMin: 1.2,
    killParticipation: 65,
    visionScorePerMin: 2.1,
    kda: 3.5,
  };
  assert.equal(calculateTargetRankGap(actual, 'Emerald IV', 'UTILITY', null), null);

  const bench: MeasuredRankBenchmark = {
    tierName: 'Emerald IV',
    role: 'UTILITY',
    sampleCount: 50,
    lastCollectedAt: '2027-01-01T00:00:00Z',
    avgDeaths: 5.0,
    csPerMin: 2.0,
    killParticipation: 60,
    visionScorePerMin: 1.8,
  };
  const gap = calculateTargetRankGap(actual, 'Emerald IV', 'UTILITY', bench);
  assert.ok(gap);
  assert.equal(gap.passedCount, 3);
  assert.equal(gap.gaps.csDiff.passed, false);
  assert.ok(gap.keyActionToPromote.some((line) => line.includes('サポートはCSが少ないのが通常')));
});

test('calculateRealSessionAnalytics - 空配列と最小試合リストで安全に集計する', () => {
  const empty = calculateRealSessionAnalytics([], 'Emerald IV', 'JUNGLE', null);
  assert.ok(empty.roleConfig);

  const now = Date.UTC(2027, 0, 1, 12, 0, 0); // JST 21:00 (golden)
  const matches: RawMatchRecord[] = [
    {
      matchId: 'JP1_1',
      gameStartTimestamp: now,
      gameDuration: 1800,
      gameEndTimestamp: now + 1800_000,
      win: true,
      kills: 6,
      deaths: 2,
      assists: 10,
      championName: 'JarvanIV',
      lane: 'JUNGLE',
      visionScore: 30,
      totalMinionsKilled: 20,
      neutralMinionsKilled: 150,
      teamDamage: 90000,
      playerDamage: 20000,
      teamKills: 24,
    },
    {
      matchId: 'JP1_2',
      gameStartTimestamp: now + 2400_000,
      gameDuration: 1500,
      gameEndTimestamp: now + 3900_000,
      win: false,
      kills: 2,
      deaths: 6,
      assists: 4,
      championName: 'Lillia',
      lane: 'JUNGLE',
      visionScore: 20,
      totalMinionsKilled: 15,
      neutralMinionsKilled: 120,
      teamDamage: 70000,
      playerDamage: 14000,
      teamKills: 15,
    },
  ];
  const res = calculateRealSessionAnalytics(matches, 'Emerald IV', 'JUNGLE', null);
  assert.equal(res.roleConfig.roleId, 'JUNGLE');
  assert.ok(res.timeOfDayPerformance.length > 0);
  const golden = res.timeOfDayPerformance.find((t) => t.timeSlot === '19:00 - 23:59');
  assert.equal(golden?.gamesCount, 2);
  assert.equal(golden?.winRate, 50);
});
