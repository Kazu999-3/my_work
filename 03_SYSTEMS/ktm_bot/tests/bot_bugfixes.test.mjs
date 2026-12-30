import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

import {
  resolveCheck2000CardAction,
  buildSpectatorAcceptCustomId,
  buildHelpRecruitCustomId,
  checkCustomStatusAt1930,
  checkCustomStatusAt2000,
  checkCustomStatusAt2030,
  transformCheckDecisions,
  parseExtensionTargets,
  CHECK_2000_DUPLICATE_PHRASES,
} from '../src/handlers/jobs/eventNotify.js';
import { PERIODIC_CUSTOM_PIGGYBACK_JOBS } from '../src/handlers/scheduled.js';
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
import {
  buildAltMenuVoteEmbed,
  parseAltMenuVotesFromEmbed,
  applyAltMenuVote,
  handleAltMenuVoteButtons,
} from '../src/handlers/buttons/altMenuVote.js';
import { refreshRecruitEntryPanel } from '../src/utils/recruitEntryPanel.js';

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

describe('SPEC 48: 助っ人募集自動化と20:30判定延長', () => {
  const def = { name: '土曜・実力均等カスタム', shortName: '土曜・実力均等カスタム', joinPrefix: 'join_periodic_auto', key: 'sat', emoji: '⚔️' };
  const cancelDecision = (count, extra = {}) => ({
    type: 'CANCEL',
    action: '合同1卓 中止（厳格保護・人数未達）',
    isReady: false,
    targetKey: 'combined',
    targetLabel: '合同1卓',
    firstMatchCount: count,
    shortfall: 10 - count,
    lateCount: 0,
    cancelEntryIds: ['111', '222'],
    content: '🛑 **【本日の土曜・実力均等カスタムは中止です】**\n20:00時点で集まらなかった',
    allowed_mentions: { users: ['111', '222'] },
    ...extra,
  });

  it('19:30: 9名・途中参加なしでも助っ人募集を自動投稿対象にし、7名以下・確定済みは対象外', () => {
    const out = transformCheckDecisions(
      [cancelDecision(9), cancelDecision(7, { targetKey: 'low', targetLabel: '中初級帯ロビー' })],
      'pre1930',
      { def, cardMessageId: 'card1' }
    );
    assert.equal(out.length, 1);
    assert.equal(out[0].type, 'HELP_RECRUIT');
    assert.ok(out[0].content.includes('【助っ人募集】'));
    assert.ok(out[0].content.includes('あと1名'));
    assert.ok(out[0].content.includes('（判定延長対象: 合同1卓）'));
    assert.equal(out[0].components[0].components[0].custom_id, 'join_periodic_auto:single:card1');
    // 19:30投稿が20:00本判定の二重投稿チェックに引っかからないこと
    assert.ok(!CHECK_2000_DUPLICATE_PHRASES.some((phrase) => out[0].content.includes(phrase)));
  });

  it('20:00: 8〜9名は判定延長、5〜7名は代替メニュー、4名以下は中止', () => {
    const extended = transformCheckDecisions([cancelDecision(8)], 'main2000', { def, cardMessageId: 'card1' });
    assert.equal(extended[0].type, 'HELP_RECRUIT');
    assert.ok(extended[0].content.includes('【判定延長】'));
    assert.ok(extended[0].content.includes('20:30に最終判定'));

    const alt7 = transformCheckDecisions([cancelDecision(7)], 'main2000', { def, cardMessageId: 'card1' });
    assert.equal(alt7[0].type, 'ALT_EVENT');
    assert.ok(alt7[0].content.includes('【代替メニュー投票】'));
    assert.ok(alt7[0].embeds?.[0]?.description.includes('3v3 ハウリングアビス'));
    assert.ok(alt7[0].components[0].components[2].url.includes('players=6&picks=3&team=1&view=theme'));

    const alt5 = transformCheckDecisions([cancelDecision(5)], 'main2000', { def, cardMessageId: 'card1' });
    assert.equal(alt5[0].type, 'ALT_EVENT');
    assert.ok(alt5[0].content.includes('【代替開催】'));
    assert.ok(alt5[0].content.includes('5人フルパ'));
    assert.ok(alt5[0].components[0].components[0].url.includes('players=5&picks=3&team=0&view=theme'));

    const cancelled = transformCheckDecisions([cancelDecision(4)], 'main2000', { def, cardMessageId: 'card1' });
    assert.equal(cancelled[0].type, 'CANCEL');
  });

  it('20:00: 19:30から助っ人募集中なら人数が7名以下に減っても延長を維持する', () => {
    const out = transformCheckDecisions([cancelDecision(6)], 'main2000', {
      def,
      cardMessageId: 'card1',
      extensionTargets: new Set(['combined']),
    });
    assert.equal(out[0].type, 'HELP_RECRUIT');
    assert.ok(out[0].content.includes('あと4名'));
  });

  it('20:30: 延長対象だけ再判定し、5〜9名未達は代替メニュー・4名以下は中止・到達は確定、対象外ロビーは再告知しない', () => {
    const spectator = {
      type: 'SPECTATOR_REQUEST',
      action: '中初級帯ロビー 観戦枠への参加依頼',
      isReady: false,
      targetKey: 'low',
      targetLabel: '中初級帯ロビー',
      firstMatchCount: 9,
      shortfall: 1,
      lateCount: 0,
      cancelEntryIds: ['333'],
      content: '🙋 **【参加のお願い】**',
    };
    const confirmedOtherLobby = {
      type: 'CONFIRMED',
      action: '上位帯ロビー 開催確定',
      isReady: true,
      targetKey: 'high',
      targetLabel: '上位帯ロビー',
      firstMatchCount: 10,
      shortfall: 0,
      lateCount: 0,
      cancelEntryIds: [],
      content: '🎉 **【本日20:00 判定: 上位帯ロビー 開催確定！】**',
    };
    const out = transformCheckDecisions([confirmedOtherLobby, spectator], 'final2030', {
      def,
      cardMessageId: 'card1',
      extensionTargets: new Set(['low']),
    });
    assert.equal(out.length, 1);
    assert.equal(out[0].type, 'ALT_EVENT');
    assert.ok(out[0].content.includes('20:30 最終判定'));
    assert.ok(out[0].embeds?.[0]?.description.includes('4v4 ハウリングアビス'));
    assert.ok(out[0].components[0].components[2].url.includes('players=8&picks=3&team=1&view=theme'));
    assert.deepEqual(out[0].allowed_mentions.users, ['333']);

    const out4 = transformCheckDecisions([{ ...spectator, firstMatchCount: 4 }], 'final2030', {
      def,
      cardMessageId: 'card1',
      extensionTargets: new Set(['low']),
    });
    assert.equal(out4.length, 1);
    assert.equal(out4[0].type, 'CANCEL');
    assert.ok(out4[0].content.includes('20:30 最終判定'));

    const reached = transformCheckDecisions(
      [{ ...confirmedOtherLobby, targetKey: 'low', targetLabel: '中初級帯ロビー' }],
      'final2030',
      { def, cardMessageId: 'card1', extensionTargets: new Set(['low']) }
    );
    assert.equal(reached[0].type, 'CONFIRMED');
    assert.ok(reached[0].content.includes('20:30 最終判定'));
  });

  it('延長対象マーカーを直近メッセージから取り出せる', () => {
    const since = Date.parse('2026-12-26T19:00:00+09:00');
    const messages = [
      { author: { bot: true }, timestamp: '2026-12-26T10:30:00.000Z', content: '【助っ人募集】（判定延長対象: 合同1卓）' },
      { author: { bot: true }, timestamp: '2026-12-26T09:00:00.000Z', content: '（判定延長対象: 上位帯ロビー）' },
      { author: { bot: false }, timestamp: '2026-12-26T10:35:00.000Z', content: '（判定延長対象: 中初級帯ロビー）' },
    ];
    assert.deepEqual([...parseExtensionTargets(messages, since)], ['combined']);
  });

  it('相乗りジョブに19:30／20:30枠があり、土日のみ発火する', () => {
    const byJob = Object.fromEntries(PERIODIC_CUSTOM_PIGGYBACK_JOBS.map((j) => [j.job, j]));
    assert.ok(byJob.check_1930 && byJob.check_2000 && byJob.check_2030);
    const sat1930 = { dayOfWeek: 6, hour: 19, minute: 30 };
    const sat2030 = { dayOfWeek: 6, hour: 20, minute: 30 };
    const mon1930 = { dayOfWeek: 1, hour: 19, minute: 30 };
    assert.equal(byJob.check_1930.isWindow(sat1930), true);
    assert.equal(byJob.check_1930.isWindow(mon1930), false);
    assert.equal(byJob.check_2030.isWindow(sat2030), true);
    assert.equal(byJob.check_2000.isWindow(sat2030), false);
  });
});

