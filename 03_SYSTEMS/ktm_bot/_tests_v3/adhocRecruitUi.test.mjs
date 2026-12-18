import test from 'node:test';
import assert from 'node:assert/strict';

import {
  createRecruitEmbed,
  createRecruitButtons,
  createMessageContent,
  applyDayCardState,
  buildDayRecruitEmbed,
} from '../src/ui/embeds.js';
import {
  RECRUIT_PRESETS,
  buildRecruitEntryPanelPayload,
  buildRecruitPresetPickerPayload,
  buildRecruitTimePickerPayload,
  buildRecruitDetailModal,
  refreshRecruitEntryPanel,
} from '../src/utils/recruitEntryPanel.js';
import { extractEntryLines } from '../src/utils/recruitmentStatus.js';
import { resolveAdhocExpireTargetMs, isFullAdhocCard, ADHOC_EXPIRE_AFTER_MS, reopenAdhocRecruitment } from '../src/handlers/jobs/maintenance.js';
import { handleModalSubmit } from '../src/handlers/modals.js';

test('末尾パネル・プリセット選択・細かく設定モーダルの構成確認', () => {
  const panel = buildRecruitEntryPanelPayload();
  assert.equal(panel.flags, 4096); // SUPPRESS_NOTIFICATIONS
  assert.equal(panel.embeds[0].title, '🎮 募集を立てる');
  assert.equal(panel.components.length, 2);
  assert.deepEqual(
    panel.components[0].components.map((c) => c.custom_id),
    ['recruit_preset:normal_now', 'recruit_preset:normal_gold', 'recruit_preset:custom', 'recruit_preset:aram']
  );
  assert.equal(panel.components[1].components[0].custom_id, 'recruit_preset:detail');

  const picker = buildRecruitPresetPickerPayload();
  assert.equal(picker.flags, 64);
  assert.equal(picker.components.length, 2);

  const modal = buildRecruitDetailModal();
  assert.equal(modal.custom_id, 'portal_recruit_modal');
  assert.equal(modal.components.length, 5);
  assert.equal(modal.components[3].components[0].custom_id, 'rank_condition');
  assert.equal(modal.components[3].components[0].placeholder, '不問／ゴールド以下歓迎／同帯のみ');
  assert.equal(modal.components[4].components[0].placeholder, '例）エンジョイ勢歓迎／初心者OK／VC聞き専OK／22時まで');

  // 18:00 JST (09:00 UTC): 21:00, 22:00, 23:00 すべて表示
  const picker18 = buildRecruitTimePickerPayload('normal_now', new Date('2026-12-16T09:00:00Z'));
  assert.equal(picker18.flags, 64);
  assert.deepEqual(
    picker18.components[0].components.map((c) => c.custom_id),
    [
      'recruit_time:normal_now:asap',
      'recruit_time:normal_now:2100',
      'recruit_time:normal_now:2200',
      'recruit_time:normal_now:2300',
      'recruit_time:normal_now:custom',
    ]
  );

  // 21:30 JST (12:30 UTC): 21:00 は過ぎているので非表示
  const picker2130 = buildRecruitTimePickerPayload('normal_gold', new Date('2026-12-16T12:30:00Z'));
  assert.deepEqual(
    picker2130.components[0].components.map((c) => c.custom_id),
    [
      'recruit_time:normal_gold:asap',
      'recruit_time:normal_gold:2200',
      'recruit_time:normal_gold:2300',
      'recruit_time:normal_gold:custom',
    ]
  );

  // プリセット引き継ぎモーダル
  const prefilled = buildRecruitDetailModal(RECRUIT_PRESETS.normal_gold);
  assert.equal(prefilled.components[0].components[0].value, 'ノーマル');
  assert.equal(prefilled.components[2].components[0].value, '5');
  assert.equal(prefilled.components[3].components[0].value, 'ゴールド以下歓迎');
});

