import { CONFIG, getPortalUrl } from '../config.js';
import { sendDiscordMessage } from './api.js';
import { fetchSupabase } from './supabase.js';
import { parseStartTime, normalizeRecruitMode, normalizeRecruitTimeInput, defaultMaxForMode } from './helpers.js';
import { createRecruitment } from './recruitPermission.js';
import { getPlayerActiveMark } from './ktmRank.js';
import { createMessageContent, createRecruitButtons, createRecruitEmbed } from '../ui/embeds.js';
import { recordParticipant, fetchPlayerRow, getRecruitmentByMessageId } from './recruitmentLedger.js';
import { fetchGuildEmojiMap } from './guildEmojis.js';

export const RECRUIT_ENTRY_PANEL_KEY = 'recruit_entry_panel';

export const RECRUIT_PRESETS = {
  normal_now: {
    key: 'normal_now',
    label: '🎮 ノーマル',
    style: 1,
    mode: 'ノーマル',
    maxCount: 5,
    time: '集まり次第',
    rankCondition: '',
    memo: '',
  },
  normal_gold: {
    key: 'normal_gold',
    label: '🍀 ゴールド以下',
    style: 3,
    mode: 'ノーマル',
    maxCount: 5,
    time: '集まり次第',
    rankCondition: 'ゴールド以下歓迎',
    memo: '',
  },
  custom: {
    key: 'custom',
    label: '👥 カスタム10人',
    style: 1,
    mode: 'カスタム',
    maxCount: 10,
    time: '集まり次第',
    rankCondition: '',
    memo: '',
  },
  flex: {
    key: 'flex',
    label: '🏆 フレックス',
    style: 1,
    mode: 'フレックス',
    maxCount: 5,
    time: '集まり次第',
    rankCondition: '',
    memo: '',
  },
  five_vs_five: {
    key: 'five_vs_five',
    label: '⚔️ 5vs5',
    style: 1,
    mode: '5vs5',
    maxCount: 10,
    time: '集まり次第',
    rankCondition: '',
    memo: '',
  },
  aram: {
    key: 'aram',
    label: '❄️ ARAM',
    style: 2,
    mode: 'ARAM',
    maxCount: 5,
    time: '集まり次第',
    rankCondition: '',
    memo: '',
  },
  detail: {
    key: 'detail',
    label: '⚙️ 細かく設定',
    style: 2,
  },
};

export function getDiscordAvatarUrl(memberOrUser) {
  const user = memberOrUser?.user || memberOrUser;
  const userId = user?.id;
  const avatar = user?.avatar;
  if (!userId || !avatar) return null;
  return `https://cdn.discordapp.com/avatars/${userId}/${avatar}.png?size=128`;
}

/**
 * セレクト方式の募集作成パネル（2026-12-27 本人承認のイメージ図）。
 * 入口パネルは公開メッセージで利用者ごとの選択状態を持てないため、
 * 「📣 メンバー募集を作成」ボタン押下で本人だけに見えるこのパネルを開き、
 * 選択状態は各コンポーネントの custom_id に埋め込んで保持する。
 * ゴールド以下はモードではなく条件のため、ランク条件セレクトで扱う。
 */
export const RECRUIT_SELECT_MODES = [
  { key: 'normal_now', label: 'ノーマル', emoji: '🎮', description: '5人' },
  { key: 'flex', label: 'フレックス', emoji: '🏆', description: '5人・フレックスランク' },
  { key: 'aram', label: 'ARAM', emoji: '❄️', description: '5人' },
  { key: 'custom', label: 'カスタム', emoji: '👥', description: '10人' },
  { key: 'five_vs_five', label: '5vs5', emoji: '⚔️', description: '10人' },
];

export const RECRUIT_SELECT_RANKS = [
  { code: 'none', label: 'ランク条件なし（不問）', emoji: '🍀', rankCondition: '' },
  { code: 'gold', label: 'ゴールド以下歓迎', emoji: '🌱', rankCondition: 'ゴールド以下歓迎' },
];