describe('SPEC 48: 19:30／20:30段階の統合経路', () => {
  async function runPhaseAt(minutesBeforeStart, fn, recentMessages = []) {
    const origFetch = globalThis.fetch;
    const origDateNow = Date.now;
    const calls = [];
    const satTarget = resolveWeekendTargets().find((t) => t.dayKey === 'sat');
    Date.now = () => Date.parse(satTarget.startAtIso) - minutesBeforeStart * 60 * 1000;
    const satCard = {
      id: 'sat_card_100',
      channel_id: '1528646515533287497',
      author: { bot: true },
      timestamp: '2026-12-23T03:00:00.000Z',
      embeds: [{
        title: `⚔️ KTM 土曜・実力均等カスタム　${satTarget.label} 21:00〜`,
        description: '募集中',
        fields: [
          { name: '💎 上位帯ロビー', value: '💎 最初の一人募集中！' },
          { name: '🍀 中初級帯ロビー', value: '🍀 最初の一人募集中！' },
        ],
      }],
      components: [{ type: 1, components: [{ type: 2, label: 'フル参加', custom_id: 'join_periodic_auto:full' }] }],
    };
    globalThis.fetch = async (url, options = {}) => {
      const u = String(url);
      const method = (options.method || 'GET').toUpperCase();
      calls.push({ url: u, method, body: options.body ? JSON.parse(options.body) : null });
      if (u.includes('/messages?limit=100')) return jsonResponse([satCard]);
      if (u.includes('/messages?limit=')) return jsonResponse(recentMessages);
      if (u.includes('/messages/sat_card_100')) return jsonResponse(satCard);
      if (u.includes('/channels/1528646515533287497/messages') && method === 'POST') return jsonResponse({ id: 'msg_1' });
      if (u.includes('/rest/v1/recruitments')) return jsonResponse([{ id: 'rec_sat_100', discord_message_id: 'sat_card_100' }]);
      if (u.includes('/rest/v1/')) return jsonResponse([]);
      return jsonResponse({});
    };
    try {
      const result = await fn(makeEnv());
      return { result, posts: calls.filter((c) => c.method === 'POST' && c.url.includes('/channels/1528646515533287497/messages')) };
    } finally {
      globalThis.fetch = origFetch;
      Date.now = origDateNow;
    }
  }

  it('19:30: 8〜9名の対象が無ければ何も投稿せず skipped', async () => {
    const { result, posts } = await runPhaseAt(90, checkCustomStatusAt1930);
    assert.equal(result.action, 'skipped');
    assert.ok(result.reason.includes('対象なし'));
    assert.equal(posts.length, 0);
  });

  it('20:30: 20:00で中止済みなら何も投稿せず skipped', async () => {
    const satTarget = resolveWeekendTargets().find((t) => t.dayKey === 'sat');
    const cancelMsg = {
      id: 'cancel_msg_1',
      author: { bot: true },
      timestamp: new Date(Date.parse(satTarget.startAtIso) - 60 * 60 * 1000).toISOString(),
      content: '🛑 **【本日の土曜・実力均等カスタムは中止です】**',
    };
    const { result, posts } = await runPhaseAt(30, checkCustomStatusAt2030, [cancelMsg]);
    assert.equal(result.action, 'skipped');
    assert.ok(result.reason.includes('対象なし'));
    assert.equal(posts.length, 0);
  });

  it('20:30: 20:00本判定の告知が無ければ全対象を最終判定して中止を投稿する', async () => {
    const { result, posts } = await runPhaseAt(30, checkCustomStatusAt2030);
    assert.equal(result.action, 'posted');
    assert.equal(posts.length, 1);
    assert.ok(posts[0].body.content.includes('20:30 最終判定'));
    assert.ok(posts[0].body.content.includes('中止'));
  });
});

