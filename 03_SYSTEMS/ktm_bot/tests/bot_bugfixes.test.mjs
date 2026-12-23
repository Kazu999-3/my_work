import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

import {
  resolveCheck2000CardAction,
  buildSpectatorAcceptCustomId,
  buildHelpRecruitCustomId,
  checkCustomStatusAt2000,
} from '../src/handlers/jobs/eventNotify.js';
import {
  filterOpenPeriodicCards,
  filterStalePeriodicCards,
  closePeriodicCard,
  closeOpenPeriodicCards,
  isClosedCard,
} from '../src/handlers/jobs/periodicCards.js';
import {
  resolveTargetCardMessageId,
  selectProxyAddTargets,
  handlePeriodicRecruitButtons,
} from '../src/handlers/buttons/periodicRecruit.js';
import { resolveWeekendTargets } from '../src/utils/recruitmentStatus.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function makeEnv() {
  return {
    DISCORD_TOKEN: 'test-bot-token',
    SUPABASE_URL: 'https://supabase.test',
    SUPABASE_SERVICE_ROLE_KEY: 'test-service-key',
    PORTAL_API_URL: 'https://portal.test',
    PORTAL_BOT_SECRET: 'test-bot-secret',
  };
}

describe('確定バグ1: eventNotify.js 未定義変数 now の修正', () => {
  it('syncPeriodicChannelTopic 呼び出しに未定義変数 now が残っていないこと', () => {
    const filePath = path.resolve(__dirname, '../src/handlers/jobs/eventNotify.js');
    const source = readFileSync(filePath, 'utf8');
    assert.ok(
      source.includes('syncPeriodicChannelTopic(env, { summaries: [summary], force: true, now: new Date() })'),
      'now: new Date() が渡されていること'
    );
    assert.ok(
      !source.includes('syncPeriodicChannelTopic(env, { summaries: [summary], force: true, now })'),
      '未定義の省略プロパティ now が残っていないこと'
    );
  });

  it('checkCustomStatusAt2000 がトピック更新まで ReferenceError なしで完走すること', async () => {
    const origFetch = globalThis.fetch;
    const origDateNow = Date.now;
    const calls = [];
    // 実行日に依存しないよう、resolveWeekendTargets() が返す今週土曜の20:00 JST（開始1時間前）を使用
    const satTarget = resolveWeekendTargets().find((t) => t.dayKey === 'sat');
    Date.now = () => Date.parse(satTarget.startAtIso) - 60 * 60 * 1000;

    const satCard = {
      id: 'sat_card_100',
      channel_id: '1528646515533287497',
      author: { bot: true },
      timestamp: '2026-12-23T03:00:00.000Z',
      embeds: [
        {
          title: `⚔️ KTM 土曜・実力均等カスタム　${satTarget.label} 21:00〜`,
          description: '募集中',
          fields: [
            { name: '💎 上位帯ロビー', value: '💎 最初の一人募集中！' },
            { name: '🍀 中初級帯ロビー', value: '🍀 最初の一人募集中！' },
          ],
        },
      ],
      components: [{ type: 1, components: [{ type: 2, label: 'フル参加', custom_id: 'join_periodic_auto:full' }] }],
    };

    globalThis.fetch = async (url, options = {}) => {
      const u = String(url);
      const method = (options.method || 'GET').toUpperCase();
      calls.push({ url: u, method, body: options.body ? JSON.parse(options.body) : null });

      if (u.includes('/channels/1528646515533287497/messages?limit=10')) {
        return jsonResponse([]);
      }
      if (u.includes('/channels/1528646515533287497/messages?limit=100')) {
        return jsonResponse([satCard]);
      }
      if (u.includes('/channels/1528646515533287497/messages?limit=50')) {
        return jsonResponse([satCard]);
      }
      if (u.includes('/channels/1528646515533287497/messages/sat_card_100') && method === 'GET') {
        return jsonResponse(satCard);
      }
      if (u.includes('/channels/1528646515533287497/messages/sat_card_100') && method === 'PATCH') {
        return jsonResponse({ ...satCard });
      }
      if (u.includes('/channels/1528646515533287497/messages') && method === 'POST') {
        return jsonResponse({ id: 'decision_msg_1' });
      }
      if (u.endsWith('/channels/1528646515533287497') && method === 'PATCH') {
        return jsonResponse({ id: '1528646515533287497' });
      }
      if (u.includes('/rest/v1/recruitments') && method === 'GET') {
        return jsonResponse([{ id: 'rec_sat_100', discord_message_id: 'sat_card_100' }]);
      }
      if (u.includes('/rest/v1/recruitments') && method === 'PATCH') {
        return jsonResponse([{ id: 'rec_sat_100', status: 'closed' }]);
      }
      if (u.includes('/rest/v1/recruitment_participants')) {
        return jsonResponse([]);
      }
      if (u.includes('/rest/v1/ktm_settings') && method === 'GET') {
        return jsonResponse([]);
      }
      if (u.includes('/rest/v1/ktm_settings') && method === 'POST') {
        return jsonResponse([{ key: 'periodic_channel_topic_state' }]);
      }
      if (u.includes('/emojis')) {
        return jsonResponse([]);
      }
      return jsonResponse({});
    };

    try {
      const result = await checkCustomStatusAt2000(makeEnv());
      assert.equal(result.action, 'posted');
      const topicPatch = calls.find((c) => c.url.endsWith('/channels/1528646515533287497') && c.method === 'PATCH');
      assert.ok(topicPatch, 'チャンネルトピック PATCH がエラーなく到達すること');
    } finally {
      globalThis.fetch = origFetch;
      Date.now = origDateNow;
    }
  });
});

