import test from 'node:test';
import assert from 'node:assert/strict';

import {
  buildJoinTierPrefNotice,
  TIER_PREF_LABELS,
} from '../src/handlers/buttons/periodicRecruit.js';
import {
  extractCombinedPromotedTargets,
  buildCombinedPromoteDmContent,
  notifyAndLogCombinedPromotions,
} from '../src/handlers/jobs/eventNotify.js';

test('buildJoinTierPrefNotice: 土曜の中初級帯には現在の格上設定と切り替えボタン・マイページリンクを返す', () => {
  const notice = buildJoinTierPrefNotice({
    dayKey: 'sat',
    playerRow: { mmr: 1320, tier_promotion_pref: 'fill_only', role_preferences: { primary: 'JG' } },
    msgId: 'msg-100',
    portalUrl: 'https://portal.example.com',
  });
  assert.ok(notice);
  assert.ok(notice.content.includes(TIER_PREF_LABELS.fill_only));
  const buttons = notice.components[0].components;
  assert.equal(buttons.length, 4);
  assert.equal(buttons[0].custom_id, 'set_tier_pref:msg-100:mix_ok');
  assert.equal(buttons[1].custom_id, 'set_tier_pref:msg-100:fill_only');
  assert.equal(buttons[1].disabled, true);
  assert.equal(buttons[2].custom_id, 'set_tier_pref:msg-100:never');
  assert.equal(buttons[3].url, 'https://portal.example.com/mypage');
});

test('buildJoinTierPrefNotice: 上位帯(1450+)および日曜には出さない', () => {
  const upperSat = buildJoinTierPrefNotice({
    dayKey: 'sat',
    playerRow: { mmr: 1450, tier_promotion_pref: 'fill_only' },
    msgId: 'msg-101',
    portalUrl: 'https://portal.example.com',
  });
  assert.equal(upperSat, null);

  const lowSun = buildJoinTierPrefNotice({
    dayKey: 'sun',
    playerRow: { mmr: 1200, tier_promotion_pref: 'fill_only' },
    msgId: 'msg-102',
    portalUrl: 'https://portal.example.com',
  });
  assert.equal(lowSun, null);
});

test('notifyAndLogCombinedPromotions: 合同1卓(上位ベース)確定時に繰り上げ対象者へだけDM送信＆ログ記録し、2回目は冪等スキップする', async () => {
  const combined = {
    mode: 'COMBINED_UPPER',
    m1: {
      promotableLowLines: [
        '- <@111> 🟢フル 【シル】',
        '- <@222> 🟢フル 【ゴー】',
      ],
    },
  };
  const playerMap = new Map([
    ['111', { name: 'PlayerA', mmr: 1350 }],
    ['222', { name: 'PlayerB', mmr: 1400 }],
    ['999', { name: 'UpperPlayer', mmr: 1650 }],
  ]);

  const targets = extractCombinedPromotedTargets(combined, playerMap);
  assert.deepEqual(targets.map((t) => t.userId), ['111', '222']);

  const dmText = buildCombinedPromoteDmContent();
  assert.ok(dmText.includes('合同1卓'));
  assert.ok(dmText.includes('同等レベル'));
  assert.ok(dmText.includes('ペナルティはありません'));

  const sentDms = [];
  const recordedLogs = [];
  const env = { SUPABASE_URL: 'https://example.supabase.co', DISCORD_TOKEN: 'bot-token' };

  // 1回目: 既存ログなし → 2名に送信＆記録
  const res1 = await notifyAndLogCombinedPromotions(env, {
    messageId: 'sat-msg-1',
    channelId: 'ch-1',
    combined,
    playerMap,
    fetchSupabaseFn: async () => [],
    sendDmFn: async (_token, uid, content) => {
      sentDms.push({ uid, content });
      return true;
    },
    recordActivityFn: async (_env, payload) => {
      recordedLogs.push(payload);
    },
  });

  assert.deepEqual(res1, { notified: 2, skipped: 0 });
  assert.deepEqual(sentDms.map((d) => d.uid), ['111', '222']);
  assert.equal(recordedLogs.length, 2);
  assert.equal(recordedLogs[0].action, 'COMBINED_PROMOTE');
  assert.equal(recordedLogs[0].metadata.promoted, true);

  // 2回目: 同じ募集で既に記録済み → 0件送信・2件スキップ
  const res2 = await notifyAndLogCombinedPromotions(env, {
    messageId: 'sat-msg-1',
    channelId: 'ch-1',
    combined,
    playerMap,
    fetchSupabaseFn: async () => [{ user_id: '111' }, { user_id: '222' }],
    sendDmFn: async (_token, uid, content) => {
      sentDms.push({ uid, content });
      return true;
    },
    recordActivityFn: async (_env, payload) => {
      recordedLogs.push(payload);
    },
  });

  assert.deepEqual(res2, { notified: 0, skipped: 2 });
  assert.equal(sentDms.length, 2);
  assert.equal(recordedLogs.length, 2);
});
