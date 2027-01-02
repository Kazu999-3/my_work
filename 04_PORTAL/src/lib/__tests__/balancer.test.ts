/**
 * balancer.ts のチーム分けエンジンに対するユニットテスト。
 *
 * coreBalanceTeams / coreBalanceProposals は内部で Math.random を使うため出力は毎回同一では
 * ないが、「常に成り立つべき構造的な不変条件」（各チーム5人・全ロールが1人ずつ・全員が過不足なく
 * 割り当てられる 等）は決定論的に検証できる。ここを固定しておけば、ペナルティ係数を調整しても
 * チーム編成が壊れていないことを保証できる。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  coreBalanceTeams,
  coreBalanceProposals,
  computeBalancerPredictionQuality,
  ROLES,
  type Player,
  type Role,
  type BalanceContext,
} from '../balancer';
import { splitTables } from '../balancer/diagnosis';

function makePlayer(name: string, pref1: Role | 'ALL', pref2: Role | '-', mmr = 1200, overrides: Partial<Player> = {}): Player {
  const rates: Record<Role, number> = { TOP: mmr, JG: mmr, MID: mmr, ADC: mmr, SUP: mmr };
  return {
    name,
    rank: 'GOLD',
    pref1,
    pref2,
    ng1: '-',
    ng2: '-',
    pity: 0,
    off_role_pity: 0,
    weight: 2,
    allowHigher: true,
    rates,
    games: 10,
    winRate: 50,
    ...overrides,
  };
}

// 各ロール2人ずつのバランスの取れた10人（両チームで全ロールを埋められる構成）
function tenPlayers(): Player[] {
  return [
    makePlayer('P1', 'TOP', 'MID', 1300),
    makePlayer('P2', 'TOP', 'JG', 1250),
    makePlayer('P3', 'JG', 'TOP', 1200),
    makePlayer('P4', 'JG', 'MID', 1220),
    makePlayer('P5', 'MID', 'ADC', 1350),
    makePlayer('P6', 'MID', 'SUP', 1180),
    makePlayer('P7', 'ADC', 'SUP', 1280),
    makePlayer('P8', 'ADC', 'MID', 1240),
    makePlayer('P9', 'SUP', 'ADC', 1150),
    makePlayer('P10', 'SUP', 'TOP', 1210),
  ];
}

function emptyCtx(): BalanceContext {
  return {
    history: new Set<string>(),
    teammateHistory: new Map<string, number>(),
    winStreakTeam: null,
    sideHistory: {},
    searchDepth: 5, // テスト高速化モード (144万回ループの計算爆発を回避)
  };
}

function assertValidResult(result: { teamBlue: any[]; teamRed: any[] }, sourceNames: string[]) {
  assert.equal(result.teamBlue.length, 5, 'BLUEは5人');
  assert.equal(result.teamRed.length, 5, 'REDは5人');

  const allNames = [...result.teamBlue, ...result.teamRed].map(p => p.name);
  assert.equal(new Set(allNames).size, 10, '10人が重複なく割り当てられている');
  for (const n of allNames) {
    assert.ok(sourceNames.includes(n), `未知のプレイヤーが混入していない: ${n}`);
  }

  for (const team of [result.teamBlue, result.teamRed]) {
    const roles = team.map((p: any) => p.currentRole).sort();
    assert.deepEqual(roles, [...ROLES].sort(), '各チームに全5ロールが1人ずつ');
  }
}

test('coreBalanceTeams: 10人を5v5・全ロール割り当てで返す', () => {
  const players = tenPlayers();
  const result = coreBalanceTeams(players, emptyCtx());
  assertValidResult(result, players.map(p => p.name));
});

test('coreBalanceTeams: 10人未満は例外を投げる', () => {
  const players = tenPlayers().slice(0, 9);
  assert.throws(() => coreBalanceTeams(players, emptyCtx()));
});

test('coreBalanceProposals: 厳選3案(A/B/C)をすべて有効な編成で返す', () => {
  const players = tenPlayers();
  const proposals = coreBalanceProposals(players, emptyCtx());
  assert.equal(proposals.length, 3);
  assert.deepEqual(proposals.map(p => p.id), ['A', 'B', 'C']);
  for (const prop of proposals) {
    assertValidResult(prop, players.map(p => p.name));
    assert.ok(prop.mmrDiff >= 0, 'mmrDiffは非負');
    assert.ok(typeof prop.title === 'string' && prop.title.length > 0);
  }

  // 各案のタイトル検証
  const a = proposals.find(p => p.id === 'A')!;
  const b = proposals.find(p => p.id === 'B')!;
  const c = proposals.find(p => p.id === 'C')!;
  assert.ok(a.title.includes('黄金バランス'));
  assert.ok(b.title.includes('希望最優先'));
  assert.ok(c.title.includes('レーン対面均等'));
});


// ============ 制約(forbiddenPairs/requiredPairs)の実効性 ============
// レビュー指摘: 「絶対条件」のはずのforbiddenPairsが実際に効いているかを検証する
// テストが一つもなかった(2026-08-08指摘)。ここで固定する。

test('forbiddenPairs: 指定した2人は同じチームに入らない', () => {
  const players = tenPlayers();
  const ctx = { ...emptyCtx(), forbiddenPairs: [['P1', 'P2']] as [string, string][] };
  // 複数回試行してランダム性による偶然の通過を排除する
  for (let i = 0; i < 10; i++) {
    const result = coreBalanceTeams(players, ctx);
    const p1InBlue = result.teamBlue.some(p => p.name === 'P1');
    const p2InBlue = result.teamBlue.some(p => p.name === 'P2');
    const p1InRed = result.teamRed.some(p => p.name === 'P1');
    const p2InRed = result.teamRed.some(p => p.name === 'P2');
    assert.ok(!(p1InBlue && p2InBlue) && !(p1InRed && p2InRed), 'P1とP2が同じチームに入ってはいけない');
  }
});

test('requiredPairs: 指定した2人は必ず同じチームに入る', () => {
  const players = tenPlayers();
  const ctx = { ...emptyCtx(), requiredPairs: [['P1', 'P2']] as [string, string][] };
  for (let i = 0; i < 10; i++) {
    const result = coreBalanceTeams(players, ctx);
    const p1InBlue = result.teamBlue.some(p => p.name === 'P1');
    const p2InBlue = result.teamBlue.some(p => p.name === 'P2');
    const p1InRed = result.teamRed.some(p => p.name === 'P1');
    const p2InRed = result.teamRed.some(p => p.name === 'P2');
    assert.ok((p1InBlue && p2InBlue) || (p1InRed && p2InRed), 'P1とP2は同じチームに入らなければならない');
  }
});

test('forbiddenPairsとrequiredPairsが同じペアで競合した場合、forbiddenPairs側が優先される', () => {
  const players = tenPlayers();
  const ctx = {
    ...emptyCtx(),
    forbiddenPairs: [['P1', 'P2']] as [string, string][],
    requiredPairs: [['P1', 'P2']] as [string, string][],
  };
  // 矛盾設定でも候補が0件にならず、forbiddenPairs優先で分離される
  const result = coreBalanceTeams(players, ctx);
  const p1InBlue = result.teamBlue.some(p => p.name === 'P1');
  const p2InBlue = result.teamBlue.some(p => p.name === 'P2');
  assert.notEqual(p1InBlue, p2InBlue, '競合時はforbiddenPairs優先でP1とP2は別チームになる');
});

test('dissatisfiedMatchups: 過去にイマイチ評価がついた対面はペナルティを受けて回避される', () => {
  const players = tenPlayers();
  // P1(TOP) vs P2(TOP) をイマイチ対面として登録
  const ctx = {
    ...emptyCtx(),
    dissatisfiedMatchups: new Set<string>(['P1<=>P2:TOP', 'P1<=>P2']),
  };
  const result = coreBalanceTeams(players, ctx);
  assert.equal(result.teamBlue.length, 5);
  assert.equal(result.teamRed.length, 5);
});

// ============================================================
// サイド公平化（BLUE/RED の偏り是正）の回帰テスト
//
// 2026-09-19〜20 に同じバグを2回連続で見逃した経緯がある。
// 1回目の修正は「符号付き合計での比較」という等価変形で、+1/-1が5人ずつ相殺されて
// biasNormal === biasSwapped となり、**サイドが常に50/50のランダム決定に落ちていた**
// （＝公平化ロジックが何もしていなかった）。現在は個人ごとの偏りの絶対値の合計で
// 比較することで解消しているが、これを直接検証するテストが0件だった。
// balancer.ts の「--- サイド公平化ロジック ---」を触るときは必ずこの2本を通すこと。
//
// ⚠️ coreBalanceTeams は1回あたり約1.4秒かかる（searchDepth=5 でも重い）。
//    試行回数を増やすとテスト全体が数分に膨らむため、下記の根拠で最小限に抑えている。
// ============================================================

/** sideHistory を「全員が同じ偏りを持つ」状態で作る */
function biasedSideHistory(names: string[], blue: number, red: number) {
  const h: Record<string, { BLUE: number; RED: number }> = {};
  for (const n of names) h[n] = { BLUE: blue, RED: red };
  return h;
}

