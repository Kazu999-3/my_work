import { CONFIG, getPortalUrl } from '../../../config.js';
import { fetchWithRetry, sendDirectMessage, fetchPortalAPI } from '../../../utils/api.js';
import { notifyAdminError, notifyAdminNotice } from '../../../utils/alert.js';
import { fetchSupabase } from '../../../utils/supabase.js';
import { recordRecruitmentActivity } from '../../../utils/recruitmentAudit.js';
import { extractDiscordId, normalizeTierPromotionPref, BAND_BOUNDARY_MMR } from '../../../utils/recruitmentStatus.js';
import { KTM_RULE_COPY } from '../../../../../../shared/ktm_rules_copy.mjs';

/** 合同卓（上位ベース）確定時の繰り上げ対象中初級ユーザーを抽出する */
export function extractCombinedPromotedTargets(combined, playerMap) {
  if (!combined) return [];
  const rawLines =
    combined.mode === 'COMBINED_UPPER'
      ? (combined.m1?.promotableLowLines || [])
      : combined.mode === 'COMBINED_MATCH2_UPPER'
        ? (combined.m2?.promotableLowLines || [])
        : [];
  const seen = new Set();
  const targets = [];
  for (const line of rawLines) {
    const userId = extractDiscordId(line);
    if (!userId || seen.has(userId)) continue;
    seen.add(userId);
    const p = playerMap ? (typeof playerMap.get === 'function' ? playerMap.get(userId) : playerMap[userId]) : null;
    targets.push({
      userId,
      userName: p?.name || 'Unknown',
    });
  }
  return targets;
}

export function buildCombinedPromoteDmContent() {
  return [
    '📢 **【土曜・実力均等カスタム】合同1卓（上位ベース）開催のお知らせ**',
    '',
    '本日20:00の判定で、上位帯＋中初級帯からの繰り上げによる**合同1卓**での開催が確定しました。',
    '・チーム分けでは、**対面が同等レベルになるよう運営が個別調整**を行います。',
    KTM_RULE_COPY.upgradeDmDeclineNote,
  ].join('\n');
}


/**
 * 個別通知を DM 優先で送り、DM拒否・失敗時は本人の個別案内チャンネル
 * （Portal /api/bot/member-channel-message）へフォールバックする（2026-12-24 決定事項10）。
 * 両方失敗した場合は管理者へアラートし delivered:false を返す。
 * 呼び出し側は delivered:true のときだけ送信済み記録を残すこと
 * （記録を先に書くと、届いていないのに再送もされない「無言欠落」になる）。
 * @returns {Promise<{delivered: boolean, via: 'dm'|'member-channel'|null}>}
 */
export async function deliverDmOrMemberChannel(env, {
  userId,
  payload,
  actionLabel,
  sendDmFn = sendDirectMessage,
  fetchPortalApiFn = fetchPortalAPI,
  notifyAdminErrorFn = notifyAdminError,
}) {
  const body = typeof payload === 'string' ? { content: payload } : (payload || {});
  let dmError = null;
  try {
    // sendDirectMessage は DM拒否時に throw せず false を返す
    const dmOk = await sendDmFn(env?.DISCORD_TOKEN, userId, body);
    if (dmOk) return { delivered: true, via: 'dm' };
    dmError = new Error('DM送信が拒否されました（DM受付OFF等）');
  } catch (e) {
    dmError = e;
  }
  console.warn(`[EventNotify] ${actionLabel} DM送信失敗 (${userId})、個別案内チャンネルへフォールバック:`, dmError?.message || dmError);

  try {
    const result = await fetchPortalApiFn(env, '/api/bot/member-channel-message', {
      discordId: String(userId),
      content: body.content,
      // 感想DMのワンクリックボタン等、components がある場合はそのまま送る
      ...(body.components ? { components: body.components } : {}),
    });
    // Portal応答は { ok: true, sent: boolean } で、ok はAPI受付成功の意味しかない。
    // 実際に届いたかは sent のみで判定する（sent:false を成功と誤認しない）
    if (result?.sent === true) {
      return { delivered: true, via: 'member-channel' };
    }
    throw new Error(`個別案内チャンネル送信が成功応答ではありませんでした: ${JSON.stringify(result)?.slice(0, 200)}`);
  } catch (fallbackErr) {
    console.warn(`[EventNotify] ${actionLabel} 個別案内チャンネル送信も失敗 (${userId}):`, fallbackErr?.message || fallbackErr);
    await notifyAdminErrorFn(
      env,
      new Error(`${actionLabel}のDM・個別案内チャンネル送信に両方失敗しました (userId: ${userId}): ${fallbackErr?.message || fallbackErr}`),
      { action: `${actionLabel}:dm_fallback_failed`, userId: String(userId) },
    ).catch(() => {});
    return { delivered: false, via: null };
  }
}

/**
 * 合同卓（上位ベース）確定時、繰り上げ対象の中初級参加者へ個別DM送信＆監査ログ記録を行う。
 * recruitment_activity_logs の COMBINED_PROMOTE 記録で冪等に重複防止する。
 */