describe('確定バグ2: isAllCancelled 誤クローズ防止', () => {
  it('全員 CANCEL のときのみ close を返す', () => {
    assert.equal(resolveCheck2000CardAction([{ type: 'CANCEL', isReady: false }]), 'close');
    assert.equal(
      resolveCheck2000CardAction([
        { type: 'CANCEL', isReady: false },
        { type: 'CANCEL', isReady: false },
      ]),
      'close'
    );
  });

  it('SPECTATOR_REQUEST / HELP_RECRUIT が含まれる場合は close せず keep_open を返す', () => {
    assert.equal(resolveCheck2000CardAction([{ type: 'SPECTATOR_REQUEST', isReady: false }]), 'keep_open');
    assert.equal(resolveCheck2000CardAction([{ type: 'HELP_RECRUIT', isReady: false }]), 'keep_open');
    assert.equal(
      resolveCheck2000CardAction([
        { type: 'CANCEL', isReady: false },
        { type: 'SPECTATOR_REQUEST', isReady: false },
      ]),
      'keep_open'
    );
    assert.equal(
      resolveCheck2000CardAction([
        { type: 'CANCEL', isReady: false },
        { type: 'HELP_RECRUIT', isReady: false },
      ]),
      'keep_open'
    );
  });

  it('1つでも開催確定（isReady: true）があれば redraw_confirmed を返す', () => {
    assert.equal(
      resolveCheck2000CardAction([
        { type: 'CONFIRMED', isReady: true },
        { type: 'CANCEL', isReady: false },
      ]),
      'redraw_confirmed'
    );
    assert.equal(resolveCheck2000CardAction([{ type: 'MATCH2_CONFIRMED', isReady: true }]), 'redraw_confirmed');
  });

  it('空配列や不正入力でも誤クローズしない', () => {
    assert.equal(resolveCheck2000CardAction([]), 'keep_open');
    assert.equal(resolveCheck2000CardAction(null), 'keep_open');
  });
});

