/**
 * mmr.ts の純関数に対するユニットテスト。
 *
 * 追加の依存パッケージ（vitest等）を増やさず、Node標準の `node:test` を tsx 経由で実行する。
 *   実行: npm run test    （package.json の "test": "tsx --test src/lib/__tests__/*.test.ts"）
 *
 * ここで挙動を固定しておくことで、今後 MMR 係数（勝敗ベース点・Eloボーナス・KDA補正など）を
 * 調整する際に、意図しない破壊的変更をすぐ検知できる。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateInitialMmr,
  calculateNewMMR,
  calculateNewMMRDetailed,
  calculateKdaScore,
  getKtmRank,
  computeRepresentativeMmr,
  RANKS,
  propagateCrossLaneMmr,
  calculateKdaBonus,
  KDA_BONUS_MAX,
  type MmrCalcContext,
} from '../mmr';

// calculateNewMMR に渡す標準的なコンテキストを作るヘルパー（テストごとに必要な項目だけ上書きする）
function baseCtx(overrides: Partial<MmrCalcContext> = {}): MmrCalcContext {
  return {
    currentMmr: 1200,
    opponentMmr: 1200,
    isWin: true,
    kills: 0,
    deaths: 1,
    assists: 0,
    mainRank: 'SILVER',
    numGames: 5,
    matchupCount: 0,
    totalWinRate: 50,
    visionScore: 0,
    cs: 0,
    damageDealt: 0,
    damageTaken: 0,
    objectiveDamage: 0,
    healShield: 0,
    role: 'TOP',
    teamTotalKills: 0,
    isDamageMvp: false,
    isObjectiveMvp: false,
    isTankMvp: false,
    isHealMvp: false,
    ...overrides,
  };
}

// ============ calculateInitialMmr ============
test('calculateInitialMmr: SILVER + メインレーン一致は圧縮後のベース値そのまま(1320)', () => {
  const v = calculateInitialMmr('SILVER 2', 'TOP', { primary: 'TOP', secondary: 'MID' });
  assert.equal(v, 1320);
});

test('calculateInitialMmr: prefs無しはベースから-120', () => {
  assert.equal(calculateInitialMmr('SILVER 2', 'TOP', null), 1200);
});

test('calculateInitialMmr: primary=ALL はサブ扱いで-80', () => {
  assert.equal(calculateInitialMmr('SILVER 2', 'TOP', { primary: 'ALL' }), 1240);
});

test('calculateInitialMmr: セカンダリ一致は-80', () => {
  assert.equal(calculateInitialMmr('SILVER 2', 'MID', { primary: 'TOP', secondary: 'MID' }), 1240);
});

test('calculateInitialMmr: メインもサブも外れは-120', () => {
  assert.equal(calculateInitialMmr('SILVER 2', 'JG', { primary: 'TOP', secondary: 'MID' }), 1200);
});

test('calculateInitialMmr: UNRANKED は基準1200 / prefs無しは1080', () => {
  assert.equal(calculateInitialMmr('UNRANKED', 'TOP', { primary: 'TOP' }), 1200);
  assert.equal(calculateInitialMmr(null, 'TOP', null), 1080);
});

test('calculateInitialMmr: JUNGLE/SUPPORTの表記揺れを吸収する', () => {
  const asJungle = calculateInitialMmr('GOLD 1', 'JUNGLE', { primary: 'JG' });
  const asJg = calculateInitialMmr('GOLD 1', 'JG', { primary: 'JG' });
  assert.equal(asJungle, asJg);
});

// ============ calculateKdaScore ============
test('calculateKdaScore: デス0は(K+A)*1.2', () => {
  assert.equal(calculateKdaScore(5, 0, 5), 12);
});

test('calculateKdaScore: 通常は(K+A)/Dを小数2桁', () => {
  assert.equal(calculateKdaScore(5, 2, 5), 5);
  assert.equal(calculateKdaScore(3, 3, 4), 2.33);
});

// ============ calculateNewMMR ============
test('calculateNewMMR: 互角の勝利は正の変動', () => {
  const d = calculateNewMMR(baseCtx({ isWin: true, kills: 5, deaths: 3, assists: 5 }));
  assert.ok(d > 0, `expected positive, got ${d}`);
  assert.ok(d <= 50, '上限50を超えない');
});

test('calculateNewMMR: 互角の敗北で低KDAはベース-22(2026-12-27確定)', () => {
  const d = calculateNewMMR(baseCtx({ isWin: false, kills: 0, deaths: 5, assists: 0 }));
  assert.equal(d, -22);
});

test('calculateNewMMR: 互角の勝利で低KDAはベース+14(2026-12-27確定)', () => {
  const d = calculateNewMMR(baseCtx({ isWin: true, kills: 0, deaths: 5, assists: 0 }));
  assert.equal(d, 14);
});

test('calculateNewMMR: KDA未入力はボーナス・デス0特例なし(0入力のデス0と区別)', () => {
  // 未入力: 基本点のみ
  assert.equal(calculateNewMMR(baseCtx({ isWin: true, kills: null, deaths: null, assists: null })), 14);
  assert.equal(calculateNewMMR(baseCtx({ isWin: false, kills: null, deaths: 0, assists: null })), -22);
  // 0/0/10 はデス0特例でKDA=12となりボーナスが付く
  assert.ok(calculateNewMMR(baseCtx({ isWin: true, kills: 0, deaths: 0, assists: 10 })) > 14);
});

test('calculateNewMMRDetailed: 内訳に格上撃破が入り合計が最終変動と合う', () => {
  const { delta, breakdown } = calculateNewMMRDetailed(
    baseCtx({ isWin: true, opponentMmr: 1500, kills: 5, deaths: 3, assists: 5 }),
  );
  assert.equal(breakdown.base, 14);
  assert.ok((breakdown.giantKilling ?? 0) >= 2 && (breakdown.giantKilling ?? 0) <= 6);
  const sum = breakdown.base + breakdown.elo + breakdown.wrAdjust + breakdown.kda + (breakdown.giantKilling ?? 0);
  assert.equal(Math.round(sum), delta);
  assert.equal(breakdown.final, delta);
});

test('calculateKdaScore: 未入力はnull', () => {
  assert.equal(calculateKdaScore(null, 0, 5), null);
  assert.equal(calculateKdaScore(5, null, 5), null);
});

test('calculateNewMMR: 敗北時の下限は-40', () => {
  // 圧倒的格下(相手が非常に弱い)に大敗しても-40より下がらない
  const d = calculateNewMMR(baseCtx({ isWin: false, opponentMmr: 400, kills: 0, deaths: 10, assists: 0, totalWinRate: 90 }));
  assert.ok(d >= -40, `下限-40を割ってはいけない: ${d}`);
});

test('calculateNewMMR: 勝利時は必ず0以上', () => {
  const d = calculateNewMMR(baseCtx({ isWin: true, kills: 0, deaths: 20, assists: 0 }));
  assert.ok(d >= 0, `勝利は0未満にならない: ${d}`);
});

test('calculateNewMMR: 高勝率(60%超)プレイヤーは敗北ペナルティが増える', () => {
  const normal = calculateNewMMR(baseCtx({ isWin: false, totalWinRate: 50, kills: 0, deaths: 5, assists: 0 }));
  const highWr = calculateNewMMR(baseCtx({ isWin: false, totalWinRate: 75, kills: 0, deaths: 5, assists: 0 }));
  assert.ok(highWr < normal, `高勝率の方が下げ幅が大きいはず: normal=${normal}, highWr=${highWr}`);
});

test('calculateNewMMR: 格上に勝つと格下に勝つより上がり幅が大きい', () => {
  const vsHigher = calculateNewMMR(baseCtx({ isWin: true, opponentMmr: 1500, kills: 5, deaths: 3, assists: 5 }));
  const vsLower = calculateNewMMR(baseCtx({ isWin: true, opponentMmr: 900, kills: 5, deaths: 3, assists: 5 }));
  assert.ok(vsHigher > vsLower, `格上撃破の方が高いはず: higher=${vsHigher}, lower=${vsLower}`);
});

test('calculateNewMMR: 対面回数ダンパーは案Aで廃止済み(matchupCountに関わらず同じ変動)', () => {
  // mmr.ts:210-212 のコメント通り、身内カスタムの達成感を最大化するため
  // 対面回数による減衰は完全廃止(1.0倍固定)されている。この仕様を固定する。
  const fresh = calculateNewMMR(baseCtx({ isWin: true, matchupCount: 0, kills: 8, deaths: 2, assists: 6 }));
  const repeated = calculateNewMMR(baseCtx({ isWin: true, matchupCount: 8, kills: 8, deaths: 2, assists: 6 }));
  assert.equal(repeated, fresh, `対面回数ダンパーは廃止済みのため変動は同じはず: fresh=${fresh}, repeated=${repeated}`);
});

// ============ RANKS ============
// レビュー指摘: BRONZEがUNRANKEDと同値(1200)になっており、正直にBRONZEと自己申告した
// プレイヤーが未申告(UNRANKED)より低いIRON寄りの扱いになる矛盾があった(2026-08-08是正)。
test('RANKS: IRON < BRONZE < SILVER の順で単調増加し、BRONZEはUNRANKEDと重複しない', () => {
  assert.ok(RANKS.IRON < RANKS.BRONZE, `IRON(${RANKS.IRON}) < BRONZE(${RANKS.BRONZE}) のはず`);
  assert.ok(RANKS.BRONZE < RANKS.SILVER, `BRONZE(${RANKS.BRONZE}) < SILVER(${RANKS.SILVER}) のはず`);
  assert.notEqual(RANKS.BRONZE, RANKS.UNRANKED, 'BRONZEはUNRANKEDと同値であってはならない');
});

// ============ computeRepresentativeMmr ============
test('computeRepresentativeMmr: 試合数が全く無ければ5レーン単純平均', () => {
  const v = computeRepresentativeMmr({ TOP: 1200, JG: 1300, MID: 1000, ADC: 1100, SUP: 1400 });
  assert.equal(v, 1200); // (1200+1300+1000+1100+1400)/5
});

// レビュー指摘: 1レーンだけ1試合しただけで代表MMRがその1試合後の値そのものになり、
// 他4レーンの未検証な初期推定が完全に無視されていた(2026-08-08是正)。
// 信頼度ブレンドにより、試合数が少ないうちは単純平均寄りになるべき。
test('computeRepresentativeMmr: 1レーン1試合だけでは代表MMRがそのレーンの値そのものにはならない', () => {
  const mmrs = { TOP: 1500, JG: 1200, MID: 1200, ADC: 1200, SUP: 1200 }; // TOPだけ突出
  const v = computeRepresentativeMmr(mmrs, { TOP: 1 });
  assert.notEqual(v, 1500, 'TOP1戦だけの値がそのまま採用されてはいけない');
  assert.ok(v > 1200 && v < 1500, `単純平均(1200)とTOP値(1500)の間に収まるはず: ${v}`);
});

test('computeRepresentativeMmr: 試合数が十分多ければ重み付け平均にほぼ収束する', () => {
  const mmrs = { TOP: 1500, JG: 1200, MID: 1200, ADC: 1200, SUP: 1200 };
  const v = computeRepresentativeMmr(mmrs, { TOP: 100 });
  assert.equal(v, 1500, '試合数が十分あれば重み付け平均(=TOPの値)に収束するはず');
});

// ============ getKtmRank ============
test('getKtmRank: しきい値どおりにティアを返す（上位ティアから判定）', () => {
  assert.equal(getKtmRank(2000).name, 'CHALLENGER');
  assert.equal(getKtmRank(1350).name, 'GOLD IV');   // GOLD IV の下限がちょうど1350
  assert.equal(getKtmRank(1349).name, 'SILVER I');  // 1350未満はSILVER I(下限1310)
  assert.equal(getKtmRank(1200).name, 'SILVER IV');
  assert.equal(getKtmRank(0).name, 'UNRANKED');
});

// 2026-10-17: 他レーンへの波及は「試合前で10試合未満」のレーンだけ（ユーザー判断）
test('全レーン波及: 10試合以上のレーンは他レーンの結果で動かない', () => {
  const rates = { TOP: 1400, JG: 1500, MID: 1300, ADC: 1300, SUP: 1300 };
  const games = { TOP: 3, JG: 86, MID: 9, ADC: 10, SUP: 0 };
  const r = propagateCrossLaneMmr(rates, 'TOP', -20, games);
  assert.equal(r.TOP, 1380); // 出たレーンは delta
  assert.equal(r.JG, 1500);  // 86試合 → 波及なし
  assert.equal(r.MID, 1295); // 9試合 → 25% 波及
  assert.equal(r.ADC, 1300); // ちょうど10試合 → 波及なし
  assert.equal(r.SUP, 1295); // 0試合 → 波及
});
test('全レーン波及: 試合数を渡さない時は従来どおり全レーン', () => {
  const r = propagateCrossLaneMmr({ TOP: 1400, JG: 1500, MID: 1300, ADC: 1300, SUP: 1300 }, 'TOP', 20);
  assert.equal(r.JG, 1505);
});

// 2026-10-17: KDAボーナスは最大 +15。基準は勝ち負け×ロールの中央値（救済＋勝利への影響力）
test('KDAボーナス: 上限15・同じロール同じ結果の基準で0・基準+3.0で上限', () => {
  assert.equal(KDA_BONUS_MAX, 15);
  assert.equal(calculateKdaBonus(1.2, 'TOP', false), 0);
  assert.ok(Math.abs(calculateKdaBonus(2.2, 'TOP', false) - 5) < 1e-9);
  assert.equal(calculateKdaBonus(4.2, 'TOP', false), 15);
  assert.equal(calculateKdaBonus(7.0, 'JG', true), 0);
  assert.equal(calculateKdaBonus(20, 'ADC', true), 15);
  // ロール不明は勝ち 5.25 / 負け 1.3 基準
  assert.equal(calculateKdaBonus(5.25, undefined, true), 0);
});

test('KDAボーナス: 同じKDA 3.0 でも、負けなら救済され、勝ちなら付かない', () => {
  assert.ok(calculateKdaBonus(3.0, 'MID', false) > 0);
  assert.equal(calculateKdaBonus(3.0, 'MID', true), 0);
});

test('KDAボーナス（2026-11-15改訂）: SUP(4.5) と TOP(3.0) の緩和が正しく反映されていること', () => {
  // SUP: KDA 5.0 で勝利した時、旧基準(5.7)では0だったが新基準(4.5)では加点が付くこと
  assert.ok(calculateKdaBonus(5.0, 'SUP', true) > 0);
  // TOP: KDA 3.2 で勝利した時、旧基準(3.5)では0だったが新基準(3.0)では加点が付くこと
  assert.ok(calculateKdaBonus(3.2, 'TOP', true) > 0);
});