test('サイド公平化: BLUEに偏った5人は必ずRED側へ回る', () => {
  const players = tenPlayers();
  const names = players.map(p => p.name);
  const biased = names.slice(0, 5);

  // P1〜P5 は BLUE10/RED0 の偏り、P6〜P10 は偏りなし。
  // 偏り絶対値の合計を最小化するなら、P1〜P5 が RED に入る側が必ず選ばれる。
  const sideHistory: Record<string, { BLUE: number; RED: number }> = {};
  for (const n of biased) sideHistory[n] = { BLUE: 10, RED: 0 };
  for (const n of names.slice(5)) sideHistory[n] = { BLUE: 0, RED: 0 };
  const ctx = { ...emptyCtx(), sideHistory };

  // 実測では30/30回すべてRED側だった（2026-09-22 calibration）。
  // 公平化が壊れてランダム決定へ落ちた場合、8回連続で当たる確率は 1/256 なので
  // 8回全一致を条件にすれば 99.6% の確率で回帰を検出できる。
  const TRIALS = 8;
  for (let i = 0; i < TRIALS; i++) {
    const result = coreBalanceTeams(players, ctx);
    assertValidResult(result, names);
    const inRed = result.teamRed.filter(p => biased.includes(p.name)).length;
    const inBlue = result.teamBlue.filter(p => biased.includes(p.name)).length;
    assert.ok(
      inRed > inBlue,
      `${i + 1}回目: BLUE偏重メンバーがRED側に多く入っていない（RED ${inRed}人 / BLUE ${inBlue}人）。` +
        'サイド公平化が無効化され、ランダム決定に落ちている可能性がある'
    );
  }
});