describe('確定バグ3: 月曜締切と水曜前回カード削除の競合解消', () => {
  it('filterStalePeriodicCards は月曜締切済み・20:00中止済みの先週カードも削除対象に含め、今週分は除外する', () => {
    const targets = [
      { dayKey: 'sat', label: '12/26(土)' },
      { dayKey: 'sun', label: '12/27(日)' },
    ];
    const messages = [
      { id: 'm_prev_sat_mon_closed', embeds: [{ title: '🔒 [受付終了] ⚔️ KTM 土曜・実力均等カスタム　12/19(土) 21:00〜', fields: [] }] },
      { id: 'm_prev_sun_cancel_closed', embeds: [{ title: '🔒 [受付終了] 🎪 KTM 日曜・お祭りカスタム（ランク不問）　12/20(日) 21:00〜', fields: [] }] },
      { id: 'm_prev_legacy_closed', embeds: [{ title: '🔒 [受付終了] 旧カード', fields: [{ name: '土曜', value: '' }, { name: '日曜', value: '' }] }] },
      { id: 'm_cur_sat_open', embeds: [{ title: '⚔️ KTM 土曜・実力均等カスタム　12/26(土) 21:00〜', fields: [] }] },
      { id: 'm_cur_sun_closed', embeds: [{ title: '🔒 [受付終了] 🎪 KTM 日曜・お祭りカスタム（ランク不問）　12/27(日) 21:00〜', fields: [] }] },
      { id: 'm_other_bot', embeds: [{ title: '📣 週末定期カスタム 残り枠のお知らせ', fields: [] }] },
    ];

    const staleIds = filterStalePeriodicCards(messages, targets).map((m) => m.id);
    assert.deepEqual(staleIds, ['m_prev_sat_mon_closed', 'm_prev_sun_cancel_closed', 'm_prev_legacy_closed']);
  });

  it('closeOpenPeriodicCards は非定期メッセージが末尾に多くても未クローズ定期カードを抽出し closeCardFn で閉じる', async () => {
    const closedIds = [];
    const messages = [
      { id: 'rem1', embeds: [{ title: '📣 残り枠のお知らせ' }] },
      { id: 'rem2', embeds: [{ title: '📣 残り枠のお知らせ' }] },
      { id: 'rem3', embeds: [{ title: '📣 残り枠のお知らせ' }] },
      { id: 'rem4', embeds: [{ title: '📣 残り枠のお知らせ' }] },
      { id: 'sat_open', channel_id: 'ch1', embeds: [{ title: '⚔️ KTM 土曜・実力均等カスタム　12/19(土) 21:00〜', fields: [] }] },
      { id: 'sun_closed', channel_id: 'ch1', embeds: [{ title: '🔒 [受付終了] 🎪 KTM 日曜・お祭りカスタム（ランク不問）　12/20(日) 21:00〜', fields: [] }] },
      { id: 'sun_open', channel_id: 'ch1', embeds: [{ title: '🎪 KTM 日曜・お祭りカスタム（ランク不問）　12/20(日) 21:00〜', fields: [] }] },
    ];

    const count = await closeOpenPeriodicCards(makeEnv(), {
      channelId: 'ch1',
      messages,
      closeCardFn: async (_env, _chId, msgId) => {
        closedIds.push(msgId);
      },
    });

    assert.equal(count, 2);
    assert.deepEqual(closedIds, ['sat_open', 'sun_open']);
  });

  it('closePeriodicCard は Discord PATCH と DB recruitments.status=closed の両方を実行する', async () => {
    const origFetch = globalThis.fetch;
    const calls = [];
    const openMsg = {
      id: 'card_mon_1',
      embeds: [{ title: '⚔️ KTM 土曜・実力均等カスタム　12/19(土) 21:00〜', color: 0x2980b9 }],
      components: [{ type: 1, components: [{ type: 2, label: 'フル参加', custom_id: 'join_periodic_auto:full' }] }],
    };

    globalThis.fetch = async (url, options = {}) => {
      const u = String(url);
      const method = (options.method || 'GET').toUpperCase();
      calls.push({ url: u, method, body: options.body ? JSON.parse(options.body) : null });
      if (u.includes('/messages/card_mon_1') && method === 'PATCH') {
        return jsonResponse({ ...openMsg });
      }
      if (u.includes('/rest/v1/recruitments') && method === 'PATCH') {
        return jsonResponse([{ discord_message_id: 'card_mon_1', status: 'closed' }]);
      }
      return jsonResponse({});
    };

    try {
      await closePeriodicCard(makeEnv(), 'ch1', 'card_mon_1', openMsg);
      const discordPatch = calls.find((c) => c.url.includes('/messages/card_mon_1') && c.method === 'PATCH');
      const dbPatch = calls.find((c) => c.url.includes('/rest/v1/recruitments') && c.method === 'PATCH');
      assert.ok(discordPatch, 'Discord PATCH が実行されること');
      assert.ok(isClosedCard({ embeds: discordPatch.body.embeds }), 'タイトルに受付終了プレフィックスが付くこと');
      assert.equal(discordPatch.body.components[0].components[0].disabled, true, 'ボタンが無効化されること');
      assert.ok(dbPatch, 'DB recruitments PATCH が実行されること');
      assert.equal(dbPatch.body.status, 'closed', 'DB status が closed になること');
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});

describe('確定バグ4 & 5: spectator_accept / HELP_RECRUIT のカードID解決', () => {
  it('custom_id にカードIDを埋め込み、100文字以内で生成・解決できる', () => {
    const specCustomId = buildSpectatorAcceptCustomId('sat', 'combined_lower', '1528646515533287497');
    assert.equal(specCustomId, 'spectator_accept:sat:combined_lower:1528646515533287497');
    assert.ok(specCustomId.length <= 100);

    const helpCustomId = buildHelpRecruitCustomId('join_periodic_auto', '1528646515533287497');
    assert.equal(helpCustomId, 'join_periodic_auto:single:1528646515533287497');
    assert.ok(helpCustomId.length <= 100);

    assert.equal(
      resolveTargetCardMessageId({
        customIdCardId: 'card_999',
        message: { id: 'reply_111', embeds: [], message_reference: { message_id: 'card_old' } },
      }),
      'card_999'
    );
    assert.equal(
      resolveTargetCardMessageId({
        customIdCardId: null,
        message: { id: 'reply_111', embeds: [], message_reference: { message_id: 'card_old' } },
      }),
      'card_old'
    );
    assert.equal(
      resolveTargetCardMessageId({
        customIdCardId: null,
        message: { id: 'card_self', embeds: [{ title: '本体' }] },
      }),
      'card_self'
    );
  });

  it('spectator_accept を別メッセージ（Embedなし）から押しても親定期カードIDを取得・DB更新・PATCHする', async () => {
    const origFetch = globalThis.fetch;
    const origDateNow = Date.now;
    // 20:15 JST（21:00前）に固定
    Date.now = () => Date.UTC(2026, 11, 26, 11, 15, 0);

    const calls = [];
    const cardMsg = {
      id: 'card_sat_777',
      channel_id: 'ch_periodic',
      content: '土曜定期募集',
      embeds: [
        {
          title: '⚔️ KTM 土曜・実力均等カスタム　12/26(土) 21:00〜',
          description: '募集中',
          fields: [
            { name: '💎 上位帯ロビー', value: '- <@101> 🟢フル 【プラチナ】' },
            { name: '🍀 中初級帯ロビー', value: '🍀 最初の一人募集中！' },
            { name: '👀 観戦希望 (1名)', value: '- <@spec_u1>（観戦希望）' },
          ],
        },
      ],
    };

    globalThis.fetch = async (url, options = {}) => {
      const u = String(url);
      const method = (options.method || 'GET').toUpperCase();
      calls.push({ url: u, method, body: options.body ? JSON.parse(options.body) : null });

      if (u.includes('/channels/ch_periodic/messages/card_sat_777') && method === 'GET') {
        return jsonResponse(cardMsg);
      }
      if (u.includes('/channels/ch_periodic/messages/card_sat_777') && method === 'PATCH') {
        return jsonResponse(cardMsg);
      }
      if (u.includes('/rest/v1/recruitments') && method === 'GET') {
        return jsonResponse([{ id: 'rec_777', discord_message_id: 'card_sat_777' }]);
      }
      if (u.includes('/rest/v1/recruitment_participants') && method === 'POST') {
        return jsonResponse([{ recruitment_id: 'rec_777', discord_id: 'spec_u1', style: 'full' }]);
      }
      if (u.includes('/rest/v1/recruitment_participants') && method === 'GET') {
        return jsonResponse([{ recruitment_id: 'rec_777', discord_id: 'spec_u1', style: 'full', lobby: 'high' }]);
      }
      if (u.includes('/rest/v1/recruitment_interests')) {
        return jsonResponse([]);
      }
      if (u.includes('/rest/v1/ktm_players')) {
        return jsonResponse([{ discord_id: 'spec_u1', name: 'SpecUser', mmr: 1550 }]);
      }
      if (u.includes('/rest/v1/ktm_match_participants')) {
        return jsonResponse([]);
      }
      if (u.includes('/rest/v1/ktm_settings')) {
        return jsonResponse([]);
      }
      if (u.includes('/emojis')) {
        return jsonResponse([]);
      }
      if (u.includes('/webhooks/app1/tok1')) {
        return jsonResponse({ id: 'followup_1' });
      }
      return jsonResponse({});
    };

    const pending = [];
    const ctx = { waitUntil: (p) => pending.push(p) };
    const interaction = {
      channel_id: 'ch_periodic',
      message: { id: 'notice_reply_888', embeds: [] }, // Embed なしの20:00通知メッセージ自身
      member: { nick: 'SpecUser', user: { id: 'spec_u1', username: 'spec_u1' } },
    };

    try {
      const res = await handlePeriodicRecruitButtons(interaction, makeEnv(), ctx, {
        customId: 'spectator_accept:sat:high:card_sat_777',
        userId: 'spec_u1',
        appId: 'app1',
        token: 'tok1',
        botToken: 'test-bot-token',
      });
      assert.equal((await res.json()).type, 6);
      await Promise.all(pending);

      assert.ok(
        calls.some((c) => c.url.includes('/messages/card_sat_777') && c.method === 'GET'),
        '依頼メッセージ自身ではなく親定期カード(card_sat_777)をGETすること'
      );
      assert.ok(
        !calls.some((c) => c.url.includes('/messages/notice_reply_888')),
        '通知メッセージ自身(notice_reply_888)へGET/PATCHしないこと'
      );
      const recordCall = calls.find((c) => c.url.includes('/rest/v1/recruitment_participants') && c.method === 'POST');
      assert.ok(recordCall, 'DB recruitment_participants にフル参加が登録されること');
      assert.equal(recordCall.body.style, 'full');
      assert.ok(
        calls.some((c) => c.url.includes('/messages/card_sat_777') && c.method === 'PATCH'),
        '親定期カード(card_sat_777)がPATCH更新されること'
      );
      const followup = calls.find((c) => c.url.includes('/webhooks/app1/tok1'));
      assert.ok(followup?.body?.content?.includes('参加に切り替えました'), '成功フォローアップが返ること');
    } finally {
      globalThis.fetch = origFetch;
      Date.now = origDateNow;
    }
  });

  it('HELP_RECRUIT ボタン（join_periodic_auto:single:<cardId>）を Embed なし通知から押しても親定期カードへ1戦参加反映される', async () => {
    const origFetch = globalThis.fetch;
    const calls = [];
    const helpDbParticipants = [];
    const cardMsg = {
      id: 'card_sat_555',
      channel_id: 'ch_periodic',
      content: '土曜定期募集',
      embeds: [
        {
          title: '⚔️ KTM 土曜・実力均等カスタム　12/26(土) 21:00〜',
          description: '募集中',
          fields: [
            { name: '💎 上位帯ロビー', value: '💎 最初の一人募集中！' },
            { name: '🍀 中初級帯ロビー', value: '🍀 最初の一人募集中！' },
          ],
        },
      ],
    };

    globalThis.fetch = async (url, options = {}) => {
      const u = String(url);
      const method = (options.method || 'GET').toUpperCase();
      const body = options.body ? JSON.parse(options.body) : null;
      calls.push({ url: u, method, body });

      if (u.includes('/channels/ch_periodic/messages/card_sat_555') && method === 'GET') {
        return jsonResponse(cardMsg);
      }
      if (u.includes('/channels/ch_periodic/messages/card_sat_555') && method === 'PATCH') {
        return jsonResponse(cardMsg);
      }
      if (u.includes('/rest/v1/recruitments') && method === 'GET') {
        return jsonResponse([{ id: 'rec_555', discord_message_id: 'card_sat_555' }]);
      }
      if (u.includes('/rest/v1/recruitment_participants') && method === 'POST') {
        helpDbParticipants.push(body);
        return jsonResponse([body]);
      }
      if (u.includes('/rest/v1/recruitment_participants') && method === 'GET') {
        return jsonResponse([...helpDbParticipants]);
      }
      if (u.includes('/rest/v1/recruitment_interests')) {
        return jsonResponse([]);
      }
      if (u.includes('/rest/v1/recruitment_activity_logs')) {
        return jsonResponse([{ id: 1 }]);
      }
      if (u.includes('/rest/v1/ktm_players')) {
        return jsonResponse([{ discord_id: 'helper_1', name: 'HelperOne', mmr: 1550, allow_higher: true, role_preferences: { primary: 'MID' } }]);
      }
      if (u.includes('/rest/v1/ktm_match_participants')) {
        return jsonResponse([]);
      }
      if (u.includes('/rest/v1/ktm_settings')) {
        return jsonResponse([]);
      }
      if (u.includes('/emojis')) {
        return jsonResponse([]);
      }
      if (u.includes('/webhooks/app1/tok2')) {
        return jsonResponse({ id: 'followup_2' });
      }
      return jsonResponse({});
    };

    const pending = [];
    const ctx = { waitUntil: (p) => pending.push(p) };
    const interaction = {
      channel_id: 'ch_periodic',
      message: { id: 'help_notice_666', embeds: [] }, // Embed なしの助っ人急募通知
      member: { nick: 'HelperOne', user: { id: 'helper_1', username: 'helper_1' } },
    };

    try {
      const res = await handlePeriodicRecruitButtons(interaction, makeEnv(), ctx, {
        customId: 'join_periodic_auto:single:card_sat_555',
        userId: 'helper_1',
        appId: 'app1',
        token: 'tok2',
        botToken: 'test-bot-token',
      });
      assert.equal((await res.json()).type, 6);
      await Promise.all(pending);

      assert.ok(
        calls.some((c) => c.url.includes('/messages/card_sat_555') && c.method === 'PATCH'),
        '親定期カード(card_sat_555)がPATCH更新されること'
      );
      assert.ok(
        !calls.some((c) => c.url.includes('/messages/help_notice_666')),
        '助っ人急募通知自身(help_notice_666)へGET/PATCHしないこと'
      );
      const recordCall = calls.find((c) => c.url.includes('/rest/v1/recruitment_participants') && c.method === 'POST');
      assert.ok(recordCall, 'DB recruitment_participants に single 参加が登録されること');
      assert.equal(recordCall.body.style, 'single');
      const followup = calls.find((c) => c.url.includes('/webhooks/app1/tok2') && c.body?.content?.includes('エントリーしました'));
      assert.ok(followup, '外部通知経由の参加完了フィードバックが返ること');
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});

describe('確定バグ6: proxy_add_submit の DB 台帳同期', () => {
  it('selectProxyAddTargets は重複・既参加・定員超過を除外する', () => {
    assert.deepEqual(selectProxyAddTargets(['u1', 'u2', 'u2', 'u3', 'u4'], ['u1', 'u0', 'u9'], 5), ['u2', 'u3']);
    assert.deepEqual(selectProxyAddTargets(['u1'], ['u1'], 5), []);
  });

  it('proxy_add_submit が recruitment_participants へ recordParticipant を呼び、DBからカードを再構築して PATCH する', async () => {
    const origFetch = globalThis.fetch;
    const calls = [];

    const initialMeta = {
      mode: 'ノーマル',
      time: '集まり次第',
      maxCount: 5,
      owner: 'owner_1',
      joined: ['owner_1', 'p2', 'p3'],
      spectating: [],
      roles: { Top: null, Jg: null, Mid: null, Adc: null, Sup: null },
      names: { owner_1: 'Owner', p2: 'P2', p3: 'P3' },
      badges: {},
      lanes: {},
      igns: {},
    };
    const origMsg = {
      id: 'adhoc_card_300',
      channel_id: 'ch_recruit',
      embeds: [
        {
          title: '🎮 【ノーマル募集】 [3/5人]',
          thumbnail: {
            url: `https://raw.githubusercontent.com/nikolay-govorov/1x1-transparent-pixel/master/1x1.png?metadata=${encodeURIComponent(JSON.stringify(initialMeta))}`,
          },
        },
      ],
    };

    const dbParticipants = [
      { recruitment_id: 'rec_adhoc_300', discord_id: 'owner_1', user_name: 'Owner', style: 'full', lobby: 'all', primary_lane: null },
      { recruitment_id: 'rec_adhoc_300', discord_id: 'p2', user_name: 'P2', style: 'full', lobby: 'all', primary_lane: null },
      { recruitment_id: 'rec_adhoc_300', discord_id: 'p3', user_name: 'P3', style: 'full', lobby: 'all', primary_lane: null },
    ];

    globalThis.fetch = async (url, options = {}) => {
      const u = String(url);
      const method = (options.method || 'GET').toUpperCase();
      const body = options.body ? JSON.parse(options.body) : null;
      calls.push({ url: u, method, body });

      if (u.includes('/channels/ch_recruit/messages/adhoc_card_300') && method === 'GET') {
        return jsonResponse(origMsg);
      }
      if (u.includes('/channels/ch_recruit/messages/adhoc_card_300') && method === 'PATCH') {
        return jsonResponse(origMsg);
      }
      if (u.includes('/channels/ch_recruit/messages') && method === 'POST') {
        return jsonResponse({ id: 'confirm_msg_301' });
      }
      if (u.includes('/rest/v1/recruitments') && method === 'GET') {
        return jsonResponse([{ id: 'rec_adhoc_300', discord_message_id: 'adhoc_card_300', status: 'open' }]);
      }
      if (u.includes('/rest/v1/recruitments') && method === 'PATCH') {
        return jsonResponse([{ id: 'rec_adhoc_300', status: 'closed' }]);
      }
      if (u.includes('/rest/v1/recruitment_participants') && method === 'POST') {
        dbParticipants.push(body);
        return jsonResponse([body]);
      }
      if (u.includes('/rest/v1/recruitment_participants') && method === 'GET') {
        return jsonResponse([...dbParticipants]);
      }
      if (u.includes('/rest/v1/recruitment_activity_logs')) {
        return jsonResponse([{ id: 1 }]);
      }
      if (u.includes('/rest/v1/ktm_players')) {
        return jsonResponse([
          { discord_id: 'p4', name: 'P4', mmr: 1300, ign: 'P4#JP1', role_preferences: { primary: 'MID' } },
          { discord_id: 'p5', name: 'P5', mmr: 1350, ign: 'P5#JP1', role_preferences: { primary: 'SUP' } },
        ]);
      }
      if (u.includes('/rest/v1/ktm_match_participants')) {
        return jsonResponse([]);
      }
      if (u.includes('/rest/v1/ktm_settings')) {
        return jsonResponse([]);
      }
      if (u.includes('/api/bet/recruit-reward')) {
        return jsonResponse({ ok: true });
      }
      if (u.includes('/emojis')) {
        return jsonResponse([]);
      }
      if (u.includes('/webhooks/app1/tok3')) {
        return jsonResponse({ id: 'followup_3' });
      }
      return jsonResponse({});
    };

    const pending = [];
    const ctx = { waitUntil: (p) => pending.push(p) };
    const interaction = {
      channel_id: 'ch_recruit',
      data: {
        // p2 は既参加、p4 と p5 が新規追加（これで 5/5 満員到達）、p6 は定員超過で弾かれる
        values: ['p2', 'p4', 'p5', 'p6'],
        resolved: {
          users: {
            p2: { global_name: 'P2' },
            p4: { global_name: 'P4' },
            p5: { global_name: 'P5' },
            p6: { global_name: 'P6' },
          },
        },
      },
    };

    try {
      const res = await handlePeriodicRecruitButtons(interaction, makeEnv(), ctx, {
        customId: 'proxy_add_submit:owner_1:adhoc_card_300',
        userId: 'owner_1',
        appId: 'app1',
        token: 'tok3',
        botToken: 'test-bot-token',
      });
      assert.equal((await res.json()).type, 7);
      await Promise.all(pending);

      const dbInserts = calls.filter((c) => c.url.includes('/rest/v1/recruitment_participants') && c.method === 'POST');
      assert.deepEqual(
        dbInserts.map((c) => c.body.discord_id),
        ['p4', 'p5'],
        '未参加かつ定員以内の p4, p5 だけが recruitment_participants へ同期されること'
      );
      assert.ok(dbInserts.every((c) => c.body.lobby === 'all' && c.body.style === 'full'));

      const auditInserts = calls.filter((c) => c.url.includes('/rest/v1/recruitment_activity_logs') && c.method === 'POST');
      assert.deepEqual(
        auditInserts.map((c) => c.body.user_id),
        ['p4', 'p5'],
        'PROXY_ADD 監査ログも実際に追加された p4, p5 のみ記録されること'
      );

      const cardPatch = calls.find((c) => c.url.includes('/messages/adhoc_card_300') && c.method === 'PATCH');
      assert.ok(cardPatch, '募集カードが PATCH 更新されること');
      assert.ok(cardPatch.body.content.includes('定員に達しました'), '満員到達時の締切メッセージが付与されること');

      const dbClosed = calls.find((c) => c.url.includes('/rest/v1/recruitments') && c.method === 'PATCH' && c.body?.status === 'closed');
      assert.ok(dbClosed, 'ノーマル満員到達により DB recruitments.status が closed に更新されること');

      const rewardCall = calls.find((c) => c.url.includes('/api/bet/recruit-reward'));
      assert.ok(rewardCall, '満員到達時の募集成立報酬APIが呼ばれること');
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});
