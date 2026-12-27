import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CONTROL_WARD_ID,
  YELLOW_TRINKET_ID,
  evaluateOverlayShopAndVision,
  isNativeOverlayQuery,
} from '../overlayNativeBridge';

test('isNativeOverlayQuery は ?native=1 のみ true を返す', () => {
  assert.equal(isNativeOverlayQuery('?native=1'), true);
  assert.equal(isNativeOverlayQuery('?foo=bar&native=1'), true);
  assert.equal(isNativeOverlayQuery('?native=0'), false);
  assert.equal(isNativeOverlayQuery(''), false);
});

test('境界値分析: evaluateOverlayShopAndVision の Zar.gg/Blitz 判定', () => {
  // 序盤(2:00)はピンクワード・トリンケット警告を出さない
  const early = evaluateOverlayShopAndVision({
    gameTimeSec: 120,
    level: 3,
    currentGold: 500,
    isDead: false,
    isJungle: true,
    items: [YELLOW_TRINKET_ID],
    lastVisionChangeSec: 0,
  });
  assert.equal(early.controlWardMissing, false);
  assert.equal(early.trinketSwapHint, null);
  assert.equal(early.visionStaleAlert, null);
  assert.equal(early.showShopGuide, false);

  // JG 5:00・デス中・ピンクなし・黄色トリンケット・3分間視界変化なし -> 全発火
  const active = evaluateOverlayShopAndVision({
    gameTimeSec: 300,
    level: 5,
    currentGold: 900,
    isDead: true,
    isJungle: true,
    items: [YELLOW_TRINKET_ID],
    lastVisionChangeSec: 120,
  });
  assert.equal(active.controlWardMissing, true);
  assert.match(active.trinketSwapHint || '', /赤レンズ/);
  assert.match(active.visionStaleAlert || '', /3分間視界スコア増加なし/);
  assert.equal(active.showShopGuide, true);

  // ピンク所持＋赤レンズ切替済み＋視界更新あり -> 警告なし
  const clean = evaluateOverlayShopAndVision({
    gameTimeSec: 600,
    level: 10,
    currentGold: 800,
    isDead: true,
    isJungle: true,
    items: [CONTROL_WARD_ID, 3364],
    lastVisionChangeSec: 550,
  });
  assert.equal(clean.controlWardMissing, false);
  assert.equal(clean.trinketSwapHint, null);
  assert.equal(clean.visionStaleAlert, null);
  assert.equal(clean.showShopGuide, false);
});
