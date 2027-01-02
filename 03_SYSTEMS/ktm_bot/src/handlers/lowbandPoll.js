import { CONFIG, getPortalUrl } from '../config.js';
import { sendDiscordMessage, sendInteractionFollowup } from '../utils/api.js';
import { fetchSupabase } from '../utils/supabase.js';
import { getAdminDiscordIds } from '../utils/recruitPermission.js';
import { isLowBandPlayer } from './buttons/periodicRecruit.js';
import {
  fetchPlayerRow,
  getRecruitmentByMessageId,
  recordParticipant,
  fetchActiveParticipants,
  fetchPlayerRowsMap,
  buildDisplayLinesFromDb,
  fetchInterestedUsers,
} from '../utils/recruitmentLedger.js';
import { fetchRecentBotMessages, findDayCard } from './jobs/periodicCards.js';
import { getDayDef, resolveWeekendTargets } from '../utils/recruitmentStatus.js';
import { fetchGuildEmojiMap } from '../utils/guildEmojis.js';
import { applyDayCardState, buildDayRecruitComponents } from '../ui/embeds.js';
import { recordRecruitmentActivity } from '../utils/recruitmentAudit.js';

export const LOWBAND_POLL_SETTINGS_KEY = 'lowband_poll_current';
export const LOWBAND_POLL_DEFAULT_TARGET = 8;

const WEEKDAY_JA = ['日', '月', '火', '水', '木', '金', '土'];

/**
 * JST基準で直近の土曜日から count 週分の候補日配列を生成する。
 */
export function buildUpcomingSaturdayCandidates(nowMs = Date.now(), count = 3) {
  const jst = new Date(nowMs + 9 * 60 * 60 * 1000);
  const dow = jst.getUTCDay(); // 0=日 .. 6=土
  const daysUntilSat = (6 - dow + 7) % 7;
  const candidates = [];
  for (let i = 0; i < count; i++) {
    const targetMs = Date.UTC(
      jst.getUTCFullYear(),
      jst.getUTCMonth(),
      jst.getUTCDate() + daysUntilSat + i * 7,
    );
    const d = new Date(targetMs);
    const yyyy = d.getUTCFullYear();
    const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
    const dd = String(d.getUTCDate()).padStart(2, '0');
    const key = `${yyyy}-${mm}-${dd}`;
    const label = `${d.getUTCMonth() + 1}/${d.getUTCDate()}(${WEEKDAY_JA[d.getUTCDay()]}) 21:00`;
    candidates.push({ key, label, userIds: [] });
  }
  return candidates;
}

/**
 * カンマ区切りの日付文字列（例: "12/28,1/4,1/11"）を候補日配列へ変換する。
 * 無効または空の場合は自動候補へフォールバックする。
 */
export function parseDateCandidates(rawDates, nowMs = Date.now()) {
  if (!rawDates || typeof rawDates !== 'string') {
    return buildUpcomingSaturdayCandidates(nowMs, 3);
  }
  const jst = new Date(nowMs + 9 * 60 * 60 * 1000);
  const curYear = jst.getUTCFullYear();
  const curMonth = jst.getUTCMonth() + 1;
  const parsed = [];
  const seen = new Set();

  for (const token of rawDates.split(/[,、\s]+/).map((s) => s.trim()).filter(Boolean)) {
    const m = token.match(/^(?:(\d{4})[/-])?(\d{1,2})[/-](\d{1,2})$/);
    if (!m) continue;
    const month = Number(m[2]);
    const day = Number(m[3]);
    if (month < 1 || month > 12 || day < 1 || day > 31) continue;
    let year = m[1] ? Number(m[1]) : curYear;
    // 年末に1月の日付を指定された場合は翌年扱い
    if (!m[1] && curMonth >= 11 && month <= 2) {
      year += 1;
    }
    const dt = new Date(Date.UTC(year, month - 1, day));
    if (dt.getUTCMonth() + 1 !== month || dt.getUTCDate() !== day) continue;
    const key = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const label = `${month}/${day}(${WEEKDAY_JA[dt.getUTCDay()]}) 21:00`;
    parsed.push({ key, label, userIds: [] });
    if (parsed.length >= 4) break;
  }

  return parsed.length > 0 ? parsed : buildUpcomingSaturdayCandidates(nowMs, 3);
}

