import { CONFIG, getPortalUrl } from '../../config.js';
import { sendDiscordMessage, sendDirectMessage, sendInteractionFollowup, fetchPortalAPI } from '../../utils/api.js';
import { fetchSupabase } from '../../utils/supabase.js';
import { createMessageContent, createRecruitButtons, createRecruitEmbed, applyDayCardState, buildDayRecruitComponents } from '../../ui/embeds.js';
import { parseMessageData } from '../../utils/helpers.js';
import { getKtmRank, getBandMmr, getPlayerExperienceBadge } from '../../utils/ktmRank.js';
import { detectDayKey, getDayDef, extractEntryLines, resolveWeekendTargets, buildRecruitmentContent, computeDayStatus, DAY_CAPACITY, RANK_SHORT_JP_MAP, RANK_JP_MAP, normalizeTierPromotionPref, getNormalizedTier, BAND_BOUNDARY_MMR, buildLowerBandConfirmedEmbed } from '../../utils/recruitmentStatus.js';
import { cleanupOldReminderMessages, isClosedCard } from '../jobs/periodicCards.js';
import { notifyAdminError } from '../../utils/alert.js';
import { syncPeriodicChannelTopic } from '../../utils/periodicChannelTopic.js';
import { recordRecruitmentActivity } from '../../utils/recruitmentAudit.js';
import { markRecruitmentStatus } from '../../utils/recruitPermission.js';
import { refreshRecruitEntryPanel } from '../../utils/recruitEntryPanel.js';
import { fetchGuildEmojiMap, formatRankBadge, formatLaneBadges } from '../../utils/guildEmojis.js';
import {
  getRecruitmentByMessageId,
  recordParticipant,
  cancelParticipant,
  fetchActiveParticipants,
  buildDisplayLinesFromDb,
  fetchPlayerRowsMap,
  fetchPlayerRow,
  rebuildAdhocMetadataFromDb,
  fetchInterestedUsers,
  toggleInterestedUser,
  removeInterestedUser,
  markInterestedNotified,
  clearInterestedNotified,
  PLAYER_SELECT,
} from '../../utils/recruitmentLedger.js';

/**
 * 「👀 気になる」登録者へ「あと2名以下で開催確定」通知を送るべきか判定する純粋関数。
 * 通知対象なら残り人数（1 または 2）を返し、対象外（すでに開催確定済み or 残り3名以上）なら null を返す。
 */
export function getInterestedNotifyRemaining(dayKey, status) {
  if (!status || status.isReady) return null;

  if (dayKey === 'sun') {
    const rem = status.breakdown?.match1Remaining ?? status.remaining;
    return typeof rem === 'number' && rem >= 1 && rem <= 2 ? rem : null;
  }

  const candidates = [
    status.combined?.bestShortfall,
    status.high?.match1Remaining,
    status.low?.match1Remaining,
  ].filter((n) => typeof n === 'number' && n >= 1 && n <= 2);

  return candidates.length > 0 ? Math.min(...candidates) : null;
}

/**
 * 「⭐ 気になる」登録者へ開催確定間近の通知を送る。
 * 各登録者へまず DM を送信し、DM 送信に失敗した人だけをチャンネルメンションへフォールバックする。
 * @returns {Promise<{dmSentIds: string[], fallbackIds: string[]}>}
 *   fallbackIds はフォールバック投稿で実際に届いた人（投稿失敗時は空）。
 *   どちらにも入っていない登録者は未達なので、呼び出し側で全滅判定に使う。
 */
export async function notifyInterestedUsers({
  botToken,
  channelId,
  msgId,
  shortName,
  notifyRemaining,
  interestedUsers,
}) {
  const userIds = [...new Set((interestedUsers || []).map((u) => u?.discord_id).filter(Boolean))];
  if (userIds.length === 0) return { dmSentIds: [], fallbackIds: [] };

  const prefix = shortName ? `**【${shortName}】** ` : '';
  const dmContent = `${prefix}⭐あと${notifyRemaining}名で開催確定です！参加できそうなら募集カードからボタンを押してください⭐`;

  const dmResults = await Promise.all(
    userIds.map(async (id) => {
      const ok = await sendDirectMessage(botToken, id, dmContent).catch(() => false);
      return { id, ok };
    })
  );

  const dmSentIds = dmResults.filter((r) => r.ok).map((r) => r.id);
  const fallbackIds = dmResults.filter((r) => !r.ok).map((r) => r.id);

  let fallbackSentIds = [];
  if (fallbackIds.length > 0) {
    const mentions = fallbackIds.map((id) => `<@${id}>`).join(' ');
    // フォールバック投稿の成否（res.ok）まで確認する。確認しないと
    // DM拒否＋投稿失敗でも「通知済み」扱いになり無言欠落する（2026-12-24）。
    const fallbackRes = await sendDiscordMessage(`channels/${channelId}/messages`, botToken, "POST", {
      content: `⭐ ${mentions}\n${prefix}あと${notifyRemaining}名で開催確定です！参加できそうならボタンをどうぞ⭐`,
      allowed_mentions: { users: fallbackIds },
      message_reference: { message_id: msgId, fail_if_not_exists: false },
    }).catch((e) => {
      console.warn('気になる通知のフォールバック投稿失敗:', e);
      return null;
    });
    if (fallbackRes?.ok) {
      fallbackSentIds = fallbackIds;
    } else {
      console.warn(`気になる通知のフォールバック投稿が失敗しました (status: ${fallbackRes?.status ?? 'exception'})`);
    }
  }

  return { dmSentIds, fallbackIds: fallbackSentIds };
}

// 定期募集（土日カード）への参加・代理追加
// 2026-10-07: handlers/components.js（1,486行）のボタン処理から分割。処理は分割前と同じ（元の判定順のまま）。

/**
 * 旧形式（1枚のカードに土曜・日曜のフィールドが同居）の募集カードかどうか。
 * 新形式のカードは参加者フィールドが1つだけで、曜日はタイトル側が持つ。
 * 旧カードに新ロジックで書き込むと、もう一方の曜日の参加者一覧が消えるため、
 * 移行が終わるまでは書き込まずに案内だけ返す。
 */
function isLegacyPeriodicCard(message) {
  const fields = message?.embeds?.[0]?.fields || [];
  return fields.filter((f) => detectDayKey(f.name) !== null).length >= 2;
}

/** 新形式カードから参加者行を取り出す（ロビー別フィールド・観戦フィールドから全件抽出） */
function readDayEntryLines(embed) {
  const fields = embed?.fields || [];
  return fields.flatMap((f) => {
    const isSpectator = f.name?.includes('観戦');
    const lines = extractEntryLines(f.value);
    if (isSpectator) {
      return lines.map((l) => (l.includes('観戦') ? l : l.replace(/^- /, '- 👀【観戦】')));
    }
    return lines;
  });
}