export async function notifyAndLogCombinedPromotions(env, {
  messageId,
  channelId,
  combined,
  playerMap,
  fetchSupabaseFn = fetchSupabase,
  sendDmFn = sendDirectMessage,
  recordActivityFn = recordRecruitmentActivity,
  fetchPortalApiFn = fetchPortalAPI,
  notifyAdminErrorFn = notifyAdminError,
}) {
  const targets = extractCombinedPromotedTargets(combined, playerMap);
  if (targets.length === 0) return { notified: 0, skipped: 0 };

  const msgKey = String(messageId || '');
  const alreadySentIds = new Set();
  if (msgKey && env?.SUPABASE_URL) {
    try {
      const existing = await fetchSupabaseFn(
        env,
        'recruitment_activity_logs',
        `message_id=eq.${encodeURIComponent(msgKey)}&action=eq.COMBINED_PROMOTE&select=user_id`,
        'GET',
      );
      if (Array.isArray(existing)) {
        for (const row of existing) {
          if (row?.user_id) alreadySentIds.add(String(row.user_id));
        }
      }
    } catch (e) {
      console.warn('[Check2000] 繰り上げ通知の既送信チェックに失敗（続行）:', e);
    }
  }

  const dmContent = buildCombinedPromoteDmContent();
  let notified = 0;
  let skipped = 0;

  for (const target of targets) {
    if (alreadySentIds.has(target.userId)) {
      skipped++;
      continue;
    }

    // 送信成功後に記録する（先に記録するとDM拒否時に無言欠落になる）。
    // 両方失敗した場合は記録せず、次回再送可能にする（アラートは helper 側）。
    const delivery = await deliverDmOrMemberChannel(env, {
      userId: target.userId,
      payload: dmContent,
      actionLabel: '合同卓繰り上げ通知',
      sendDmFn,
      fetchPortalApiFn,
      notifyAdminErrorFn,
    });
    if (!delivery.delivered) continue;

    await recordActivityFn(env, {
      messageId: msgKey || 'unknown',
      recruitmentType: 'periodic_sat',
      channelId,
      userId: target.userId,
      userName: target.userName,
      action: 'COMBINED_PROMOTE',
      style: null,
      metadata: {
        mode: combined.mode,
        promoted: true,
        dm_notified: delivery.via === 'dm',
        delivery_via: delivery.via,
      },
    });
    notified++;
  }

  return { notified, skipped };
}

export function buildCombinedFollowupDmPayload(msgId) {
  const safeMsgId = String(msgId || 'unknown');
  return {
    content: [
      '📝 **昨日の合同卓（土曜・実力均等カスタム）お疲れ様でした！**',
      '対面バランスや雰囲気はどうでしたか？（今後の調整改善のため、1タップで教えていただけると嬉しいです）',
    ].join('\n'),
    components: [
      {
        type: 1,
        components: [
          { type: 2, label: 'ちょうどよかった', style: 3, custom_id: `combined_feedback:${safeMsgId}:good` },
          { type: 2, label: '少しキツかった', style: 4, custom_id: `combined_feedback:${safeMsgId}:hard` },
          { type: 2, label: '楽しかった', style: 1, custom_id: `combined_feedback:${safeMsgId}:fun` },
        ],
      },
    ],
  };
}

/**
 * 合同卓（上位ベース）の翌日（日曜 JST 11:00〜11:59）に、前日繰り上げ参加した中初級者へ
 * 感想ワンクリックDMを送信する（COMBINED_FEEDBACK_SENT で冪等に二重送信防止）。
 */