/** ランク条件コードを表示・保存用の条件文字列へ解決する */
export function resolveRecruitRankCode(rankCode) {
  return RECRUIT_SELECT_RANKS.find((r) => r.code === rankCode)?.rankCondition || '';
}

/** 開始時刻の選択肢（過ぎた定刻は除外。相対時刻は作成押下時点で解決する） */
export function buildRecruitTimeOptions(now = new Date()) {
  const jstNow = new Date(now.getTime() + 9 * 3600 * 1000);
  const currentMinutes = jstNow.getUTCHours() * 60 + jstNow.getUTCMinutes();
  const fixed = [
    { label: '20:00', emoji: '🕗', code: '2000', minutes: 20 * 60 },
    { label: '21:00', emoji: '🕘', code: '2100', minutes: 21 * 60 },
    { label: '21:30', emoji: '🕤', code: '2130', minutes: 21 * 60 + 30 },
    { label: '22:00', emoji: '🕙', code: '2200', minutes: 22 * 60 },
    { label: '23:00', emoji: '🕚', code: '2300', minutes: 23 * 60 },
  ].filter((t) => t.minutes > currentMinutes);
  return [
    { label: '集まり次第', emoji: '🚀', code: 'asap' },
    { label: '30分後', emoji: '⏱️', code: 'plus30' },
    { label: '1時間後', emoji: '⏰', code: 'plus60' },
    ...fixed.map(({ label, emoji, code }) => ({ label, emoji, code })),
  ];
}

export function buildRecruitSelectPanelPayload(state = {}, now = new Date()) {
  const modeKey = RECRUIT_SELECT_MODES.some((m) => m.key === state.modeKey) ? state.modeKey : 'normal_now';
  const rankCode = RECRUIT_SELECT_RANKS.some((r) => r.code === state.rankCode) ? state.rankCode : 'none';
  const timeOptions = buildRecruitTimeOptions(now);
  const timeCode = timeOptions.some((t) => t.code === state.timeCode) ? state.timeCode : 'asap';

  const modeLabel = RECRUIT_SELECT_MODES.find((m) => m.key === modeKey).label;
  const timeLabel = timeOptions.find((t) => t.code === timeCode).label;
  const rankLabel = rankCode === 'gold' ? 'ゴールド以下歓迎' : 'ランク不問';

  return {
    embeds: [
      {
        title: '📣 メンバー募集を作成',
        description: 'モードと開始時刻を選んでください。詳細はあとから編集できます。',
        color: 0x3498db,
        footer: { text: `選択中: ${modeLabel}・${timeLabel}・${rankLabel}` },
      },
    ],
    components: [
      {
        type: 1,
        components: [
          {
            type: 3,
            custom_id: `recruit_sel_mode:${timeCode}:${rankCode}`,
            placeholder: 'モードを選択',
            min_values: 1,
            max_values: 1,
            options: RECRUIT_SELECT_MODES.map((m) => ({
              label: m.label,
              value: m.key,
              description: m.description,
              emoji: { name: m.emoji },
              default: m.key === modeKey,
            })),
          },
        ],
      },
      {
        type: 1,
        components: [
          {
            type: 3,
            custom_id: `recruit_sel_time:${modeKey}:${rankCode}`,
            placeholder: '開始時刻を選択',
            min_values: 1,
            max_values: 1,
            options: timeOptions.map((t) => ({
              label: t.label,
              value: t.code,
              emoji: { name: t.emoji },
              default: t.code === timeCode,
            })),
          },
        ],
      },
      {
        type: 1,
        components: [
          {
            type: 3,
            custom_id: `recruit_sel_rank:${modeKey}:${timeCode}`,
            placeholder: 'ランク条件を選択（任意）',
            min_values: 1,
            max_values: 1,
            options: RECRUIT_SELECT_RANKS.map((r) => ({
              label: r.label,
              value: r.code,
              emoji: { name: r.emoji },
              default: r.code === rankCode,
            })),
          },
        ],
      },
      {
        type: 1,
        components: [
          { type: 2, label: '募集を作成', style: 3, custom_id: `recruit_sel_create:${modeKey}:${timeCode}:${rankCode}` },
          { type: 2, label: '⚙️ 細かく設定', style: 2, custom_id: `recruit_sel_detail:${modeKey}:${timeCode}:${rankCode}` },
        ],
      },
    ],
    flags: 64,
  };
}