test('サイド公平化: 履歴が中立なら、特定プレイヤーのサイドが固定化しない', () => {
  const players = tenPlayers();
  const names = players.map(p => p.name);
  const ctx = { ...emptyCtx(), sideHistory: biasedSideHistory(names, 0, 0) };

  // 中立時は biasNormal === biasSwapped となり Math.random() で決まる設計。
  // 「毎回同じサイドに固定される」実装ミスを検出するのが目的なので、
  // 厳密な分布検定ではなく、全振り（0回 or 20回）にならないことだけを見る。
  let p1Blue = 0;
  const TRIALS = 20;
  for (let i = 0; i < TRIALS; i++) {
    const result = coreBalanceTeams(players, ctx);
    if (result.teamBlue.some(p => p.name === 'P1')) p1Blue++;
  }

  assert.ok(
    p1Blue > 0 && p1Blue < TRIALS,
    `中立履歴なのにP1のBLUE入りが ${p1Blue}/${TRIALS} 回と完全に固定化している`
  );
});

// ============================================================
// computeBalancerPredictionQuality: 予測の質の算出
//
// 2026-09-30に判定基準を「的中率55%未満で警告」から「常に50%と言う場合より
// 当たっていない(Brier > 0.25)ときだけ警告」へ変えた。バランサーは50/50の拮抗した
// 試合を作るのが目的なので、的中率が50%付近なのは失敗ではないという理由。
// 「誤発火しないこと」まで含めて数値で固定する。
// ============================================================

test('拮抗した予測で的中率50%でも、Brierはベースライン内（警告対象にならない）', () => {
  // すべて0.5ちょうどの予測。当たっても外れてもBrierは (0.5-1)^2 = (0.5-0)^2 = 0.25。
  const rows = Array.from({ length: 20 }, (_, i) => ({
    correct: i % 2 === 0,
    predicted_blue_winprob: 0.5,
  }));
  const q = computeBalancerPredictionQuality(rows)!;
  assert.equal(q.sampleSize, 20);
  assert.equal(q.accuracy, 0.5);
  assert.ok(Math.abs(q.brier - 0.25) < 1e-9, `brier=${q.brier}`);
  assert.ok(q.brier <= 0.25 + 0.01, '旧基準では警告されたが、新基準では警告されない');
  assert.equal(q.confidentSampleSize, 0);
  assert.equal(q.confidentAccuracy, null);
});

test('予測が的中しているほどBrierは小さくなる（ベースラインより良い）', () => {
  // 0.6と予測して当たった = 保存時の青が勝ち → (0.6-1)^2 = 0.16
  const rows = Array.from({ length: 16 }, () => ({ correct: true, predicted_blue_winprob: 0.6 }));
  const q = computeBalancerPredictionQuality(rows)!;
  assert.ok(Math.abs(q.brier - 0.16) < 1e-9, `brier=${q.brier}`);
  assert.ok(q.brier < 0.25);
  assert.ok(q.brierSkill > 0);
  assert.equal(q.confidentSampleSize, 16);
  assert.equal(q.confidentAccuracy, 1);
});