/**
 * 仮押さえのトグル操作（純粋関数）。
 */
export function togglePollVote(poll, dateKey, userId) {
  const uid = String(userId);
  let toggledOn = false;
  let found = false;
  const nextCandidates = (poll.candidates || []).map((c) => {
    if (c.key !== dateKey) return c;
    found = true;
    const exists = (c.userIds || []).includes(uid);
    toggledOn = !exists;
    const nextIds = exists
      ? c.userIds.filter((id) => id !== uid)
      : [...(c.userIds || []), uid];
    return { ...c, userIds: nextIds };
  });
  return {
    found,
    toggledOn,
    poll: { ...poll, candidates: nextCandidates },
  };
}

/**
 * 仮押さえアンケートカードの Discord メッセージ（Embed + Components）を組み立てる。
 */
export function buildLowbandPollMessage(poll) {
  const targetCount = Number(poll?.targetCount) || LOWBAND_POLL_DEFAULT_TARGET;
  const decidedCandidate = poll?.decidedKey
    ? (poll.candidates || []).find((c) => c.key === poll.decidedKey)
    : null;

  const fields = (poll?.candidates || []).map((c) => {
    const ids = c.userIds || [];
    const reached = ids.length >= targetCount;
    const isDecided = poll?.decidedKey === c.key;
    const badge = isDecided ? ' 🎯 この日に集中！' : reached ? ' 🔥 目標達成！' : '';
    return {
      name: `📅 ${c.label} — 仮押さえ: ${ids.length}/${targetCount}名${badge}`,
      value: ids.length > 0 ? ids.map((id) => `<@${id}>`).join(' ') : 'まだ仮押さえなし',
      inline: false,
    };
  });

  const description = decidedCandidate
    ? `🎯 **${decidedCandidate.label} に集中して応募しちゃおう！**\n一番人数が集まりそうなので、この日にみんなで合わせてエントリーしましょう✨（該当週の募集が出たら下のボタンからそのまま参加できます）`
    : [
        'まだ予定が確定していなくても **「この日なら行けそう！」** に気軽にポチッと押してください（複数選択OK・もう一度押すと解除）。',
        `・**中初級帯（最高レーンMMR 1450未満）の人数確認用**です（目安 **${targetCount}名**／6〜7名でも運営判断でGO可）`,
      ].join('\n');

  const embed = {
    title: decidedCandidate
      ? `🎯 【この日に集中！】${decidedCandidate.label} 中初級メインカスタム`
      : '🌱 【日程仮押さえ】中初級メインカスタム',
    description,
    color: decidedCandidate ? 0x2ecc71 : 0x3498db,
    fields,
    footer: { text: '確定後、本募集への一斉参加ボタンからそのままエントリーできます' },
  };

  const voteRow = {
    type: 1,
    components: (poll?.candidates || []).slice(0, 4).map((c) => ({
      type: 2,
      label: `${c.label.replace(' 21:00', '')} (${(c.userIds || []).length})`,
      style: poll?.decidedKey === c.key ? 3 : 1,
      custom_id: `lowband_poll:toggle:${c.key}`,
      disabled: Boolean(decidedCandidate),
    })),
  };

  const actionRow = {
    type: 1,
    components: decidedCandidate
      ? [
          {
            type: 2,
            label: `⚔️ 土曜カスタムにそのまま参加（フル）`,
            style: 3,
            custom_id: 'lowband_poll:quick_join_sat',
          },
        ]
      : [
          {
            type: 2,
            label: '📣 最多の候補日で確定する（運営用）',
            style: 3,
            custom_id: 'lowband_poll:confirm_best',
          },
        ],
  };

  return {
    embeds: [embed],
    components: [voteRow, actionRow],
  };
}

export async function loadLowbandPoll(env, fetchSupabaseFn = fetchSupabase) {
  if (!env?.SUPABASE_URL) return null;
  const rows = await fetchSupabaseFn(
    env,
    'ktm_settings',
    `key=eq.${LOWBAND_POLL_SETTINGS_KEY}&select=value`,
    'GET',
  ).catch(() => []);
  const raw = Array.isArray(rows) ? rows[0]?.value : null;
  if (!raw) return null;
  if (typeof raw === 'string') {
    try { return JSON.parse(raw); } catch { return null; }
  }
  return raw;
}