/**
 * 入口パネル埋め込み用「いま募集中」リスト（2026-12-27 本人指示、BOT_DESIGN 決定17）。
 * 取得元・期限切れ基準はポータルトップ一覧（04_PORTAL activeRecruitments.ts）と同一:
 * recruitments 台帳 status='open'・定期カスタム以外、開始予定（なければ投稿）から
 * 3時間経過は除外。参加操作は募集カード側のみで、ここは表示とリンクだけ。
 */
export const PANEL_RECRUITMENT_STALE_MS = 3 * 60 * 60 * 1000;
export const PANEL_RECRUITMENT_LIST_MAX = 10;

/** 開始予定（なければ投稿）から3時間過ぎたら期限切れ（自動消灯と同じ基準） */
export function isStalePanelRecruitment(row, now = new Date()) {
  const base = row?.start_at ? Date.parse(row.start_at) : Date.parse(row?.created_at || '');
  if (!Number.isFinite(base)) return true;
  return now.getTime() - base > PANEL_RECRUITMENT_STALE_MS;
}

/** 開始予定の JST 表示。未定・不正は「集まり次第」 */
export function formatPanelStartLabel(startAt, now = new Date()) {
  const t = startAt ? Date.parse(startAt) : NaN;
  if (!Number.isFinite(t)) return '集まり次第';
  const jst = new Date(t + 9 * 3600 * 1000);
  const nowJst = new Date(now.getTime() + 9 * 3600 * 1000);
  const hhmm = `${String(jst.getUTCHours()).padStart(2, '0')}:${String(jst.getUTCMinutes()).padStart(2, '0')}`;
  const sameDay =
    jst.getUTCFullYear() === nowJst.getUTCFullYear() &&
    jst.getUTCMonth() === nowJst.getUTCMonth() &&
    jst.getUTCDate() === nowJst.getUTCDate();
  return sameDay ? `今日 ${hhmm}〜` : `${jst.getUTCMonth() + 1}/${jst.getUTCDate()} ${hhmm}〜`;
}

/** 台帳行＋参加者行から表示用リストへ（純関数・テスト対象） */
export function buildPanelRecruitmentList(rows, participants, now = new Date()) {
  const byRecruitment = new Map();
  for (const p of participants || []) {
    if (p.is_cancelled) continue;
    const list = byRecruitment.get(p.recruitment_id) || [];
    list.push(p);
    byRecruitment.set(p.recruitment_id, list);
  }
  return (rows || [])
    .filter((r) => r.mode !== '定期カスタム' && !isStalePanelRecruitment(r, now))
    .map((r) => {
      const parts = byRecruitment.get(r.id) || [];
      return {
        id: r.id,
        mode: r.mode || 'ノーマル',
        maxCount: r.max_count || 5,
        joinedCount: parts.filter((p) => p.style !== 'spectator').length,
        spectatorCount: parts.filter((p) => p.style === 'spectator').length,
        ownerDiscordId: r.owner_discord_id || null,
        startLabel: formatPanelStartLabel(r.start_at, now),
        messageUrl:
          r.discord_channel_id && r.discord_message_id
            ? `https://discord.com/channels/${CONFIG.GUILD_ID}/${r.discord_channel_id}/${r.discord_message_id}`
            : null,
      };
    });
}