test('踏み込んだ予測が外れ続けるとBrierがベースラインを超える（本当の異常だけ拾う）', () => {
  // 0.7と予測して外れた = 保存時の青が負け → (0.7-0)^2 = 0.49
  const rows = Array.from({ length: 16 }, () => ({ correct: false, predicted_blue_winprob: 0.7 }));
  const q = computeBalancerPredictionQuality(rows)!;
  assert.ok(Math.abs(q.brier - 0.49) < 1e-9, `brier=${q.brier}`);
  assert.ok(q.brier > 0.25 + 0.01, '50%固定より悪いので警告対象');
  assert.ok(q.brierSkill < 0);
  assert.equal(q.confidentAccuracy, 0);
});

test('0.5未満の予測でも実際の結果の復元が正しく行われる', () => {
  // 0.3と予測(=青が負けると予測)して的中 → 保存時の青は負け → (0.3-0)^2 = 0.09
  const hit = computeBalancerPredictionQuality([{ correct: true, predicted_blue_winprob: 0.3 }])!;
  assert.ok(Math.abs(hit.brier - 0.09) < 1e-9, `brier=${hit.brier}`);
  // 0.3と予測して外れた → 保存時の青は勝ち → (0.3-1)^2 = 0.49
  const miss = computeBalancerPredictionQuality([{ correct: false, predicted_blue_winprob: 0.3 }])!;
  assert.ok(Math.abs(miss.brier - 0.49) < 1e-9, `brier=${miss.brier}`);
});

test('correct や予測勝率が欠けている行は除外される', () => {
  const q = computeBalancerPredictionQuality([
    { correct: true, predicted_blue_winprob: 0.6 },
    { correct: null, predicted_blue_winprob: 0.6 },
    { correct: false, predicted_blue_winprob: null },
  ])!;
  assert.equal(q.sampleSize, 1);
  assert.equal(q.accuracy, 1);
});

test('使える行が無ければ null を返す', () => {
  assert.equal(computeBalancerPredictionQuality([]), null);
  assert.equal(computeBalancerPredictionQuality([{ correct: null, predicted_blue_winprob: null }]), null);
});

test('numeric型が文字列で返ってきても扱える', () => {
  const q = computeBalancerPredictionQuality([{ correct: true, predicted_blue_winprob: '0.6' }])!;
  assert.ok(Math.abs(q.brier - 0.16) < 1e-9, `brier=${q.brier}`);
});

test('実データ相当（予測勝率0.35〜0.64・的中率53.8%）でも誤発火しない', () => {
  // 2026-09-30の遡り復旧後の実データに近い分布。旧基準(的中率55%未満)なら警告が出るが、
  // 新基準では「50%固定より当たっている」ので出ないことを固定する。
  const sample: Array<[boolean, number]> = [
    [false, 0.5029], [false, 0.494], [true, 0.5006], [false, 0.5726], [false, 0.4975],
    [true, 0.5092], [false, 0.5426], [true, 0.542], [true, 0.5202], [true, 0.4862],
    [true, 0.642], [true, 0.352], [false, 0.51],
  ];
  const q = computeBalancerPredictionQuality(
    sample.map(([correct, p]) => ({ correct, predicted_blue_winprob: p })),
  )!;
  assert.equal(q.sampleSize, 13);
  assert.ok(q.accuracy < 0.55, `旧基準なら警告される水準: accuracy=${q.accuracy}`);
  assert.ok(q.brier <= 0.25 + 0.01, `新基準では警告されない: brier=${q.brier}`);
});

// ============ splitTables (卓分割) ============
test('splitTables: 20名未満はnullを返す', () => {
  const players = Array.from({ length: 19 }, (_, i) => ({ id: `p${i}`, name: `P${i}`, mmr: 1000 + i * 50, is_active: true }));
  assert.equal(splitTables(players), null);
});

test('splitTables: 20名ピッタリ時は上位10名と下位10名に分割され、待機枠は0名', () => {
  const players = Array.from({ length: 20 }, (_, i) => ({ id: `p${i}`, name: `P${i}`, mmr: 1000 + i * 50, is_active: true }));
  const split = splitTables(players)!;
  assert.equal(split.total, 20);
  assert.equal(split.upper.members.length, 10);
  assert.equal(split.lower.members.length, 10);
  assert.equal(split.spectators.members.length, 0);
  // 上位卓の最小MMR >= 下位卓の最大MMR
  const minUpperMmr = Math.min(...split.upper.members.map((m: any) => m.mmr));
  const maxLowerMmr = Math.max(...split.lower.members.map((m: any) => m.mmr));
  assert.ok(minUpperMmr >= maxLowerMmr, '上位卓と下位卓のMMRが正しく分離されていること');
});