test('都度募集カードの見た目・アバター・空き枠ハイライト・ランク条件・相対時刻・LoL ID・ボタン色', () => {
  const meta = {
    mode: 'ノーマル',
    time: '21:00',
    maxCount: 5,
    rankCondition: 'ゴールド以下歓迎',
    memo: 'エンジョイ勢歓迎',
    owner: '111',
    ownerAvatarUrl: 'https://cdn.discordapp.com/avatars/111/abc.png?size=128',
    createdAt: '2026-12-16T00:00:00.000Z',
    joined: ['111', '222', '333'],
    spectating: [],
    roles: { Top: '111', Jg: '222', Mid: '333', Adc: null, Sup: null },
    names: { '111': 'かずき', '222': 'Aさん', '333': 'Bさん' },
    igns: { '111': 'Kazuki#JP1' },
  };

  const content = createMessageContent(meta);
  assert.match(content, /⏰ \*\*開始予定\*\*: <t:\d+:t>（<t:\d+:R>）/);

  const freeTextMeta = { ...meta, time: '集まり次第' };
  assert.match(createMessageContent(freeTextMeta), /⏰ \*\*開始予定\*\*: 集まり次第/);

  const embed = createRecruitEmbed(meta);
  assert.equal(embed.author.icon_url, 'https://cdn.discordapp.com/avatars/111/abc.png?size=128');
  assert.equal(embed.footer, undefined);
  assert.match(embed.thumbnail.url, /1x1\.png\?metadata=/);
  assert.match(embed.description, /`\[■■■□□\] 3\/5人`/);
  assert.equal(embed.description.includes('来てほしい'), false);
  assert.match(embed.description, /🍀 ゴールド以下歓迎（参加制限なし）/);
  assert.match(embed.description, /🏹 \*\*Adc\*\*: 🟩 \*\*空き\*\*/);
  assert.match(embed.description, /<@111>（LoL: Kazuki#JP1）/);
  assert.match(embed.description, /<@222>\n/);
  assert.equal(embed.description.includes('FILL'), false);
  assert.equal(embed.description.includes('ロール未定・参加者'), false);

  // ロール未定参加者がいる場合は ROLES 内に FILL 行が表示され、別枠は出ない
  const fillEmbed = createRecruitEmbed({
    ...meta,
    joined: ['111', '444', '555'],
    roles: { Top: '111', Jg: null, Mid: null, Adc: null, Sup: null },
    igns: { '111': 'Kazuki#JP1', '444': 'sutaro#9944', '555': 'show#JP000' },
  });
  assert.match(fillEmbed.description, /🎲 \*\*FILL\*\*:\n　<@444>（LoL: sutaro#9944）\n　<@555>（LoL: show#JP000）/);
  assert.equal(fillEmbed.description.includes('ロール未定・参加者'), false);

  const customEmbed = createRecruitEmbed({
    ...meta,
    mode: 'カスタム',
    maxCount: 10,
    joined: ['111'],
    roles: { Top: null, Jg: null, Mid: null, Adc: null, Sup: null },
  });
  assert.match(customEmbed.description, /`\[■□□□□□□□□□\] 1\/10人`/);

  const buttons = createRecruitButtons(meta);
  const leaveBtn = buttons[0].components.find((c) => c.custom_id.startsWith('leave_recruit:'));
  assert.equal(leaveBtn.style, 4); // 赤のまま
  const manageSelect = buttons[2].components[0];
  assert.equal(manageSelect.placeholder, '⚙️ 募集主メニュー（募集主のみ：編集・終了・削除…）');
});

test('自動クローズ判定: 開始予定+3時間 / 投稿時刻+3時間 / 満員対象外', () => {
  const msg = {
    timestamp: '2026-12-16T10:00:00.000Z',
    embeds: [{ title: '🎮 【ノーマル募集】 [1/5人]' }],
  };
  // start_at がある場合は開始予定 + 3h
  assert.equal(
    resolveAdhocExpireTargetMs(msg, { start_at: '2026-12-16T12:00:00.000Z' }),
    Date.parse('2026-12-16T12:00:00.000Z') + ADHOC_EXPIRE_AFTER_MS
  );
  // start_at が無い（「今から」等）場合は投稿時刻 + 3h
  assert.equal(
    resolveAdhocExpireTargetMs(msg, null),
    Date.parse('2026-12-16T10:00:00.000Z') + ADHOC_EXPIRE_AFTER_MS
  );
  // 満員成立済みは対象外
  assert.equal(
    isFullAdhocCard(msg, { title: '🎉 【カスタム】メンバー確定！ [10/10人] 出発準備完了！' }),
    true
  );
  assert.equal(isFullAdhocCard(msg, { title: '🎮 【ノーマル募集】 [1/5人]' }), false);
});

test('edit_recruit_modal: 開始時刻編集時に recruitments.start_at が更新され、集まり次第で null に戻る', async () => {
  const patches = [];
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url, opts) => {
    const method = (opts?.method || 'GET').toUpperCase();
    if (String(url).includes('/rest/v1/recruitments') && method === 'PATCH') {
      patches.push(JSON.parse(opts.body));
      return new Response(JSON.stringify([{ id: 'rec-1' }]), { status: 200 });
    }
    return new Response('[]', { status: 200 });
  };

  try {
    const waitList = [];
    const ctx = { waitUntil: (p) => waitList.push(p) };
    const env = { SUPABASE_URL: 'https://example.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'key' };
    const makeInteraction = (timeVal) => ({
      member: { user: { id: 'owner-1' } },
      message: {
        id: 'msg-1',
        embeds: [{
          thumbnail: {
            url: 'https://example.com/1x1.png?metadata=' + encodeURIComponent(JSON.stringify({
              mode: 'ノーマル', time: '今から', maxCount: 5, memo: '', owner: 'owner-1',
              joined: ['owner-1'], spectating: [], roles: {}, names: { 'owner-1': 'sutaro' },
            })),
          },
        }],
      },
      data: {
        custom_id: 'edit_recruit_modal:owner-1',
        components: [
          { components: [{ custom_id: 'mode', value: 'ノーマル' }] },
          { components: [{ custom_id: 'time', value: timeVal }] },
          { components: [{ custom_id: 'max', value: '5' }] },
          { components: [{ custom_id: 'rank_condition', value: '' }] },
          { components: [{ custom_id: 'memo', value: '' }] },
        ],
      },
    });

    await handleModalSubmit(makeInteraction('21:00'), env, ctx);
    await Promise.all(waitList);
    assert.equal(patches.length, 1);
    assert.equal(typeof patches[0].start_at, 'string');

    await handleModalSubmit(makeInteraction('集まり次第'), env, ctx);
    await Promise.all(waitList);
    assert.equal(patches.length, 2);
    assert.equal(patches[1].start_at, null);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('reopenAdhocRecruitment: 閉じた未成立カードを復元し台帳をopenに戻す', async () => {
  const calls = [];
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url, opts) => {
    const method = (opts?.method || 'GET').toUpperCase();
    calls.push({ url: String(url), method, body: opts?.body ? JSON.parse(opts.body) : null });
    if (String(url).includes('/channels/') && method === 'GET') {
      return new Response(JSON.stringify([{
        id: 'msg-closed-1',
        author: { bot: true },
        embeds: [{
          title: '🔒 [受付終了] 🎮 【ノーマル募集】 [2/5人]',
          thumbnail: {
            url: 'https://example.com/1x1.png?metadata=' + encodeURIComponent(JSON.stringify({
              mode: 'ノーマル', time: '21:00', maxCount: 5, memo: '', owner: '111',
              joined: ['111', '222'], spectating: [], roles: { Top: '111', Jg: null, Mid: null, Adc: null, Sup: null },
              names: { '111': 'sutaro', '222': 'player2' },
            })),
          },
        }],
      }]), { status: 200 });
    }
    if (String(url).includes('/rest/v1/recruitments') && method === 'GET') {
      return new Response(JSON.stringify([]), { status: 200 });
    }
    if (String(url).includes('/messages/msg-closed-1') && method === 'PATCH') {
      return new Response(JSON.stringify({ id: 'msg-closed-1' }), { status: 200 });
    }
    if (String(url).includes('/rest/v1/recruitments') && method === 'PATCH') {
      return new Response(JSON.stringify([{ id: 'rec-1', status: 'open' }]), { status: 200 });
    }
    return new Response('[]', { status: 200 });
  };

  try {
    const env = { DISCORD_TOKEN: 'tok', SUPABASE_URL: 'https://example.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'key' };
    const res = await reopenAdhocRecruitment(env);
    assert.equal(res.ok, true);
    assert.equal(res.messageId, 'msg-closed-1');
    const discordPatch = calls.find((c) => c.method === 'PATCH' && c.url.includes('/messages/msg-closed-1'));
    assert.equal(discordPatch.body.embeds[0].title, '🎮 【ノーマル募集】 [2/5人]');
    assert.equal(discordPatch.body.components.length > 0, true);
    const dbPatch = calls.find((c) => c.method === 'PATCH' && c.url.includes('/rest/v1/recruitments'));
    assert.equal(dbPatch.body.status, 'open');
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('定期カードのLoL ID表示は当日20:00判定後の開催確定時のみ付与され、判定前・募集中は非表示・保存行に影響しない', () => {
  const playerMap = new Map([
    ['111', { discord_id: '111', ign: 'Kazuki#JP1', mmr: 1350 }],
    ['222', { discord_id: '222', ign: '', mmr: 1600 }],
  ]);
  const baseLines = [
    '- <@111> 🟢フル 🔰 【ゴールド】 【TOP】',
    '- <@222> 🟢フル 【プラチナ】 【JG】',
  ];

  // 土曜 19:59 JST（20:00判定前）と 土曜 20:00 JST（20:00判定後）
  // 2026-12-19 は土曜日。19:59 JST = 10:59 UTC、20:00 JST = 11:00 UTC
  const beforeDecision = new Date('2026-12-19T10:59:00.000Z');
  const afterDecision = new Date('2026-12-19T11:00:00.000Z');

  // 1. 募集中（2名・未確定）のときは 20:00前後を問わず LoL ID を表示しない
  const recruitingEmbed = buildDayRecruitEmbed({ dayKey: 'sat', label: '12/19(土)' }, baseLines, {
    playerMap,
    now: afterDecision,
  });
  assert.match(recruitingEmbed.fields[0].value, /<@222>/);
  assert.equal(recruitingEmbed.fields[0].value.includes('（LoL:'), false);
  assert.match(recruitingEmbed.fields[1].value, /<@111>/);
  assert.equal(recruitingEmbed.fields[1].value.includes('（LoL:'), false);

  // 2. 10名到達（開催確定）でも 20:00判定前（19:59 JST）は LoL ID を表示しない
  const readyLines = [
    ...baseLines,
    ...Array.from({ length: 8 }, (_, i) => `- <@30${i}> 🟢フル 【ゴールド】 【MID】`),
  ];
  const readyBeforeDecisionEmbed = buildDayRecruitEmbed({ dayKey: 'sat', label: '12/19(土)' }, readyLines, {
    playerMap,
    now: beforeDecision,
  });
  assert.match(readyBeforeDecisionEmbed.fields[1].value, /<@111>/);
  assert.equal(readyBeforeDecisionEmbed.fields[1].value.includes('（LoL:'), false);

  // 3. 当日20:00判定後（20:00 JST）かつ開催確定時はまとめて LoL ID を表示する
  const readyEmbed = buildDayRecruitEmbed({ dayKey: 'sat', label: '12/19(土)' }, readyLines, {
    playerMap,
    now: afterDecision,
  });
  assert.match(readyEmbed.fields[1].value, /<@111>（LoL: Kazuki#JP1）/);

  // 保存行(baseLines)自体は汚れていない
  assert.equal(baseLines[0].includes('LoL:'), false);

  // もしカードテキストから読み戻しても extractEntryLines がIDを正しく認識する
  const extracted = extractEntryLines(readyEmbed.fields[1].value);
  assert.equal(extracted.length, 9);
  assert.match(extracted[0], /<@111>/);
});

test('refreshRecruitEntryPanel: 旧パネルを削除して末尾へ再投稿し、ktm_settingsへ保存する', async () => {
  const calls = [];
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url, opts) => {
    const method = (opts?.method || 'GET').toUpperCase();
    calls.push({ url: String(url), method, body: opts?.body ? JSON.parse(opts.body) : null });
    if (String(url).includes('/rest/v1/ktm_settings') && method === 'GET') {
      return new Response(JSON.stringify([{ value: { channel_id: 'ch-1', message_id: 'old-msg-1' } }]), { status: 200 });
    }
    if (String(url).includes('/messages/old-msg-1') && method === 'DELETE') {
      return new Response(null, { status: 204 });
    }
    if (String(url).includes('/channels/ch-1/messages') && method === 'POST') {
      return new Response(JSON.stringify({ id: 'new-msg-2' }), { status: 200 });
    }
    if (String(url).includes('/rest/v1/ktm_settings') && method === 'POST') {
      return new Response(JSON.stringify([{ key: 'recruit_entry_panel' }]), { status: 200 });
    }
    return new Response('{}', { status: 200 });
  };

  try {
    const env = { DISCORD_TOKEN: 'bot-tok', SUPABASE_URL: 'https://example.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'key' };
    const res = await refreshRecruitEntryPanel(env, 'ch-1');
    assert.equal(res.ok, true);
    assert.equal(res.deletedOldMessageId, 'old-msg-1');
    assert.equal(res.messageId, 'new-msg-2');
    assert.equal(calls.some((c) => c.method === 'DELETE' && c.url.includes('old-msg-1')), true);
    assert.equal(calls.some((c) => c.method === 'POST' && c.url.includes('ktm_settings') && c.body.value.message_id === 'new-msg-2'), true);
  } finally {
    globalThis.fetch = origFetch;
  }
});