/** リスト欄の本文（見出し込み）。list が null（取得失敗）の場合は null を返し欄自体を出さない */
export function formatPanelRecruitmentListSection(list) {
  if (!Array.isArray(list)) return null;
  if (list.length === 0) {
    return '**📋 いま募集中**\nいま募集中の募集はありません。下のボタンから立てられます！';
  }
  const lines = list.slice(0, PANEL_RECRUITMENT_LIST_MAX).map((r) => {
    const mode = r.messageUrl ? `[${r.mode}](${r.messageUrl})` : r.mode;
    const spectator = r.spectatorCount > 0 ? `（見学${r.spectatorCount}）` : '';
    const owner = r.ownerDiscordId ? ` 募集主 <@${r.ownerDiscordId}>` : '';
    return `・${mode} ${r.startLabel} ${r.joinedCount}/${r.maxCount}人${spectator}${owner}`;
  });
  if (list.length > PANEL_RECRUITMENT_LIST_MAX) {
    lines.push(`・ほか${list.length - PANEL_RECRUITMENT_LIST_MAX}件`);
  }
  return `**📋 いま募集中**\n${lines.join('\n')}`;
}

/**
 * 募集中リストを台帳から取得する。取得失敗時は null（パネル投稿は止めず、欄を出さない）。
 * 0件は空配列。
 */
export async function fetchPanelRecruitmentList(env, now = new Date()) {
  try {
    const rows = await fetchSupabase(
      env,
      'recruitments',
      `status=eq.open&mode=neq.${encodeURIComponent('定期カスタム')}` +
        '&select=id,discord_message_id,discord_channel_id,owner_discord_id,mode,max_count,start_at,created_at' +
        '&order=created_at.desc&limit=20'
    );
    const fresh = (rows || []).filter((r) => !isStalePanelRecruitment(r, now));
    if (fresh.length === 0) return [];
    const ids = fresh.map((r) => `"${r.id}"`).join(',');
    const parts = await fetchSupabase(
      env,
      'recruitment_participants',
      `recruitment_id=in.(${ids})&is_cancelled=eq.false&select=recruitment_id,discord_id,style,is_cancelled`
    );
    return buildPanelRecruitmentList(fresh, parts || [], now);
  } catch (e) {
    console.warn('[RecruitEntryPanel] 募集中リスト取得失敗（欄なしで投稿）:', e?.message || e);
    return null;
  }
}

export function buildRecruitEntryPanelPayload(list = null) {
  const listSection = formatPanelRecruitmentListSection(list);
  return {
    flags: 4096, // SUPPRESS_NOTIFICATIONS: パネル再投稿時の通知音を鳴らさない
    embeds: [
      {
        title: '📣 メンバー募集を作成',
        description:
          '下のボタンから **モードと開始時刻を選ぶだけ** で募集を立てられます！\n' +
          '細かく設定したい場合は **「⚙️ 細かく設定」** を押してください。' +
          (listSection ? `\n\n${listSection}` : ''),
        color: 0x3498db,
        footer: { text: '投稿後もカード下の「募集主メニュー」から時刻やメモを変更できます' },
      },
    ],
    components: [
      {
        type: 1,
        components: [
          { type: 2, label: '📣 メンバー募集を作成', style: 3, custom_id: 'portal_recruit' },
          { type: 2, label: RECRUIT_PRESETS.detail.label, style: RECRUIT_PRESETS.detail.style, custom_id: 'recruit_preset:detail' },
        ],
      },
    ],
  };
}

/**
 * プリセット押下時に本人のみへ表示する開始時刻選択パネル（既に過ぎた時刻は除外）
 */
