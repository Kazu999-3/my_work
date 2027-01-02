import test from 'node:test';
import assert from 'node:assert/strict';

import { buildDayRecruitEmbed, buildDayRecruitComponents, applyDayCardState } from '../src/ui/embeds.js';
import { buildRecruitmentContent, computeDayStatus, buildDayBanner, buildLowerBandConfirmedEmbed, RECRUITMENT_COLORS } from '../src/utils/recruitmentStatus.js';
import { buildPeriodicChannelTopic } from '../src/utils/periodicChannelTopic.js';
import { KTM_RULE_CONSTANTS } from '../../../shared/ktm_rules_copy.mjs';
import { getInterestedNotifyRemaining, notifyInterestedUsers } from '../src/handlers/buttons/periodicRecruit.js';
import { toggleInterestedUser, removeInterestedUser, markInterestedNotified } from '../src/utils/recruitmentLedger.js';

test('buildDayRecruitComponents: 1行目フル参加単独、2行目4ボタン、3行目気になるボタンでcustom_id不変', () => {
  for (const [dayKey, prefix] of [['sat', 'join_periodic_auto'], ['sun', 'join_periodic_sunday']]) {
    const rows = buildDayRecruitComponents(dayKey);
    assert.equal(rows.length, 3);
    assert.equal(rows[0].components.length, 1);
    assert.equal(rows[0].components[0].custom_id, `${prefix}:full`);

    assert.equal(rows[1].components.length, 4);
    assert.deepEqual(
      rows[1].components.map((c) => c.custom_id),
      [`${prefix}:single`, `${prefix}:late`, `${prefix}:spectator`, `${prefix}:leave`]
    );
    assert.equal(rows[1].components[1].label.includes('(2戦目〜)'), false);
    assert.match(rows[1].components[1].label, /🌙 【(?:土曜|日曜)】途中参加$/);
    assert.match(rows[1].components[2].label, /👀/);
    assert.equal(rows[1].components[3].style, 4);

    assert.equal(rows[2].components.length, 1);
    assert.equal(rows[2].components[0].custom_id, `${prefix}:interested`);
    assert.equal(rows[2].components[0].label, '⭐ 気になる');
  }
});

test('buildRecruitmentContent: 短縮文言とメンション仕様（土曜のみロールメンション・日曜なし）', () => {
  const sat = buildRecruitmentContent({ dayKey: 'sat', label: '12/19(土)' }, '1513531261950492833');
  assert.equal(
    sat,
    '<@&1513531261950492833> 今週の土曜カスタムです⚔️ 21:00〜3戦ほど（24時頃めやす）。1戦だけ・途中合流も自由です！'
  );

  const sun = buildRecruitmentContent({ dayKey: 'sun', label: '12/20(日)' }, '1513531261950492833');
  assert.equal(
    sun,
    '今週の日曜はお祭りカスタムです🎪（ランク不問・レート変動なし）1戦だけでも気軽にどうぞ！'
  );
  assert.equal(sun.includes('<@&'), false);
});

test('buildDayRecruitEmbed & applyDayCardState: バナー画像URL・空ロビー文言・フッター・初参加＆気になる集計', () => {
  // 土曜 0人
  const satEmpty = buildDayRecruitEmbed({ dayKey: 'sat', label: '12/19(土)' }, []);
  assert.equal(satEmpty.image?.url, 'https://my-work-8jbd.vercel.app/banners/ktm-saturday-banner.png');
  assert.match(satEmpty.footer.text, /開催確定後の辞退は希望レーン優先権がリセットされます/);
  assert.equal(satEmpty.fields[0].value, '💎 最初の一人募集中！');
  assert.equal(satEmpty.fields[1].value, '🍀 最初の一人募集中！集まるほど近い実力帯の部屋が成立しやすくなります');
  assert.equal(satEmpty.description.includes('🔰初参加'), false);
  assert.equal(satEmpty.description.includes('👀 気になってる人'), false);

  // 土曜 再描画（初参加2人 + 気になる3人）でも画像が消えず、判定カウントに影響しないこと
  const satLines = [
    '- <@1> 🟢フル 🔰 【ゴールド】 【TOP】',
    '- <@2> 🟢フル 🔰 【シルバー】 【JG】',
    '- <@3> 🟢フル 【プラチナ】 【MID】',
  ];
  const baseStatus = computeDayStatus(satLines, 10, 'sat');
  const { status } = applyDayCardState(satEmpty, 'sat', satLines, { interestedCount: 3 });
  assert.equal(status.joined, baseStatus.joined);
  assert.equal(status.remaining, baseStatus.remaining);
  assert.equal(status.isReady, baseStatus.isReady);
  assert.equal(satEmpty.image?.url, 'https://my-work-8jbd.vercel.app/banners/ktm-saturday-banner.png');
  assert.match(satEmpty.description, /🔰初参加 2人 ｜ ⭐ 気になってる人 3人/);

  // 日曜 0人
  const sunEmpty = buildDayRecruitEmbed({ dayKey: 'sun', label: '12/20(日)' }, []);
  assert.equal(sunEmpty.image?.url, 'https://my-work-8jbd.vercel.app/banners/ktm-sunday-banner.png');
  assert.equal(sunEmpty.fields[0].value, '🎪 最初の一人募集中！1戦だけでも気軽にどうぞ');
});