/** 名簿行の「経験バッジ・ランク（土曜のみ）・希望レーン」部分。playerRow が無い（未登録）時は 🔰 だけ */
function buildEntrySuffix(playerRow, def, emojiMap = null) {
  const expBadge = getPlayerExperienceBadge(playerRow);
  const expBadgeStr = expBadge?.tier === 'new' ? ' 🔰' : expBadge?.tier === 'light' ? ' 🌱' : '';

  // ランク表記は土曜（最高レーンMMRで帯分け・アイコン表示）でのみ意味を持つ。
  // 日曜はランク不問のお祭り枠なので出さない。
  let rankStr = "";
  if (def.showRank && playerRow) {
    const tier = getKtmRank(getBandMmr(playerRow) ?? 1200);
    if (tier && tier.name) {
      rankStr = formatRankBadge(tier.name, emojiMap);
    }
  }

  let lanePrefStr = "";
  try {
    let pref = playerRow?.role_preferences;
    if (typeof pref === 'string') {
      try { pref = JSON.parse(pref); } catch (e) {}
    }
    if (pref && (pref.primary || pref.secondary)) {
      // FILL・ANY は ALL と同じ意味なので ALL に統一して表示する（2026-10-17。ALL と FILL が混ざって見えていた）
      const lane = (v) => {
        if (!v || v === '指定なし' || v === 'なし' || v === '-') return '';
        const u = String(v).toUpperCase();
        return u === 'FILL' || u === 'ANY' ? 'ALL' : v;
      };
      const p1 = lane(pref.primary);
      let p2 = lane(pref.secondary);
      // 第1希望が ALL ならどのレーンでも希望どおり扱いで、第2希望はチーム分けで使われないので出さない
      if (p2 === p1 || p1 === 'ALL') p2 = '';
      if (p1 && p2) {
        lanePrefStr = formatLaneBadges(p1, p2, emojiMap);
      } else if (p1 || p2) {
        lanePrefStr = formatLaneBadges(p1 || p2, '', emojiMap);
      }
    }
  } catch (e) {
    console.warn("role_preferences parse error:", e);
  }

  let promotionPrefStr = "";
  if (def.key === 'sat' && playerRow) {
    const mmr = getBandMmr(playerRow);
    let isLowBand = true;
    if (mmr != null && Number.isFinite(Number(mmr))) {
      isLowBand = Number(mmr) < BAND_BOUNDARY_MMR;
    } else {
      const tier = getKtmRank(getBandMmr(playerRow) ?? 1200);
      const norm = getNormalizedTier(`【${tier?.name || ''}】`);
      isLowBand = norm !== 'プラチナ';
    }
    const pref = normalizeTierPromotionPref(playerRow.tier_promotion_pref);
    if (isLowBand && pref === 'never') {
      promotionPrefStr = '（上の帯NG）';
    }
  }

  return { expBadgeStr, rankStr, lanePrefStr, promotionPrefStr };
}

/**
 * 参加者行のバッジ・ランク・希望レーンを名簿から引き直して付け直す。
 * 最初（2026-10-17）は、ランクもレーンも無い「🔰」だけの行が対象だった。
 * 名簿の読み込みに失敗した時（10/14 の Supabase 停止中など）に、登録済みの人まで 🔰 で書き込まれ、
 * カードの行は書き直されないため残り続けていた（かずきさん107戦・けんちさん15戦が 🔰）。
 * 本当に未登録の人は名簿に行が無いので 🔰 のまま。
 */
//
// 2026-10-17: 🔰だけの行に限らず、押下のたびに全員の「経験バッジ・ランク・希望レーン」を名簿から付け直すよう広げた。
// ランクは参加ボタンを押した時点のMMRで書かれて固定されていたため、MMRの再計算や試合の後も古い帯のまま残り、
// 部屋分け（最多の帯を基準に出場対象・観戦を分ける）が古い値で行われていた。
// 参加形態のタグ（⏱️【1戦のみ】等）は行頭にあり、ここでは <@id> より後ろだけを書き換えるので消えない。
// 押した本人の行（「🟢フル」等が <@id> の直後に付いた組み立て直後の行）は最新なので触らない。
async function refreshEntryLines(env, lines, def, emojiMap = null) {
  const tailRe = /<@(\d+)>(.*)$/;
  const ids = [...new Set(lines.map((l) => l.match(tailRe)?.[1]).filter(Boolean))];
  if (ids.length === 0) return { lines, playerMap: new Map() };
  const byId = await fetchPlayerRowsMap(env, ids);
  if (!byId || byId.size === 0) return { lines, playerMap: new Map() }; // 読めなければ今の表記のまま
  const updatedLines = lines.map((l) => {
    const m = l.match(tailRe);
    if (!m) return l;
    if (/フル|1戦のみ|途中参加|観戦/.test(m[2])) return l;
    const row = byId.get(m[1]);
    if (!row) return l; // 未登録の人は 🔰 のまま
    const { expBadgeStr, rankStr, lanePrefStr, promotionPrefStr } = buildEntrySuffix(row, def, emojiMap);
    return l.replace(tailRe, `<@${m[1]}>${expBadgeStr}${rankStr}${lanePrefStr}${promotionPrefStr || ''}`);
  });
  return { lines: updatedLines, playerMap: byId };
}

export const TIER_PREF_LABELS = {
  mix_ok: '混ざるの歓迎',
  fill_only: '繰り上げのみ可',
  never: '上の帯NG',
};

/** プレイヤーが中初級帯（最高レーンMMR 1450未満または未設定）かどうかを判定する */
export function isLowBandPlayer(playerRow) {
  if (!playerRow) return true;
  const mmr = getBandMmr(playerRow);
  if (mmr != null && Number.isFinite(Number(mmr))) {
    return Number(mmr) < BAND_BOUNDARY_MMR;
  }
  const tier = getKtmRank(getBandMmr(playerRow) ?? 1200);
  const norm = getNormalizedTier(`【${tier?.name || ''}】`);
  return norm !== 'プラチナ';
}

function hasPlayerLanePref(playerRow) {
  try {
    let pref = playerRow?.role_preferences;
    if (typeof pref === 'string') { try { pref = JSON.parse(pref); } catch {} }
    return Boolean(pref && (pref.primary || pref.secondary));
  } catch {
    return false;
  }
}

/**
 * 土曜定期カスタムで中初級帯が参加表明した際の格上設定明示・変更導線メッセージを組み立てる。
 * 上位帯や日曜には null を返す。
 */
export function buildJoinTierPrefNotice({ dayKey, playerRow, msgId, portalUrl }) {
  if (dayKey !== 'sat' || !isLowBandPlayer(playerRow)) return null;

  const pref = normalizeTierPromotionPref(playerRow?.tier_promotion_pref);
  const prefLabel = TIER_PREF_LABELS[pref] || TIER_PREF_LABELS.fill_only;
  const missingLane = !playerRow || !hasPlayerLanePref(playerRow);
  const missingNote = missingLane
    ? `\n💡 希望レーンが未設定のため、マイページでの設定もおすすめします。`
    : '';

  return {
    content: `⚙️ **現在の格上設定: ${prefLabel}**（合同卓になった際の扱いです）${missingNote}`,
    components: [
      {
        type: 1,
        components: [
          {
            type: 2,
            label: TIER_PREF_LABELS.mix_ok,
            style: pref === 'mix_ok' ? 1 : 2,
            custom_id: `set_tier_pref:${msgId}:mix_ok`,
            disabled: pref === 'mix_ok',
          },
          {
            type: 2,
            label: TIER_PREF_LABELS.fill_only,
            style: pref === 'fill_only' ? 1 : 2,
            custom_id: `set_tier_pref:${msgId}:fill_only`,
            disabled: pref === 'fill_only',
          },
          {
            type: 2,
            label: TIER_PREF_LABELS.never,
            style: pref === 'never' ? 1 : 2,
            custom_id: `set_tier_pref:${msgId}:never`,
            disabled: pref === 'never',
          },
          {
            type: 2,
            label: 'マイページ',
            style: 5,
            url: `${portalUrl}/mypage`,
          },
        ],
      },
    ],
  };
}

export const COMBINED_FEEDBACK_LABELS = {
  good: 'ちょうどよかった',
  hard: '少しキツかった',
  fun: '楽しかった',
};

/**
 * 定期募集カード操作ボタン（spectator_accept / HELP_RECRUIT / カード本体ボタン）から
 * 更新対象の「定期募集カード本体」のメッセージIDを解決する純粋関数。
 * 1. custom_id に明示的に埋め込まれたカードIDを最優先
 * 2. 押されたメッセージ自身が Embed 付き（カード本体）ならその ID
 * 3. 押されたメッセージが Embed なしの返信通知なら message_reference.message_id（旧ボタン後方互換）
 */
export function resolveTargetCardMessageId({ customIdCardId, message }) {
  if (customIdCardId) return String(customIdCardId);
  if (message?.embeds && message.embeds.length > 0 && message.id) {
    return String(message.id);
  }
  const refId = message?.message_reference?.message_id;
  if (refId) return String(refId);
  return null;
}

/**
 * 代理追加（proxy_add_submit）で選択されたユーザー一覧から、
 * 既存参加者を除外しつつ定員以内の追加対象IDだけを抽出する純粋関数。
 */