export function buildRecruitTimePickerPayload(presetKey, now = new Date()) {
  const preset = RECRUIT_PRESETS[presetKey];
  const jstNow = new Date(now.getTime() + 9 * 3600 * 1000);
  const currentMinutes = jstNow.getUTCHours() * 60 + jstNow.getUTCMinutes();

  const timeCandidates = [
    { label: '🕗 20:00', code: '2000', minutes: 20 * 60 },
    { label: '🕘 21:00', code: '2100', minutes: 21 * 60 },
    { label: '🕤 21:30', code: '2130', minutes: 21 * 60 + 30 },
    { label: '🕙 22:00', code: '2200', minutes: 22 * 60 },
    { label: '🕚 23:00', code: '2300', minutes: 23 * 60 },
  ].filter((t) => t.minutes > currentMinutes);

  const rows = [
    {
      type: 1,
      components: [
        { type: 2, label: '🚀 集まり次第', style: 3, custom_id: `recruit_time:${presetKey}:asap` },
        { type: 2, label: '⏱️ 30分後', style: 1, custom_id: `recruit_time:${presetKey}:plus30` },
        { type: 2, label: '⏰ 1時間後', style: 1, custom_id: `recruit_time:${presetKey}:plus60` },
        { type: 2, label: '✏️ 細かく設定', style: 2, custom_id: `recruit_time:${presetKey}:custom` },
      ],
    },
  ];
  if (timeCandidates.length > 0) {
    rows.push({
      type: 1,
      components: timeCandidates.map((t) => ({
        type: 2,
        label: t.label,
        style: 1,
        custom_id: `recruit_time:${presetKey}:${t.code}`,
      })),
    });
  }

  return {
    content: `⏰ **【${preset?.label || '募集'}】開始時刻を選んでください**\n選択した時点で <#${CONFIG.RECRUIT_CHANNEL_ID}> に募集が投稿されます。`,
    components: rows,
    flags: 64,
  };
}

/** 時刻ボタン code を表示用時刻文字列へ解決する（plus30/plus60 は押下時点のJSTで計算） */
export function resolveRecruitTimeCode(timeCode, now = new Date()) {
  if (timeCode === 'plus30' || timeCode === 'plus60') {
    const jst = new Date(now.getTime() + (timeCode === 'plus30' ? 30 : 60) * 60 * 1000 + 9 * 3600 * 1000);
    return `${String(jst.getUTCHours()).padStart(2, '0')}:${String(jst.getUTCMinutes()).padStart(2, '0')}`;
  }
  if (/^\d{4}$/.test(timeCode || '')) return `${timeCode.slice(0, 2)}:${timeCode.slice(2)}`;
  return '集まり次第';
}

export function buildRecruitDetailModal(preset = null) {
  return {
    title: '⚔️ メンバー募集の作成',
    custom_id: 'portal_recruit_modal',
    components: [
      {
        type: 1,
        components: [
          {
            type: 4,
            custom_id: 'mode',
            label: 'ゲームモード',
            style: 1,
            placeholder: 'ノーマル / フレックス / ARAM / カスタム / 5vs5',
            value: preset?.mode || 'ノーマル',
            required: true,
          },
        ],
      },
      {
        type: 1,
        components: [
          {
            type: 4,
            custom_id: 'time',
            label: '開始予定時刻',
            style: 1,
            placeholder: '21:00 / 2130 / 21時半 / 集まり次第',
            value: preset?.time || '集まり次第',
            required: false,
          },
        ],
      },
      {
        type: 1,
        components: [
          {
            type: 4,
            custom_id: 'max',
            label: '募集人数 (通常は 5 または 10)',
            style: 1,
            placeholder: '5 or 10（空欄ならモード既定）',
            ...(preset?.maxCount ? { value: String(preset.maxCount) } : {}),
            required: false,
          },
        ],
      },
      {
        type: 1,
        components: [
          {
            type: 4,
            custom_id: 'rank_condition',
            label: 'ランク条件（任意）',
            style: 1,
            placeholder: '不問／ゴールド以下歓迎／同帯のみ',
            ...(preset?.rankCondition ? { value: preset.rankCondition } : {}),
            required: false,
          },
        ],
      },
      {
        type: 1,
        components: [
          {
            type: 4,
            custom_id: 'memo',
            label: '一言メモ',
            style: 1,
            placeholder: '例）エンジョイ勢歓迎／初心者OK／VC聞き専OK／22時まで',
            required: false,
          },
        ],
      },
    ],
  };
}