export async function saveLowbandPoll(env, poll, fetchSupabaseFn = fetchSupabase) {
  if (!env?.SUPABASE_URL) return;
  const existing = await fetchSupabaseFn(
    env,
    'ktm_settings',
    `key=eq.${LOWBAND_POLL_SETTINGS_KEY}&select=key`,
    'GET',
  ).catch(() => []);
  if (Array.isArray(existing) && existing.length > 0) {
    await fetchSupabaseFn(env, 'ktm_settings', `key=eq.${LOWBAND_POLL_SETTINGS_KEY}`, 'PATCH', {
      value: poll,
      updated_at: new Date().toISOString(),
    });
  } else {
    await fetchSupabaseFn(env, 'ktm_settings', '', 'POST', {
      key: LOWBAND_POLL_SETTINGS_KEY,
      value: poll,
      updated_at: new Date().toISOString(),
    });
  }
}

function isPollAdmin(interaction, env, userId) {
  const adminIds = getAdminDiscordIds(env);
  if (adminIds.includes(String(userId))) return true;
  if (CONFIG.ADMIN_ID && String(userId) === String(CONFIG.ADMIN_ID)) return true;
  const perms = BigInt(interaction.member?.permissions || '0');
  const MANAGE_GUILD = BigInt(1 << 5);
  const ADMINISTRATOR = BigInt(1 << 3);
  return (perms & MANAGE_GUILD) !== BigInt(0) || (perms & ADMINISTRATOR) !== BigInt(0);
}

/**
 * 初中級チャット新設時の案内文（要望受付込み）を組み立てる。
 */
export function buildLowbandChannelIntroMessage() {
  return {
    content: [
      '🌱 **ここは中初級帯（アイアン〜ゴールド帯・初参加の方）向けのカスタム相談・日程調整チャットです！**',
      '',
      '最近、サーバー全体に強い人が増えてきて、中初級の人が馴染みにくい環境になりつつあると感じています。',
      'そのため、**「この日なら行けそう！」という日を裏で合わせて、みんなで集中して応募できる場所**としてこのチャットを作りました。',
      '',
      '**【このチャンネルの使い方】**',
      '1. **日程の仮押さえ**: Bot から「日程仮押さえアンケート」が出たら、予定が確定していなくても **「この日なら行けそう！」** に気軽にボタンを押してください（複数選択OK）。',
      '2. **集中日の決定**: 一番人が集まりそうな日にターゲットを絞って、みんなでそこへ集中して応募します！',
      '3. **そのまま一斉参加**: 開催週の水曜に本募集が開いたら、このチャンネルのボタンからそのまま土曜カスタムへエントリーできます✨',
      '',
      '💬 **要望・相談もいつでも受け付けています！**',
      '「こんなルール・イベントなら参加しやすい」「ここがやりづらい・不安」といった要望や意見があれば、このチャットに気軽に書いてください（運営が見て改善に活かします！）。',
      '勝ち負けよりも同レベル帯で楽しく遊ぶことが目的なので、雑談や「今日1戦だけどう？」の声かけも大歓迎です。',
    ].join('\n'),
  };
}

/**
 * 指定チャンネルへ仮押さえアンケートカードを自動投稿する（スラッシュコマンド不要）。
 * そのチャンネルへの初回投稿時は案内文（要望受付込み）も自動で先に投稿する。
 */