describe('決定16: 代替メニュー2択投票（altMenuVote）', () => {
  it('1人1票の投票・票移動・再タップ取消が正しく動作し、Embedが更新される', async () => {
    const embed = buildAltMenuVoteEmbed({ count: 8, def: { name: '土曜・実力均等カスタム' }, targetLabel: '合同1卓' });
    assert.deepEqual(parseAltMenuVotesFromEmbed(embed), { aramVoters: [], normalVoters: [] });

    // u1 が ARAM に投票
    const r1 = await handleAltMenuVoteButtons(
      { message: { embeds: [embed] } },
      {},
      {},
      { customId: 'alt_menu_vote:aram', userId: '1001' }
    );
    const body1 = await r1.json();
    assert.equal(body1.type, 7);
    assert.deepEqual(parseAltMenuVotesFromEmbed(body1.data.embeds[0]), { aramVoters: ['1001'], normalVoters: [] });
    assert.ok(body1.data.embeds[0].fields[0].name.includes('(1票)'));

    // u1 が Normal へ票移動
    const r2 = await handleAltMenuVoteButtons(
      { message: { embeds: [body1.data.embeds[0]] } },
      {},
      {},
      { customId: 'alt_menu_vote:normal', userId: '1001' }
    );
    const body2 = await r2.json();
    assert.deepEqual(parseAltMenuVotesFromEmbed(body2.data.embeds[0]), { aramVoters: [], normalVoters: ['1001'] });
    assert.ok(body2.data.embeds[0].fields[0].name.includes('(0票)'));
    assert.ok(body2.data.embeds[0].fields[1].name.includes('(1票)'));

    // u1 が Normal を再タップして取消
    const r3 = await handleAltMenuVoteButtons(
      { message: { embeds: [body2.data.embeds[0]] } },
      {},
      {},
      { customId: 'alt_menu_vote:normal', userId: '1001' }
    );
    const body3 = await r3.json();
    assert.deepEqual(parseAltMenuVotesFromEmbed(body3.data.embeds[0]), { aramVoters: [], normalVoters: [] });

    // ALT_EVENT のみでも定期カードは close 判定になること
    assert.equal(resolveCheck2000CardAction([{ type: 'ALT_EVENT', isReady: false }]), 'close');
  });

  it('applyAltMenuVote は複数ユーザーの同時投票を保持する', () => {
    let state = { aramVoters: [], normalVoters: [] };
    state = applyAltMenuVote(state, '1', 'aram');
    state = applyAltMenuVote(state, '2', 'normal');
    state = applyAltMenuVote(state, '3', 'aram');
    assert.deepEqual(state, { aramVoters: ['1', '3'], normalVoters: ['2'] });
  });
});

