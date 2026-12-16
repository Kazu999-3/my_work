import test from 'node:test';
import assert from 'node:assert/strict';
import { handleRecruitDirect } from '../src/handlers/commands.js';
import { handleModalSubmit } from '../src/handlers/modals.js';
import { rebuildAdhocMetadataFromDb } from '../src/utils/recruitmentLedger.js';

function makeJsonResponse(data, status = 200) {
  const payload = JSON.stringify(data);
  return {
    ok: status >= 200 && status < 300,
    status,
    clone() {
      return makeJsonResponse(data, status);
    },
    async json() {
      return JSON.parse(payload);
    },
    async text() {
      return payload;
    },
  };
}

function createFakeEnv() {
  return {
    DISCORD_TOKEN: 'test-bot-token',
    SUPABASE_URL: 'https://example.supabase.co',
    SUPABASE_KEY: 'test-supabase-key',
    PORTAL_URL: 'https://portal.example.com',
    PORTAL_BOT_SECRET: 'test-secret',
  };
}

function createWaitUntilCollector() {
  const tasks = [];
  return {
    ctx: {
      waitUntil(promise) {
        tasks.push(promise);
      },
    },
    async flush() {
      await Promise.all(tasks);
    },
  };
}

test('portal_recruit_modal: 募集作成時に募集主が初期参加かつDB台帳へ自動登録される', async () => {
  const originalFetch = globalThis.fetch;
  const postedDiscordMessages = [];
  const insertedParticipants = [];

  globalThis.fetch = async (url, options = {}) => {
    const u = String(url);
    const method = (options.method || 'GET').toUpperCase();

    if (u.includes('discord.com/api/v10/channels/') && u.endsWith('/messages') && method === 'POST') {
      postedDiscordMessages.push(JSON.parse(options.body));
      return makeJsonResponse({ id: 'msg-modal-100' });
    }
    if (u.includes('discord.com/api/v10/webhooks/') && method === 'PATCH') {
      return makeJsonResponse({ ok: true });
    }
    if (u.includes('/rest/v1/recruitments') && method === 'POST') {
      const body = JSON.parse(options.body);
      return makeJsonResponse([{ id: 'rec-modal-1', ...body }]);
    }
    if (u.includes('/rest/v1/ktm_players')) {
      return makeJsonResponse([]);
    }
    if (u.includes('/rest/v1/ktm_match_participants')) {
      return makeJsonResponse([]);
    }
    if (u.includes('/rest/v1/recruitment_participants') && method === 'POST') {
      const body = JSON.parse(options.body);
      insertedParticipants.push(body);
      return makeJsonResponse([body]);
    }
    if (u.includes('/api/push/notify-recruit')) {
      return makeJsonResponse({ ok: true });
    }
    return makeJsonResponse({});
  };

  try {
    const { ctx, flush } = createWaitUntilCollector();
    const interaction = {
      application_id: 'app-1',
      token: 'tok-1',
      member: {
        nick: 'テスト募集主',
        user: { id: 'owner-111', global_name: 'OwnerGlobal', username: 'owner_u' },
      },
      data: {
        custom_id: 'portal_recruit_modal',
        components: [
          { components: [{ custom_id: 'mode', value: 'ノーマル' }] },
          { components: [{ custom_id: 'time', value: '21:00' }] },
          { components: [{ custom_id: 'max', value: '5' }] },
          { components: [{ custom_id: 'memo', value: '気軽にどうぞ' }] },
        ],
      },
    };

    const res = await handleModalSubmit(interaction, createFakeEnv(), ctx);
    assert.equal(res.status, 200);
    await flush();

    // 1) 投稿カードに募集主が初期参加(1/5人)で入っていること + 末尾入口パネルが再投稿されていること
    assert.equal(postedDiscordMessages.length, 2);
    const embed = postedDiscordMessages[0].embeds[0];
    assert.match(embed.title, /\[1\/5人\]/);
    assert.match(embed.description, /<@owner-111>/);
    assert.equal(postedDiscordMessages[1].embeds[0].title, '🎮 募集を立てる');

    // 2) recruitment_participants に募集主が登録されていること
    assert.equal(insertedParticipants.length, 1);
    assert.equal(insertedParticipants[0].recruitment_id, 'rec-modal-1');
    assert.equal(insertedParticipants[0].discord_id, 'owner-111');
    assert.equal(insertedParticipants[0].user_name, 'テスト募集主');
    assert.equal(insertedParticipants[0].style, 'full');
    assert.equal(insertedParticipants[0].lobby, 'all');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('/recruit: 募集主と初期指定メンバー(player1)がカード表示とDB台帳の両方に登録される', async () => {
  const originalFetch = globalThis.fetch;
  const originalSetTimeout = globalThis.setTimeout;
  const insertedParticipants = [];

  // 700ms 待機をテスト内だけ即時化
  globalThis.setTimeout = (fn, _ms, ...args) => originalSetTimeout(fn, 0, ...args);

  globalThis.fetch = async (url, options = {}) => {
    const u = String(url);
    const method = (options.method || 'GET').toUpperCase();

    if (u.includes('/messages/@original')) {
      return makeJsonResponse({ id: 'msg-slash-200' });
    }
    if (u.includes('/rest/v1/recruitments') && method === 'POST') {
      const body = JSON.parse(options.body);
      return makeJsonResponse([{ id: 'rec-slash-2', ...body }]);
    }
    if (u.includes('/rest/v1/ktm_players')) {
      return makeJsonResponse([]);
    }
    if (u.includes('/rest/v1/ktm_match_participants')) {
      return makeJsonResponse([]);
    }
    if (u.includes('/rest/v1/recruitment_participants') && method === 'POST') {
      const body = JSON.parse(options.body);
      insertedParticipants.push(body);
      return makeJsonResponse([body]);
    }
    if (u.includes('discord.com/api/v10/channels/') && method === 'PATCH') {
      return makeJsonResponse({ ok: true });
    }
    if (u.includes('/api/push/notify-recruit')) {
      return makeJsonResponse({ ok: true });
    }
    return makeJsonResponse({});
  };

  try {
    const { ctx, flush } = createWaitUntilCollector();
    const interaction = {
      application_id: 'app-1',
      token: 'tok-2',
      channel_id: 'ch-1',
      member: {
        nick: 'スラッシュ主',
        user: { id: 'owner-222', global_name: 'SlashOwner', username: 'slash_u' },
      },
      data: {
        options: [
          { name: 'mode', value: 'ノーマル' },
          { name: 'player1', value: 'friend-333' },
        ],
        resolved: {
          users: {
            'friend-333': { id: 'friend-333', global_name: 'フレンドA', username: 'friend_a' },
          },
        },
      },
    };

    const res = handleRecruitDirect(interaction, createFakeEnv(), ctx);
    const body = await res.json();

    // 1) 即時レスポンスのカードに募集主＋フレンドA(2/5人)が入っていること
    assert.match(body.data.embeds[0].title, /\[2\/5人\]/);
    assert.match(body.data.embeds[0].description, /<@owner-222>/);
    assert.match(body.data.embeds[0].description, /<@friend-333>/);

    await flush();

    // 2) recruitment_participants に募集主 → friend-333 の順で登録されていること
    assert.deepEqual(
      insertedParticipants.map((p) => ({
        recruitment_id: p.recruitment_id,
        discord_id: p.discord_id,
        user_name: p.user_name,
        style: p.style,
      })),
      [
        { recruitment_id: 'rec-slash-2', discord_id: 'owner-222', user_name: 'スラッシュ主', style: 'full' },
        { recruitment_id: 'rec-slash-2', discord_id: 'friend-333', user_name: 'フレンドA', style: 'full' },
      ]
    );

    // 3) 別メンバーが参加ボタン押下して DB から再描画されても募集主が消えないこと
    const rebuilt = rebuildAdhocMetadataFromDb(
      {
        mode: 'ノーマル',
        owner: 'owner-222',
        maxCount: 5,
        joined: ['owner-222', 'friend-333'],
        spectating: [],
        roles: { Top: null, Jg: null, Mid: null, Adc: null, Sup: null },
        names: { 'owner-222': 'スラッシュ主', 'friend-333': 'フレンドA' },
        badges: {},
        lanes: {},
      },
      [
        ...insertedParticipants,
        { discord_id: 'joiner-444', user_name: '後から参加者', style: 'full', primary_lane: 'Top' },
      ]
    );
    assert.deepEqual(rebuilt.joined, ['owner-222', 'friend-333', 'joiner-444']);
    assert.equal(rebuilt.roles.Top, 'joiner-444');
  } finally {
    globalThis.fetch = originalFetch;
    globalThis.setTimeout = originalSetTimeout;
  }
});