export async function runCombinedFollowupDmJob(env, {
  ignoreWindow = false,
  nowMs = Date.now(),
  fetchSupabaseFn = fetchSupabase,
  sendDmFn = sendDirectMessage,
  recordActivityFn = recordRecruitmentActivity,
  fetchPortalApiFn = fetchPortalAPI,
  notifyAdminErrorFn = notifyAdminError,
} = {}) {
  const jstNow = new Date(nowMs + 9 * 60 * 60 * 1000);
  if (!ignoreWindow && (jstNow.getUTCDay() !== 0 || jstNow.getUTCHours() !== 11)) {
    return { action: 'skipped', reason: '日曜11:00 JST枠外' };
  }
  if (!env?.SUPABASE_URL) {
    return { action: 'skipped', reason: 'SUPABASE_URL未設定' };
  }

  const fromIso = new Date(nowMs - 36 * 60 * 60 * 1000).toISOString();
  const toIso = new Date(nowMs - 12 * 60 * 60 * 1000).toISOString();

  const promotes = await fetchSupabaseFn(
    env,
    'recruitment_activity_logs',
    `action=eq.COMBINED_PROMOTE&created_at=gte.${encodeURIComponent(fromIso)}&created_at=lte.${encodeURIComponent(toIso)}&select=message_id,user_id,user_name,channel_id`,
    'GET',
  ).catch(() => []);

  if (!Array.isArray(promotes) || promotes.length === 0) {
    return { action: 'skipped', reason: '対象となる前日繰り上げ参加者なし' };
  }

  const sentFromIso = new Date(nowMs - 48 * 60 * 60 * 1000).toISOString();
  const sentRows = await fetchSupabaseFn(
    env,
    'recruitment_activity_logs',
    `action=eq.COMBINED_FEEDBACK_SENT&created_at=gte.${encodeURIComponent(sentFromIso)}&select=message_id,user_id`,
    'GET',
  ).catch(() => []);

  const sentKeys = new Set(
    (Array.isArray(sentRows) ? sentRows : []).map((r) => `${r.message_id || 'unknown'}:${r.user_id}`),
  );

  let sent = 0;
  let skipped = 0;
  const seenTarget = new Set();

  for (const row of promotes) {
    const msgId = String(row.message_id || 'unknown');
    const userId = String(row.user_id || '');
    if (!userId) continue;
    const key = `${msgId}:${userId}`;
    if (seenTarget.has(key) || sentKeys.has(key)) {
      skipped++;
      continue;
    }
    seenTarget.add(key);

    // 送信成功後に記録する。DM失敗時は個別案内チャンネルへ
    // components（感想ワンクリックボタン）ごとフォールバックする。
    const delivery = await deliverDmOrMemberChannel(env, {
      userId,
      payload: buildCombinedFollowupDmPayload(msgId),
      actionLabel: '合同卓感想DM',
      sendDmFn,
      fetchPortalApiFn,
      notifyAdminErrorFn,
    });
    if (!delivery.delivered) continue;

    await recordActivityFn(env, {
      messageId: msgId,
      recruitmentType: 'periodic_sat',
      channelId: row.channel_id || null,
      userId,
      userName: row.user_name || 'Unknown',
      action: 'COMBINED_FEEDBACK_SENT',
      style: null,
      metadata: { followup_dm: delivery.via === 'dm', delivery_via: delivery.via },
    });
    sent++;
  }

  return { action: sent > 0 ? 'posted' : 'skipped', sent, skipped };
}

export function buildCombinedExcludedDmContent() {
  return [
    'ℹ️ **【土曜・実力均等カスタム】今回のお見送り・代替枠のご案内**',
    '',
    '本日20:00の判定で上位ベース合同卓が確定したため、「上の帯NG」設定により今回はお見送り（次回優先枠）となりました。',
    '・見学（観戦VC）でのご参加も歓迎しています。',
    '・また、**日曜・お祭りカスタム（ランク不問）**でも募集中ですので、よろしければぜひご参加ください！',
  ].join('\n');
}

/**
 * 合同卓（上位ベース）確定時、「上の帯NG」で見送りになった中初級参加者へ代替枠（日曜・見学）を個別DMで案内する（冪等）。
 */
export async function notifyAndLogCombinedExclusions(env, {
  messageId,
  channelId,
  combined,
  excludedIds,
  playerMap,
  fetchSupabaseFn = fetchSupabase,
  sendDmFn = sendDirectMessage,
  recordActivityFn = recordRecruitmentActivity,
  fetchPortalApiFn = fetchPortalAPI,
  notifyAdminErrorFn = notifyAdminError,
}) {
  const uniqueIds = [...new Set((excludedIds || []).filter(Boolean).map(String))];
  if (uniqueIds.length === 0) return { notified: 0, skipped: 0 };

  const msgKey = String(messageId || '');
  const alreadySentIds = new Set();
  if (msgKey && env?.SUPABASE_URL) {
    try {
      const existing = await fetchSupabaseFn(
        env,
        'recruitment_activity_logs',
        `message_id=eq.${encodeURIComponent(msgKey)}&action=eq.COMBINED_EXCLUDED_NOTIFIED&select=user_id`,
        'GET',
      );
      if (Array.isArray(existing)) {
        for (const row of existing) {
          if (row?.user_id) alreadySentIds.add(String(row.user_id));
        }
      }
    } catch (e) {
      console.warn('[Check2000] 上の帯NG見送り通知の既送信チェックに失敗（続行）:', e);
    }
  }

  const dmContent = buildCombinedExcludedDmContent();
  let notified = 0;
  let skipped = 0;

  for (const userId of uniqueIds) {
    if (alreadySentIds.has(userId)) {
      skipped++;
      continue;
    }
    const p = playerMap ? (typeof playerMap.get === 'function' ? playerMap.get(userId) : playerMap[userId]) : null;
    // 送信成功後に記録する（両方失敗時は記録せず次回再送可能にする）
    const delivery = await deliverDmOrMemberChannel(env, {
      userId,
      payload: dmContent,
      actionLabel: '合同卓見送り通知',
      sendDmFn,
      fetchPortalApiFn,
      notifyAdminErrorFn,
    });
    if (!delivery.delivered) continue;

    await recordActivityFn(env, {
      messageId: msgKey || 'unknown',
      recruitmentType: 'periodic_sat',
      channelId,
      userId,
      userName: p?.name || 'Unknown',
      action: 'COMBINED_EXCLUDED_NOTIFIED',
      style: null,
      metadata: { mode: combined?.mode || 'COMBINED_UPPER', delivery_via: delivery.via },
    });
    notified++;
  }

  return { notified, skipped };
}
