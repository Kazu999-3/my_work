import test from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateMetricEffectSize,
  calculateGrowthAssessment,
  type GrowthMatchSample,
} from '../growthEffectSize';

test('evaluateMetricEffectSize: 片側8試合未満はデータ不足を返す', () => {
  const res = evaluateMetricEffectSize({
    key: 'csPerMin',
    label: '分間CS',
    unit: '/分',
    lowerIsBetter: false,
    digits: 1,
    recentValues: [7, 7, 7, 7, 7, 7, 7], // 7試合 (< 8)
    previousValues: [6, 6, 6, 6, 6, 6, 6, 6],
  });
  assert.equal(res.status, 'insufficient');
  assert.equal(res.statusLabel, 'データ不足');
  assert.equal(res.effectSize, null);
  assert.equal(res.recentCount, 7);
  assert.equal(res.previousCount, 8);
});

test('evaluateMetricEffectSize: 効果量 +0.25超で成長、-0.25未満で悪化、以内は停滞', () => {
  const growing = evaluateMetricEffectSize({
    key: 'csPerMin',
    label: '分間CS',
    unit: '/分',
    lowerIsBetter: false,
    digits: 1,
    recentValues: [7.5, 7.8, 7.2, 8.0, 7.6, 7.4, 7.9, 7.7, 7.5, 7.6],
    previousValues: [6.0, 6.2, 5.8, 6.4, 6.1, 5.9, 6.3, 6.0, 6.2, 6.1],
  });
  assert.equal(growing.status, 'growing');
  assert.ok((growing.effectSize ?? 0) > 0.25);

  const stagnant = evaluateMetricEffectSize({
    key: 'csPerMin',
    label: '分間CS',
    unit: '/分',
    lowerIsBetter: false,
    digits: 1,
    recentValues: [6.0, 7.0, 6.5, 6.8, 6.2, 6.9, 6.1, 6.7, 6.4, 6.6],
    previousValues: [6.0, 7.0, 6.4, 6.8, 6.2, 6.9, 6.1, 6.7, 6.4, 6.6],
  });
  assert.equal(stagnant.status, 'stagnant');
  assert.ok(Math.abs(stagnant.effectSize ?? 0) <= 0.25);
});

test('evaluateMetricEffectSize: 低いほど良い指標（デス数）は符号反転される', () => {
  // デス数が 6 -> 3 に減ったので「成長」になるべき
  const res = evaluateMetricEffectSize({
    key: 'deaths',
    label: 'デス数',
    unit: '回',
    lowerIsBetter: true,
    digits: 1,
    recentValues: [2, 3, 4, 3, 2, 3, 4, 3, 2, 3],
    previousValues: [6, 7, 5, 6, 7, 6, 5, 7, 6, 6],
  });
  assert.equal(res.status, 'growing');
  assert.ok((res.effectSize ?? 0) > 0.25);
});

test('calculateGrowthAssessment: 20試合から直近10 vs 前10を正しく集計する', () => {
  const makeMatch = (deaths: number, cs: number, win: boolean): GrowthMatchSample => ({
    win,
    kills: 6,
    deaths,
    assists: 8,
    gameDuration: 1800, // 30分
    visionScore: 30,
    totalMinionsKilled: cs,
    neutralMinionsKilled: 0,
    teamKills: 20,
    turretTakedowns: 2,
  });

  const recent10 = Array.from({ length: 10 }, (_, i) => makeMatch(2 + (i % 2), 210 + i * 2, true));
  const prev10 = Array.from({ length: 10 }, (_, i) => makeMatch(6 + (i % 2), 160 + i * 2, i < 3));
  const report = calculateGrowthAssessment([...recent10, ...prev10], 10, 'JUNGLE');

  assert.equal(report.windowSize, 10);
  assert.equal(report.recentGamesCount, 10);
  assert.equal(report.previousGamesCount, 10);
  const deathsMetric = report.metrics.find((m) => m.key === 'deaths');
  assert.equal(deathsMetric?.status, 'growing');
  assert.ok(report.summary.growingCount >= 3);
});
