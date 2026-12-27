import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CARD_PACK_SIZE,
  computePlayerCardStats,
  rollRarity,
  drawCardPack,
  resolveFusionResult,
} from '../tradingCards';

test('computePlayerCardStats: 戦績からATK/DEF/SPDと好調・不調コンディションを算出する', () => {
  const hot = computePlayerCardStats({
    playerId: 1,
    playerName: 'エース',
    mainRole: 'mid',
    highestRank: 'DIAMOND',
    mmr: 1700,
    matches: [
      { isWin: true, kills: 10, deaths: 2, assists: 8, damage: 32000, championName: 'Ahri' },
      { isWin: true, kills: 8, deaths: 3, assists: 7, damage: 28000, championName: 'Ahri' },
      { isWin: true, kills: 9, deaths: 1, assists: 6, damage: 30000, championName: 'Orianna' },
      { isWin: true, kills: 7, deaths: 2, assists: 9, damage: 25000, championName: 'Ahri' },
      { isWin: false, kills: 5, deaths: 4, assists: 5, damage: 22000, championName: 'Syndra' },
    ],
  });
  assert.equal(hot.mainRole, 'MID');
  assert.equal(hot.condition, 'hot');
  assert.equal(hot.signatureChamp, 'Ahri');
  assert.equal(hot.winRate, 80);
  assert.ok(hot.atk >= 70 && hot.atk <= 99);
  assert.ok(hot.def >= 70 && hot.def <= 99);
  assert.ok(hot.spd >= 70 && hot.spd <= 99);

  const cold = computePlayerCardStats({
    playerId: 2,
    playerName: 'スランプ',
    mmr: 1150,
    matches: [
      { isWin: false, kills: 1, deaths: 8, assists: 2, damage: 9000 },
      { isWin: false, kills: 2, deaths: 7, assists: 3, damage: 10000 },
      { isWin: false, kills: 1, deaths: 6, assists: 4, damage: 11000 },
      { isWin: false, kills: 3, deaths: 9, assists: 1, damage: 12000 },
    ],
  });
  assert.equal(cold.condition, 'cold');
  assert.ok(cold.atk >= 35 && cold.atk < hot.atk);
});

test('rollRarity: 境界値で期待どおりのレアリティを返す', () => {
  assert.equal(rollRarity(() => 0.0), 'N');
  assert.equal(rollRarity(() => 0.549), 'N');
  assert.equal(rollRarity(() => 0.55), 'R');
  assert.equal(rollRarity(() => 0.82), 'SR');
  assert.equal(rollRarity(() => 0.94), 'SSR');
  assert.equal(rollRarity(() => 0.995), 'UR');
});

test('drawCardPack: 指定枚数分のカードを生成し、空プールなら空配列を返す', () => {
  const pool = [
    { playerId: 10, playerName: '太郎' },
    { playerId: 20, playerName: '花子' },
  ];
  const cards = drawCardPack(pool, CARD_PACK_SIZE, () => 0.05);
  assert.equal(cards.length, CARD_PACK_SIZE);
  assert.equal(cards[0].rarity, 'N');
  assert.equal(cards[0].isFoil, true);
  assert.deepEqual(drawCardPack([]), []);
});

test('resolveFusionResult: 1ランク上のレアリティを確定錬成し、URはnullを返す', () => {
  const pool = [{ playerId: 10, playerName: '太郎' }];
  const r = resolveFusionResult('N', pool, false, () => 0.5);
  assert.equal(r?.rarity, 'R');
  assert.equal(r?.isFoil, false);

  const ssrFoil = resolveFusionResult('SR', pool, true, () => 0.3);
  assert.equal(ssrFoil?.rarity, 'SSR');
  assert.equal(ssrFoil?.isFoil, true);

  assert.equal(resolveFusionResult('UR', pool), null);
});