export function selectProxyAddTargets(targetUserIds, existingJoinedIds, maxCount) {
  const joinedSet = new Set((existingJoinedIds || []).map(String));
  const safeMax = Number(maxCount) || 5;
  const selected = [];
  for (const rawId of targetUserIds || []) {
    const tId = String(rawId || '');
    if (!tId || joinedSet.has(tId)) continue;
    if (joinedSet.size >= safeMax) break;
    joinedSet.add(tId);
    selected.push(tId);
  }
  return selected;
}

/** 該当するボタンなら応答を返し、該当しなければ undefined（次の処理へ）を返す */
export async function handlePeriodicRecruitButtons(interaction, env, ctx, { customId, userId, appId, token, botToken }) {
  if (customId.startsWith('combined_feedback:')) {
    const [, targetMsgId, rawRating] = customId.split(':');
    const rating = COMBINED_FEEDBACK_LABELS[rawRating] ? rawRating : 'good';
    const label = COMBINED_FEEDBACK_LABELS[rating];
    const userName = interaction.member?.nick || interaction.user?.global_name || interaction.user?.username || 'Unknown';

    ctx.waitUntil((async () => {
      try {
        await recordRecruitmentActivity(env, {
          messageId: targetMsgId || 'unknown',
          recruitmentType: 'periodic_sat',
          channelId: interaction.channel_id || null,
          userId,
          userName,
          action: 'COMBINED_FEEDBACK',
          style: null,
          metadata: { rating, label },
        });
        await sendInteractionFollowup(appId, token, {
          content: `✅ ご回答（**${label}**）ありがとうございます！今後の対面調整・運営改善に活かします。`,
          flags: 64,
        });
      } catch (err) {
        console.error('combined_feedback error:', err);
      }
    })());

    return Response.json({ type: 6 });
  }

  if (customId.startsWith('set_tier_pref:')) {
    const [, targetMsgId, rawPref] = customId.split(':');
    const nextPref = normalizeTierPromotionPref(rawPref);
    const nextLabel = TIER_PREF_LABELS[nextPref] || TIER_PREF_LABELS.fill_only;

    ctx.waitUntil((async () => {
      try {
        const playerRow = await fetchPlayerRow(env, userId).catch(() => null);
        if (!playerRow) {
          const portalUrl = getPortalUrl(env);
          await sendInteractionFollowup(appId, token, {
            content: `⚠️ 名簿未登録のため設定を保存できませんでした。先に [マイページ](${portalUrl}/mypage) から登録をお願いします。`,
            flags: 64,
          });
          return;
        }

        await fetchSupabase(env, 'ktm_players', `discord_id=eq.${userId}`, 'PATCH', {
          tier_promotion_pref: nextPref,
          allow_higher: nextPref !== 'never',
        });

        // 元の定期募集カードがあれば表示（上の帯NG表記や合同卓状態）を最新化
        if (targetMsgId && interaction.channel_id) {
          const recruitment = await getRecruitmentByMessageId(env, targetMsgId).catch(() => null);
          if (recruitment) {
            const msgRes = await fetch(`https://discord.com/api/v10/channels/${interaction.channel_id}/messages/${targetMsgId}`, {
              headers: { Authorization: `Bot ${botToken}` },
              signal: AbortSignal.timeout(10_000),
            }).catch(() => null);
            if (msgRes?.ok) {
              const msg = await msgRes.json();
              const targetEmbed = { ...msg.embeds?.[0] };
              const def = getDayDef('sat');
              const activeParticipants = await fetchActiveParticipants(env, recruitment.id);
              const playerMap = await fetchPlayerRowsMap(env, activeParticipants.map((p) => p.discord_id));
              const updatedRow = { ...playerRow, tier_promotion_pref: nextPref, allow_higher: nextPref !== 'never' };
              playerMap.set(String(userId), updatedRow);
              const emojiMap = await fetchGuildEmojiMap(env);
              const nextLines = buildDisplayLinesFromDb(activeParticipants, playerMap, def, emojiMap);
              const interestedUsers = await fetchInterestedUsers(env, recruitment.id).catch(() => []);
              const stateRes = applyDayCardState(targetEmbed, 'sat', nextLines, {
                playerMap,
                interestedCount: interestedUsers.length,
                portalUrl: getPortalUrl(env),
              });
              const updatedComponents = buildDayRecruitComponents('sat', { isReady: stateRes.status.isReady });
              await sendDiscordMessage(`channels/${interaction.channel_id}/messages/${targetMsgId}`, botToken, 'PATCH', {
                content: msg.content,
                embeds: [targetEmbed],
                components: updatedComponents,
              }).catch((e) => console.warn('set_tier_pref card sync error:', e));
            }
          }
        }

        await sendInteractionFollowup(appId, token, {
          content: `✅ 格上設定を **${nextLabel}** に変更しました。`,
          flags: 64,
        });
      } catch (err) {
        console.error('set_tier_pref error:', err);
        await sendInteractionFollowup(appId, token, {
          content: `❌ 設定変更に失敗しました: ${err.message}`,
          flags: 64,
        }).catch(() => {});
      }
    })());

    return Response.json({ type: 6 });
  }

  // ── 【指示文31-3 & 指示文32: 20:00観戦者への参加お願い ➔ 参加切り替え＆自動開催確定】 ──
  if (customId.startsWith('spectator_accept:')) {
    const parts = customId.split(':');
    const dayKey = parts[1] || 'sat';
    const lobbyKey = parts[2] || 'high';
    const embeddedCardMsgId = parts[3] || null;
    const def = getDayDef(dayKey);
    const lobbyName = lobbyKey === 'combined_upper'
      ? '合同1卓（上位ベース）'
      : lobbyKey === 'combined_lower'
        ? '合同1卓（中初級ベース）'
        : lobbyKey === 'all'
          ? def.shortName
          : lobbyKey === 'high'
            ? '上位帯ロビー'
            : '中初級帯ロビー';

    const nowJst = new Date(Date.now() + 9 * 3600 * 1000);
    if (nowJst.getUTCHours() >= 21) {
      return Response.json({
        type: 4,
        data: { content: "⚠️ 21:00を過ぎたため、主催者の案内をお待ちください。", flags: 64 }
      });
    }

    ctx.waitUntil((async () => {
      try {
        const msgId = resolveTargetCardMessageId({
          customIdCardId: embeddedCardMsgId,
          message: interaction.message,
        });
        const channelId = interaction.channel_id;
        if (!msgId) {
          await sendInteractionFollowup(appId, token, {
            content: "⚠️ 対象の定期募集カードを特定できませんでした。募集カード本体から参加ボタンを押してください。",
            flags: 64,
          });
          return;
        }

        const [msgRes, playerRow, recruitment, emojiMap] = await Promise.all([
          fetch(`https://discord.com/api/v10/channels/${channelId}/messages/${msgId}`, {
            headers: { "Authorization": `Bot ${botToken}` },
            signal: AbortSignal.timeout(10_000),
          }),
          fetchPlayerRow(env, userId).catch(() => null),
          getRecruitmentByMessageId(env, msgId).catch(() => null),
          fetchGuildEmojiMap(env),
        ]);

        if (!msgRes.ok) {
          await sendInteractionFollowup(appId, token, {
            content: "⚠️ 対象の定期募集カードの取得に失敗しました。募集カード本体から操作をお願いします。",
            flags: 64,
          });
          return;
        }
        const msg = await msgRes.json();
        if (!msg.embeds || msg.embeds.length === 0) {
          await sendInteractionFollowup(appId, token, {
            content: "⚠️ 対象の定期募集カードが見つかりませんでした。募集カード本体から操作をお願いします。",
            flags: 64,
          });
          return;
        }
        if (isClosedCard(msg)) {
          await sendInteractionFollowup(appId, token, {
            content: "⚠️ この募集はすでに受付終了しています。",
            flags: 64,
          });
          return;
        }
        const targetEmbed = { ...msg.embeds[0] };
        let nextStatus;

        if (recruitment) {
          const userName = interaction.member?.nick || interaction.member?.user?.global_name || interaction.member?.user?.username || playerRow?.name || 'Unknown';
          try {
            await recordParticipant(env, {
              recruitmentId: recruitment.id,
              discordId: userId,
              userName,
              playerRow,
              style: 'full',
              dayKey,
            });
            await removeInterestedUser(env, { recruitmentId: recruitment.id, discordId: userId }).catch(() => {});
          } catch (dbErr) {
            await notifyAdminError(env, dbErr, { action: 'spectator_accept:recordParticipant', msgId, userId });
            throw dbErr;
          }
          const activeParticipants = await fetchActiveParticipants(env, recruitment.id);
          const playerMap = await fetchPlayerRowsMap(env, activeParticipants.map((p) => p.discord_id));
          if (playerRow && !playerMap.has(userId)) {
            playerMap.set(userId, playerRow);
          }
          const nextLines = buildDisplayLinesFromDb(activeParticipants, playerMap, def, emojiMap);
          const interestedUsers = await fetchInterestedUsers(env, recruitment.id).catch(() => []);
          const stateRes = applyDayCardState(targetEmbed, dayKey, nextLines, {
            playerMap,
            interestedCount: interestedUsers.length,
            portalUrl: getPortalUrl(env),
          });
          nextStatus = stateRes.status;
        } else {
          // フォールバック（DB未移行カード）
          const currentLines = readDayEntryLines(targetEmbed);
          const userMention = `<@${userId}>`;
          const userLine = currentLines.find((l) => l.includes(userMention));

          if (!userLine || !/観戦/.test(userLine)) {
            await sendInteractionFollowup(appId, token, {
              content: "⚠️ 観戦希望でエントリーされている方のみが対象の操作です。",
              flags: 64
            });
            return;
          }

          const { expBadgeStr, rankStr, lanePrefStr } = buildEntrySuffix(playerRow, def, emojiMap);
          const entryLine = `- ${userMention} 🟢フル${expBadgeStr}${rankStr}${lanePrefStr}`;
          const nextLines = currentLines.filter((l) => !l.includes(userMention));
          nextLines.push(entryLine);

          const { lines: healedLines, playerMap } = await refreshEntryLines(env, nextLines, def, emojiMap);
          if (playerRow && !playerMap.has(userId)) {
            playerMap.set(userId, playerRow);
          }
          const stateRes = applyDayCardState(targetEmbed, dayKey, healedLines, { playerMap, portalUrl: getPortalUrl(env) });
          nextStatus = stateRes.status;
        }

        await sendDiscordMessage(`channels/${channelId}/messages/${msgId}`, botToken, "PATCH", {
          embeds: [targetEmbed],
          components: buildDayRecruitComponents(dayKey),
          allowed_mentions: { roles: [] }
        });
        await syncPeriodicChannelTopic(env).catch(() => {});

        const isCombinedLobby = lobbyKey === 'combined_upper' || lobbyKey === 'combined_lower';
        const isAllLobby = lobbyKey === 'all' || dayKey === 'sun';
        const targetLobby = lobbyKey === 'high' ? nextStatus.high : nextStatus.low;
        const lobbyReady = isCombinedLobby
          ? Boolean(nextStatus.combined?.isReady)
          : isAllLobby
            ? Boolean(nextStatus.isReady)
            : Boolean(targetLobby && targetLobby.match1Count >= DAY_CAPACITY);
        const matchLinesForAnnounce = isCombinedLobby
          ? (nextStatus.combined?.selectedLines || [])
          : isAllLobby
            ? (nextStatus.breakdown?.match1Lines || [])
            : (targetLobby?.match1Lines || []);

        if (lobbyReady) {
          const recent = await fetch(`https://discord.com/api/v10/channels/${channelId}/messages?limit=10`, {
            headers: { "Authorization": `Bot ${botToken}` },
            signal: AbortSignal.timeout(10_000),
          }).then(r => r.json()).catch(() => []);
          const alreadyAnnounced = (recent || []).some(m => m.content?.includes(`${lobbyName} 開催確定！`) || m.content?.includes('合同1卓 開催確定！'));
          if (!alreadyAnnounced) {
            const attendeeIds = matchLinesForAnnounce.map(l => l.match(/<@(\d+)>/)?.[1]).filter(Boolean);
            const attendeeMentions = attendeeIds.length ? `\n\n参加メンバー: ${attendeeIds.map(id => `<@${id}>`).join(' ')}` : '';
            const isLowerConfirm = lobbyKey === 'combined_lower' || lobbyKey === 'low';
            await sendDiscordMessage(`channels/${channelId}/messages`, botToken, "POST", {
              content: `${isLowerConfirm ? '🎉 🍀' : '🎉'} **【本日20:00 判定: ${lobbyName} 開催確定！】**\n${def.emoji} **${def.name}（${lobbyName}）** は観戦希望者の参加合流により第1戦メンバーが10名集まりました！21:00より開始します。ポータルのバランサーでチーム分けを行います。${attendeeMentions}`,
              ...(isLowerConfirm ? { embeds: [buildLowerBandConfirmedEmbed({ isCombined: lobbyKey === 'combined_lower', isMatch2: false })] } : {}),
              allowed_mentions: { users: attendeeIds },
              message_reference: { message_id: msgId, fail_if_not_exists: false }
            });
          }
        }

        await sendInteractionFollowup(appId, token, {
          content: `✅ **${lobbyName}の第1戦への参加に切り替えました！**\nご協力ありがとうございます✨ チーム分けをお待ちください！`,
          flags: 64
        });
      } catch (err) {
        console.error('spectator_accept error:', err);
        await notifyAdminError(env, err, { action: 'spectator_accept(観戦枠合流)', customId, userId }).catch(() => {});
        await sendInteractionFollowup(appId, token, {
          content: `❌ 参加切り替えに失敗しました。募集カード本体から操作をお願いします。`,
          flags: 64,
        }).catch(() => {});
      }
    })());

    return Response.json({ type: 6 });
  }

  if (customId.startsWith('join_periodic')) {
    // join_periodic_auto:style[:cardMsgId]   : 土曜・本戦カスタム
    // join_periodic_sunday:style[:cardMsgId] : 日曜・お祭りカスタム
    // style: 'full' | 'single' | 'late' | 'spectator' | 'leave' | 'interested'
    //
    // ★ 2026-09-23: 募集カードを土日の2枚に分離したため、この処理は
    //   「押されたカード1枚だけ」を更新する。
    //   以前は1枚のカードに土日のフィールドが同居していた関係で、チャンネル内の
    //   「タイトルに定期カスタムを含むBot投稿」を最大100件走査して fields を丸ごと
    //   コピーして回る同期処理を持っていた。カードが2枚になるとこの同期は
    //   土曜カードの内容で日曜カードを上書きしてしまうため、完全に廃止した。
    const [prefix, rawStyle, embeddedCardMsgId] = customId.split(':');
    const dayKey = detectDayKey(prefix) || 'sat';
    const def = getDayDef(dayKey);
    const participationStyle = rawStyle || 'full';

    let styleBadge = " 🟢フル";
    if (participationStyle === 'single') styleBadge = " ⏱️1戦のみ";
    else if (participationStyle === 'late') styleBadge = " 🌙途中参加";
    else if (participationStyle === 'spectator') styleBadge = " 👀観戦希望";

    const userMention = `<@${userId}>`;

    if (isLegacyPeriodicCard(interaction.message)) {
      return Response.json({
        type: 4,
        data: {
          content: "⚠️ この募集カードは旧形式のため、こちらからは参加を受け付けられません。\n同じチャンネルに投稿されている **土曜／日曜それぞれの募集カード** からエントリーをお願いします🙏",
          flags: 64
        }
      });
    }

    ctx.waitUntil((async () => {
      try {
        const msgId = resolveTargetCardMessageId({
          customIdCardId: embeddedCardMsgId,
          message: interaction.message,
        });
        const channelId = interaction.channel_id;
        if (!msgId) {
          await sendInteractionFollowup(appId, token, {
            content: "⚠️ 対象の定期募集カードを特定できませんでした。募集カード本体からエントリーをお願いします。",
            flags: 64,
          });
          return;
        }
        const isFromExternalNotice = msgId !== interaction.message.id;

        const [msgRes, playerRow, recruitment, emojiMap] = await Promise.all([
          fetch(`https://discord.com/api/v10/channels/${channelId}/messages/${msgId}`, {
            headers: { "Authorization": `Bot ${botToken}` },
            signal: AbortSignal.timeout(10_000),
          }),
          fetchPlayerRow(env, userId)
            // 読み込み失敗は undefined（未登録の null と区別し、🔰 を書き込まない）
            .catch((e) => { console.warn('join_periodic: 名簿取得に失敗:', e); return undefined; }),
          getRecruitmentByMessageId(env, msgId).catch(() => null),
          fetchGuildEmojiMap(env),
        ]);
        const lookupFailed = playerRow === undefined;

        if (!msgRes.ok) throw new Error("メッセージ取得失敗");
        const msg = await msgRes.json();
        if (!msg.embeds || msg.embeds.length === 0) throw new Error("Embedが見つかりません");
        if (isLegacyPeriodicCard(msg)) {
          await sendInteractionFollowup(appId, token, {
            content: "⚠️ この募集カードは旧形式のため、こちらからは参加を受け付けられません。\n同じチャンネルに投稿されている **土曜／日曜それぞれの募集カード** からエントリーをお願いします🙏",
            flags: 64,
          });
          return;
        }
        if (isClosedCard(msg)) {
          await sendInteractionFollowup(appId, token, {
            content: "⚠️ この募集はすでに受付終了しています。",
            flags: 64,
          });
          return;
        }

        let currentLines, activityAction = null, rankStr = '', lanePrefStr = '', nextLines, nextStatus, existingLine, prevPlayerMap = new Map();

        if (recruitment) {
          // ── DB駆動モード (SSoT: recruitment_participants) ──
          const userName = interaction.member?.nick || interaction.member?.user?.global_name || interaction.member?.user?.username || playerRow?.name || 'Unknown';
          const activeBefore = await fetchActiveParticipants(env, recruitment.id);
          const playerMapBefore = await fetchPlayerRowsMap(env, activeBefore.map((p) => p.discord_id));
          if (playerRow && !playerMapBefore.has(userId)) playerMapBefore.set(userId, playerRow);
          prevPlayerMap = playerMapBefore;
          currentLines = buildDisplayLinesFromDb(activeBefore, playerMapBefore, def, emojiMap);
          existingLine = currentLines.find((l) => l.includes(userMention));
          const existingParticipant = activeBefore.find((p) => p.discord_id === userId);

          if (participationStyle === 'interested') {
            if (existingParticipant) {
              await sendInteractionFollowup(appId, token, {
                content: 'ℹ️ すでに参加表明済みです（参加リストに入っています）。参加を取りやめる場合は「辞退」ボタンを押してください。',
                flags: 64,
              });
              return;
            }

            const currentStatus = computeDayStatus(currentLines, undefined, dayKey, { playerMap: playerMapBefore });
            if (currentStatus.isReady) {
              await sendInteractionFollowup(appId, token, {
                content: 'ℹ️ この募集はすでに開催確定済みです。参加したい場合は参加ボタンを押してください。',
                flags: 64,
              });
              return;
            }

            const toggleRes = await toggleInterestedUser(env, {
              recruitmentId: recruitment.id,
              discordId: userId,
              userName,
            });
            const interestedUsers = await fetchInterestedUsers(env, recruitment.id).catch(() => []);
            const targetEmbed = { ...msg.embeds[0] };
            applyDayCardState(targetEmbed, dayKey, currentLines, {
              playerMap: playerMapBefore,
              interestedCount: interestedUsers.length,
              portalUrl: getPortalUrl(env),
            });

            const [satTarget, sunTarget] = resolveWeekendTargets();
            const currentTarget = dayKey === 'sun' ? sunTarget : satTarget;
            const newContent = currentTarget ? buildRecruitmentContent(currentTarget, CONFIG.NOTIFICATION_ROLE_ID) : undefined;

            await sendDiscordMessage(`channels/${channelId}/messages/${msgId}`, botToken, "PATCH", {
              ...(newContent ? { content: newContent } : {}),
              embeds: [targetEmbed],
              components: buildDayRecruitComponents(dayKey),
              allowed_mentions: { roles: [] }
            });

            await sendInteractionFollowup(appId, token, {
              content: toggleRes.interested
                ? '⭐ **「気になる」に登録しました！**\n開催確定まであと2名以下になったタイミングでお知らせします（もう1回押すと解除できます）。'
                : '⭐ **「気になる」を解除しました。**',
              flags: 64,
            });
            return;
          }

          if (participationStyle === 'leave') {
            if (existingParticipant) {
              activityAction = 'LEAVE';
              try {
                await cancelParticipant(env, { recruitmentId: recruitment.id, discordId: userId });
              } catch (dbErr) {
                await notifyAdminError(env, dbErr, { action: 'join_periodic:cancelParticipant', msgId, userId });
                throw dbErr;
              }
            }
          } else {
            if (!existingParticipant) {
              activityAction = 'JOIN';
            } else if (existingParticipant.style !== participationStyle) {
              activityAction = 'SWITCH_STYLE';
            }
            try {
              await recordParticipant(env, {
                recruitmentId: recruitment.id,
                discordId: userId,
                userName,
                playerRow: lookupFailed ? null : playerRow,
                style: participationStyle,
                dayKey,
              });
              // 参加表明をしたら「👀 気になる」は自動解除
              await removeInterestedUser(env, { recruitmentId: recruitment.id, discordId: userId }).catch(() => {});
            } catch (dbErr) {
              await notifyAdminError(env, dbErr, { action: 'join_periodic:recordParticipant', msgId, userId });
              throw dbErr;
            }
          }

          // DBから最新アクティブ参加者を取得してカード本文を再生成
          const [activeAfter, interestedAfter] = await Promise.all([
            fetchActiveParticipants(env, recruitment.id),
            fetchInterestedUsers(env, recruitment.id).catch(() => []),
          ]);
          const playerMapAfter = await fetchPlayerRowsMap(env, activeAfter.map((p) => p.discord_id));
          if (playerRow && !playerMapAfter.has(userId)) playerMapAfter.set(userId, playerRow);
          nextLines = buildDisplayLinesFromDb(activeAfter, playerMapAfter, def, emojiMap);

          const targetEmbed = { ...msg.embeds[0] };
          const stateRes = applyDayCardState(targetEmbed, dayKey, nextLines, {
            playerMap: playerMapAfter,
            interestedCount: interestedAfter.length,
            portalUrl: getPortalUrl(env),
          });
          nextStatus = stateRes.status;

          const [satTarget, sunTarget] = resolveWeekendTargets();
          const currentTarget = dayKey === 'sun' ? sunTarget : satTarget;
          const newContent = currentTarget ? buildRecruitmentContent(currentTarget, CONFIG.NOTIFICATION_ROLE_ID) : undefined;

          await sendDiscordMessage(`channels/${channelId}/messages/${msgId}`, botToken, "PATCH", {
            ...(newContent ? { content: newContent } : {}),
            embeds: [targetEmbed],
            components: buildDayRecruitComponents(dayKey),
            allowed_mentions: { roles: [] }
          });

          // あと2名以下になったら「👀 気になる」登録者へ1回だけ通知（DM優先、失敗時のみチャンネルメンション）
          if (participationStyle !== 'leave' && !recruitment.interested_notified_at && interestedAfter.length > 0) {
            const notifyRemaining = getInterestedNotifyRemaining(dayKey, nextStatus);
            if (notifyRemaining !== null) {
              const acquired = await markInterestedNotified(env, recruitment.id).catch(() => false);
              if (acquired) {
                try {
                  const notifyResult = await notifyInterestedUsers({
                    botToken,
                    channelId,
                    msgId,
                    shortName: def.shortName,
                    notifyRemaining,
                    interestedUsers: interestedAfter,
                  });
                  const deliveredIds = new Set([
                    ...(notifyResult?.dmSentIds || []),
                    ...(notifyResult?.fallbackIds || []),
                  ]);
                  const failedIds = interestedAfter
                    .map((u) => u?.discord_id)
                    .filter((id) => id && !deliveredIds.has(id));
                  if (failedIds.length > 0 && deliveredIds.size === 0) {
                    // 全滅: 送信済みフラグを戻して次回の参加表明時に再送可能にし、管理者へ知らせる
                    await clearInterestedNotified(env, recruitment.id)
                      .catch((e) => console.warn('気になる通知フラグの解除に失敗:', e));
                    await notifyAdminError(
                      env,
                      new Error(`「⭐気になる」通知が全滅しました（DM・フォールバック投稿とも失敗、対象${failedIds.length}名）。送信済みフラグは解除済みです`),
                      { action: 'interested_notify:all_failed', msgId },
                    ).catch(() => {});
                  } else if (failedIds.length > 0) {
                    // 一部未達: フラグを戻すと届いた人へ再送になるため戻さず、アラートだけ出す
                    await notifyAdminError(
                      env,
                      new Error(`「⭐気になる」通知で一部未達です（未達${failedIds.length}名／対象${interestedAfter.length}名）`),
                      { action: 'interested_notify:partial_failed', msgId },
                    ).catch(() => {});
                  }
                } catch (e) {
                  console.warn('気になる通知の送信失敗:', e);
                  // 例外時は到達状況が不明なため、フラグを戻して再送可能にし管理者へ知らせる
                  await clearInterestedNotified(env, recruitment.id)
                    .catch((clearErr) => console.warn('気になる通知フラグの解除に失敗:', clearErr));
                  await notifyAdminError(env, e, { action: 'interested_notify:exception', msgId }).catch(() => {});
                }
              }
            }
          }

          if (playerRow) {
            const suffix = buildEntrySuffix(playerRow, def, emojiMap);
            rankStr = suffix.rankStr;
            lanePrefStr = suffix.lanePrefStr;
          }
          await syncPeriodicChannelTopic(env).catch(() => {});
        } else {
          if (participationStyle === 'interested') {
            await sendInteractionFollowup(appId, token, {
              content: '⚠️ この募集カードは旧形式のため「⭐ 気になる」機能を利用できません。',
              flags: 64,
            });
            return;
          }
          // ── フォールバック（DB未移行カード等） ──
          // カードの表示テキストが参加データなので「読む→書き戻す」の間に別の人が押すと、後から書いた方だけが残る。
          // 書き戻した後に読み直し、自分の操作が反映されていなければ最新のカードでやり直す（最大3回。2026-10-19）
          const applyOnce = async (m) => {
            const targetEmbed = { ...m.embeds[0] };

            const { expBadgeStr, rankStr: rStr, lanePrefStr: lStr, promotionPrefStr: pStr } = lookupFailed
              ? { expBadgeStr: '', rankStr: '', lanePrefStr: '', promotionPrefStr: '' }
              : buildEntrySuffix(playerRow, def, emojiMap);

            const entryLine = `- ${userMention}${styleBadge}${expBadgeStr}${rStr}${lStr}${pStr || ''}`;

            const curLines = readDayEntryLines(targetEmbed);
            const exLine = curLines.find((l) => l.includes(userMention));
            const nLines = curLines.filter((l) => !l.includes(userMention));

            let actAction = null;
            if (participationStyle === 'leave') {
              if (exLine) {
                actAction = 'LEAVE';
              }
            } else {
              if (!exLine) {
                actAction = 'JOIN';
                nLines.push(entryLine);
              } else if (!exLine.includes(styleBadge)) {
                actAction = 'SWITCH_STYLE';
                nLines.push(entryLine);
              }
            }

            const { lines: healedLines, playerMap } = await refreshEntryLines(env, nLines, def, emojiMap);
            if (playerRow && !playerMap.has(userId)) {
              playerMap.set(userId, playerRow);
            }
            const { status: nStatus } = applyDayCardState(targetEmbed, dayKey, healedLines, { playerMap, portalUrl: getPortalUrl(env) });

            const [satTarget, sunTarget] = resolveWeekendTargets();
            const currentTarget = dayKey === 'sun' ? sunTarget : satTarget;
            const newContent = currentTarget ? buildRecruitmentContent(currentTarget, CONFIG.NOTIFICATION_ROLE_ID) : undefined;

            await sendDiscordMessage(`channels/${channelId}/messages/${msgId}`, botToken, "PATCH", {
              ...(newContent ? { content: newContent } : {}),
              embeds: [targetEmbed],
              components: buildDayRecruitComponents(dayKey),
              allowed_mentions: { roles: [] }
            });
            return { currentLines: curLines, activityAction: actAction, rankStr: rStr, lanePrefStr: lStr, nextLines: nLines, nextStatus: nStatus, existingLine: exLine, playerMap };
          };

          const fetchCard = async () => {
            const r = await fetch(`https://discord.com/api/v10/channels/${channelId}/messages/${msgId}`, {
              headers: { "Authorization": `Bot ${botToken}` },
              signal: AbortSignal.timeout(10_000),
            });
            if (!r.ok) throw new Error("メッセージ取得失敗");
            const m = await r.json();
            if (!m.embeds || m.embeds.length === 0) throw new Error("Embedが見つかりません");
            return m;
          };

          const wantPresent = participationStyle !== 'leave';
          const res = await applyOnce(msg);
          currentLines = res.currentLines;
          activityAction = res.activityAction;
          rankStr = res.rankStr;
          lanePrefStr = res.lanePrefStr;
          nextLines = res.nextLines;
          nextStatus = res.nextStatus;
          existingLine = res.existingLine;
          prevPlayerMap = res.playerMap || new Map();

          for (let attempt = 0; attempt < 2; attempt++) {
            await new Promise((r) => setTimeout(r, 400 + Math.floor(Math.random() * 600)));
            const latest = await fetchCard();
            const present = readDayEntryLines({ ...latest.embeds[0] }).some((l) => l.includes(userMention));
            if (present === wantPresent) break;
            console.warn(`join_periodic: 同時押しで ${userId} の操作が消えたためやり直し (${attempt + 1})`);
            const retryRes = await applyOnce(latest);
            currentLines = retryRes.currentLines;
            activityAction = retryRes.activityAction;
            rankStr = retryRes.rankStr;
            lanePrefStr = retryRes.lanePrefStr;
            nextLines = retryRes.nextLines;
            nextStatus = retryRes.nextStatus;
            existingLine = retryRes.existingLine;
            prevPlayerMap = retryRes.playerMap || new Map();
          }
        }

        // ⑭ 開催確定後の辞退は Pity（希望レーン優先権）をリセットする（2026-10-16 配線。
        // TODO では「完了」扱いだったが未実装だった）。「確定」は辞退前のカードが開催確定(isReady)だったか。
        if (activityAction === 'LEAVE' && playerRow && computeDayStatus(currentLines, DAY_CAPACITY, dayKey, { playerMap: prevPlayerMap }).isReady) {
          try {
            await fetchSupabase(env, 'ktm_players', `discord_id=eq.${userId}`, 'PATCH', { pity: 0 });
            await sendInteractionFollowup(appId, token, {
              content: 'ℹ️ 開催確定後の辞退のため、希望レーンの優先権（Pity）を0に戻しました。',
              flags: 64,
            });
          } catch (pityErr) {
            console.warn('Pity reset on confirmed leave failed:', pityErr);
          }
        }

        // 監査ログを記録（管理者向け履歴）
        if (activityAction) {
          const userName = interaction.member?.nick || interaction.member?.user?.global_name || interaction.member?.user?.username || playerRow?.name || 'Unknown';
          recordRecruitmentActivity(env, {
            messageId: msgId,
            recruitmentType: dayKey === 'sun' ? 'periodic_sun' : 'periodic_sat',
            channelId,
            userId,
            userName,
            action: activityAction,
            style: participationStyle === 'leave' ? null : participationStyle,
            metadata: {
              rank: rankStr.trim(),
              lanePref: lanePrefStr.trim()
            }
          }).catch((e) => console.warn('Activity log error:', e));

          // 土曜×中初級帯: 格上設定の明示と変更導線（既存プロフィール未設定案内と統合）
          // 上位帯・日曜・辞退・スタイル変更時は出さない
          if (activityAction === 'JOIN') {
            const portalUrl = getPortalUrl(env);
            const tierNotice = buildJoinTierPrefNotice({ dayKey, playerRow, msgId, portalUrl });
            if (tierNotice) {
              sendInteractionFollowup(appId, token, {
                ...tierNotice,
                flags: 64,
              }).catch((e) => console.warn('Tier pref notice error:', e));
            } else {
              const hasLanePref = hasPlayerLanePref(playerRow);
              const hasHigherPref = playerRow?.allow_higher !== null && playerRow?.allow_higher !== undefined;

              if (!playerRow || !hasLanePref || !hasHigherPref) {
                sendInteractionFollowup(appId, token, {
                  content: `💡 **【プロフィール設定のお願い】**\nまだ希望レーンや格上対面の設定が完了していません。\nチーム分けで希望を最大限反映できるよう、事前にポータルのマイページから設定をお願いします✨\n🔗 [マイページで設定する](${portalUrl}/mypage)`,
                  flags: 64,
                }).catch((e) => console.warn('Profile unset notice error:', e));
              }
            }
          }
        }

        // ★ あと1名になった瞬間に促進の返信を自動投稿
        // 土曜はロビー（帯）と合同1卓を名指しし、日曜は従来どおり全体の表記
        const prevStatus = computeDayStatus(currentLines, DAY_CAPACITY, dayKey, { playerMap: prevPlayerMap });
        let promptContent = null;

        if (dayKey === 'sun') {
          const prevM1JustOne = prevStatus.breakdown?.match1Remaining === 1;
          const nextM1JustOne = nextStatus.breakdown?.match1Remaining === 1;
          if (nextM1JustOne && (!existingLine || !prevM1JustOne)) {
            promptContent = `🔥 **【${def.shortName}: 第1試合があと1名で開催確定！】** 21:00からの開幕戦にエントリーしませんか？✨`;
          } else if (nextStatus.breakdown?.match2Remaining === 1 && nextStatus.breakdown?.isMatch1Ready && prevStatus.breakdown?.match2Remaining !== 1) {
            promptContent = `🔥 **【${def.shortName}: 第2試合があと1名で10名到達！】** 2戦目からの途中合流で参加しませんか？✨`;
          } else if (nextStatus.remaining === 1 && (!existingLine || prevStatus.remaining !== 1)) {
            promptContent = `🔥 **【${def.shortName}: あと1名で開催確定！】** どなたか最後の1枠で参加しませんか？✨`;
          }
        } else {
          // 土曜（2ロビー制 + 案A合同1卓）
          const highM1JustOne = nextStatus.high?.match1Remaining === 1 && (!existingLine || prevStatus.high?.match1Remaining !== 1);
          const lowM1JustOne = nextStatus.low?.match1Remaining === 1 && (!existingLine || prevStatus.low?.match1Remaining !== 1);
          const combinedJustOne = !nextStatus.isReady && nextStatus.combined?.bestShortfall === 1 && (!existingLine || prevStatus.combined?.bestShortfall !== 1);

          if (highM1JustOne && lowM1JustOne) {
            promptContent = `🔥 **【${def.shortName}: 上位帯・中初級帯ともにあと1名で開催確定！】** 21:00からの開幕戦にエントリーしませんか？✨`;
          } else if (highM1JustOne) {
            promptContent = `🔥 **【${def.shortName}: 上位帯ロビーがあと1名で開催確定！】** 21:00からの開幕戦にエントリーしませんか？✨`;
          } else if (lowM1JustOne) {
            promptContent = `🔥 **【${def.shortName}: 中初級帯ロビーがあと1名で開催確定！】** 21:00からの開幕戦にエントリーしませんか？✨`;
          } else if (combinedJustOne) {
            const baseLabel = nextStatus.combined?.bestBase === 'lower' ? '中初級ベース' : '上位ベース';
            promptContent = `🔥 **【${def.shortName}: あと1名で合同1卓（${baseLabel}）開催確定！】** 21:00からの開幕戦にエントリーしませんか？✨`;
          } else if (nextStatus.high?.match2Remaining === 1 && nextStatus.high?.isMatch1Ready && prevStatus.high?.match2Remaining !== 1) {
            promptContent = `🔥 **【${def.shortName}: 上位帯の第2試合があと1名で10名到達！】** 2戦目からの途中合流で参加しませんか？✨`;
          } else if (nextStatus.low?.match2Remaining === 1 && nextStatus.low?.isMatch1Ready && prevStatus.low?.match2Remaining !== 1) {
            promptContent = `🔥 **【${def.shortName}: 中初級帯の第2試合があと1名で10名到達！】** 2戦目からの途中合流で参加しませんか？✨`;
          } else if (nextStatus.high?.remaining === 1 && (!existingLine || prevStatus.high?.remaining !== 1)) {
            promptContent = `🔥 **【${def.shortName}: 上位帯ロビーがあと1名で開催確定！】** どなたか最後の1枠で参加しませんか？✨`;
          } else if (nextStatus.low?.remaining === 1 && (!existingLine || prevStatus.low?.remaining !== 1)) {
            promptContent = `🔥 **【${def.shortName}: 中初級帯ロビーがあと1名で開催確定！】** どなたか最後の1枠で参加しませんか？✨`;
          }
        }

        if (promptContent) {
          await cleanupOldReminderMessages(env, channelId);
          await sendDiscordMessage(`channels/${channelId}/messages`, botToken, "POST", {
            content: promptContent,
            message_reference: { message_id: msgId, fail_if_not_exists: false }
          }).catch((e) => console.warn("あと1名リマインドの送信失敗:", e));
        }

        // 土曜カスタムが未確定→開催確定（中初級ベース or 中初級帯単独）になった瞬間を強調通知
        const lowerConfirmedNow =
          dayKey === 'sat' &&
          participationStyle !== 'leave' &&
          !prevStatus.isReady &&
          nextStatus.isReady &&
          (nextStatus.combined?.mode === 'COMBINED_LOWER' ||
            nextStatus.combined?.mode === 'COMBINED_MATCH2_LOWER' ||
            nextStatus.low?.isReady);
        if (lowerConfirmedNow) {
          await cleanupOldReminderMessages(env, channelId);
          const recentMsgs = await fetch(`https://discord.com/api/v10/channels/${channelId}/messages?limit=15`, {
            headers: { Authorization: `Bot ${botToken}` },
            signal: AbortSignal.timeout(10_000),
          }).then((r) => (r.ok ? r.json() : [])).catch(() => []);
          const alreadyPosted = (Array.isArray(recentMsgs) ? recentMsgs : []).some(
            (m) => m.author?.bot && String(m.content || '').includes(`【${def.shortName}：中初級`)
          );
          if (!alreadyPosted) {
            const isLowSolo = Boolean(nextStatus.low?.isReady);
            const isM2 = nextStatus.combined?.mode === 'COMBINED_MATCH2_LOWER';
            const confirmContent = isLowSolo
              ? `🎉 🍀 **【${def.shortName}：中初級帯ロビー 開催決定！】**\n10名揃ったため開催が確定しました！（上位帯ロビーも引き続き募集中✨）`
              : `🎉 🍀 **【${def.shortName}：中初級ベースで${isM2 ? '第2戦から' : ''}開催決定！】**\n10名揃ったため開催が確定しました！（各帯10名で2部屋開催のため引き続き参加歓迎✨）`;
            await sendDiscordMessage(`channels/${channelId}/messages`, botToken, "POST", {
              content: confirmContent,
              embeds: [buildLowerBandConfirmedEmbed({ isCombined: !isLowSolo, isMatch2: isM2 })],
              message_reference: { message_id: msgId, fail_if_not_exists: false },
            }).catch((e) => console.warn("中初級ベース開催決定通知の送信失敗:", e));
          }
        }

        // 20:00 助っ人急募など別メッセージのボタンから押された場合は、更新先の本体カードが
        // 画面上部に離れているため、完了したことが分かるよう本人にのみフィードバックを返す
        if (isFromExternalNotice && participationStyle !== 'leave') {
          await sendInteractionFollowup(appId, token, {
            content: `✅ **${def.shortName}** に **${styleBadge.trim()}** でエントリーしました！募集カードに反映されています✨`,
            flags: 64,
          }).catch((e) => console.warn("助っ人エントリー完了通知の送信失敗:", e));
        }
      } catch (err) {
        console.error("join_periodic error:", err);
        // ⚠️ このcatchが2026-09-26〜09-29の間、computeDayStatus の ReferenceError を
        // 3日間握りつぶしていた（「あと1名で開催確定」促進が一度も出なかった）。
        // 参加者一覧のPATCHは例外より前で成功するため、外から見ると正常に見えてしまう。
        // 同じ見落としを防ぐため管理者へ通知する。
        await notifyAdminError(env, err, { action: 'join_periodic(定期カスタムの参加ボタン)', customId });
      }
    })());

    // 自分にだけ見えるメッセージを出さず、静かにコンポーネントのみリアルタイム更新
    return Response.json({ type: 6 });
  }

  if (customId.startsWith('proxy_add_init:')) {
    const ownerId = customId.split(':')[1];
    if (userId !== ownerId) return Response.json({ type: 4, data: { content: "⚠️ 募集主のみ代理追加が可能です。", flags: 64 } });
    return Response.json({
      type: 4, data: {
        content: "📋 **追加したいメンバーを選択してください**", flags: 64,
        components: [{ type: 1, components: [{ type: 5, custom_id: `proxy_add_submit:${ownerId}:${interaction.message.id}`, placeholder: "ユーザーを選択...", min_values: 1, max_values: 5 }] }]
      }
    });
  }

  if (customId.startsWith('proxy_add_submit:')) {
    const [,, origMsgId] = customId.split(':');
    const targetUserIds = interaction.data.values || [];
    const resolvedUsers = interaction.data.resolved?.users || {};
    
    // タイムアウト回避のため、重い処理は ctx.waitUntil に逃がす
    ctx.waitUntil((async () => {
      try {
        const [msgRes, recruitment, emojiMap] = await Promise.all([
          fetch(`https://discord.com/api/v10/channels/${interaction.channel_id}/messages/${origMsgId}`, {
            headers: { "Authorization": `Bot ${botToken}` },
            signal: AbortSignal.timeout(10_000),
          }),
          getRecruitmentByMessageId(env, origMsgId).catch(() => null),
          fetchGuildEmojiMap(env),
        ]);
        if (!msgRes.ok) throw new Error("元メッセージの取得に失敗しました。");
        
        const origMsg = await msgRes.json();
        const metadata = parseMessageData(origMsg);
        let prevJoinedCount = (metadata.joined || []).length;
        let addedIds = [];

        if (recruitment) {
          // ── DB駆動モード (SSoT: recruitment_participants) ──
          // 次回の参加/辞退ボタン押下時に DB から再構築されて代理追加者が消えないよう台帳へ同期する
          const activeBefore = await fetchActiveParticipants(env, recruitment.id);
          const existingJoinedIds = activeBefore
            .filter((p) => p.style !== 'spectator')
            .map((p) => p.discord_id);
          prevJoinedCount = existingJoinedIds.length;
          addedIds = selectProxyAddTargets(targetUserIds, existingJoinedIds, metadata.maxCount);

          if (addedIds.length > 0) {
            const targetPlayerMap = await fetchPlayerRowsMap(env, addedIds).catch(() => new Map());
            for (const tId of addedIds) {
              const tName = resolvedUsers[tId]?.global_name || resolvedUsers[tId]?.username || "Unknown";
              const playerRow = targetPlayerMap.get(tId) || null;
              try {
                await recordParticipant(env, {
                  recruitmentId: recruitment.id,
                  discordId: tId,
                  userName: tName,
                  playerRow,
                  style: 'full',
                  dayKey: 'all',
                  lobby: 'all',
                  primaryLane: null,
                });
              } catch (dbErr) {
                await notifyAdminError(env, dbErr, { action: 'proxy_add_submit:recordParticipant', origMsgId, userId, targetUserId: tId });
                throw dbErr;
              }
            }

            const activeAfter = await fetchActiveParticipants(env, recruitment.id);
            const playerMap = await fetchPlayerRowsMap(env, activeAfter.map((p) => p.discord_id));
            Object.assign(metadata, rebuildAdhocMetadataFromDb(metadata, activeAfter, playerMap));
          }
        } else {
          // フォールバック（DB未移行カード）
          addedIds = selectProxyAddTargets(targetUserIds, metadata.joined, metadata.maxCount);
          for (const tId of addedIds) {
            metadata.joined.push(tId);
            metadata.names[tId] = resolvedUsers[tId]?.global_name || resolvedUsers[tId]?.username || "Unknown";
            metadata.spectating = (metadata.spectating || []).filter((id) => id !== tId);
          }
        }

        if (addedIds.length === 0) {
          await sendInteractionFollowup(appId, token, {
            content: "ℹ️ 選択されたメンバーはすでに参加済み、または定員に達しているため追加できませんでした。",
            flags: 64,
          });
          return;
        }

        const isJustReachedFull =
          prevJoinedCount < metadata.maxCount &&
          metadata.joined.length >= metadata.maxCount;
        const closingMessage = isJustReachedFull
          ? ((metadata.mode === 'ノーマル' || metadata.mode === 'ARAM')
            ? "\n🚨 **定員に達しました。対戦準備を開始してください！**"
            : "\n🚨 **定員に達したため締め切りました。ポータル画面からチーム分けを行ってください。**")
          : "";

        await sendDiscordMessage(`channels/${interaction.channel_id}/messages/${origMsgId}`, botToken, "PATCH", {
          content: createMessageContent(metadata) + closingMessage,
          embeds: [createRecruitEmbed(metadata, undefined, emojiMap)],
          components: createRecruitButtons(metadata, getPortalUrl(env)),
        });

        // 代理追加ログの記録（実際に追加されたメンバーのみ）
        for (const tId of addedIds) {
          const tName = resolvedUsers[tId]?.global_name || resolvedUsers[tId]?.username || "Unknown";
          recordRecruitmentActivity(env, {
            messageId: origMsgId,
            recruitmentType: 'spontaneous',
            channelId: interaction.channel_id,
            userId: tId,
            userName: tName,
            action: 'PROXY_ADD',
            metadata: { addedBy: userId }
          }).catch(() => {});
        }

        // 代理追加で満員成立した際の後処理（報酬・DB終了・確定メンション・入口パネル再投稿）
        if (isJustReachedFull) {
          await fetchPortalAPI(env, '/api/bet/recruit-reward', {
            recruitmentMessageId: origMsgId,
            mode: metadata.mode,
            ownerDiscordId: metadata.owner,
            ownerName: metadata.names[metadata.owner],
            joinedDiscordIds: metadata.joined,
            joinedNames: metadata.joined.map((id) => metadata.names[id]).filter(Boolean),
          }).catch((rewardErr) => console.warn('ProxyAdd recruit reward API error:', rewardErr));

          if (metadata.mode === 'ノーマル' || metadata.mode === 'ARAM') {
            await markRecruitmentStatus(env, origMsgId, 'closed').catch(() => {});
          }

          const notifyIds = [...new Set([metadata.owner, ...metadata.joined])].filter(Boolean).slice(0, 100);
          const mentions = notifyIds.map((id) => `<@${id}>`).join(" ");
          await sendDiscordMessage(`channels/${interaction.channel_id}/messages`, botToken, "POST", {
            content: `⚔️ **メンバー確定！** 対戦準備を開始してください。\n通知: ${mentions}`,
            allowed_mentions: { users: notifyIds },
            message_reference: { message_id: origMsgId, fail_if_not_exists: false },
          }).catch((e) => console.error("ProxyAdd メンバー確定通知の送信に失敗:", e));

          await refreshRecruitEntryPanel(env).catch(() => {});
        }

        // 完了通知（フォローアップ）
        await sendInteractionFollowup(appId, token, { content: `✅ <@${userId}> がメンバーを ${addedIds.length} 名追加しました。`, flags: 0 });
      } catch (err) {
        console.error("ProxyAdd Error:", err);
        await sendInteractionFollowup(appId, token, { content: `❌ **エラー**: ${err.message}`, flags: 64 });
      }
    })());

    // 即座にレスポンスを返す (type: 7 は現在操作している ephemeral メッセージを更新/消去する)
    return Response.json({ type: 7, data: { content: "⌛ メンバーを追加処理中です...", components: [] } });
  }


  return undefined;
}
