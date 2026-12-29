import test from 'node:test';
import assert from 'node:assert/strict';
import { computeMonthlyGrowthHighlights } from '../monthlyGrowth';

test('monthlyGrowth: 先月比でデス減少・KDA上昇・勝率UPを正しく抽出する', () => {
  const now = new Date('2026-12-29T12:00:00Z').getTime();
  const history = [
    // 今月（直近30日）: 平均デス 2.0, KDA (6+8)/2=7.0, 勝率 100%
    { date: '2026-12-25T12:00:00Z', champion: 'Zyra', kills: 6, deaths: 2, assists: 8, isWin: true },
    { date: '2026-12-20T12:00:00Z', champion: 'Zyra', kills: 6, deaths: 2, assists: 8, isWin: true },
    // 先月（31〜60日前）: 平均デス 5.0, KDA (3+4)/5=1.4, 勝率 0%
    { date: '2026-11-20T12:00:00Z', champion: 'Zyra', kills: 3, deaths: 5, assists: 4, isWin: false },
    { date: '2026-11-15T12:00:00Z', champion: 'Zyra', kills: 3, deaths: 5, assists: 4, isWin: false },
  ];

  const report = computeMonthlyGrowthHighlights(history, now);
  assert.equal(report.recentGames, 2);
  assert.equal(report.prevGames, 2);
  assert.equal(report.highlights.length, 3);
  assert.equal(report.highlights[0].id, 'deaths_down');
  assert.equal(report.highlights[1].id, 'kda_up');
  assert.equal(report.highlights[2].id, 'winrate_up');
});

test('monthlyGrowth: 先月データが無い新規プレイヤーでも今月ベスト実績と継続プレイを返す', () => {
  const now = new Date('2026-12-29T12:00:00Z').getTime();
  const history = [
    { date: '2026-12-27T12:00:00Z', champion: 'Amumu', kills: 4, deaths: 2, assists: 12, isWin: true },
  ];
  const report = computeMonthlyGrowthHighlights(history, now);
  assert.equal(report.recentGames, 1);
  assert.equal(report.prevGames, 0);
  assert.ok(report.highlights.length >= 2);
  assert.equal(report.highlights[0].id, 'best_game');
});
