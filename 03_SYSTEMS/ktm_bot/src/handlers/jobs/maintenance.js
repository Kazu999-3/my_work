import { CONFIG, getPortalUrl } from '../../config.js';
import { fetchWithRetry } from '../../utils/api.js';
import { fetchSupabase } from '../../utils/supabase.js';
import { parseMessageData, parseStartTime } from '../../utils/helpers.js';
import { markRecruitmentStatus } from '../../utils/recruitPermission.js';
import { fetchRecentBotMessages, isClosedCard, markTitleClosed } from './periodicCards.js';
import { refreshRecruitEntryPanel } from '../../utils/recruitEntryPanel.js';
import { createMessageContent, createRecruitButtons, createRecruitEmbed } from '../../ui/embeds.js';
import {
  getRecruitmentByMessageId,
  fetchActiveParticipants,
  fetchPlayerRowsMap,
  rebuildAdhocMetadataFromDb,
} from '../../utils/recruitmentLedger.js';

export const ADHOC_EXPIRE_AFTER_MS = 3 * 60 * 60 * 1000;

/**
 * 都度募集カードの期限切れ時刻（ミリ秒）を算出する純粋関数。
 * 開始予定時刻（recruitments.start_at）があれば「開始予定 + 3時間」、
 * 「今から」や解釈できない場合は「投稿時刻（message.timestamp）+ 3時間」を返す。
 */
export function resolveAdhocExpireTargetMs(message, recruitmentRow) {
  if (recruitmentRow?.start_at) {
    const startMs = Date.parse(recruitmentRow.start_at);
    if (Number.isFinite(startMs)) {
      return startMs + ADHOC_EXPIRE_AFTER_MS;
    }
  }
  const createdMs = new Date(message?.timestamp || 0).getTime();
  return createdMs + ADHOC_EXPIRE_AFTER_MS;
}

/** 満員で成立済みの募集カードか（自動クローズ対象外） */
export function isFullAdhocCard(message, embed) {
  const title = embed?.title || '';
  if (title.includes('メンバー確定') || title.includes('出発準備完了')) {
    return true;
  }
  try {
    const meta = parseMessageData(message);
    if (Array.isArray(meta?.joined) && meta.maxCount && meta.joined.length >= meta.maxCount) {
      return true;
    }
  } catch {}
  return false;
}

/**
 * 開始予定時刻（「今から」または解釈不能時は投稿時刻）から3時間以上経過した
 * 未満員の都度募集カードを静かに受付終了にし、1件以上終了したら末尾パネルを再投稿する（通知なし）。
 */
