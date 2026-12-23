import assert from 'node:assert/strict';
import {
  ONBOARDING_BUTTON_CUSTOM_ID,
  ONBOARDING_MODAL_CUSTOM_ID,
  buildOnboardingEntryComponents,
  buildOnboardingModalPayload,
  parseOnboardingModalSubmission,
  shouldFallbackToIntroWatcher,
} from '../src/services/onboardingModal.js';
import {
  handleSetupOnboardingCommand,
  handleOnboardingButton,
  handleOnboardingModalSubmit,
} from '../src/handlers/onboarding.js';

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

// /setup-onboarding 権限チェック（非管理者は拒否）
const nonAdminRes = await handleSetupOnboardingCommand(
  { member: { user: { id: 'non-admin' }, permissions: '0' }, channel_id: 'ch-1' },
  { ADMIN_USER_IDS: 'admin-1' },
);
const nonAdminBody = await nonAdminRes.json();
assert.equal(nonAdminBody.type, 4);
assert.equal(nonAdminBody.data.flags, 64);

// ボタン押下 -> Modal 返却
const btnRes = handleOnboardingButton({ data: { custom_id: ONBOARDING_BUTTON_CUSTOM_ID } });
const btnBody = await btnRes.json();
assert.equal(btnBody.type, 9);
assert.equal(btnBody.data.custom_id, ONBOARDING_MODAL_CUSTOM_ID);

// 他ボタンは無視
assert.equal(handleOnboardingButton({ data: { custom_id: 'other_btn' } }), undefined);

// Modal 送信（バリデーションエラー）
const ngModalRes = await handleOnboardingModalSubmit(
  {
    data: {
      custom_id: ONBOARDING_MODAL_CUSTOM_ID,
      components: [
        { components: [{ custom_id: 'riot_id', value: 'InvalidNoTag' }] },
        { components: [{ custom_id: 'main_lane', value: 'JG' }] },
      ],
    },
    member: { user: { id: 'u1', username: 'user1' } },
  },
  {},
  null,
);
const ngModalBody = await ngModalRes.json();
assert.equal(ngModalBody.type, 4);
assert.equal(ngModalBody.data.flags, 64);

// Modal 送信（正常保存）
let savedPayload = null;
let patchedMsg = null;
const okModalRes = await handleOnboardingModalSubmit(
  {
    application_id: 'app-1',
    token: 'tok-1',
    data: {
      custom_id: ONBOARDING_MODAL_CUSTOM_ID,
      components: [
        { components: [{ custom_id: 'riot_id', value: 'Kazuki#JP1' }] },
        { components: [{ custom_id: 'main_lane', value: 'jungle' }] },
      ],
    },
    member: { user: { id: 'u1', username: 'user1' } },
  },
  {},
  null,
  {
    fetchPortalAPI: async (_env, path, payload) => {
      savedPayload = { path, payload };
      return { status: 'SUCCESS', rankTier: 'GOLD IV' };
    },
    patchInteractionResponse: async (_appId, _token, body) => {
      patchedMsg = body.content;
    },
  },
);
const okModalBody = await okModalRes.json();
assert.equal(okModalBody.type, 5);
assert.equal(savedPayload.path, '/api/player/update-puuid');
assert.equal(savedPayload.payload.ign, 'Kazuki#JP1');
assert.equal(savedPayload.payload.main, 'JG');
assert.ok(patchedMsg.includes('参加登録が完了しました'));

console.log('onboardingModal.test.js: all assertions passed');
