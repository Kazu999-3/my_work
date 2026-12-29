import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CONTROL_WARD_ID,
  YELLOW_TRINKET_ID,
  evaluateMinimalHudState,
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

test('境界値分析: evaluateMinimalHudState の LCKコンテクスト展開・WeakAurasバッジ・F1マイクロバー', () => {
  // 1. 開幕90秒ちょうど: opening展開・通常バッジなし
  const opening = evaluateMinimalHudState({
    gameTimeSec: 90,
    level: 1,
    currentGold: 0,
    cs: 0,
    wardScore: 0,
    deaths: 0,
    isDead: false,
    isJungle: true,
    items: [YELLOW_TRINKET_ID],
    lastVisionChangeSec: 0,
    dragonRemainingSec: 210,
    baronRemainingSec: 1110,
  });
  assert.equal(opening.activeDrawer, 'opening');
  assert.equal(opening.microBars.length, 5);
  assert.equal(opening.badges.length, 0);

  // 2. 通常レーン戦中（91秒以降・生存・低所持G・オブジェクト61秒以上先・ピンク所持・視界更新あり）: 完全格納('none')＆バッジ0件
  const quietCombat = evaluateMinimalHudState({
    gameTimeSec: 600,
    level: 9,
    currentGold: 600,
    cs: 70,
    wardScore: 10,
    deaths: 1,
    isDead: false,
    isJungle: false,
    items: [CONTROL_WARD_ID, 3363],
    lastVisionChangeSec: 540,
    goldPerMin: 420,
    killParticipation: 65,
    benchmark: { csPerMin: 6.5, visionPerMin: 0.8, deaths: 4 },
    dragonRemainingSec: 61,
    baronRemainingSec: 600,
  });
  assert.equal(quietCombat.activeDrawer, 'none');
  assert.equal(quietCombat.badges.length, 0);
  assert.equal(quietCombat.microBars.find((b) => b.id === 'cs')?.tone, 'emerald'); // 7.0 >= 6.5
  assert.equal(quietCombat.microBars.find((b) => b.id === 'gold')?.tone, 'emerald'); // 420 >= 400
  assert.equal(quietCombat.microBars.find((b) => b.id === 'kp')?.tone, 'emerald'); // 65 >= 55
  assert.equal(quietCombat.microBars.find((b) => b.id === 'vision')?.tone, 'emerald'); // 1.0 >= 0.8
  assert.equal(quietCombat.microBars.find((b) => b.id === 'deaths')?.tone, 'emerald'); // 1 <= 4

  // 3. ドラゴン湧き60秒前ちょうど: objective展開 ＆ 🐉短バッジ発火
  const objSoon = evaluateMinimalHudState({
    gameTimeSec: 600,
    level: 9,
    currentGold: 600,
    cs: 50,
    wardScore: 4,
    deaths: 6,
    isDead: false,
    isJungle: false,
    items: [CONTROL_WARD_ID, 3363],
    lastVisionChangeSec: 540,
    benchmark: { csPerMin: 6.5, visionPerMin: 0.8, deaths: 4 },
    dragonRemainingSec: 60,
    baronRemainingSec: 600,
  });
  assert.equal(objSoon.activeDrawer, 'objective');
  assert.ok(objSoon.badges.some((b) => b.id === 'dragon' && b.label === '🐉 1:00'));
  assert.equal(objSoon.microBars.find((b) => b.id === 'cs')?.tone, 'rose'); // 5.0 < 5.9
  assert.equal(objSoon.microBars.find((b) => b.id === 'deaths')?.tone, 'rose'); // 6 > 5

  // 4. 1300G所持＋ピンクなし＋JG黄色トリンケット＋3分視界停滞: shop優先展開 ＆ 4バッジ同時発火
  const shopActive = evaluateMinimalHudState({
    gameTimeSec: 420,
    level: 6,
    currentGold: 1350,
    cs: 45,
    wardScore: 2,
    deaths: 2,
    isDead: false,
    isJungle: true,
    items: [YELLOW_TRINKET_ID],
    lastVisionChangeSec: 200,
    dragonRemainingSec: 45,
  });
  assert.equal(shopActive.activeDrawer, 'shop');
  const ids = shopActive.badges.map((b) => b.id);
  assert.ok(ids.includes('buy'));
  assert.ok(ids.includes('pink'));
  assert.ok(ids.includes('trinket'));
  assert.ok(ids.includes('vision'));
  assert.ok(ids.includes('dragon'));
});