test('getInterestedNotifyRemaining: あと2名以下でのみ残り人数を返し、確定済み・3名以上はnull', () => {
  // 日曜: 8人（あと2名）→ 2、7人（あと3名）→ null、10人（確定）→ null
  const sun8 = computeDayStatus(Array.from({ length: 8 }, (_, i) => `- <@U${i}> 🟢フル`), 10, 'sun');
  const sun7 = computeDayStatus(Array.from({ length: 7 }, (_, i) => `- <@U${i}> 🟢フル`), 10, 'sun');
  const sun10 = computeDayStatus(Array.from({ length: 10 }, (_, i) => `- <@U${i}> 🟢フル`), 10, 'sun');
  assert.equal(getInterestedNotifyRemaining('sun', sun8), 2);
  assert.equal(getInterestedNotifyRemaining('sun', sun7), null);
  assert.equal(getInterestedNotifyRemaining('sun', sun10), null);

  // 土曜: 上位4 + 中初級4 = 合同あと2名 → 2
  const sat8 = computeDayStatus([
    ...Array.from({ length: 4 }, (_, i) => `- <@H${i}> 🟢フル 【プラチナ】`),
    ...Array.from({ length: 4 }, (_, i) => `- <@L${i}> 🟢フル 【シルバー】`),
  ], 10, 'sat');
  assert.equal(getInterestedNotifyRemaining('sat', sat8), 2);
});