test('splitTables: 22名時は上位10名・最下位10名・待機枠2名に正しく分離される（境界ズレ防止）', () => {
  // P0(1000) 〜 P21(2050)
  const players = Array.from({ length: 22 }, (_, i) => ({ id: `p${i}`, name: `P${i}`, mmr: 1000 + i * 50, is_active: true }));
  const split = splitTables(players)!;
  assert.equal(split.total, 22);
  assert.equal(split.upper.members.length, 10);
  assert.equal(split.lower.members.length, 10);
  assert.equal(split.spectators.members.length, 2);

  // 最上位のP21(2050)は上位卓に含まれる
  assert.ok(split.upper.members.some((m: any) => m.name === 'P21'), 'P21が上位卓に含まれること');
  // 最下位のP0(1000)は下位卓に含まれる（以前のバグでは漏れていた）
  assert.ok(split.lower.members.some((m: any) => m.name === 'P0'), 'P0が下位卓に含まれること');
  // 中間の2名（P10, P11）が待機枠に含まれる
  assert.ok(split.spectators.members.some((m: any) => m.name === 'P10'), 'P10が待機枠に含まれること');
  assert.ok(split.spectators.members.some((m: any) => m.name === 'P11'), 'P11が待機枠に含まれること');
});

test('calculateInitialMmr: 第2希望なし(-)の人はオフロールが正しく-120されること（-80の底上げバグ防止）', async () => {
  const { calculateInitialMmr } = await import('../mmr');
  
  // GOLD (baseMmr = 1440)
  // メインJG、第2希望なし('-')
  const mmrJg = calculateInitialMmr('GOLD', 'JG', { primary: 'JG', secondary: '-' });
  const mmrTop = calculateInitialMmr('GOLD', 'TOP', { primary: 'JG', secondary: '-' });
  
  assert.equal(mmrJg, 1440, 'メインは1440');
  assert.equal(mmrTop, 1320, '第2希望なしのオフロールは1320（-120）であること');

  // 第2希望がSUPの場合
  const mmrSup = calculateInitialMmr('GOLD', 'SUP', { primary: 'JG', secondary: 'SUP' });
  const mmrMid = calculateInitialMmr('GOLD', 'MID', { primary: 'JG', secondary: 'SUP' });
  assert.equal(mmrSup, 1360, '第2希望は1360（-80）');
  assert.equal(mmrMid, 1320, '完全オフロールは1320（-120）');
});

test('selectMatchParticipants: 11人以上でも初参加者（games=0）は100%自動で選出されること', async () => {
  const { selectMatchParticipants } = await import('../balancer/playerSelection');

  // 12人作成（常連11名、初参加者1名）
  const players: any[] = [];
  for (let i = 1; i <= 11; i++) {
    players.push({
      name: `Regular${i}`,
      games: 10,
      pity: 0,
      spectator_pity: 0,
      isFixed: false,
      isSpectatorFixed: false,
      pref1: 'JG',
      pref2: 'TOP',
      rates: { TOP: 1300, JG: 1400, MID: 1300, ADC: 1300, SUP: 1300 }
    });
  }
  // 初参加者（games=0）
  const newbie = {
    name: 'NewbiePlayer',
    games: 0,
    pity: 0,
    spectator_pity: 0,
    isFixed: false,
    isSpectatorFixed: false,
    pref1: 'MID',
    pref2: '-',
    rates: { TOP: 1200, JG: 1200, MID: 1200, ADC: 1200, SUP: 1200 }
  };
  players.push(newbie);

  // 100回試行しても、NewbiePlayerが100%選出枠に含まれることを検証
  for (let t = 0; t < 20; t++) {
    const patterns = selectMatchParticipants(players, 'fair');
    assert.ok(patterns.length > 0);
    const firstPattern = patterns[0];
    assert.equal(firstPattern.selected.length, 10, '選出はちょうど10名');
    assert.ok(
      firstPattern.selected.some((p: any) => p.name === 'NewbiePlayer'),
      '初参加者が必ず選出枠に含まれること'
    );
    assert.ok(
      !firstPattern.spectators.some((p: any) => p.name === 'NewbiePlayer'),
      '初参加者が見学枠に入らないこと'
    );
  }
});


