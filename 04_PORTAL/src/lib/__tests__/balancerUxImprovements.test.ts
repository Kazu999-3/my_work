/**
 * チーム分けページ改善（2027-01-02）の回帰テスト。
 * 技法: 境界値分析・同値分割・イミュータブル性検証。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { diagnoseMmrGaps } from '../balancer/diagnosis';
import { summarizeActiveLanePreferences, normalizePrimaryLane } from '../balancer/laneSummary';
import { applyManualSwap, swapWholeTeams } from '../balancer/teams';

function makeRoster(count: number, baseMmr = 1300) {
  return Array.from({ length: count }, (_, i) => ({
    id: i + 1,
    name: `P${i + 1}`,
    is_active: true,
    is_spectator_fixed: false,
    mmr: baseMmr,
    mmr_top: baseMmr,
    mmr_jg: baseMmr,
    mmr_mid: baseMmr,
    mmr_adc: baseMmr,
    mmr_sup: baseMmr,
    role_preferences: { primary: 'ALL', secondary: '-' },
  }));
}

// ── 1. diagnoseMmrGaps（境界値分析・見学除外・最高レーンMMR基準） ──

test('diagnoseMmrGaps: 見学固定（is_spectator_fixed=true）の高MMRプレイヤーは診断から除外される', () => {
  const players = makeRoster(10, 1300);
  // 11人目に極端な高MMRを追加するが「見学固定」にする
  players.push({
    id: 11,
    name: 'HighSpec',
    is_active: true,
    is_spectator_fixed: true,
    mmr: 2000,
    mmr_top: 2000,
    mmr_jg: 1300,
    mmr_mid: 1300,
    mmr_adc: 1300,
    mmr_sup: 1300,
    role_preferences: { primary: 'TOP', secondary: '-' },
  });
  assert.equal(diagnoseMmrGaps(players, 250), null);
});

test('diagnoseMmrGaps: 見学固定を除くと10名未満になる場合は null を返す', () => {
  const players = makeRoster(10, 1300);
  players[0].is_spectator_fixed = true;
  players[1].mmr_mid = 1900;
  assert.equal(diagnoseMmrGaps(players, 250), null);
});

test('diagnoseMmrGaps: 境界値（ちょうど250は警告なし、251で最高レーンMMR基準の警告が出る）', () => {
  const playersBoundary = makeRoster(10, 1300);
  // 代表MMRは1300のまま、1レーンだけ +250（1550）
  playersBoundary[0].mmr_jg = 1550;
  assert.equal(diagnoseMmrGaps(playersBoundary, 250), null);

  const playersOver = makeRoster(10, 1300);
  playersOver[0].mmr_jg = 1551;
  const diag = diagnoseMmrGaps(playersOver, 250);
  assert.ok(diag !== null);
  assert.equal(diag.orphans.length, 1);
  assert.equal(diag.orphans[0].player.name, 'P1');
  assert.equal(diag.orphans[0].mmr, 1551);
  assert.equal(diag.orphans[0].gap, 251);
  assert.equal(diag.spread, 251);
});

// ── 2. summarizeActiveLanePreferences（同値分割・境界値） ──

test('normalizePrimaryLane: 表記揺れ（JUNGLE/SUPPORT/BOT/FILL/未設定）を正規化する', () => {
  assert.equal(normalizePrimaryLane('jungle'), 'JG');
  assert.equal(normalizePrimaryLane('SUPPORT'), 'SUP');
  assert.equal(normalizePrimaryLane('bot'), 'ADC');
  assert.equal(normalizePrimaryLane('FILL'), 'ALL');
  assert.equal(normalizePrimaryLane(null), 'ALL');
  assert.equal(normalizePrimaryLane(''), 'ALL');
});

test('summarizeActiveLanePreferences: 参加0名（不参加・見学のみ）は missingLanes 空で返す', () => {
  const res = summarizeActiveLanePreferences([
    { is_active: false, role_preferences: { primary: 'TOP' } },
    { is_active: true, is_spectator_fixed: true, role_preferences: { primary: 'MID' } },
  ]);
  assert.equal(res.total, 0);
  assert.deepEqual(res.missingLanes, []);
  assert.deepEqual(res.crowdedLanes, []);
});

test('summarizeActiveLanePreferences: 不足レーン（0人）と集中レーン（3人以上）を見学・不参加を除外して検出する', () => {
  const res = summarizeActiveLanePreferences([
    { is_active: true, role_preferences: { primary: 'MID' } },
    { is_active: true, role_preferences: { primary: 'MID' } },
    { is_active: true, role_preferences: { primary: 'MID' } },
    { is_active: true, role_preferences: { primary: 'TOP' } },
    { is_active: true, role_preferences: { primary: 'BOT' } },
    { is_active: true, role_preferences: { primary: 'SUPPORT' } },
    { is_active: true, role_preferences: { primary: 'FILL' } },
    // 見学固定の JG は集計に含めない
    { is_active: true, is_spectator_fixed: true, role_preferences: { primary: 'JUNGLE' } },
    // 不参加の JG も集計に含めない
    { is_active: false, role_preferences: { primary: 'JG' } },
  ]);
  assert.equal(res.total, 7);
  assert.equal(res.counts.MID, 3);
  assert.equal(res.counts.JG, 0);
  assert.equal(res.counts.ADC, 1);
  assert.equal(res.counts.SUP, 1);
  assert.equal(res.counts.ALL, 1);
  assert.deepEqual(res.missingLanes, ['JG']);
  assert.deepEqual(res.crowdedLanes, ['MID']);
});

// ── 3. applyManualSwap / swapWholeTeams（イミュータブル性検証） ──

function makeSampleBalanceResult() {
  const roles = ['TOP', 'JG', 'MID', 'ADC', 'SUP'];
  return {
    teamBlue: roles.map((r, i) => ({ name: `B${i + 1}`, currentRole: r, mmr: 1300 + i * 10, mainLane: r, subLane: '-' })),
    teamRed: roles.map((r, i) => ({ name: `R${i + 1}`, currentRole: r, mmr: 1300 + i * 10, mainLane: r, subLane: '-' })),
    spectators: ['S1', 'S2'],
    teamBlueMMR: 6600,
    teamRedMMR: 6600,
    mmrDiff: 0,
  };
}

test('applyManualSwap: Blue⇄Red 入れ替え後も元のオブジェクト・配列・currentRoleが一切破壊されない', () => {
  const original = makeSampleBalanceResult();
  const snapshot = JSON.stringify(original);
  const roster = [
    ...original.teamBlue.map((p, i) => ({ id: i + 1, name: p.name, mmr: p.mmr })),
    ...original.teamRed.map((p, i) => ({ id: i + 10, name: p.name, mmr: p.mmr })),
    { id: 20, name: 'S1', mmr: 1400 },
  ];

  const swapped = applyManualSwap(original, roster, 'teamRed', 'JG', 'B1');
  assert.ok(swapped !== null);
  // 元オブジェクトが完全不変
  assert.equal(JSON.stringify(original), snapshot);
  // 新結果では B1 が RED JG、R2 が BLUE TOP になっている
  assert.equal(swapped.teamRed.find((p: any) => p.currentRole === 'JG')?.name, 'B1');
  assert.equal(swapped.teamBlue.find((p: any) => p.currentRole === 'TOP')?.name, 'R2');
});

test('applyManualSwap: 選手⇄待機メンバー入れ替えでも元オブジェクトが不変で正しく入れ替わる', () => {
  const original = makeSampleBalanceResult();
  const snapshot = JSON.stringify(original);
  const roster = [{ id: 20, name: 'S1', mmr: 1450, role_preferences: { primary: 'MID', secondary: 'TOP' } }];

  // 待機 S1 を BLUE TOP へ入れる
  const swappedIn = applyManualSwap(original, roster, 'teamBlue', 'TOP', 'S1');
  assert.ok(swappedIn !== null);
  assert.equal(JSON.stringify(original), snapshot);
  assert.equal(swappedIn.teamBlue.find((p: any) => p.currentRole === 'TOP')?.name, 'S1');
  assert.equal(swappedIn.spectators[0], 'B1');

  // 逆にチームメンバー B1 を待機スロット0へ入れる
  const swappedOut = applyManualSwap(original, roster, 'spectators', '0', 'B1');
  assert.ok(swappedOut !== null);
  assert.equal(JSON.stringify(original), snapshot);
  assert.equal(swappedOut.spectators[0], 'B1');
  assert.equal(swappedOut.teamBlue.find((p: any) => p.currentRole === 'TOP')?.name, 'S1');
});

test('swapWholeTeams: 陣営丸ごと反転しても元オブジェクトが破壊されない', () => {
  const original = makeSampleBalanceResult();
  const snapshot = JSON.stringify(original);
  const swapped = swapWholeTeams(original);
  assert.equal(JSON.stringify(original), snapshot);
  assert.equal(swapped.teamBlue[0].name, 'R1');
  assert.equal(swapped.teamRed[0].name, 'B1');
});
