import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BASE_CHARACTER_CARDS,
  RENTAL_CARDS,
  calcFinalPayout,
  calcRetreatRefund,
  calcSkewScore,
  calcStraightExtraBet,
  drawThreeTopics,
  resolveSingleRound,
  rollMoodBonus,
  validateBetAmount,
} from '../compareGame';

test('compareGame: オリジナル12キャラ・レンタル3種すべて基礎合計390点で偏り度が一致する', () => {
  assert.equal(BASE_CHARACTER_CARDS.length, 12);
  assert.equal(RENTAL_CARDS.length, 3);

  for (const card of [...BASE_CHARACTER_CARDS, ...RENTAL_CARDS]) {
    const s = card.stats;
    const sum = s.vision + s.synergy + s.objective + s.tower + s.farm + s.firepower;
    assert.equal(sum, 390);
    assert.equal(calcSkewScore(s), card.skewScore);
  }
});

test('compareGame: 3ラウンドお題は6種から重複なく3つ選ばれる', () => {
  const topics = drawThreeTopics(() => 0.42);
  assert.equal(topics.length, 3);
  assert.equal(new Set(topics).size, 3);
});

test('compareGame: 調子ボーナスはプラス方向のみ（+0 / +8 / +18）', () => {
  assert.deepEqual(rollMoodBonus(() => 0.0), { label: '通常', bonus: 0 });
  assert.deepEqual(rollMoodBonus(() => 0.49), { label: '通常', bonus: 0 });
  assert.deepEqual(rollMoodBonus(() => 0.5), { label: '好調', bonus: 8 });
  assert.deepEqual(rollMoodBonus(() => 0.84), { label: '好調', bonus: 8 });
  assert.deepEqual(rollMoodBonus(() => 0.85), { label: '絶好調', bonus: 18 });
  assert.deepEqual(rollMoodBonus(() => 0.99), { label: '絶好調', bonus: 18 });
});

test('compareGame: 同値はディーラー勝ちになる（境界値）', () => {
  const c = RENTAL_CARDS[0];
  const draw = resolveSingleRound({
    topic: 'vision',
    playerCard: c,
    dealerCard: c,
    playerMood: { label: '通常', bonus: 0 },
    dealerMood: { label: '通常', bonus: 0 },
  });
  assert.equal(draw.playerTotal, 65);
  assert.equal(draw.dealerTotal, 65);
  assert.equal(draw.playerWon, false);

  const win = resolveSingleRound({
    topic: 'vision',
    playerCard: c,
    dealerCard: c,
    playerMood: { label: '好調', bonus: 8 },
    dealerMood: { label: '通常', bonus: 0 },
  });
  assert.equal(win.playerWon, true);
});

test('compareGame: 途中判断（安全撤退30% / 2-0ストレート宣言+50%）と最終払戻額が仕様通り', () => {
  assert.equal(calcRetreatRefund(50), 15);
  assert.equal(calcStraightExtraBet(100), 50);

  assert.equal(
    calcFinalPayout({
      outcome: 'retreat',
      betAmount: 100,
      extraBetAmount: 0,
      midDecision: 'retreat',
      wins: 0,
      losses: 1,
    }),
    30
  );

  assert.equal(
    calcFinalPayout({
      outcome: 'win',
      betAmount: 100,
      extraBetAmount: 50,
      midDecision: 'straight',
      wins: 2,
      losses: 0,
    }),
    300
  );

  assert.equal(
    calcFinalPayout({
      outcome: 'win',
      betAmount: 100,
      extraBetAmount: 50,
      midDecision: 'straight',
      wins: 2,
      losses: 1,
    }),
    200
  );

  assert.equal(
    calcFinalPayout({
      outcome: 'lose',
      betAmount: 100,
      extraBetAmount: 0,
      midDecision: 'continue',
      wins: 1,
      losses: 2,
    }),
    0
  );
});

test('compareGame: 卓モード別のベット上下限を正しく検証する', () => {
  assert.equal(validateBetAmount('standard', 49).ok, false);
  assert.equal(validateBetAmount('standard', 50).ok, true);
  assert.equal(validateBetAmount('standard', 300).ok, true);
  assert.equal(validateBetAmount('standard', 301).ok, false);

  assert.equal(validateBetAmount('specialist', 199).ok, false);
  assert.equal(validateBetAmount('specialist', 200).ok, true);
  assert.equal(validateBetAmount('specialist', 1000).ok, true);
  assert.equal(validateBetAmount('specialist', 1001).ok, false);
});