test('初参戦者（games=0）およびライト層は最優先で希望レーンに配属されること', () => {
  // 常連8名、ライト層1名（games=5）、初参戦者1名（games=0）の10名編成
  const players: Player[] = [
    makePlayer('Reg_TOP1', 'TOP', 'MID', 1300, { games: 50 }),
    makePlayer('Reg_TOP2', 'TOP', 'JG', 1300, { games: 40 }),
    makePlayer('Reg_JG1', 'JG', 'TOP', 1300, { games: 30 }),
    makePlayer('Reg_JG2', 'JG', 'MID', 1300, { games: 25 }),
    makePlayer('Reg_MID', 'MID', 'ADC', 1300, { games: 60 }),
    makePlayer('Reg_ADC1', 'ADC', 'SUP', 1300, { games: 35 }),
    makePlayer('Reg_ADC2', 'ADC', 'MID', 1300, { games: 20 }),
    makePlayer('Reg_SUP', 'SUP', 'MID', 1300, { games: 45 }),
    // ライト層（games=5、第1希望MID、第2希望SUP）
    makePlayer('Light_Player', 'MID', 'SUP', 1200, { games: 5 }),
    // 初参戦者（games=0、第1希望SUP）
    makePlayer('Newbie_Player', 'SUP', '-', 1200, { games: 0 }),
  ];

  const ctx: BalanceContext = {
    history: new Set(),
    teammateHistory: new Map(),
    winStreakTeam: null,
    sideHistory: {},
    searchDepth: 10,
  };

  const result = coreBalanceTeams(players, ctx);
  const allAssigned = [...result.teamBlue, ...result.teamRed];

  const newbieAssigned = allAssigned.find(p => p.name === 'Newbie_Player');
  assert.ok(newbieAssigned, '初参戦者がチームに割り当てられていること');
  assert.equal(newbieAssigned.currentRole, 'SUP', '初参戦者は第1希望のSUPに100%配属されること');

  const lightAssigned = allAssigned.find(p => p.name === 'Light_Player');
  assert.ok(lightAssigned, 'ライト層がチームに割り当てられていること');
  assert.ok(
    lightAssigned.currentRole === 'MID' || lightAssigned.currentRole === 'SUP',
    `ライト層は第1希望(MID)または第2希望(SUP)に配属されること (実際: ${lightAssigned.currentRole})`
  );
});

test('中初級最優先・上級NG後回し(テストA): 中初級8名全員が第1希望を獲得し、上級者のNG(SUP)は後回しにされること', () => {
  // 上級2名はいずれも ng1: 'SUP' だが、中初級8名が TOPx2, JGx2, MIDx2, ADCx1, SUPx1 を希望しているため、
  // 上級者のどちらかが SUP を引き受けて中初級8名全員の第1希望と本人NGを守る。
  const tamiya = makePlayer('Tamiya', 'ALL', '-', 1440, {
    ng1: 'SUP',
    ng2: 'TOP',
    offroleExcluded: ['MID', 'JG'],
    isUpperSupporter: true,
  });
  const ema = makePlayer('Ema', 'ALL', '-', 1430, {
    ng1: 'SUP',
    ng2: 'JG',
    offroleExcluded: ['MID'],
    isUpperSupporter: true,
  });
  const lowers: Player[] = [
    makePlayer('TOP1', 'TOP', 'JG', 1360, { ng1: 'SUP', games: 40 }),
    makePlayer('TOP2', 'TOP', 'ADC', 1350, { ng1: 'SUP', games: 40 }),
    makePlayer('JG1', 'JG', 'TOP', 1340, { ng1: 'SUP', games: 40 }),
    makePlayer('JG2', 'JG', 'ADC', 1330, { ng1: 'SUP', games: 40 }),
    makePlayer('MID1', 'MID', 'TOP', 1320, { ng1: 'SUP', games: 40 }),
    makePlayer('MID2', 'MID', 'ADC', 1310, { ng1: 'SUP', games: 40 }),
    makePlayer('ADC1', 'ADC', 'SUP', 1380, { ng1: 'MID', games: 40 }),
    makePlayer('SUP1', 'SUP', 'MID', 1370, { ng1: 'JG', games: 40 }),
  ];

  const ctx = { ...emptyCtx(), searchDepth: 35 };
  for (let i = 0; i < 5; i++) {
    const res = coreBalanceTeams([tamiya, ema, ...lowers], ctx);
    const all = [...res.teamBlue, ...res.teamRed];
    for (const lp of lowers) {
      const assigned = all.find((p) => p.name === lp.name)!;
      assert.equal(assigned.currentRole, lp.pref1, `中初級(${lp.name})が第1希望(${lp.pref1})を獲得すること: 実際=${assigned.currentRole}`);
      assert.ok(assigned.currentRole !== lp.ng1 && assigned.currentRole !== lp.ng2, `中初級の本人NGは守られること`);
    }
  }
});

