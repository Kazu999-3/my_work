import test from 'node:test';
import assert from 'node:assert/strict';

import { buildDayRecruitEmbed, buildDayRecruitComponents, applyDayCardState } from '../src/ui/embeds.js';
import { buildRecruitmentContent, computeDayStatus } from '../src/utils/recruitmentStatus.js';
import { getInterestedNotifyRemaining } from '../src/handlers/buttons/periodicRecruit.js';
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
  assert.match(satEmpty.footer.text, /予定が変わったら辞退ボタンでいつでもOK。ペナルティはありません/);
  assert.equal(satEmpty.fields[0].value, '💎 最初の一人募集中！');
  assert.equal(satEmpty.fields[1].value, '🍀 最初の一人募集中！集まるほど同レベル同士の部屋が成立します');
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
