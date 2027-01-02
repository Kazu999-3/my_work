import test from 'node:test';
import assert from 'node:assert/strict';

import {
  buildJoinTierPrefNotice,
  isLowBandPlayer,
  TIER_PREF_LABELS,
} from '../src/handlers/buttons/periodicRecruit.js';
import { getBandMmr } from '../src/utils/ktmRank.js';
import { determineParticipantAttributes } from '../src/utils/recruitmentLedger.js';
import { getLineBand } from '../src/utils/recruitmentStatus.js';
import {
  extractCombinedPromotedTargets,
  buildCombinedPromoteDmContent,
  notifyAndLogCombinedPromotions,
  buildCombinedExcludedDmContent,
  notifyAndLogCombinedExclusions,
  buildCombinedFollowupDmPayload,
  runCombinedFollowupDmJob,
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

  // 代表MMR<1450でも最高レーンMMR>=1450なら上位帯扱い
  const highLaneSat = buildJoinTierPrefNotice({
    dayKey: 'sat',
    playerRow: { mmr: 1397, mmr_top: 1487, mmr_jg: 1295, tier_promotion_pref: 'fill_only' },
    msgId: 'msg-103',
    portalUrl: 'https://portal.example.com',
  });
  assert.equal(highLaneSat, null);

  const lowSun = buildJoinTierPrefNotice({
    dayKey: 'sun',
    playerRow: { mmr: 1200, tier_promotion_pref: 'fill_only' },
    msgId: 'msg-102',
    portalUrl: 'https://portal.example.com',
  });
  assert.equal(lowSun, null);
});

test('最高レーンMMR基準: getBandMmr・determineParticipantAttributes・isLowBandPlayer・getLineBand が一貫して最高レーンMMRで判定する', () => {
  const player = {
    mmr: 1411,
    mmr_top: 1324,
    mmr_jg: 1383,
    mmr_mid: 1233,
    mmr_adc: 1499,
    mmr_sup: 1345,
    role_preferences: { primary: 'ALL' },
  };
  assert.equal(getBandMmr(player), 1499);
  assert.equal(getBandMmr({ mmr: 1420, mmr_top: null }), 1420);
  assert.equal(getBandMmr(null), null);

  assert.equal(isLowBandPlayer(player), false);
  assert.equal(isLowBandPlayer({ mmr: 1420, mmr_adc: 1425 }), true);

  // 土曜は最高レーンMMRで lobby='high'・estimatedMmr=1499・ランクアイコン(GOLD I)を決める
  const satAttrs = determineParticipantAttributes(player, 'full', 'sat');
  assert.equal(satAttrs.lobby, 'high');
  assert.equal(satAttrs.estimatedMmr, 1499);
  assert.equal(satAttrs.rankTier, 'GOLD');

  // 日曜は従来通り代表MMR
  const sunAttrs = determineParticipantAttributes(player, 'full', 'sun');
  assert.equal(sunAttrs.lobby, 'low');
  assert.equal(sunAttrs.estimatedMmr, 1411);

  const pMap = new Map([['u1', player]]);
  assert.equal(getLineBand('- <@u1> 🟢フル', pMap), 'high');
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
  assert.ok(dmText.includes('合同卓'));
  assert.ok(dmText.includes('近い実力'));
  assert.ok(dmText.includes('希望レーン優先権がリセットされます'));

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

test('notifyAndLogCombinedExclusions: 上の帯NG見送り者へ代替枠DMを1回だけ送り、2回目は冪等スキップする', async () => {
  const dmText = buildCombinedExcludedDmContent();
  assert.ok(dmText.includes('日曜お祭りカスタム'));
  assert.ok(dmText.includes('見学'));
  assert.ok(dmText.includes('自分の帯のみ'));

  const sent = [];
  const logs = [];
  const env = { SUPABASE_URL: 'https://example.supabase.co', DISCORD_TOKEN: 'bot-token' };
  const playerMap = new Map([['333', { name: 'PlayerC' }]]);

  const r1 = await notifyAndLogCombinedExclusions(env, {
    messageId: 'sat-msg-2',
    channelId: 'ch-1',
    combined: { mode: 'COMBINED_UPPER' },
    excludedIds: ['333'],
    playerMap,
    fetchSupabaseFn: async () => [],
    sendDmFn: async (_t, uid, msg) => { sent.push({ uid, msg }); return true; },
    recordActivityFn: async (_e, p) => { logs.push(p); },
  });
  assert.deepEqual(r1, { notified: 1, skipped: 0 });
  assert.equal(logs[0].action, 'COMBINED_EXCLUDED_NOTIFIED');

  const r2 = await notifyAndLogCombinedExclusions(env, {
    messageId: 'sat-msg-2',
    channelId: 'ch-1',
    combined: { mode: 'COMBINED_UPPER' },
    excludedIds: ['333'],
    playerMap,
    fetchSupabaseFn: async () => [{ user_id: '333' }],
    sendDmFn: async (_t, uid, msg) => { sent.push({ uid, msg }); return true; },
    recordActivityFn: async (_e, p) => { logs.push(p); },
  });
  assert.deepEqual(r2, { notified: 0, skipped: 1 });
  assert.equal(sent.length, 1);
});

test('runCombinedFollowupDmJob: 日曜11:00 JST枠で前日繰り上げ参加者へ3択感想DMを1回だけ送る', async () => {
  const payload = buildCombinedFollowupDmPayload('sat-msg-3');
  assert.equal(payload.components[0].components.length, 3);
  assert.equal(payload.components[0].components[1].custom_id, 'combined_feedback:sat-msg-3:hard');

  const env = { SUPABASE_URL: 'https://example.supabase.co', DISCORD_TOKEN: 'bot-token' };
  // 2026-12-20 (日曜) 11:10 JST = 02:10 UTC
  const sunday11Jst = Date.parse('2026-12-20T02:10:00Z');
  const saturday11Jst = Date.parse('2026-12-19T02:10:00Z');

  // 枠外（土曜）はスキップ
  const outRes = await runCombinedFollowupDmJob(env, { nowMs: saturday11Jst });
  assert.equal(outRes.action, 'skipped');

  const sent = [];
  const logs = [];
  const inRes = await runCombinedFollowupDmJob(env, {
    nowMs: sunday11Jst,
    fetchSupabaseFn: async (_env, _table, query) => {
      if (query.includes('COMBINED_PROMOTE')) {
        return [{ message_id: 'sat-msg-3', user_id: '111', user_name: 'Alice', channel_id: 'ch-1' }];
      }
      return [];
    },
    sendDmFn: async (_t, uid, body) => { sent.push({ uid, body }); return true; },
    recordActivityFn: async (_e, p) => { logs.push(p); },
  });
  assert.deepEqual(inRes, { action: 'posted', sent: 1, skipped: 0 });
  assert.equal(sent.length, 1);
  assert.equal(logs[0].action, 'COMBINED_FEEDBACK_SENT');
});
