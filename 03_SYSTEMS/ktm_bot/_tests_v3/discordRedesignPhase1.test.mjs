import test from 'node:test';
import assert from 'node:assert/strict';

import { PLAYSTYLE_ROLE_NAMES } from '../src/utils/discordRoles.js';
import { getPlaystyleEmbed, getPlaystyleComponents, getWelcomeEmbed, getWelcomeComponents } from '../src/ui/embeds.js';
import { buildInviteMeReminderLine } from '../src/handlers/jobs/eventNotify.js';
import { buildPeriodicChannelTopic, syncPeriodicChannelTopic } from '../src/utils/periodicChannelTopic.js';
import { computeDayStatus } from '../src/utils/recruitmentStatus.js';

test('誘ってほしいロール: 定義とプレイスタイル設定パネルへのボタン追加', () => {
  assert.equal(PLAYSTYLE_ROLE_NAMES.invite_me, '🎯 誘ってほしい');
  const embed = getPlaystyleEmbed();
  assert.match(embed.description, /🎯 \*\*誘ってほしい\*\*/);
  const rows = getPlaystyleComponents();
  const ids = rows.flatMap((r) => r.components.map((c) => c.custom_id));
  assert.equal(ids.includes('playstyle_role:invite_me'), true);
});

test('#はじめに: バナー画像URLとボタン順序の確認', () => {
  const embed = getWelcomeEmbed('https://my-work-8jbd.vercel.app');
  assert.equal(embed.image.url, 'https://my-work-8jbd.vercel.app/banners/ktm-welcome-banner.png');
  assert.match(embed.description, /KTM LoL部 へようこそ/);

  const rows = getWelcomeComponents('https://my-work-8jbd.vercel.app');
  assert.deepEqual(
    rows[0].components.map((c) => c.custom_id),
    ['toggle_recruit_notification', 'portal_playstyle', 'portal_recruit']
  );
  assert.deepEqual(
    rows[1].components.map((c) => c.style),
    [5, 5, 5]
  );
});

test('buildInviteMeReminderLine: 土曜・中初級帯不足・週1回のみメンションする', () => {
  const satMissing = [{
    target: { dayKey: 'sat', label: '12/19(土)', startAtIso: '2026-12-19T12:00:00.000Z' },
    status: computeDayStatus(['- <@1> 🟢フル 【ゴールド】'], 10, 'sat'),
  }];
  const r1 = buildInviteMeReminderLine(satMissing, 6, 'role-999', '');
  assert.match(r1.line, /<@&role-999> 🍀中初級帯あと9人です/);
  assert.equal(r1.weekKey, '2026-12-19T12:00:00.000Z');

  // 同週2回目はスキップ
  const rSameWeek = buildInviteMeReminderLine(satMissing, 6, 'role-999', '2026-12-19T12:00:00.000Z');
  assert.equal(rSameWeek.line, '');

  // 日曜(0)・金曜(5)はスキップ
  assert.equal(buildInviteMeReminderLine(satMissing, 0, 'role-999', '').line, '');
  assert.equal(buildInviteMeReminderLine(satMissing, 5, 'role-999', '').line, '');
});

test('buildPeriodicChannelTopic & syncPeriodicChannelTopic: 文言生成・クールダウン・429耐性', async () => {
  const satRecruiting = [{
    target: { dayKey: 'sat', label: '12/19(土)' },
    status: computeDayStatus(['- <@1> 🟢フル 【プラチナ】', '- <@2> 🟢フル 【ゴールド】'], 10, 'sat'),
  }];
  assert.equal(
    buildPeriodicChannelTopic(satRecruiting, new Date('2026-12-19T06:00:00Z')),
    '⚔️ 土曜21:00カスタム受付中・中初級帯あと9名（全体あと8名）'
  );

  const sunRecruiting = [{
    target: { dayKey: 'sun', label: '12/20(日)' },
    status: computeDayStatus(['- <@1> 🟢フル'], 10, 'sun'),
  }];
  assert.equal(
    buildPeriodicChannelTopic(sunRecruiting, new Date('2026-12-20T06:00:00Z')),
    '🎪 日曜21:00お祭りカスタム受付中・あと9名'
  );

  // クールダウン中は PATCH しない / 429 時は例外を投げず終了する
  const origFetch = globalThis.fetch;
  let patchCount = 0;
  let state = { topic: 'old', updated_at: '2026-12-19T05:55:00.000Z' }; // 5分前

  globalThis.fetch = async (url, opts) => {
    const method = (opts?.method || 'GET').toUpperCase();
    if (String(url).includes('/rest/v1/ktm_settings') && method === 'GET') {
      return new Response(JSON.stringify([{ value: state }]), { status: 200 });
    }
    if (String(url).includes('discord.com/api/v10/channels/') && method === 'PATCH') {
      patchCount++;
      return new Response('rate limited', { status: 429 });
    }
    return new Response('{}', { status: 200 });
  };

  try {
    const env = { DISCORD_TOKEN: 'tok', SUPABASE_URL: 'https://example.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'key' };
    const skipped = await syncPeriodicChannelTopic(env, {
      summaries: satRecruiting,
      now: new Date('2026-12-19T06:00:00.000Z'),
    });
    assert.equal(skipped.skipped, true);
    assert.equal(skipped.reason, 'cooldown');
    assert.equal(patchCount, 0);

    // 15分後なら PATCH 実行し、429 でも例外を投げない
    const rateLimited = await syncPeriodicChannelTopic(env, {
      summaries: satRecruiting,
      now: new Date('2026-12-19T06:10:00.000Z'),
    });
    assert.equal(rateLimited.ok, false);
    assert.equal(rateLimited.reason, 'rate_limited_429');
    assert.equal(patchCount, 1);
  } finally {
    globalThis.fetch = origFetch;
  }
});