/**
 * #募集 チャンネルの入口パネルを更新する。
 * 旧パネルが既に対象チャンネルの末尾にある場合は削除・再投稿せずその場編集（PATCH）し、
 * 末尾にない場合・別チャンネルの場合・確認または編集に失敗した場合は旧削除→末尾へサイレント再投稿する。
 */
export async function refreshRecruitEntryPanel(env, channelId = CONFIG.RECRUIT_CHANNEL_ID) {
  const botToken = env?.DISCORD_TOKEN || env?.DISCORD_BOT_TOKEN;
  if (!botToken || !channelId) {
    return { ok: false, error: 'DISCORD_TOKEN or channelId missing' };
  }

  let oldMsgId = null;
  let oldChannelId = channelId;
  try {
    const rows = await fetchSupabase(env, 'ktm_settings', `key=eq.${RECRUIT_ENTRY_PANEL_KEY}&select=value`);
    oldMsgId = rows?.[0]?.value?.message_id || null;
    oldChannelId = rows?.[0]?.value?.channel_id || channelId;
  } catch (e) {
    console.warn('[RecruitEntryPanel] 旧パネル取得スキップ:', e?.message || e);
  }

  let isAlreadyAtBottom = false;
  if (oldMsgId && oldChannelId === channelId) {
    try {
      const latestRes = await sendDiscordMessage(`channels/${channelId}/messages?limit=1`, botToken, 'GET');
      if (latestRes?.ok) {
        const latestMessages = await latestRes.json();
        if (Array.isArray(latestMessages) && latestMessages[0]?.id === oldMsgId) {
          isAlreadyAtBottom = true;
        }
      }
    } catch (e) {
      console.warn('[RecruitEntryPanel] 最新メッセージ確認失敗（再投稿へフォールバック）:', e?.message || e);
    }
  }

  const list = await fetchPanelRecruitmentList(env).catch(() => null);
  const payload = buildRecruitEntryPanelPayload(list);

  if (isAlreadyAtBottom) {
    try {
      const { flags: _flags, ...editPayload } = payload;
      const patchRes = await sendDiscordMessage(
        `channels/${channelId}/messages/${oldMsgId}`,
        botToken,
        'PATCH',
        editPayload
      );
      if (patchRes?.ok) {
        return {
          ok: true,
          messageId: oldMsgId,
          channelId,
          deletedOldMessageId: null,
          editedInPlace: true,
        };
      }
      console.warn(`[RecruitEntryPanel] パネルその場編集失敗（HTTP ${patchRes?.status}、再投稿へフォールバック）`);
    } catch (e) {
      console.warn('[RecruitEntryPanel] パネルその場編集例外（再投稿へフォールバック）:', e?.message || e);
    }
  }

  let deletedOldMessageId = null;
  if (oldMsgId) {
    try {
      await sendDiscordMessage(`channels/${oldChannelId}/messages/${oldMsgId}`, botToken, 'DELETE').catch(() => {});
      deletedOldMessageId = oldMsgId;
    } catch (e) {
      console.warn('[RecruitEntryPanel] 旧パネル削除スキップ:', e?.message || e);
    }
  }

  const res = await sendDiscordMessage(`channels/${channelId}/messages`, botToken, 'POST', payload);
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    return { ok: false, error: `HTTP ${res.status}: ${detail.slice(0, 200)}`, deletedOldMessageId };
  }
  const sent = await res.json();

  await fetchSupabase(
    env,
    'ktm_settings',
    'on_conflict=key',
    'POST',
    {
      key: RECRUIT_ENTRY_PANEL_KEY,
      value: {
        channel_id: channelId,
        message_id: sent.id,
        updated_at: new Date().toISOString(),
      },
      updated_at: new Date().toISOString(),
    },
    { Prefer: 'resolution=merge-duplicates,return=representation' }
  ).catch((e) => {
    console.warn('[RecruitEntryPanel] ktm_settings 保存失敗:', e?.message || e);
  });

  return { ok: true, messageId: sent.id, channelId, deletedOldMessageId };
}

/**
 * 都度募集カード（プリセット／モーダル共通）を #募集 へ投稿し、DB台帳記録と末尾パネル更新を行う
 */