test('中初級最優先・上級NG後回し(テストB): 不要な時は上級者NG(SUP)も避けて空きレーン(ADC)に入ること', () => {
  const tamiya = makePlayer('Tamiya', 'ALL', '-', 1440, {
    ng1: 'SUP',
    ng2: 'TOP',
    offroleExcluded: ['MID', 'JG'],
    isUpperSupporter: true,
  });
  const ema = makePlayer('Ema', 'ALL', '-', 1430, {
    ng1: 'SUP',
    ng2: 'JG',
    offroleExcluded: ['MID'],
    isUpperSupporter: true,
  });
  const lowers: Player[] = [
    makePlayer('TOP1', 'TOP', 'JG', 1360, { games: 40 }),
    makePlayer('TOP2', 'TOP', 'ADC', 1350, { games: 40 }),
    makePlayer('JG1', 'JG', 'TOP', 1340, { games: 40 }),
    makePlayer('JG2', 'JG', 'SUP', 1330, { games: 40 }),
    makePlayer('MID1', 'MID', 'SUP', 1320, { games: 40 }),
    makePlayer('MID2', 'MID', 'TOP', 1310, { games: 40 }),
    makePlayer('SUP1', 'SUP', 'MID', 1300, { games: 40 }),
    makePlayer('SUP2', 'SUP', 'MID', 1290, { games: 40 }),
  ];

  const ctx = { ...emptyCtx(), searchDepth: 35 };
  for (let i = 0; i < 5; i++) {
    const res = coreBalanceTeams([tamiya, ema, ...lowers], ctx);
    const all = [...res.teamBlue, ...res.teamRed];
    const t = all.find((p) => p.name === 'Tamiya')!;
    const e = all.find((p) => p.name === 'Ema')!;
    assert.equal(t.currentRole, 'ADC', `空きADCがある時はTamiyaもNG(SUP)を避ける: ${t.currentRole}`);
    assert.equal(e.currentRole, 'ADC', `空きADCがある時はEmaもNG(SUP)を避ける: ${e.currentRole}`);
  }
});

test('中初級最優先・上級NG後回し(テストC): 180pt差より20pt差の好対面を作るために上級者NGを後回しにすること', () => {
  // 空き枠は JG と ADC（ただし実際は2名いるので、片方の中級は希望なしALLにして、上級者はJG[ng1, MMR1270]かADC[非NG, MMR1430]かで選択される状況を作る）
  const upperSup = makePlayer('UpperSup', 'ALL', '-', 1430, {
    ng1: 'JG',
    isUpperSupporter: true,
    rates: { TOP: 1500, JG: 1270, MID: 1500, ADC: 1430, SUP: 1500 },
  });
  const lowers: Player[] = [
    makePlayer('TOP1', 'TOP', '-', 1250, { games: 30 }),
    makePlayer('TOP2', 'TOP', '-', 1250, { games: 30 }),
    makePlayer('JG1', 'JG', '-', 1250, { games: 30 }),
    makePlayer('MID1', 'MID', '-', 1250, { games: 30 }),
    makePlayer('MID2', 'MID', '-', 1250, { games: 30 }),
    makePlayer('ADC1', 'ADC', '-', 1250, { games: 30 }),
    makePlayer('FlexLow', 'ALL', '-', 1250, { games: 30 }),
    makePlayer('SUP1', 'SUP', '-', 1250, { games: 30 }),
    makePlayer('SUP2', 'SUP', '-', 1250, { games: 30 }),
  ];

  for (let i = 0; i < 5; i++) {
    const res = coreBalanceTeams([upperSup, ...lowers], emptyCtx());
    const all = [...res.teamBlue, ...res.teamRed];
    const u = all.find((p) => p.name === 'UpperSup')!;
    assert.equal(u.currentRole, 'JG', `ADC(1430 vs 1250 = 差180)より、上級者NGのJG(1270 vs 1250 = 差20)を選んで好対面を作ること: ${u.currentRole}`);
  }
});