export async function cleanupStaleAdhocRecruitments(env, now = new Date()) {
  try {
    const channelId = CONFIG.RECRUIT_CHANNEL_ID || CONFIG.PERIODIC_RECRUIT_CHANNEL_ID;
    if (!channelId) return 0;
    const recent = await fetchRecentBotMessages(env, channelId);
    const nowMs = now.getTime();

    const candidates = recent.slice(0, 10).filter((m) => {
      const embed = m.embeds?.[0];
      if (!embed || isClosedCard(m)) return false;
      const title = embed.title || '';
      if (
        title.includes('土曜・実力均等カスタム')
        || title.includes('土曜・本戦カスタム')
        || title.includes('日曜・お祭りカスタム')
        || title.includes('募集を立てる')
      ) {
        return false;
      }
      if (isFullAdhocCard(m, embed)) return false;
      return true;
    });

    if (candidates.length === 0) return 0;

    const recMap = new Map();
    try {
      const idsStr = candidates.map((m) => `"${m.id}"`).join(',');
      const recRows = await fetchSupabase(
        env,
        'recruitments',
        `discord_message_id=in.(${idsStr})&select=discord_message_id,start_at`
      );
      for (const r of recRows || []) {
        if (r.discord_message_id) recMap.set(String(r.discord_message_id), r);
      }
    } catch (e) {
      console.warn('[AutoClose] recruitments.start_at の取得に失敗（投稿時刻基準へフォールバック）:', e?.message || e);
    }

    let closedCount = 0;
    for (const m of candidates) {
      const embed = m.embeds[0];
      const expireAtMs = resolveAdhocExpireTargetMs(m, recMap.get(String(m.id)));
      if (nowMs >= expireAtMs) {
        const closedEmbed = {
          ...embed,
          title: markTitleClosed(embed.title || ''),
          color: 0x7f8c8d,
        };
        await fetchWithRetry(`https://discord.com/api/v10/channels/${m.channel_id || channelId}/messages/${m.id}`, {
          method: 'PATCH',
          headers: { 'Authorization': `Bot ${env.DISCORD_TOKEN}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ embeds: [closedEmbed], components: [] }),
        }).catch(() => {});
        await markRecruitmentStatus(env, m.id, 'closed').catch(() => {});
        closedCount += 1;
        console.log(`[AutoClose] 開始予定/投稿から3時間経過した募集 ${m.id} を静かに受付終了にしました`);
      }
    }

    if (closedCount > 0) {
      await refreshRecruitEntryPanel(env).catch(() => {});
    }
    return closedCount;
  } catch (e) {
    console.warn('[AutoClose] アドホック募集の自動クローズに失敗:', e);
    return 0;
  }
}

/**
 * 誤って自動クローズされた未成立の都度募集カードを復元（タイトル・ボタン復元＋台帳 open 化）する。
 */
export async function reopenAdhocRecruitment(env, { messageId = null } = {}) {
  const channelId = CONFIG.RECRUIT_CHANNEL_ID || CONFIG.PERIODIC_RECRUIT_CHANNEL_ID;
  const botToken = env?.DISCORD_TOKEN || env?.DISCORD_BOT_TOKEN;
  if (!channelId || !botToken) {
    return { ok: false, error: 'missing channelId or DISCORD_TOKEN' };
  }

  let targetMsg = null;
  if (messageId) {
    const res = await fetchWithRetry(`https://discord.com/api/v10/channels/${channelId}/messages/${messageId}`, {
      headers: { Authorization: `Bot ${botToken}` },
    });
    if (!res.ok) {
      return { ok: false, error: `message fetch failed: ${res.status}` };
    }
    targetMsg = await res.json();
  } else {
    const recent = await fetchRecentBotMessages(env, channelId);
    targetMsg = recent.find((m) => {
      const embed = m.embeds?.[0];
      if (!embed || !isClosedCard(m)) return false;
      const title = embed.title || '';
      if (
        title.includes('土曜・実力均等カスタム')
        || title.includes('土曜・本戦カスタム')
        || title.includes('日曜・お祭りカスタム')
        || title.includes('募集を立てる')
      ) {
        return false;
      }
      return !isFullAdhocCard(m, embed);
    }) || null;
  }

  if (!targetMsg) {
    return { ok: false, error: 'target closed adhoc recruitment not found' };
  }

  const metadata = parseMessageData(targetMsg);
  const recruitment = await getRecruitmentByMessageId(env, targetMsg.id).catch(() => null);
  if (recruitment) {
    const active = await fetchActiveParticipants(env, recruitment.id).catch(() => []);
    if (active.length > 0) {
      const pMap = await fetchPlayerRowsMap(env, active.map((p) => p.discord_id)).catch(() => new Map());
      Object.assign(metadata, rebuildAdhocMetadataFromDb(metadata, active, pMap));
    }
  }

  const patchRes = await fetchWithRetry(`https://discord.com/api/v10/channels/${channelId}/messages/${targetMsg.id}`, {
    method: 'PATCH',
    headers: { Authorization: `Bot ${botToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      content: createMessageContent(metadata),
      embeds: [createRecruitEmbed(metadata)],
      components: createRecruitButtons(metadata, getPortalUrl(env)),
    }),
  });

  if (!patchRes.ok) {
    return { ok: false, error: `discord patch failed: ${patchRes.status}`, messageId: targetMsg.id };
  }

  const nextStartAt = parseStartTime(metadata.time);
  await fetchSupabase(
    env,
    'recruitments',
    `discord_message_id=eq.${targetMsg.id}`,
    'PATCH',
    {
      status: 'open',
      start_at: nextStartAt,
      updated_at: new Date().toISOString(),
    }
  ).catch((e) => console.warn('[ReopenAdhoc] DB更新警告:', e));

  return {
    ok: true,
    messageId: targetMsg.id,
    channelId,
    mode: metadata.mode,
    time: metadata.time,
    joinedCount: (metadata.joined || []).length,
    maxCount: metadata.maxCount,
    startAt: nextStartAt,
  };
}
