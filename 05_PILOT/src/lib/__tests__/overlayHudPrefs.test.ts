import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_OVERLAY_HUD_PREFS,
  MINIMAL_COMBAT_OVERLAY_HUD_PREFS,
  OVERLAY_HUD_PREF_GROUPS,
  countEnabledHudToggles,
  filterMinimalHudByPrefs,
  normalizeOverlayHudPrefs,
  resolveInitialFocusMode,
} from '../overlayHudPrefs';
import {
  YELLOW_TRINKET_ID,
  evaluateMinimalHudState,
} from '../overlayNativeBridge';

test('同値分割・異常系: normalizeOverlayHudPrefs は欠損キー・不正型をデフォルトへ安全補完する', () => {
  assert.deepEqual(normalizeOverlayHudPrefs(null), DEFAULT_OVERLAY_HUD_PREFS);
  assert.deepEqual(normalizeOverlayHudPrefs('broken'), DEFAULT_OVERLAY_HUD_PREFS);

  const partial = normalizeOverlayHudPrefs({
    defaultMode: 'invalid_mode',
    showBarCs: false,
    showBadgePink: 'yes', // 非booleanは無視してデフォルト(true)
    showFullLanePrio: false,
  });

  assert.equal(partial.defaultMode, 'auto');
  assert.equal(partial.showBarCs, false);
  assert.equal(partial.showBadgePink, true);
  assert.equal(partial.showFullLanePrio, false);
  assert.equal(partial.showBarVision, true);
});

test('境界値分析: resolveInitialFocusMode は auto/focus/full × native の全組み合わせを正しく判定する', () => {
  assert.equal(resolveInitialFocusMode({ defaultMode: 'auto' }, true), true);
  assert.equal(resolveInitialFocusMode({ defaultMode: 'auto' }, false), false);
  assert.equal(resolveInitialFocusMode({ defaultMode: 'focus' }, false), true);
  assert.equal(resolveInitialFocusMode({ defaultMode: 'focus' }, true), true);
  assert.equal(resolveInitialFocusMode({ defaultMode: 'full' }, true), false);
  assert.equal(resolveInitialFocusMode({ defaultMode: 'full' }, false), false);
});

test('フィルタリング検証: filterMinimalHudByPrefs は個別OFFされたバー・バッジ・自動展開カードを確実に除去する', () => {
  // 全バッジ発火＋shop展開される状態を作成
  const rawShopState = evaluateMinimalHudState({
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
    baronRemainingSec: 30,
  });

  assert.equal(rawShopState.microBars.length, 5);
  assert.equal(rawShopState.badges.length, 6);
  assert.equal(rawShopState.activeDrawer, 'shop');

  // 戦闘集中プリセットを適用すると trinket/vision バッジと shop 展開が消え、4指標バー(CS/GPM/KP/視界)が残る
  const minimalFiltered = filterMinimalHudByPrefs(rawShopState, MINIMAL_COMBAT_OVERLAY_HUD_PREFS);
  assert.equal(minimalFiltered.microBars.length, 4);
  assert.deepEqual(
    minimalFiltered.badges.map((b) => b.id),
    ['buy', 'pink', 'dragon', 'baron'],
  );
  assert.equal(minimalFiltered.activeDrawer, 'none');

  // マイクロバーをCS以外OFF・バッジを全OFFにすると残りはCSバー1本のみ
  const strictPrefs = {
    ...DEFAULT_OVERLAY_HUD_PREFS,
    showBarCs: true,
    showBarGold: false,
    showBarKp: false,
    showBarVision: false,
    showBarDeaths: false,
    showBadgeBuy: false,
    showBadgePink: false,
    showBadgeTrinket: false,
    showBadgeVisionStale: false,
    showBadgeDragon: false,
    showBadgeBaron: false,
    showBadgeBuffTimers: false,
  };
  const strictFiltered = filterMinimalHudByPrefs(rawShopState, strictPrefs);
  assert.deepEqual(
    strictFiltered.microBars.map((b) => b.id),
    ['cs'],
  );
  assert.equal(strictFiltered.badges.length, 0);
  assert.equal(strictFiltered.activeDrawer, 'shop');
});

test('説明カタログ整合性: 全トグル項目に空でないラベルと1行説明が定義されている', () => {
  const { enabled, total } = countEnabledHudToggles(DEFAULT_OVERLAY_HUD_PREFS);
  assert.equal(enabled, total);
  assert.ok(total >= 18);
  for (const group of OVERLAY_HUD_PREF_GROUPS) {
    assert.ok(group.title.trim().length > 0);
    for (const item of group.items) {
      assert.ok(item.label.trim().length > 0, `${item.key} label missing`);
      assert.ok(item.description.trim().length > 0, `${item.key} description missing`);
    }
  }
});