test('recruitmentLedger: toggleInterestedUser / removeInterestedUser / markInterestedNotified の動作確認', async () => {
  const calls = [];
  const origFetch = globalThis.fetch;
  let exists = false;
  let notified = false;

  globalThis.fetch = async (url, opts) => {
    const method = (opts?.method || 'GET').toUpperCase();
    calls.push({ url: String(url), method });
    if (String(url).includes('/recruitment_interests') && method === 'GET') {
      return new Response(JSON.stringify(exists ? [{ id: 'int-1' }] : []), { status: 200 });
    }
    if (String(url).includes('/recruitment_interests') && method === 'POST') {
      exists = true;
      return new Response(JSON.stringify([{ id: 'int-1' }]), { status: 201 });
    }
    if (String(url).includes('/recruitment_interests') && method === 'DELETE') {
      exists = false;
      return new Response(null, { status: 204 });
    }
    if (String(url).includes('/recruitments') && method === 'PATCH') {
      if (!notified) {
        notified = true;
        return new Response(JSON.stringify([{ id: 'rec-1' }]), { status: 200 });
      }
      return new Response(JSON.stringify([]), { status: 200 });
    }
    return new Response('[]', { status: 200 });
  };

  try {
    const env = { SUPABASE_URL: 'https://example.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'key' };
    const r1 = await toggleInterestedUser(env, { recruitmentId: 'rec-1', discordId: 'u1', userName: 'User1' });
    assert.equal(r1.interested, true);
    const r2 = await toggleInterestedUser(env, { recruitmentId: 'rec-1', discordId: 'u1', userName: 'User1' });
    assert.equal(r2.interested, false);

    await removeInterestedUser(env, { recruitmentId: 'rec-1', discordId: 'u1' });
    assert.equal(calls.some((c) => c.method === 'DELETE' && c.url.includes('discord_id=eq.u1')), true);

    assert.equal(await markInterestedNotified(env, 'rec-1'), true);
    assert.equal(await markInterestedNotified(env, 'rec-1'), false);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('notifyInterestedUsers: DM優先送信し、失敗者のみチャンネルメンションへフォールバックする', async () => {
  const origFetch = globalThis.fetch;
  const sentMessages = [];

  globalThis.fetch = async (url, opts) => {
    const u = String(url);
    const body = opts?.body ? JSON.parse(opts.body) : null;
    if (u.endsWith('/users/@me/channels')) {
      if (body?.recipient_id === 'u2') {
        return new Response('Cannot send messages to this user', { status: 403 });
      }
      return new Response(JSON.stringify({ id: `dm-${body?.recipient_id}` }), { status: 200 });
    }
    if (u.includes('/messages')) {
      sentMessages.push({ url: u, body });
      return new Response(JSON.stringify({ id: 'msg-sent' }), { status: 200 });
    }
    return new Response('{}', { status: 200 });
  };

  try {
    // 1. 全員DM成功時はチャンネルメンションなし
    const resAllOk = await notifyInterestedUsers({
      botToken: 'bot-token',
      channelId: 'ch-1',
      msgId: 'card-1',
      shortName: '土曜カスタム',
      notifyRemaining: 2,
      interestedUsers: [{ discord_id: 'u1' }],
    });
    assert.deepEqual(resAllOk, { dmSentIds: ['u1'], fallbackIds: [] });
    assert.equal(sentMessages.length, 1);
    assert.equal(sentMessages[0].url.endsWith('/channels/dm-u1/messages'), true);
    assert.match(sentMessages[0].body.content, /⭐あと2名で開催確定です！参加できそうなら募集カードからボタンを押してください⭐/);

    sentMessages.length = 0;

    // 2. u1はDM成功、u2はDM拒否 → u2のみチャンネルメンションにフォールバック
    const resPartial = await notifyInterestedUsers({
      botToken: 'bot-token',
      channelId: 'ch-1',
      msgId: 'card-1',
      shortName: '土曜カスタム',
      notifyRemaining: 1,
      interestedUsers: [{ discord_id: 'u1' }, { discord_id: 'u2' }],
    });
    assert.deepEqual(resPartial, { dmSentIds: ['u1'], fallbackIds: ['u2'] });
    const dmMsg = sentMessages.find((m) => m.url.endsWith('/channels/dm-u1/messages'));
    const chMsg = sentMessages.find((m) => m.url.endsWith('/channels/ch-1/messages'));
    assert.ok(dmMsg);
    assert.ok(chMsg);
    assert.deepEqual(chMsg.body.allowed_mentions, { users: ['u2'] });
    assert.deepEqual(chMsg.body.message_reference, { message_id: 'card-1', fail_if_not_exists: false });
    assert.equal(chMsg.body.content.includes('<@u2>'), true);
    assert.equal(chMsg.body.content.includes('<@u1>'), false);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('buildDayBanner: 土曜カードの合同卓ベース表示（募集中見込み・確定時とも中初級ベース優先）', () => {
  // 1. 募集中: 上位4 + 中初級2 → 人数比に関わらず中初級ベース見込み
  const upperLeadLines = [
    ...Array.from({ length: 4 }, (_, i) => `- <@H${i}> 🟢フル 【プラチナ】`),
    ...Array.from({ length: 2 }, (_, i) => `- <@L${i}> 🟢フル 【シルバー】`),
  ];
  const upperLeadBanner = buildDayBanner('sat', computeDayStatus(upperLeadLines, 10, 'sat'));
  assert.equal(upperLeadBanner.includes(KTM_RULE_CONSTANTS.COMBINED_BASE_LOWER_LABEL), true);
  assert.equal(upperLeadBanner.includes('見込み'), true);

  // 2. 募集中: 上位2(支援可) + 中初級4 → 中初級ベース見込み
  const lowerLeadLines = [
    ...Array.from({ length: 2 }, (_, i) => `- <@H${i}> 🟢フル 【プラチナ】`),
    ...Array.from({ length: 4 }, (_, i) => `- <@L${i}> 🟢フル 【シルバー】`),
  ];
  const supportMap2 = new Map(
    Array.from({ length: 2 }, (_, i) => [`H${i}`, { mmr: 1500, allow_lower_support: true }])
  );
  const lowerLeadBanner = buildDayBanner('sat', computeDayStatus(lowerLeadLines, 10, 'sat', { playerMap: supportMap2 }));
  assert.equal(lowerLeadBanner.includes(KTM_RULE_CONSTANTS.COMBINED_BASE_LOWER_LABEL), true);
  assert.equal(lowerLeadBanner.includes('見込み'), true);

  // 3. 募集中: 上位3(支援可) + 中初級3（同数）→ 中初級ベース優先
  const tieLines = [
    ...Array.from({ length: 3 }, (_, i) => `- <@H${i}> 🟢フル 【プラチナ】`),
    ...Array.from({ length: 3 }, (_, i) => `- <@L${i}> 🟢フル 【シルバー】`),
  ];
  const supportMap3 = new Map(
    Array.from({ length: 3 }, (_, i) => [`H${i}`, { mmr: 1500, allow_lower_support: true }])
  );
  const tieBanner = buildDayBanner('sat', computeDayStatus(tieLines, 10, 'sat', { playerMap: supportMap3 }));
  assert.equal(tieBanner.includes(KTM_RULE_CONSTANTS.COMBINED_BASE_LOWER_LABEL), true);

  // 4. 確定時: 上位6 + 中初級4 → 人数比に関わらず中初級ベース優先＆強調バナー
  const confirmedUpperLines = [
    ...Array.from({ length: 6 }, (_, i) => `- <@H${i}> 🟢フル 【プラチナ】`),
    ...Array.from({ length: 4 }, (_, i) => `- <@L${i}> 🟢フル 【シルバー】`),
  ];
  const confirmedUpperBanner = buildDayBanner('sat', computeDayStatus(confirmedUpperLines, 10, 'sat'));
  assert.equal(confirmedUpperBanner.includes(KTM_RULE_CONSTANTS.COMBINED_BASE_LOWER_LABEL), true);
  assert.equal(confirmedUpperBanner.includes('🍀 **【中初級ベース】'), true);
  assert.equal(confirmedUpperBanner.includes('中初級メンバー最優先編成'), true);

  // 5. 確定時: 上位4(支援可) + 中初級6 → 中初級ベース強調バナー
  const confirmedLowerLines = [
    ...Array.from({ length: 4 }, (_, i) => `- <@H${i}> 🟢フル 【プラチナ】`),
    ...Array.from({ length: 6 }, (_, i) => `- <@L${i}> 🟢フル 【シルバー】`),
  ];
  const playerMap = new Map(
    Array.from({ length: 4 }, (_, i) => [`H${i}`, { mmr: 1500, allow_lower_support: true }])
  );
  const confirmedLowerBanner = buildDayBanner('sat', computeDayStatus(confirmedLowerLines, 10, 'sat', { playerMap }));
  assert.equal(confirmedLowerBanner.includes(KTM_RULE_CONSTANTS.COMBINED_BASE_LOWER_LABEL), true);
  assert.equal(confirmedLowerBanner.includes('🍀 **【中初級ベース】'), true);
  assert.equal(confirmedLowerBanner.includes('中初級メンバー最優先編成'), true);

  // buildLowerBandConfirmedEmbed の内容検証
  const combinedEmbed = buildLowerBandConfirmedEmbed({ isCombined: true, isMatch2: false });
  assert.equal(combinedEmbed.color, RECRUITMENT_COLORS.confirmed);
  assert.equal(combinedEmbed.title.includes('【中初級ベース】'), true);
  assert.equal(combinedEmbed.description.includes('オフレーン'), true);
});

test('20:00判定前後のカード見出しとチャンネルトピックの整合性', () => {
  const lowOnlyReadyLines = [
    ...Array.from({ length: 10 }, (_, i) => `- <@L${i}> 🟢フル 【シルバー】`),
    ...Array.from({ length: 2 }, (_, i) => `- <@H${i}> 🟢フル 【プラチナ】`),
  ];
  const lowOnlyStatus = computeDayStatus(lowOnlyReadyLines, 10, 'sat');
  const satTarget = { dayKey: 'sat', label: '12/19(土)', startAtIso: '2026-12-19T12:00:00.000Z' };
  const before2000 = new Date('2026-12-19T10:30:00.000Z'); // 19:30 JST
  const after2000 = new Date('2026-12-19T11:05:00.000Z');  // 20:05 JST

  // 判定前: 現状維持（募集中）
  const beforeBanner = buildDayBanner('sat', lowOnlyStatus, '', { afterDecision: false });
  assert.match(beforeBanner, /中初級帯 開催確定！.*（上位帯 募集中）/);
  assert.equal(
    buildPeriodicChannelTopic([{ target: satTarget, status: lowOnlyStatus }], before2000),
    '✅ 土曜21:00カスタム 中初級帯開催確定・上位帯あと8名'
  );

  // 判定後: 中初級開催確定・上位中止
  const afterBanner = buildDayBanner('sat', lowOnlyStatus, '', { afterDecision: true });
  assert.match(afterBanner, /中初級帯 開催確定！.*（上位帯 中止）/);
  assert.match(afterBanner, /上位帯ロビー.*開催見送り（中止）/);
  assert.equal(
    buildPeriodicChannelTopic([{ target: satTarget, status: lowOnlyStatus }], after2000),
    '✅ 土曜21:00カスタム 中初級帯開催確定・上位帯中止'
  );

  // 判定後: 合同1卓確定時は「あとX名」を出さない
  const combinedLines = [
    ...Array.from({ length: 6 }, (_, i) => `- <@H${i}> 🟢フル 【プラチナ】`),
    ...Array.from({ length: 4 }, (_, i) => `- <@L${i}> 🟢フル 【シルバー】`),
  ];
  const combinedStatus = computeDayStatus(combinedLines, 10, 'sat');
  assert.equal(
    buildPeriodicChannelTopic([{ target: satTarget, status: combinedStatus }], after2000),
    '✅ 🍀 土曜21:00カスタム【中初級ベース】合同1卓開催確定！'
  );
  assert.equal(
    buildPeriodicChannelTopic([{ target: satTarget, status: combinedStatus }], before2000),
    '✅ 🍀 土曜21:00カスタム【中初級ベース】合同1卓開催確定！中初級帯あと6名'
  );
});
