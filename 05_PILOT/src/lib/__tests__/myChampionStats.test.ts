import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { aggregateMyChampionWinRates, lookupMyChampionWinRate } from '@/lib/myChampionStats';

describe('myChampionStats（自分のチャンピオン別勝率集計）', () => {
  it('試合履歴からチャンピオン別の試合数・勝敗・勝率（小数1桁）を集計する', () => {
    const res = aggregateMyChampionWinRates([
      { champion: 'LeeSin', win: true },
      { champion: 'LeeSin', win: true },
      { champion: 'leesin', win: false },
      { champion: 'Nami', win: false },
      { champion: null, win: true },
    ]);

    assert.deepEqual(res['leesin'], { games: 3, wins: 2, losses: 1, winRate: 66.7 });
    assert.deepEqual(res['nami'], { games: 1, wins: 0, losses: 1, winRate: 0 });
  });

  it('lookupMyChampionWinRate は大文字小文字や MonkeyKing/Wukong の表記揺れを吸収する', () => {
    const map = aggregateMyChampionWinRates([
      { champion: 'Wukong', win: true },
      { champion: 'JarvanIV', win: false },
    ]);
    assert.equal(lookupMyChampionWinRate(map, 'MonkeyKing')?.winRate, 100);
    assert.equal(lookupMyChampionWinRate(map, 'JarvanIV')?.games, 1);
    assert.equal(lookupMyChampionWinRate(map, 'Ahri'), null);
  });

  it('空配列・null・undefined でも安全に空オブジェクトを返す', () => {
    assert.deepEqual(aggregateMyChampionWinRates(null), {});
    assert.deepEqual(aggregateMyChampionWinRates(undefined), {});
    assert.deepEqual(aggregateMyChampionWinRates([]), {});
  });
});
