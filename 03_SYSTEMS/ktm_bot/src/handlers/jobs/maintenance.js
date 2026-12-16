import { CONFIG } from '../../config.js';
import { fetchWithRetry } from '../../utils/api.js';
import { fetchSupabase } from '../../utils/supabase.js';
import { parseMessageData } from '../../utils/helpers.js';
import { markRecruitmentStatus } from '../../utils/recruitPermission.js';
import { fetchRecentBotMessages, isClosedCard, markTitleClosed } from './periodicCards.js';
import { refreshRecruitEntryPanel } from '../../utils/recruitEntryPanel.js';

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