export async function postLowbandPoll(env, {
  channelId,
  dates = '',
  targetCount = LOWBAND_POLL_DEFAULT_TARGET,
  nowMs = Date.now(),
  withIntro,
} = {}) {
  const targetChannelId = channelId || env?.LOWBAND_CHAT_CHANNEL_ID || CONFIG.LOWBAND_CHAT_CHANNEL_ID;
  if (!targetChannelId) {
    return { ok: false, error: '初中級チャットのチャンネルIDが未設定です' };
  }

  const prev = await loadLowbandPoll(env);
  const shouldPostIntro = typeof withIntro === 'boolean'
    ? withIntro
    : String(prev?.introPostedChannelId || '') !== String(targetChannelId);

  let introPosted = false;
  if (shouldPostIntro) {
    const introRes = await sendDiscordMessage(
      `channels/${targetChannelId}/messages`,
      env.DISCORD_TOKEN,
      'POST',
      buildLowbandChannelIntroMessage(),
    );
    introPosted = Boolean(introRes?.ok);
  }

  const candidates = parseDateCandidates(dates, nowMs);
  const poll = {
    pollId: `lowband_${nowMs}`,
    channelId: String(targetChannelId),
    messageId: null,
    targetCount: Math.max(2, Math.min(10, Number(targetCount) || LOWBAND_POLL_DEFAULT_TARGET)),
    candidates,
    decidedKey: null,
    decidedAt: null,
    notifiedWeekKey: null,
    introPostedChannelId: introPosted ? String(targetChannelId) : (prev?.introPostedChannelId || null),
  };

  const payload = buildLowbandPollMessage(poll);
  const res = await sendDiscordMessage(`channels/${targetChannelId}/messages`, env.DISCORD_TOKEN, 'POST', payload);
  if (!res.ok) {
    return { ok: false, error: `Discord投稿エラー (${res.status})`, introPosted };
  }
  const posted = await res.json().catch(() => null);
  if (posted?.id) {
    poll.messageId = posted.id;
    await saveLowbandPoll(env, poll);
  }
  return { ok: true, pollId: poll.pollId, channelId: targetChannelId, messageId: poll.messageId, introPosted };
}

/**
 * 水曜12:00の定期募集投稿時:
 * 1) 確定済み仮押さえ日が今週の土曜と一致していれば一斉参加リマインドを送る
 * 2) LOWBAND_CHAT_CHANNEL_ID が設定済みで、アクティブな未確定アンケートがなければ自動で新規投稿する
 */
export async function ensureAndSyncLowbandPollOnWeeklyRecruit(env, satTarget, nowMs = Date.now()) {
  await postLowbandQuickJoinIfMatched(env, satTarget).catch(() => false);

  const channelId = env?.LOWBAND_CHAT_CHANNEL_ID || CONFIG.LOWBAND_CHAT_CHANNEL_ID;
  if (!channelId) return { action: 'skipped', reason: 'LOWBAND_CHAT_CHANNEL_ID未設定' };

  const current = await loadLowbandPoll(env);
  const jstToday = new Date(nowMs + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);
  // 未確定で有効な候補日が残っていれば新規投稿しない
  const hasActiveUndecided = current && !current.decidedKey && (current.candidates || []).some((c) => c.key >= jstToday);
  // 確定済みでもその日がまだ未来/当日なら完了まで新規投稿しない
  const hasUpcomingDecided = current && current.decidedKey && current.decidedKey >= jstToday;
  if (hasActiveUndecided || hasUpcomingDecided) {
    return { action: 'skipped', reason: '既存の有効な仮押さえアンケートあり' };
  }

  const res = await postLowbandPoll(env, { channelId, nowMs });
  return res.ok ? { action: 'posted', ...res } : { action: 'error', ...res };
}

/**
 * 水曜12:00の定期募集投稿時、今週の土曜が仮押さえ確定日と一致していれば
 * 初中級チャットへ一斉参加ボタン付きのリマインドを送る（冪等）。
 */
export async function postLowbandQuickJoinIfMatched(env, satTarget) {
  if (!satTarget?.startAtIso) return false;
  const poll = await loadLowbandPoll(env);
  if (!poll?.decidedKey || !poll?.channelId) return false;

  const satJstDate = new Date(new Date(satTarget.startAtIso).getTime() + 9 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10);
  if (poll.decidedKey !== satJstDate) return false;
  if (poll.notifiedWeekKey === satJstDate) return false;

  const decidedCand = (poll.candidates || []).find((c) => c.key === poll.decidedKey);
  const userIds = decidedCand?.userIds || [];
  const mentions = userIds.length > 0 ? `\n\n仮押さえメンバー: ${userIds.map((id) => `<@${id}>`).join(' ')}` : '';

  const res = await sendDiscordMessage(`channels/${poll.channelId}/messages`, env.DISCORD_TOKEN, 'POST', {
    content: [
      `📣 **【今週の土曜は中初級メインデー！】**`,
      `今週の **${decidedCand?.label || satJstDate}** の土曜・実力均等カスタム募集が開きました！`,
      `仮押さえいただいた方は、下のボタンからそのまま一斉エントリーできます✨${mentions}`,
    ].join('\n'),
    components: [
      {
        type: 1,
        components: [
          {
            type: 2,
            label: '⚔️ 土曜カスタムにそのまま参加（フル）',
            style: 3,
            custom_id: 'lowband_poll:quick_join_sat',
          },
        ],
      },
    ],
    allowed_mentions: { users: userIds },
  });

  if (res.ok) {
    poll.notifiedWeekKey = satJstDate;
    await saveLowbandPoll(env, poll).catch(() => {});
    return true;
  }
  return false;
}