describe('決定17: 入口パネル再投稿抑止（refreshRecruitEntryPanel）', () => {
  async function runRefreshTest({
    channelId = 'ch_recruit',
    oldPanel = { channel_id: 'ch_recruit', message_id: 'panel_old_1' },
    recruitments = [],
    participants = [],
    latestResponse = () => jsonResponse([{ id: 'panel_old_1' }]),
    patchResponse = () => jsonResponse({ id: 'panel_old_1' }),
    postMessageId = 'panel_new_2',
  } = {}) {
    const origFetch = globalThis.fetch;
    const calls = [];
    const oldCh = oldPanel?.channel_id || channelId;

    globalThis.fetch = async (url, options = {}) => {
      const u = String(url);
      const method = (options.method || 'GET').toUpperCase();
      const body = options.body ? JSON.parse(options.body) : null;
      calls.push({ url: u, method, body });

      if (u.includes('ktm_settings') && method === 'GET') {
        return jsonResponse(oldPanel ? [{ value: oldPanel }] : []);
      }
      if (u.includes('ktm_settings') && method === 'POST') {
        return jsonResponse([body]);
      }
      if (u.includes('recruitment_participants') && method === 'GET') {
        return jsonResponse(participants);
      }
      if (u.includes('recruitments') && method === 'GET') {
        return jsonResponse(recruitments);
      }
      if (u.includes(`/channels/${channelId}/messages?limit=1`) && method === 'GET') {
        return latestResponse();
      }
      if (oldPanel && u.includes(`/channels/${oldCh}/messages/${oldPanel.message_id}`) && method === 'PATCH') {
        return patchResponse();
      }
      if (oldPanel && u.includes(`/channels/${oldCh}/messages/${oldPanel.message_id}`) && method === 'DELETE') {
        return new Response(null, { status: 204 });
      }
      if (u.endsWith(`/channels/${channelId}/messages`) && method === 'POST') {
        return jsonResponse({ id: postMessageId });
      }
      return jsonResponse({});
    };

    try {
      const result = await refreshRecruitEntryPanel(makeEnv(), channelId);
      return { result, calls };
    } finally {
      globalThis.fetch = origFetch;
    }
  }

  it('旧パネルがチャンネル末尾にある場合は PATCH のみでその場編集し、DELETE/POST/ktm_settings保存を行わない', async () => {
    const { result, calls } = await runRefreshTest({
      recruitments: [
        {
          id: 'rec_1',
          discord_message_id: 'card_1',
          discord_channel_id: 'ch_recruit',
          owner_discord_id: 'owner_1',
          mode: 'ノーマル',
          max_count: 5,
          start_at: null,
          created_at: new Date().toISOString(),
        },
      ],
      participants: [
        { recruitment_id: 'rec_1', discord_id: 'owner_1', style: 'full', is_cancelled: false },
      ],
    });

    assert.deepEqual(result, {
      ok: true,
      messageId: 'panel_old_1',
      channelId: 'ch_recruit',
      deletedOldMessageId: null,
      editedInPlace: true,
    });

    const patchCalls = calls.filter((c) => c.url.includes('/channels/ch_recruit/messages/panel_old_1') && c.method === 'PATCH');
    assert.equal(patchCalls.length, 1, 'PATCH が1回実行されること');
    assert.equal('flags' in patchCalls[0].body, false, 'PATCH 編集時は flags を送らないこと');
    assert.ok(patchCalls[0].body.embeds[0].description.includes('いま募集中'), '募集中リストが含まれること');
    assert.ok(patchCalls[0].body.embeds[0].description.includes('1/5人'), '最新の参加人数が反映されること');
    assert.equal(calls.filter((c) => c.method === 'DELETE').length, 0, 'DELETE は呼ばれないこと');
    assert.equal(
      calls.filter((c) => c.url.endsWith('/channels/ch_recruit/messages') && c.method === 'POST').length,
      0,
      'POST 再投稿は呼ばれないこと'
    );
    assert.equal(
      calls.filter((c) => c.url.includes('ktm_settings') && c.method === 'POST').length,
      0,
      'ktm_settings 保存は不要であること'
    );
  });

  it('旧パネルがチャンネル末尾にない場合は DELETE → POST で再投稿し、ktm_settings を保存する', async () => {
    const { result, calls } = await runRefreshTest({
      latestResponse: () => jsonResponse([{ id: 'other_msg_999' }]),
      postMessageId: 'panel_new_2',
    });

    assert.deepEqual(result, {
      ok: true,
      messageId: 'panel_new_2',
      channelId: 'ch_recruit',
      deletedOldMessageId: 'panel_old_1',
    });
    assert.equal(calls.filter((c) => c.method === 'PATCH').length, 0, 'PATCH は呼ばれないこと');

    const deleteIdx = calls.findIndex((c) => c.url.includes('/channels/ch_recruit/messages/panel_old_1') && c.method === 'DELETE');
    const postIdx = calls.findIndex((c) => c.url.endsWith('/channels/ch_recruit/messages') && c.method === 'POST');
    assert.ok(deleteIdx >= 0 && postIdx > deleteIdx, 'DELETE の後に POST で再投稿されること');
    assert.equal(calls[postIdx].body.flags, 4096, '再投稿時は通知抑止フラグ(4096)が付与されること');

    const settingsPost = calls.find((c) => c.url.includes('ktm_settings') && c.method === 'POST');
    assert.equal(settingsPost?.body?.value?.message_id, 'panel_new_2');
    assert.equal(settingsPost?.body?.value?.channel_id, 'ch_recruit');
  });

  it('最新メッセージ取得に失敗した場合は DELETE → POST にフォールバックする', async () => {
    const { result, calls } = await runRefreshTest({
      latestResponse: () => jsonResponse({ message: 'Forbidden' }, 403),
      postMessageId: 'panel_new_3',
    });

    assert.deepEqual(result, {
      ok: true,
      messageId: 'panel_new_3',
      channelId: 'ch_recruit',
      deletedOldMessageId: 'panel_old_1',
    });
    assert.equal(calls.filter((c) => c.method === 'PATCH').length, 0, 'PATCH は呼ばれないこと');

    const deleteIdx = calls.findIndex((c) => c.url.includes('/channels/ch_recruit/messages/panel_old_1') && c.method === 'DELETE');
    const postIdx = calls.findIndex((c) => c.url.endsWith('/channels/ch_recruit/messages') && c.method === 'POST');
    assert.ok(deleteIdx >= 0 && postIdx > deleteIdx, 'DELETE → POST にフォールバックすること');
    assert.equal(calls[postIdx].body.flags, 4096);

    const settingsPost = calls.find((c) => c.url.includes('ktm_settings') && c.method === 'POST');
    assert.equal(settingsPost?.body?.value?.message_id, 'panel_new_3');
  });

  it('PATCH 編集に失敗した場合は DELETE → POST にフォールバックする', async () => {
    const { result, calls } = await runRefreshTest({
      latestResponse: () => jsonResponse([{ id: 'panel_old_1' }]),
      patchResponse: () => jsonResponse({ message: 'Unknown Message' }, 404),
      postMessageId: 'panel_new_4',
    });

    assert.deepEqual(result, {
      ok: true,
      messageId: 'panel_new_4',
      channelId: 'ch_recruit',
      deletedOldMessageId: 'panel_old_1',
    });

    const patchIdx = calls.findIndex((c) => c.url.includes('/channels/ch_recruit/messages/panel_old_1') && c.method === 'PATCH');
    const deleteIdx = calls.findIndex((c) => c.url.includes('/channels/ch_recruit/messages/panel_old_1') && c.method === 'DELETE');
    const postIdx = calls.findIndex((c) => c.url.endsWith('/channels/ch_recruit/messages') && c.method === 'POST');
    assert.ok(patchIdx >= 0, 'PATCH が試行されること');
    assert.ok(deleteIdx > patchIdx && postIdx > deleteIdx, 'PATCH 失敗後に DELETE → POST へフォールバックすること');
    assert.equal(calls[postIdx].body.flags, 4096);

    const settingsPost = calls.find((c) => c.url.includes('ktm_settings') && c.method === 'POST');
    assert.equal(settingsPost?.body?.value?.message_id, 'panel_new_4');
  });

  it('旧パネルが別チャンネルにある場合は PATCH せず、旧チャンネルを削除して対象チャンネルへ再投稿する', async () => {
    const { result, calls } = await runRefreshTest({
      channelId: 'ch_recruit',
      oldPanel: { channel_id: 'ch_other', message_id: 'panel_old_1' },
      postMessageId: 'panel_new_5',
    });

    assert.deepEqual(result, {
      ok: true,
      messageId: 'panel_new_5',
      channelId: 'ch_recruit',
      deletedOldMessageId: 'panel_old_1',
    });
    assert.equal(calls.filter((c) => c.method === 'PATCH').length, 0);

    const deleteIdx = calls.findIndex((c) => c.url.includes('/channels/ch_other/messages/panel_old_1') && c.method === 'DELETE');
    const postIdx = calls.findIndex((c) => c.url.endsWith('/channels/ch_recruit/messages') && c.method === 'POST');
    assert.ok(deleteIdx >= 0 && postIdx > deleteIdx, '旧チャンネルを DELETE し対象チャンネルへ POST すること');

    const settingsPost = calls.find((c) => c.url.includes('ktm_settings') && c.method === 'POST');
    assert.equal(settingsPost?.body?.value?.channel_id, 'ch_recruit');
    assert.equal(settingsPost?.body?.value?.message_id, 'panel_new_5');
  });
});
