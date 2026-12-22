import assert from 'node:assert/strict';
import {
  ONBOARDING_BUTTON_CUSTOM_ID,
  ONBOARDING_MODAL_CUSTOM_ID,
  buildOnboardingEntryComponents,
  buildOnboardingModalPayload,
  parseOnboardingModalSubmission,
  shouldFallbackToIntroWatcher,
} from '../src/services/onboardingModal.js';

// ボタン・Modalビルダーの検証
const components = buildOnboardingEntryComponents();
assert.equal(components[0].components[0].custom_id, ONBOARDING_BUTTON_CUSTOM_ID);

const modal = buildOnboardingModalPayload();
assert.equal(modal.data.custom_id, ONBOARDING_MODAL_CUSTOM_ID);

// 正常系の入力パース
const parsedOk = parseOnboardingModalSubmission({
  riot_id: 'Kazuki#JP1',
  main_lane: 'jungle',
});
assert.equal(parsedOk.ok, true);
assert.equal(parsedOk.riotId, 'Kazuki#JP1');
assert.equal(parsedOk.mainLane, 'JG');

// 異常系の入力パース
const parsedNg = parseOnboardingModalSubmission({
  riot_id: 'InvalidNameWithoutTag',
  main_lane: 'JG',
});
assert.equal(parsedNg.ok, false);

// introWatcher フォールバック判定
assert.equal(shouldFallbackToIntroWatcher(null), true);
assert.equal(shouldFallbackToIntroWatcher({ onboarding_completed: true }), false);
assert.equal(shouldFallbackToIntroWatcher({ riot_id: 'A#JP1', main_lane: 'JG' }), false);

console.log('onboardingModal.test.js: all assertions passed');