/**
 * 仮押さえアンケートおよび一斉参加ボタンのインタラクション処理。
 */
export async function handleLowbandPollButtons(interaction, env, ctx, { customId, userId, appId, token, botToken }) {
  if (!customId.startsWith('lowband_poll:')) return undefined;

  if (customId.startsWith('lowband_poll:toggle:')) {
    const dateKey = customId.split(':')[2];
    ctx.waitUntil((async () => {
      try {
        const [poll, playerRow] = await Promise.all([
          loadLowbandPoll(env),
          fetchPlayerRow(env, userId).catch(() => null),
        ]);
        if (!poll) {
          await sendInteractionFollowup(appId, token, {
            content: '⚠️ 現在アクティブな仮押さえアンケートが見つかりません。',
            flags: 64,
          });
          return;
        }
        if (poll.decidedKey) {
          await sendInteractionFollowup(appId, token, {
            content: 'ℹ️ このアンケートはすでに開催日が確定しています。下のボタンから参加してください！',
            flags: 64,
          });
          return;
        }
        if (!isLowBandPlayer(playerRow)) {
          await sendInteractionFollowup(appId, token, {
            content: 'ℹ️ この仮押さえは **中初級帯（最高レーンMMR 1450未満）の人数確認用** です。開催決定後に助っ人枠をご案内します！',
            flags: 64,
          });
          return;
        }

        const res = togglePollVote(poll, dateKey, userId);
        if (!res.found) return;

        await saveLowbandPoll(env, res.poll);
        const msgPayload = buildLowbandPollMessage(res.poll);
        await sendDiscordMessage(
          `channels/${interaction.channel_id}/messages/${interaction.message.id}`,
          botToken,
          'PATCH',
          msgPayload,
        );

        const cand = res.poll.candidates.find((c) => c.key === dateKey);
        await sendInteractionFollowup(appId, token, {
          content: res.toggledOn
            ? `✅ **${cand?.label || dateKey}** の仮押さえを登録しました！（現在 ${cand?.userIds?.length || 0}/${res.poll.targetCount}名）`
            : `🗑️ **${cand?.label || dateKey}** の仮押さえを解除しました。`,
          flags: 64,
        });
      } catch (err) {
        console.error('lowband_poll:toggle error:', err);
        await sendInteractionFollowup(appId, token, {
          content: `❌ 更新に失敗しました: ${err.message}`,
          flags: 64,
        }).catch(() => {});
      }
    })());
    return Response.json({ type: 6 });
  }

  if (customId === 'lowband_poll:confirm_best') {
    if (!isPollAdmin(interaction, env, userId)) {
      return Response.json({
        type: 4,
        data: { content: '⚠️ 開催日の確定は運営・管理者のみ実行できます。', flags: 64 },
      });
    }
    ctx.waitUntil((async () => {
      try {
        const poll = await loadLowbandPoll(env);
        if (!poll || !poll.candidates?.length) return;
        const sorted = [...poll.candidates].sort((a, b) => (b.userIds?.length || 0) - (a.userIds?.length || 0));
        const best = sorted[0];
        if (!best || (best.userIds?.length || 0) === 0) {
          await sendInteractionFollowup(appId, token, {
            content: '⚠️ まだ1名も仮押さえが入っていないため確定できません。',
            flags: 64,
          });
          return;
        }
        poll.decidedKey = best.key;
        poll.decidedAt = new Date().toISOString();
        await saveLowbandPoll(env, poll);

        const msgPayload = buildLowbandPollMessage(poll);
        await sendDiscordMessage(
          `channels/${interaction.channel_id}/messages/${interaction.message.id}`,
          botToken,
          'PATCH',
          msgPayload,
        );

        const mentions = (best.userIds || []).map((id) => `<@${id}>`).join(' ');
        await sendDiscordMessage(`channels/${interaction.channel_id}/messages`, botToken, 'POST', {
          content: [
            `🎯 **【この日に集中しよう！】${best.label} が一番集まりそうです！**`,
            `仮押さえ ${best.userIds.length}名！まだ押していなかった人も、この日に集中して本募集へ応募しちゃいましょう✨`,
            `該当週の土曜定期募集が出たら、アンケートの「そのまま参加」ボタンから一斉エントリーできます！`,
            mentions ? `\n${mentions}` : '',
          ].filter(Boolean).join('\n'),
          allowed_mentions: { users: best.userIds || [] },
        });
      } catch (err) {
        console.error('lowband_poll:confirm_best error:', err);
      }
    })());
    return Response.json({ type: 6 });
  }

  if (customId === 'lowband_poll:quick_join_sat') {
    ctx.waitUntil((async () => {
      try {
        const periodicChannelId = CONFIG.PERIODIC_RECRUIT_CHANNEL_ID || CONFIG.RECRUIT_CHANNEL_ID;
        const satTarget = resolveWeekendTargets().find((t) => t.dayKey === 'sat');
        const messages = await fetchRecentBotMessages(env, periodicChannelId);
        const satCard = satTarget ? findDayCard(messages, satTarget) : null;
        if (!satCard) {
          await sendInteractionFollowup(appId, token, {
            content: '⏳ 今週の土曜・実力均等カスタム募集カードがまだ投稿されていません（通常は水曜12:00に公開されます）。公開後にもう一度押してください！',
            flags: 64,
          });
          return;
        }

        const recruitment = await getRecruitmentByMessageId(env, satCard.id).catch(() => null);
        if (!recruitment) {
          await sendInteractionFollowup(appId, token, {
            content: `⚠️ 土曜募集の台帳が見つかりませんでした。<#${periodicChannelId}> の募集カードから直接参加してください。`,
            flags: 64,
          });
          return;
        }

        const playerRow = await fetchPlayerRow(env, userId).catch(() => null);
        const userName = interaction.member?.nick || interaction.member?.user?.global_name || interaction.member?.user?.username || playerRow?.name || 'Unknown';

        await recordParticipant(env, {
          recruitmentId: recruitment.id,
          discordId: userId,
          userName,
          playerRow,
          style: 'full',
          dayKey: 'sat',
        });

        const def = getDayDef('sat');
        const [activeParticipants, emojiMap] = await Promise.all([
          fetchActiveParticipants(env, recruitment.id),
          fetchGuildEmojiMap(env),
        ]);
        const playerMap = await fetchPlayerRowsMap(env, activeParticipants.map((p) => p.discord_id));
        if (playerRow && !playerMap.has(String(userId))) {
          playerMap.set(String(userId), playerRow);
        }
        const nextLines = buildDisplayLinesFromDb(activeParticipants, playerMap, def, emojiMap);
        const interestedUsers = await fetchInterestedUsers(env, recruitment.id).catch(() => []);
        const updatedEmbed = { ...satCard.embeds?.[0] };
        const stateRes = applyDayCardState(updatedEmbed, 'sat', nextLines, {
          playerMap,
          interestedCount: interestedUsers.length,
          portalUrl: getPortalUrl(env),
        });
        const updatedComponents = buildDayRecruitComponents('sat', { isReady: stateRes.status.isReady });

        await sendDiscordMessage(`channels/${periodicChannelId}/messages/${satCard.id}`, botToken, 'PATCH', {
          content: satCard.content,
          embeds: [updatedEmbed],
          components: updatedComponents,
        });

        await recordRecruitmentActivity(env, {
          messageId: satCard.id,
          recruitmentType: 'periodic_sat',
          channelId: periodicChannelId,
          userId,
          userName,
          action: 'JOIN',
          style: 'full',
          metadata: { source: 'lowband_poll_quick_join' },
        });

        await sendInteractionFollowup(appId, token, {
          content: `✅ 今週の **${def.name}**（<#${periodicChannelId}>）へフル参加で登録しました！`,
          flags: 64,
        });
      } catch (err) {
        console.error('lowband_poll:quick_join_sat error:', err);
        await sendInteractionFollowup(appId, token, {
          content: `❌ 参加登録に失敗しました: ${err.message}`,
          flags: 64,
        }).catch(() => {});
      }
    })());
    return Response.json({ type: 6 });
  }

  return undefined;
}