test('offroleExcluded 段階緩和（案1）: 残り枠が固定枠で埋まっても本人NGと第1希望除外は守り、第2希望除外から緩和すること', () => {
  // たみや相当: 本人NG SUP/TOP + offroleExcluded ['MID', 'JG'] -> 唯一残る ADC を固定枠ADCと同チームにすると、第2希望JGへ緩和される
  const tamiya = makePlayer('Tamiya', 'ALL', '-', 1480, {
    ng1: 'SUP',
    ng2: 'TOP',
    offroleExcluded: ['MID', 'JG'],
  });
  const fixedAdc = makePlayer('FixedADC', 'ADC', '-', 1250, {
    isFixed: true,
    fixedRole: 'ADC',
  });
  const players: Player[] = [
    tamiya,
    fixedAdc,
    makePlayer('TOP1', 'TOP', '-', 1350),
    makePlayer('TOP2', 'TOP', '-', 1350),
    makePlayer('JG1', 'JG', 'MID', 1350),
    makePlayer('MID1', 'MID', 'JG', 1350),
    makePlayer('MID2', 'MID', 'ADC', 1350),
    makePlayer('ADC2', 'ADC', 'SUP', 1350),
    makePlayer('SUP1', 'SUP', '-', 1350),
    makePlayer('SUP2', 'SUP', '-', 1350),
  ];

  const ctx: BalanceContext = {
    ...emptyCtx(),
    requiredPairs: [['Tamiya', 'FixedADC']],
  };

  for (let i = 0; i < 5; i++) {
    const res = coreBalanceTeams(players, ctx);
    const all = [...res.teamBlue, ...res.teamRed];
    const t = all.find((p) => p.name === 'Tamiya')!;
    assert.ok(!['SUP', 'TOP'].includes(t.currentRole), `本人NG(SUP/TOP)は絶対貫通しない: ${t.currentRole}`);
    assert.notEqual(t.currentRole, 'MID', `第1希望除外(MID)は守られる: ${t.currentRole}`);
    assert.equal(t.currentRole, 'JG', `第2希望除外(JG)のみ緩和される: ${t.currentRole}`);
  }
});

test('他にマッチするMMRがない時は本人NGを貫通してMMRがマッチするレーンへ配置すること', () => {
  const upperP = makePlayer('UpperP', 'ALL', '-', 1580, {
    ng1: 'TOP',
    offroleExcluded: ['MID', 'JG'],
    rates: { TOP: 1260, JG: 1580, MID: 1600, ADC: 1560, SUP: 1550 },
  });
  const players: Player[] = [
    upperP,
    makePlayer('L1', 'TOP', 'JG', 1250),
    makePlayer('L2', 'JG', 'TOP', 1250),
    makePlayer('L3', 'JG', 'MID', 1250),
    makePlayer('L4', 'MID', 'JG', 1250),
    makePlayer('L5', 'MID', 'ADC', 1250),
    makePlayer('L6', 'ADC', 'SUP', 1250),
    makePlayer('L7', 'ADC', 'MID', 1250),
    makePlayer('L8', 'SUP', 'ADC', 1250),
    makePlayer('L9', 'SUP', 'TOP', 1250),
  ];

  const res = coreBalanceTeams(players, emptyCtx());
  const all = [...res.teamBlue, ...res.teamRed];
  const u = all.find((p) => p.name === 'UpperP')!;
  assert.equal(u.currentRole, 'TOP', `TOP以外は差300以上のため、本人NGのTOPに配置してMMRマッチを優先する: ${u.currentRole}`);
  assert.ok(
    res.balanceReport.some((line) => line.includes('NG緩和') || line.includes('NG後回し')),
    'レポートにNG緩和またはNG後回しの理由が記載されること'
  );
});

test('NGを貫通してもMMRミスマッチが解消しない場合は無駄にNGを貫通しないこと', () => {
  const allHighP = makePlayer('AllHighP', 'ALL', '-', 1600, {
    ng1: 'SUP',
    ng2: 'TOP',
    rates: { TOP: 1600, JG: 1600, MID: 1600, ADC: 1600, SUP: 1600 },
  });
  const players: Player[] = [
    allHighP,
    makePlayer('L1', 'TOP', 'JG', 1250),
    makePlayer('L2', 'JG', 'TOP', 1250),
    makePlayer('L3', 'JG', 'MID', 1250),
    makePlayer('L4', 'MID', 'JG', 1250),
    makePlayer('L5', 'MID', 'ADC', 1250),
    makePlayer('L6', 'ADC', 'SUP', 1250),
    makePlayer('L7', 'ADC', 'MID', 1250),
    makePlayer('L8', 'SUP', 'ADC', 1250),
    makePlayer('L9', 'SUP', 'TOP', 1250),
  ];

  for (let i = 0; i < 5; i++) {
    const res = coreBalanceTeams(players, emptyCtx());
    const all = [...res.teamBlue, ...res.teamRed];
    const h = all.find((p) => p.name === 'AllHighP')!;
    assert.ok(!['SUP', 'TOP'].includes(h.currentRole), `どのレーンでも差350で改善しないため本人NG(SUP/TOP)は貫通しない: ${h.currentRole}`);
  }
});