export async function postAdhocRecruitmentCard(env, {
  userId,
  ownerName,
  ownerAvatarUrl = null,
  mode,
  time = '',
  maxCount,
  rankCondition = '',
  memo = '',
}) {
  const botToken = env?.DISCORD_TOKEN || env?.DISCORD_BOT_TOKEN;
  const normalizedMode = normalizeRecruitMode(mode);
  const resolvedMax = parseInt(maxCount, 10) || defaultMaxForMode(normalizedMode);
  const cleanRankCondition = String(rankCondition || '').trim();
  const normalizedRankCondition = cleanRankCondition === '不問' ? '' : cleanRankCondition;

  const playerRow = await fetchPlayerRow(env, userId).catch(() => null);
  const badges = {};
  const igns = {};
  const lanes = {};
  if (playerRow) {
    badges[userId] = getPlayerActiveMark(playerRow);
    if (playerRow.ign) igns[userId] = String(playerRow.ign).trim();
    let pref = playerRow.role_preferences;
    if (typeof pref === 'string') {
      try { pref = JSON.parse(pref); } catch {}
    }
    if (pref?.primary && pref.primary !== '指定なし' && pref.primary !== 'なし') {
      lanes[userId] = String(pref.primary).toUpperCase();
    }
  }

  const metadata = {
    mode: normalizedMode,
    time: normalizeRecruitTimeInput(time),
    maxCount: resolvedMax,
    rankCondition: normalizedRankCondition,
    memo: String(memo || '').trim(),
    owner: userId,
    ownerAvatarUrl: ownerAvatarUrl || undefined,
    createdAt: new Date().toISOString(),
    joined: [userId],
    spectating: [],
    roles: { Top: null, Jg: null, Mid: null, Adc: null, Sup: null },
    names: { [userId]: ownerName || '不明' },
    badges,
    igns,
    lanes,
  };

  const emojiMap = await fetchGuildEmojiMap(env);
  const res = await sendDiscordMessage(`channels/${CONFIG.RECRUIT_CHANNEL_ID}/messages`, botToken, 'POST', {
    content: createMessageContent(metadata),
    embeds: [createRecruitEmbed(metadata, undefined, emojiMap)],
    components: createRecruitButtons(metadata, getPortalUrl(env)),
    // 通知ロールだけ鳴らす（メモ欄の@everyone誤爆封じ。2026-12-24）
    allowed_mentions: { roles: [CONFIG.NOTIFICATION_ROLE_ID] },
  });

  if (!res.ok) {
    let detail = `HTTP ${res.status}`;
    try { detail += `: ${(await res.clone().text()).slice(0, 200)}`; } catch {}
    return { ok: false, detail, metadata };
  }

  let sentMessage = null;
  try {
    sentMessage = await res.clone().json();
    const created = await createRecruitment(env, {
      messageId: sentMessage.id,
      channelId: CONFIG.RECRUIT_CHANNEL_ID,
      ownerDiscordId: userId,
      mode: normalizedMode,
      maxCount: resolvedMax,
      startAt: parseStartTime(metadata.time),
    });
    const recruitmentId = (Array.isArray(created) ? created[0]?.id : created?.id)
      || (await getRecruitmentByMessageId(env, sentMessage.id).catch(() => null))?.id;
    if (recruitmentId) {
      await recordParticipant(env, {
        recruitmentId,
        discordId: userId,
        userName: ownerName,
        playerRow,
        style: 'full',
        dayKey: 'all',
        lobby: 'all',
        primaryLane: null,
      });
    }
  } catch (e) {
    console.error('recruitments テーブルへの記録に失敗しました（埋め込みメタデータ側は投稿済み）:', e);
  }

  // 入口パネルを末尾へ再投稿し、埋め込みの募集中リストへ今回分を反映する（決定17）
  await refreshRecruitEntryPanel(env).catch(() => {});

  return { ok: true, messageId: sentMessage?.id || null, metadata };
}
