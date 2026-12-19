import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { evaluateMissionBeforeAfter } from '../missionLoop';
import { buildDeathQualityTrend } from '../coachReviewGrounding';
import { analyzeFirstCoreDelay } from '../postgameTempo';
import { aggregateEnemyJgMatchups } from '../matchupJgStats';
import { buildObjectiveConversionTrend } from '../objectiveConversion';

describe('Pilot 解析品質改善 1〜5', () => {
  it('1. ミッション効果測定: 意識前後の改善・悪化・データなしを判定できる', () => {
    const improved = evaluateMissionBeforeAfter({
      metric: 'deaths',
      beforeValues: [6, 5, 7],
      afterValues: [3, 4, 2],
    });
    assert.equal(improved.verdict, '改善');
    assert.equal(improved.beforeAvg, 6);
    assert.equal(improved.afterAvg, 3);
    assert.equal(improved.improvementDelta, 3);

    const noData = evaluateMissionBeforeAfter({
      metric: 'cs_per_min',
      beforeValues: [],
      afterValues: [6.5],
    });
    assert.equal(noData.verdict, 'データなし');
    assert.match(noData.summaryLine, /データなし/);
  });

  it('2. デスの質の推移: 直近10試合の孤立・連続・直後喪失を集計し、データなしも扱う', () => {
    const empty = buildDeathQualityTrend([]);
    assert.equal(empty.hasData, false);
    assert.match(empty.summaryLine, /データなし/);

    const records = Array.from({ length: 12 }, (_, i) => ({
      matchId: `JP1_${i + 1}`,
      champion: 'JarvanIV',
      summary: {
        totalDeaths: 4,
        isolatedDeaths: 1,
        isolatedDeathDetails: [],
        inFightDeaths: 3,
        consecutiveDeaths150s: 1,
        consecutiveDeathPairs: [],
        objectiveLossesAfterDeath90s: 1,
        objectiveLossDetails: [],
        soloKillDeaths: 1,
        summaryLine: '',
      },
    }));
    const trend = buildDeathQualityTrend(records, 10);
    assert.equal(trend.hasData, true);
    assert.equal(trend.sampleMatches, 10);
    assert.equal(trend.totalDeaths, 40);
    assert.equal(trend.totalIsolatedDeaths, 10);
    assert.equal(trend.isolatedRatePct, 25);
  });

  it('3. 1stコア完成時間の遅延要因分解: 帰還が遅い vs ゴールドを使い切れていない を決定的に判定', () => {
    const noData = analyzeFirstCoreDelay({
      firstCorePurchaseTs: null,
      firstCoreGoldCost: 3000,
      recalls: [],
      frames: [],
    });
    assert.equal(noData.verdict, 'データなし');

    const unusedGold = analyzeFirstCoreDelay({
      firstCorePurchaseTs: 15 * 60_000,
      firstCoreGoldCost: 3000,
      recalls: [{ ts: 13 * 60_000, goldBefore: 3200, goldAfter: 1200 }],
      frames: [{ timestamp: 12 * 60_000, currentGold: 3050 }],
      targetMin: 13,
    });
    assert.equal(unusedGold.verdict, '両方（帰還が遅い・ゴールドを使い切れていない）');

    const lateRecall = analyzeFirstCoreDelay({
      firstCorePurchaseTs: 15 * 60_000,
      firstCoreGoldCost: 3000,
      recalls: [{ ts: 9 * 60_000, goldBefore: 1200, goldAfter: 100 }],
      frames: [{ timestamp: 12 * 60_000, currentGold: 3100 }],
      targetMin: 13,
    });
    assert.equal(lateRecall.verdict, '帰還が遅い');
  });

  it('4. 対面JG別の勝率・指標: 対面ごとの勝率と序盤被キル率を集計し、データなしも扱う', () => {
    const empty = aggregateEnemyJgMatchups([]);
    assert.equal(empty.hasData, false);
    assert.match(empty.summaryLine, /データなし/);

    const report = aggregateEnemyJgMatchups([
      { matchId: '1', enemyJgChampion: 'LeeSin', isWin: true, earlyDeaths15m: 0, earlyKilledByEnemyJg15m: 0, goldDiff15m: 400 },
      { matchId: '2', enemyJgChampion: 'LeeSin', isWin: false, earlyDeaths15m: 2, earlyKilledByEnemyJg15m: 1, goldDiff15m: -600 },
    ]);
    assert.equal(report.hasData, true);
    assert.equal(report.stats[0].enemyChampion, 'LeeSin');
    assert.equal(report.stats[0].winRate, 50);
    assert.equal(report.stats[0].earlyDeathMatchRate, 50);
    assert.equal(report.stats[0].earlyKilledByJgMatchRate, 50);
  });

  it('5. オブジェクト接続率の推移: 目標値との差を算出し、データなしも扱う', () => {
    const empty = buildObjectiveConversionTrend([], 35);
    assert.equal(empty.hasData, false);
    assert.match(empty.summaryLine, /データなし/);

    const trend = buildObjectiveConversionTrend([
      {
        matchId: 'JP1_1',
        result: {
          totalKillInvolvements: 10,
          convertedCount: 5,
          conversionRate: 50,
          windowSec: 120,
          definition: '',
          hits: [],
        },
      },
    ], 35);
    assert.equal(trend.hasData, true);
    assert.equal(trend.overallRate, 50);
    assert.equal(trend.diffFromTarget, 15);
  });
});
