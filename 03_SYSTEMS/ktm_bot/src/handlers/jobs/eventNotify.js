import { CONFIG, getPortalUrl } from '../../config.js';
import { fetchWithRetry, sendDirectMessage, fetchPortalAPI } from '../../utils/api.js';
import { notifyAdminError, notifyAdminNotice } from '../../utils/alert.js';
import { fetchSupabase } from '../../utils/supabase.js';
import { recordRecruitmentActivity } from '../../utils/recruitmentAudit.js';
import { getDayDef, DAY_CAPACITY, RECRUITMENT_COLORS, resolveWeekendTargets, extractDiscordId, normalizeTierPromotionPref, BAND_BOUNDARY_MMR } from '../../utils/recruitmentStatus.js';
import { fetchRecentBotMessages, closePeriodicCard, loadDayRecruitmentSummary, resolveGuildId, cleanupOldReminderMessages } from './periodicCards.js';
import { syncPeriodicChannelTopic } from '../../utils/periodicChannelTopic.js';
import { applyDayCardState, buildDayRecruitComponents } from '../../ui/embeds.js';
import { fetchInterestedUsers } from '../../utils/recruitmentLedger.js';
import { buildAltMenuVoteEmbed, buildAltMenuVoteComponents, buildAltFestivalPickUrl } from '../buttons/altMenuVote.js';

import { KTM_RULE_COPY } from '../../../../../shared/ktm_rules_copy.mjs';
// 開催前の中間アナウンス・リマインドと、土日20:00の開催判定
// 2026-10-07: handlers/scheduled.js（1,441行）から分割。処理は分割前と同じ。

export const INVITE_ME_NOTIFY_KEY = 'invite_me_weekly_notify';

/**
 * 20:00判定の二重投稿チェックで「既に判定済み」とみなす文言。
 * evaluateLobbyDecision / 合同卓分岐が実際に出す文言と対応させること
 * （開催確定・第2戦確定・観戦依頼・助っ人募集・ロビー別中止・合同卓中止・日曜中止）。
 */
export const CHECK_2000_DUPLICATE_PHRASES = [
  '本日20:00 判定',
  '【参加のお願い】',
  '助っ人をピンポイント募集中',
  // SPEC 48: 20:00判定延長の告知も本判定の二重投稿として扱う。
  // ※19:30助っ人募集の文言（【助っ人募集】）はここに含めない。
  //   19:30投稿は20:00時点で直近30分以内のため、含めると本判定が止まってしまう。
  '【判定延長】',
  '上位帯ロビーは中止とします',
  '中初級帯ロビーは中止とします',
  '定期カスタムは中止とします',
  // 日曜（ロビー名なし）中止: 「本日の{def.name}は中止とします」
  'は中止です】',
  // BOT_DESIGN 決定16（2026-12-28確定）: 5〜9名時の代替開催・2択投票も本判定の二重投稿として扱う
  '【代替メニュー投票】',
  '【代替開催】',
];

// SPEC 48: 判定段階ごとの二重投稿チェック文言
export const CHECK_PHASE_DUPLICATE_PHRASES = {
  pre1930: ['【助っ人募集】'],
  main2000: CHECK_2000_DUPLICATE_PHRASES,
  // 最終判定の中止文言は本判定の中止と区別できるよう「20:30 最終判定」を必ず含める
  // （片ロビーが20:00中止・もう片方が延長の場合に、最終判定が重複扱いで止まらないため）
  final2030: ['20:30 最終判定'],
};

// SPEC 48: 助っ人募集・判定延長の対象人数（第1戦8〜9名。10名は開催確定）
export const HELP_RECRUIT_MIN_COUNT = 8;
export const HELP_RECRUIT_MAX_COUNT = 9;
// BOT_DESIGN 決定16（2026-12-28確定）: 代替メニュー発動の最小人数（5〜9名。4名以下は中止）
export const ALT_EVENT_MIN_COUNT = 5;

// 延長対象マーカーの表示名 → 対象キー
export const EXTENSION_TARGET_LABELS = {
  high: '上位帯ロビー',
  low: '中初級帯ロビー',
  combined: '合同1卓',
  all: '全体',
};
const EXTENSION_TARGET_KEY_BY_LABEL = Object.fromEntries(
  Object.entries(EXTENSION_TARGET_LABELS).map(([key, label]) => [label, key])
);

export function extensionTargetMarker(targetKey) {
  return `（判定延長対象: ${EXTENSION_TARGET_LABELS[targetKey] || targetKey}）`;
}

/**
 * 直近メッセージから、当日19:00以降に助っ人募集・判定延長・観戦依頼の対象になった
 * 対象キー集合を取り出す純粋関数（SPEC 48）。
 * 自浄で助っ人募集メッセージが消える前に走査すること。
 */
export function parseExtensionTargets(messages, sinceMs) {
  const targets = new Set();
  for (const m of messages || []) {
    if (!m?.author?.bot) continue;
    if (new Date(m.timestamp).getTime() < sinceMs) continue;
    for (const match of String(m.content || '').matchAll(/判定延長対象: ([^）]+)）/g)) {
      const key = EXTENSION_TARGET_KEY_BY_LABEL[match[1].trim()];
      if (key) targets.add(key);
    }
  }
  return targets;
}

/** 助っ人募集・判定延長の対象になる決定か（中止／助っ人募集で第1戦8〜9名） */
export function isHelpRecruitEligible(decision) {
  return (
    (decision?.type === 'CANCEL' || decision?.type === 'HELP_RECRUIT') &&
    decision.firstMatchCount >= HELP_RECRUIT_MIN_COUNT &&
    decision.firstMatchCount <= HELP_RECRUIT_MAX_COUNT
  );
}

/**
 * 助っ人募集（19:30）／判定延長（20:00）の告知決定を組み立てる純粋関数（SPEC 48）。
 * ボタンは既存の助っ人急募と同じ1戦だけ参加ボタン。
 */
export function buildHelpRecruitDecision(decision, { def, cardMessageId, phase }) {
  const count = decision.firstMatchCount;
  const shortfall = Math.max(1, DAY_CAPACITY - count);
  const nameBracket = decision.targetLabel && decision.targetKey !== 'all'
    ? `（${decision.targetLabel}）`
    : '';
  const lateLine = decision.lateCount > 0
    ? `\n（2戦目からは途中参加の方が ${decision.lateCount}名 合流予定✨）`
    : '';
  const head = phase === 'pre1930'
    ? `🚨 <@&${CONFIG.NOTIFICATION_ROLE_ID}> **【助っ人募集】${def.name}${nameBracket} あと${shortfall}名で開催できます！**`
    : `🚨 <@&${CONFIG.NOTIFICATION_ROLE_ID}> **【判定延長】${def.name}${nameBracket} はあと${shortfall}名のため、判定を20:30まで延長します**`;
  const tail = phase === 'pre1930'
    ? '判定は20:30まで延長します（20:30でも10名に届かない場合は、中止にせず代替メニューへ移行します）。'
    : '20:30に最終判定を行います（10名に届かない場合は、中止にせず代替メニューへ移行します）。';
  return {
    ...decision,
    type: 'HELP_RECRUIT',
    action: `${decision.targetLabel || def.name} ${phase === 'pre1930' ? '助っ人募集（19:30）' : '判定延長（20:30最終判定）'}`,
    isReady: false,
    helpPhase: phase,
    content: `${head}\n\n` +
      `第1試合（21:00〜）のメンバーが現在 ${count}/${DAY_CAPACITY}名 です。${lateLine}\n` +
      `💡 **「21:00から1試合だけならできる！」という方はいませんか？**\n` +
      `下のボタンから1戦だけ助っ人エントリーをお願いします！\n` +
      `${tail}\n` +
      extensionTargetMarker(decision.targetKey),
    components: [
      {
        type: 1,
        components: [
          {
            type: 2,
            label: `⏱️ 【助っ人急募】1戦だけ参加する！ (あと${shortfall}名)`,
            style: 1,
            custom_id: buildHelpRecruitCustomId(def.joinPrefix, cardMessageId),
          },
        ],
      },
    ],
    allowed_mentions: { roles: [CONFIG.NOTIFICATION_ROLE_ID] },
  };
}

/** 最終判定（20:30）用に、未達のまま残った観戦依頼・助っ人募集を中止決定へ変換する */
function buildFinalCancelDecision(decision, def) {
  const entryIds = decision.cancelEntryIds || decision.entryIds || [];
  const nameBracket = decision.targetLabel && decision.targetKey !== 'all'
    ? `（${decision.targetLabel}）`
    : '';
  const cancelMentions = entryIds.length > 0
    ? `\n\n通知: ${entryIds.map((id) => `<@${id}>`).join(' ')}`
    : '';
  return {
    ...decision,
    type: 'CANCEL',
    action: `${decision.targetLabel || def.name} 中止（20:30最終判定）`,
    isReady: false,
    content: `🛑 **【20:30 最終判定: 本日の${def.name}${nameBracket}は中止です】**\n\n` +
      `20:30時点で第1試合の参加者が ${decision.firstMatchCount}/${DAY_CAPACITY}名 と集まらなかったため、本日の${decision.targetLabel || def.name}は中止とします。\n` +
      `エントリーしてくださった皆さん、ありがとうございました。\n\n` +
      `💡 集まれる人で遊びたい場合は、下のボタンから通常募集を立てられます。` +
      cancelMentions,
    components: [
      {
        type: 1,
        components: [
          { type: 2, label: '⚔️ 通常募集を立てる', style: 1, custom_id: 'portal_recruit' },
        ],
      },
    ],
    allowed_mentions: { users: entryIds },
  };
}

/** 確定・中止の告知文言を20:30最終判定の表記へ寄せる */
function relabelFinalDecision(decision) {
  return {
    ...decision,
    action: `${decision.action}（20:30最終判定）`,
    content: String(decision.content || '')
      .replace('本日20:00 判定', '20:30 最終判定')
      .replace('【本日の', '【20:30 最終判定: 本日の')
      .replace('20:00時点で', '20:30時点で'),
  };
}

/**
 * 人数不足週（5〜9名）の代替メニュー決定を組み立てる純粋関数（BOT_DESIGN 決定16）。
 * - 5名: テーマ縛りフルパノーマル / スイフトプレイ案内（投票なし）
 * - 6〜9名: Bot自動2択投票カード（ARAM少人数お祭り / テーマ縛りノーマル）
 * ※ 代替開催はいずれも MMR変動なし（公式戦外）。
 */
export function buildAltMenuDecision(decision, { def, phase = 'main2000', portalUrl = CONFIG.PORTAL_URL } = {}) {
  const count = Number(decision?.firstMatchCount) || 0;
  const entryIds = decision?.cancelEntryIds || decision?.entryIds || [];
  const nameBracket = decision?.targetLabel && decision?.targetKey !== 'all'
    ? `（${decision.targetLabel}）`
    : '';
  const phaseLabel = phase === 'final2030' ? '20:30 最終判定' : '本日20:00 判定';
  const mentionsLine = entryIds.length > 0
    ? `\n通知: ${entryIds.map((id) => `<@${id}>`).join(' ')}`
    : '';
  const baseUrl = String(portalUrl || CONFIG.PORTAL_URL).replace(/\/+$/, '');

  if (count === ALT_EVENT_MIN_COUNT) {
    return {
      ...decision,
      type: 'ALT_EVENT',
      action: `${decision?.targetLabel || def?.name || '定期カスタム'} 代替開催（5名縛りノーマル・${phaseLabel}）`,
      isReady: false,
      content:
        `🎯 **【${phaseLabel}: 【代替開催】今夜は5名で「テーマ縛りノーマル / スイフトプレイ」！】**\n` +
        `${def?.name || '定期カスタム'}${nameBracket}は現在 **5/${DAY_CAPACITY}名** のため、中止にせず **5人フルパのテーマ縛りノーマル / スイフトプレイ** で遊びましょう！\n` +
        `・ランク制限なしなので全員そのまま出撃できます（MMR変動なし・公式戦外）\n` +
        `・下の「🎲 お祭りピックを開く」で今夜の縛りテーマを引くと盛り上がります！` +
        mentionsLine,
      components: [
        {
          type: 1,
          components: [
            { type: 2, label: '🎲 お祭りピックを開く', style: 5, url: buildAltFestivalPickUrl(baseUrl, ALT_EVENT_MIN_COUNT) },
            { type: 2, label: '📣 メンバー募集を立てる', style: 1, custom_id: 'portal_recruit' },
          ],
        },
      ],
      allowed_mentions: { users: entryIds },
    };
  }

  return {
    ...decision,
    type: 'ALT_EVENT',
    action: `${decision?.targetLabel || def?.name || '定期カスタム'} 代替メニュー2択投票（${count}名・${phaseLabel}）`,
    isReady: false,
    content:
      `🎲 **【${phaseLabel}: 【代替メニュー投票】${def?.name || '定期カスタム'}${nameBracket}】**\n` +
      `現在 **${count}/${DAY_CAPACITY}名** のため、中止にせず代替メニューで遊びます！下のボタンから投票してください👇` +
      mentionsLine,
    embeds: [
      buildAltMenuVoteEmbed({
        count,
        def,
        targetLabel: decision?.targetLabel || '',
      }),
    ],
    components: buildAltMenuVoteComponents(baseUrl, count),
    allowed_mentions: { users: entryIds },
  };
}

/**
 * 判定段階に応じて決定一覧を変換する純粋関数（SPEC 48 ＋ 決定16 代替メニュー）。
 * - pre1930: 8〜9名で未確定の対象だけ助っ人募集にし、他は投稿しない
 * - main2000: 8〜9名（または助っ人募集中）は判定延長、5〜7名未達は代替メニュー、4名以下は中止
 * - final2030: 延長対象だけを再判定し、5〜9名未達は代替メニュー、4名以下は中止
 */
export function transformCheckDecisions(decisions, phase, { def, cardMessageId, extensionTargets = new Set(), portalUrl = CONFIG.PORTAL_URL } = {}) {
  const list = Array.isArray(decisions) ? decisions : [];
  if (phase === 'pre1930') {
    return list
      .filter(isHelpRecruitEligible)
      .map((d) => buildHelpRecruitDecision(d, { def, cardMessageId, phase }));
  }
  if (phase === 'final2030') {
    return list
      .filter((d) => extensionTargets.has(d.targetKey))
      .map((d) => {
        if (d.type === 'HELP_RECRUIT' || d.type === 'SPECTATOR_REQUEST' || d.type === 'CANCEL') {
          if (d.firstMatchCount >= ALT_EVENT_MIN_COUNT && d.firstMatchCount < DAY_CAPACITY) {
            return buildAltMenuDecision(d, { def, phase: 'final2030', portalUrl });
          }
          return buildFinalCancelDecision(d, def);
        }
        return relabelFinalDecision(d);
      });
  }
  // main2000
  return list.map((d) => {
    const helpActive = extensionTargets.has(d.targetKey);
    if (isHelpRecruitEligible(d) || ((d.type === 'CANCEL' || d.type === 'HELP_RECRUIT') && helpActive)) {
      return buildHelpRecruitDecision(d, { def, cardMessageId, phase });
    }
    if (d.type === 'CANCEL' && d.firstMatchCount >= ALT_EVENT_MIN_COUNT && d.firstMatchCount < HELP_RECRUIT_MIN_COUNT) {
      return buildAltMenuDecision(d, { def, phase: 'main2000', portalUrl });
    }
    return d;
  });
}

/**
 * 20:00 観戦枠合流ボタンの custom_id を生成する。
 * 別メッセージ（返信通知）からでも定期募集カード本体を確実に特定できるようカードIDを末尾へ埋め込む。
 */
export function buildSpectatorAcceptCustomId(dayKey, lobbyKey, cardMessageId = null) {
  const base = `spectator_accept:${dayKey}:${lobbyKey}`;
  return cardMessageId ? `${base}:${cardMessageId}` : base;
}

/**
 * 20:00 助っ人急募ボタンの custom_id を生成する。
 * 別メッセージ（返信通知）からでも定期募集カード本体を確実に特定できるようカードIDを末尾へ埋め込む。
 */
export function buildHelpRecruitCustomId(joinPrefix, cardMessageId = null) {
  const base = `${joinPrefix}:single`;
  return cardMessageId ? `${base}:${cardMessageId}` : base;
}

/**
 * 20:00 判定結果の配列から、定期募集カード本体へ適用すべきアクションを決定する純粋関数。
 * - 'close': 全決定が中止（type === 'CANCEL'）のときのみカードを締め切る
 * - 'redraw_confirmed': 1つでも開催確定（isReady === true）があれば LoL ID 表示付きで再描画する
 * - 'keep_open': 観戦枠依頼・助っ人募集等で継続募集中の場合は閉じず開いたまま維持する
 */
export function resolveCheck2000CardAction(decisions) {
  if (!Array.isArray(decisions) || decisions.length === 0) return 'keep_open';
  if (decisions.every((d) => d?.type === 'CANCEL' || d?.type === 'ALT_EVENT')) return 'close';
  if (decisions.some((d) => Boolean(d?.isReady))) return 'redraw_confirmed';
  return 'keep_open';
}

/**
 * 土曜17:00リマインド時、中初級帯が不足していれば「🎯 誘ってほしい」ロールへのメンション行を返す（週1回まで）。
 * 日曜・金曜・確定済み・今週すでに送信済みの場合は空文字を返す。
 */
export function buildInviteMeReminderLine(summaries, jstDay, inviteMeRoleId, lastWeekKey) {
  if (jstDay !== 6 || !inviteMeRoleId) return { line: '', weekKey: null };
  const satSummary = (summaries || []).find((s) => s.target?.dayKey === 'sat');
  if (!satSummary) return { line: '', weekKey: null };
  const low = satSummary.status?.low;
  if (!low || low.isReady || !(low.remaining > 0)) return { line: '', weekKey: null };

  const weekKey = satSummary.target.startAtIso || satSummary.target.label;
  if (lastWeekKey && lastWeekKey === weekKey) {
    return { line: '', weekKey: null };
  }
  return {
    line: `<@&${inviteMeRoleId}> 🍀中初級帯あと${low.remaining}人です。参加できそうな人は募集カードへどうぞ🎯`,
    weekKey,
  };
}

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

export async function sendEventUsersNotification(env, options = {}) {
  console.log('[EventNotify] Starting weekend recruitment reminder...');
  try {
    const channelId = CONFIG.PERIODIC_RECRUIT_CHANNEL_ID || CONFIG.MATCH_CHANNEL_ID || CONFIG.RECRUIT_CHANNEL_ID;
    if (!channelId) {
      console.error('[EventNotify] 通知先チャンネルIDが解決できませんでした');
      return { action: 'error', reason: '通知先チャンネルが解決できない' };
    }

    // 当日に応じて対象日を絞る。土曜17:00の通知に日曜の話まで並べても情報量が増えるだけなので、
    // 金曜は土日の両方、土曜は土曜のみ、日曜は日曜のみを扱う。
    const jstNow = new Date(Date.now() + 9 * 3600 * 1000);
    const jstDay = jstNow.getUTCDay(); // 0(日)〜6(土)
    let targets = resolveWeekendTargets();
    if (jstDay === 6) targets = targets.filter((t) => t.dayKey === 'sat');
    else if (jstDay === 0) targets = targets.filter((t) => t.dayKey === 'sun');

    // ★ 2026-09-23追加: 手遅れ実行のガード。バックアップ経路(GitHub Actions)は実測で
    // 1〜5時間遅れて発火するため、土日の21:00開始を過ぎてから「あと○名！」を
    // 投げてしまう事態を防ぐ。
    if ((jstDay === 6 || jstDay === 0) && jstNow.getUTCHours() >= 21) {
      console.log('[EventNotify] 開催時刻(21:00 JST)を過ぎているためスキップ');
      return { action: 'skipped', reason: '21:00を過ぎている' };
    }

    const recentMessages = await fetchRecentBotMessages(env, channelId);
    const summaries = [];
    for (const target of targets) {
      const summary = await loadDayRecruitmentSummary(env, target, recentMessages);
      if (summary) summaries.push(summary);
    }
    if (summaries.length === 0) {
      console.log('[EventNotify] 対象の定期カスタム募集カードが見つからないためスキップ');
      return { action: 'skipped', reason: '募集カードが見つからない' };
    }

    await syncPeriodicChannelTopic(env, { summaries }).catch(() => {});

    const allReady = summaries.every((s) =>
      s.target.dayKey === 'sat'
        ? (s.status.high?.isReady && s.status.low?.isReady)
        : s.status.isReady
    );
    if (allReady) {
      console.log('[EventNotify] 対象日（' + summaries.map((s) => s.target.label).join(', ') + '）は全枠が定員到達（開催確定）しているためリマインド送信をスキップします');
      // 満員になった場合も、以前の「残り枠リマインド」が残っていれば掃除する
      await cleanupOldReminderMessages(env, channelId);
      return { action: 'skipped', reason: '全枠定員到達' };
    }

    const guildId = await resolveGuildId(env, channelId);

    // 日曜のお祭りお題をDB（ktm_settings）から取得（未設定や未定の場合は「未定」にフォールバック）
    let sundayThemeText = '未定（当日集まったメンバーで相談・決定！）';
    try {
      const settingsRows = await fetchSupabase(env, 'ktm_settings', 'key=eq.sunday_festival_theme&select=value');
      const val = settingsRows?.[0]?.value;
      if (val && typeof val === 'object' && val.title) {
        const titleStr = String(val.title).trim();
        if (val.id === 'undecided' || titleStr.includes('未定')) {
          sundayThemeText = '未定（当日集まったメンバーで相談・決定！）';
        } else {
          sundayThemeText = titleStr;
        }
      }
    } catch (themeErr) {
      console.warn('[EventNotify] お祭りお題の取得に失敗 (未定にフォールバック):', themeErr);
    }

    const dayLines = summaries.map((s) => {
      const def = getDayDef(s.target.dayKey);
      const link = guildId
        ? ` → [カードへジャンプ](https://discord.com/channels/${guildId}/${s.channelId}/${s.messageId})`
        : '';

      const lines = [`${def.emoji} **${def.name}**　${s.target.label} 21:00〜${link}`];

      if (s.target.dayKey === 'sat') {
        const high = s.status.high || { joined: 0, isReady: false, remaining: 10 };
        const low = s.status.low || { joined: 0, isReady: false, remaining: 10 };
        const combined = s.status.combined;
        const isAnyReady = Boolean(s.status.isReady);
        const highState = high.isReady ? '**✅ 開催確定！**' : isAnyReady ? `2部屋目まであと${high.remaining}名` : `あと${high.remaining}名`;
        const lowState = low.isReady ? '**✅ 開催確定！**' : isAnyReady ? `2部屋目まであと${low.remaining}名` : `あと${low.remaining}名`;
        if (combined?.isReady) {
          const baseLabel = combined.base === 'lower' ? '中初級ベース' : '上位ベース';
          lines.push(`　✅ **合同1卓 開催確定済み！**（${baseLabel}・各帯10名で2部屋開催）`);
        }
        lines.push(
          `　💎 **上位帯ロビー**: **${high.joined}/10名** → ${highState}`,
          `　🍀 **中初級帯ロビー**: **${low.joined}/10名** → ${lowState}`,
          '　🛡️ 実力五分五分に自動調整（初心者・中初級帯も安心！）'
        );
      } else {
        const stateText = s.status.isReady ? '**✅ 開催確定！**' : `あと${s.status.remaining}名`;
        lines.push(
          `　👥 **エントリー状況**: **${s.status.joined}/${s.status.capacity}名** → ${stateText}`,
          `　🎪 **今週のお題**: **「${sundayThemeText}」**（ランク不問・お祭り枠✨）`
        );
      }

      return lines.join('\n');
    });

    const isSunOnly = summaries.length === 1 && summaries[0].target.dayKey === 'sun';
    const embedColor = isSunOnly ? (RECRUITMENT_COLORS.recruitingSun || 0xe67e22) : (RECRUITMENT_COLORS.recruitingSat || 0x2980b9);

    const embed = {
      title: '📣 週末定期カスタム 残り枠のお知らせ',
      description: [
        dayLines.join('\n\n'),
        '',
        '---',
        '🔰 初めてや低ランクの方も遠慮なくどうぞ！1戦のみ・途中参加も自由です。',
      ].join('\n'),
      color: embedColor,
      footer: { text: 'KTM Bot | 週末カスタム リマインド ｜ 各募集カードからエントリーできます' },
      timestamp: new Date().toISOString(),
    };

    // 二重投稿防止: 直近1時間以内に同一タイトルのBot投稿があればスキップ
    try {
      const oneHourAgo = Date.now() - 60 * 60 * 1000;
      if (recentMessages.find((m) => m.embeds?.[0]?.title === embed.title && new Date(m.timestamp).getTime() > oneHourAgo)) {
        console.log('[EventNotify] 同一タイトルの通知が直近1時間以内にあるためスキップ（二重発火防止）');
        return { action: 'skipped', reason: '直近1時間に同じ通知がある' };
      }
    } catch (dupErr) {
      console.warn('[EventNotify] 二重投稿チェックに失敗（送信は続行）:', dupErr);
    }

    // チャンネルの自浄: 古いリマインド・催促通知があれば事前に削除して最新1通に保つ
    await cleanupOldReminderMessages(env, channelId);

    const messageBody = { embeds: [embed] };

    const roleId = CONFIG.NOTIFICATION_ROLE_ID;
    const prefix = roleId ? `<@&${roleId}> ` : '';

    const shortText = summaries
      .filter((s) => !s.status.isReady)
      .map((s) => {
        const def = getDayDef(s.target.dayKey);
        if (s.target.dayKey === 'sat') {
          const shortfall = s.status.combined?.bestShortfall ?? s.status.remaining;
          return `${def.label} 1卓成立まであと${shortfall}名`;
        }
        if (s.status.breakdown?.hasBreakdown) {
          const b = s.status.breakdown;
          const parts = [];
          if (!b.isMatch1Ready) parts.push(`第1戦あと${b.match1Remaining}名`);
          if (!b.isMatch2Ready) parts.push(`第2戦あと${b.match2Remaining}名`);
          return `${def.label} ${parts.join('・')}`;
        }
        return `${def.label} あと${s.status.remaining}名`;
      })
      .join(' / ');

    const cardLinks = summaries
      .filter((s) => s.messageId && s.channelId)
      .map((s) => {
        const def = getDayDef(s.target.dayKey);
        const url = `https://discord.com/channels/${guildId}/${s.channelId}/${s.messageId}`;
        return `・${def.emoji} **${def.label}**: [募集カードを開く](${url})`;
      })
      .join('\n');

    const contentLines = [
      `${prefix}📢 **【週末カスタム 残り枠のお知らせ】**`,
      `🔥 **${shortText || '開催間近！'}** 開催確定まであと少し！エントリーお待ちしています！`
    ];
    if (cardLinks) {
      contentLines.push('', '👉 **募集カードを開いてエントリー:**', cardLinks);
    }

    let inviteMeWeekKey = null;
    try {
      if (jstDay === 6) {
        const [roleSyncRows, lastNotifyRows] = await Promise.all([
          fetchSupabase(env, 'ktm_settings', 'key=eq.discord_role_sync&select=value'),
          fetchSupabase(env, 'ktm_settings', `key=eq.${INVITE_ME_NOTIFY_KEY}&select=value`),
        ]);
        const inviteMeRoleId = roleSyncRows?.[0]?.value?.playstyle_roles?.invite_me || '';
        const lastWeekKey = lastNotifyRows?.[0]?.value?.week_key || '';
        const inviteRes = buildInviteMeReminderLine(summaries, jstDay, inviteMeRoleId, lastWeekKey);
        if (inviteRes.line) {
          contentLines.push('', inviteRes.line);
          inviteMeWeekKey = inviteRes.weekKey;
        }
      }
    } catch (invErr) {
      console.warn('[EventNotify] 誘ってほしいロール通知判定に失敗（通常通知は続行）:', invErr);
    }

    messageBody.content = contentLines.join('\n');
    messageBody.allowed_mentions = { parse: ['roles'] };

    const linkButtons = summaries
      .filter((s) => s.messageId && s.channelId)
      .map((s) => {
        const def = getDayDef(s.target.dayKey);
        return {
          type: 2,
          style: 5,
          label: `👉 ${def.emoji}【${def.label}】募集カードを開く`,
          url: `https://discord.com/channels/${guildId}/${s.channelId}/${s.messageId}`
        };
      });

    if (linkButtons.length > 0) {
      messageBody.components = [
        {
          type: 1,
          components: linkButtons
        }
      ];
    }

    const sendRes = await fetchWithRetry(`https://discord.com/api/v10/channels/${channelId}/messages`, {
      method: 'POST',
      headers: { 'Authorization': `Bot ${env.DISCORD_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(messageBody)
    });

    if (!sendRes.ok) {
      console.error(`[EventNotify] 送信に失敗: ${sendRes.status} ${await sendRes.text()}`);
      return { action: 'error', reason: `送信に失敗 (${sendRes.status})` };
    }
    if (inviteMeWeekKey) {
      await fetchSupabase(
        env,
        'ktm_settings',
        'on_conflict=key',
        'POST',
        {
          key: INVITE_ME_NOTIFY_KEY,
          value: { week_key: inviteMeWeekKey, notified_at: new Date().toISOString() },
          updated_at: new Date().toISOString(),
        },
        { Prefer: 'resolution=merge-duplicates,return=representation' }
      ).catch(() => {});
    }
    console.log(`[EventNotify] 残り枠リマインドを送信しました (対象${summaries.length}日分)`);
    return { action: 'posted', reason: `残り枠のお知らせ（${shortText}）` };
  } catch (err) {
    console.error("Error in sendEventUsersNotification:", err);
    await notifyAdminError(env, err, { action: 'sendEventUsersNotification(中間アナウンス)' });
    return { action: 'error', reason: String(err?.message || err).slice(0, 200) };
  }
}

/**
 * 当日 19:30助っ人募集 / 20:00開催可否判定 / 20:30最終判定（SPEC 48）。
 * 8〜9名で未確定の対象は即中止にせず、助っ人募集を自動投稿して判定を20:30まで延ばす。
 * 土曜は「土曜・本戦カスタム」、日曜は「日曜・お祭りカスタム」のカードだけを見る。
 *
 * ★ 2026-09-23: カードを2枚に分離したのに伴い、対象カードの特定方法を変更した。
 *   以前は「このチャンネルで最新の open な定期カスタム1件」を取ってきて、その中の
 *   土曜フィールド/日曜フィールドを読み分けていた。カードが2枚になるとこの
 *   「最新1件」は常に日曜カード（後に投稿した方）を指してしまい、土曜の判定が
 *   日曜の人数で行われる。start_at で当日のカードを直接引くよう改めた。
 */
// 20:00 判定で人数が足りなくても「中止」の告知を出さない日（JST、YYYY-MM-DD）。主催者が個別に判断する日用。
// 使った例: 2026-10-17（プラチナ基準で第1戦が足りない見込みだったが、観戦の人も含めて開催を検討したため。ユーザー指示）。
// 過ぎた日付は消しておく（2026-10-19 に空にした）
const NO_CANCEL_NOTICE_DATES = [];

const CHECK_PHASE_WINDOWS = {
  // [開始分, 終了分]（JST）。手遅れ実行で試合開始後に判定告知が流れる事故を防ぐ
  pre1930: [19 * 60 + 25, 19 * 60 + 55],
  main2000: [19 * 60 + 50, 20 * 60 + 25],
  final2030: [20 * 60 + 25, 21 * 60],
};
const CHECK_PHASE_LABELS = {
  pre1930: '19:30助っ人募集チェック',
  main2000: '20:00開催判定',
  final2030: '20:30最終判定',
};

export async function checkCustomStatusAt1930(env) {
  return checkCustomStatus(env, 'pre1930');
}

export async function checkCustomStatusAt2000(env) {
  return checkCustomStatus(env, 'main2000');
}

export async function checkCustomStatusAt2030(env) {
  return checkCustomStatus(env, 'final2030');
}

async function checkCustomStatus(env, phase) {
  const phaseLabel = CHECK_PHASE_LABELS[phase] || phase;
  try {
    const channelId = CONFIG.PERIODIC_RECRUIT_CHANNEL_ID || CONFIG.RECRUIT_CHANNEL_ID;
    if (!channelId) {
      console.error('[Check2000] 判定対象のチャンネルIDが解決できませんでした');
      await notifyAdminError(env, new Error('判定対象のチャンネルIDが解決できませんでした'), { action: `checkCustomStatus(${phaseLabel})` });
      return { action: 'error', reason: '判定対象のチャンネルが解決できない' };
    }

    // 現在のJST曜日を取得 (0=日, 6=土)
    const nowJst = new Date(Date.now() + 9 * 60 * 60 * 1000);
    const dayOfWeek = nowJst.getUTCDay();
    const dayKey = dayOfWeek === 6 ? 'sat' : dayOfWeek === 0 ? 'sun' : null;
    if (!dayKey) {
      console.log('[Check2000] 土日ではないためスキップ');
      return { action: 'skipped', reason: '土日ではない' };
    }

    // ★ 2026-09-23追加: 手遅れ実行のガード。
    // GitHub Actionsのバックアップは実測で1〜5時間遅れて発火する（2026-09-23調査）。
    // 21:00開始の可否判定を22時や23時に投稿しても意味が無いどころか、
    // 「本日20:00 判定結果: 中止」が試合後に流れる混乱の元になる。
    const jstMinutes = nowJst.getUTCHours() * 60 + nowJst.getUTCMinutes();
    const [windowStart, windowEnd] = CHECK_PHASE_WINDOWS[phase];
    if (jstMinutes < windowStart || jstMinutes > windowEnd) {
      console.log(`[Check2000] ${phaseLabel}の有効時間帯を外れているためスキップ (現在 ${nowJst.getUTCHours()}:${String(nowJst.getUTCMinutes()).padStart(2, '0')} JST)`);
      return { action: 'skipped', reason: `${phaseLabel}の時間帯を外れている` };
    }
    const todayJstStr = nowJst.toISOString().slice(0, 10);

    const def = getDayDef(dayKey);

    // 二重投稿防止(2026-09-21追加): Cloudflareネイティブcron(20:00 JST)と
    // GitHub Actionsバックアップを両方発火させているため、ガードが無いと
    // 判定メッセージが2回投稿される。直近30分以内に同種の投稿が無いか確認する。
    // SPEC 48: 自浄で助っ人募集メッセージが消える前に、延長対象と既確定の有無を走査で確定する
    let extensionTargets = new Set();
    let hadEarlierConfirmed = false;
    let hadEarlierDecision = false;
    try {
      const recentRes = await fetchWithRetry(
        `https://discord.com/api/v10/channels/${channelId}/messages?limit=50`,
        { headers: { 'Authorization': `Bot ${env.DISCORD_TOKEN}` } }
      );
      if (recentRes.ok) {
        const recent = await recentRes.json();
        const thirtyMinAgo = Date.now() - 30 * 60 * 1000;
        const duplicatePhrases = CHECK_PHASE_DUPLICATE_PHRASES[phase] || CHECK_2000_DUPLICATE_PHRASES;
        const isDuplicate = recent.some((m) =>
          m.author?.bot &&
          new Date(m.timestamp).getTime() > thirtyMinAgo &&
          // 中止の告知も含める（2026-10-03まで中止側の文言がここに無く、Cloudflare 20:00 と
          // GitHub Actions 20:09 の両方が中止告知を投稿しうる状態だった）。
          // 2026-12-24: 観戦依頼（【参加のお願い】）とロビー別中止の実文言も追加。
          // ロビー別中止は「本日の上位帯ロビーは中止とします」等の形で、
          // 旧文言「定期カスタムは中止とします」には一致しなかった（合同卓中止のみ一致）。
          // 走査は直近50件（判定後に他投稿が挟まっても拾えるように）。
          duplicatePhrases.some((phrase) => m.content?.includes(phrase))
        );
        if (isDuplicate) {
          console.log('[Check2000] 直近30分以内に同種の判定メッセージがあるためスキップ（二重発火防止）');
          return { action: 'skipped', reason: '直近30分に判定メッセージがある' };
        }
        const today19Ms = Date.parse(`${todayJstStr}T19:00:00+09:00`);
        extensionTargets = parseExtensionTargets(recent, today19Ms);
        hadEarlierConfirmed = recent.some((m) =>
          m.author?.bot &&
          new Date(m.timestamp).getTime() >= today19Ms &&
          /開催確定/.test(m.content || '')
        );
        hadEarlierDecision = recent.some((m) =>
          m.author?.bot &&
          new Date(m.timestamp).getTime() >= today19Ms &&
          ['本日20:00 判定', '【判定延長】', '【参加のお願い】', 'は中止です】', '助っ人をピンポイント募集中']
            .some((phrase) => m.content?.includes(phrase))
        );
      }
    } catch (dupErr) {
      console.warn('[Check2000] 二重投稿チェックに失敗（判定は続行）:', dupErr);
    }

    // 本日開催分のカードを start_at で直接引く
    const target = resolveWeekendTargets().find((t) => t.dayKey === dayKey);
    if (!target) {
      console.log('[Check2000] 本日の開催対象が解決できませんでした');
      return { action: 'error', reason: '本日の開催対象が解決できない' };
    }
    const summary = await loadDayRecruitmentSummary(env, target);
    if (!summary) {
      console.log(`[Check2000] ${def.name}(${target.label})の募集カードが見つかりません`);
      return { action: 'skipped', reason: '募集カードが見つからない' };
    }

    // 1戦目から稼働できる人数（フル + 1戦のみ）と、途中参加の人数（土曜は1ティア差の出場対象枠のみをカウント）
    const breakdown = summary.status?.breakdown;
    const firstMatchCount = breakdown ? breakdown.match1Count : summary.lines.filter((l) => !l.includes('🌙途中参加')).length;
    const lateCount = breakdown ? (breakdown.match2LateLines?.length ?? 0) : summary.lines.filter((l) => l.includes('🌙途中参加')).length;
    const shortfall = Math.max(0, DAY_CAPACITY - firstMatchCount);
    const dominant = summary.status?.dominantTierInfo;

    console.log(`[Check2000] ${phaseLabel} ${def.name}: 第1試合稼働${firstMatchCount}名 / 途中参加${lateCount}名 (基準: ${dominant?.text || 'なし'})`);

    const idsIn = (lines) => [...new Set((lines || []).flatMap((l) => [...l.matchAll(/<@!?(\d+)>/g)].map((m) => m[1])))].slice(0, 100);

    // 土曜はロビー（上位帯／中初級帯）ごとに独立判定し、日曜は全体判定
    function evaluateLobbyDecision({ lobbyKey, lobbyName, lobbyStatus, spectatorLines, def, cardMessageId }) {
      const firstMatchCount = lobbyStatus.match1Count;
      const lateCount = lobbyStatus.match2LateLines?.length ?? 0;
      const shortfall = Math.max(0, DAY_CAPACITY - firstMatchCount);
      const spectatorLinesForMatch1 = (spectatorLines || []).filter((l) => !/2戦目/.test(l));

      const namePrefix = lobbyName ? ` ${lobbyName}` : '';
      const nameBracket = lobbyName ? `（${lobbyName}）` : '';
      const actionLabel = lobbyName || def.name;
      // SPEC 48: 段階変換（助っ人募集・判定延長・最終判定）に必要な対象・人数情報
      const base = {
        targetKey: lobbyKey === 'all' ? 'all' : lobbyKey,
        targetLabel: lobbyName || EXTENSION_TARGET_LABELS.all,
        firstMatchCount,
        shortfall,
        lateCount,
        cancelEntryIds: idsIn(lobbyStatus.eligibleLines),
      };

      // A. 開催確定
      if (lobbyStatus.isMatch1Ready) {
        const attendeeIds = idsIn(lobbyStatus.match1Lines);
        const attendeeMentions = attendeeIds.length > 0
          ? `\n\n集合をお願いします 🎮 ${attendeeIds.map((id) => `<@${id}>`).join(' ')}`
          : '';
        return {
          ...base,
          type: 'CONFIRMED',
          action: `${actionLabel} 開催確定`,
          isReady: true,
          content: `🎉 **【本日20:00 判定:${namePrefix} 開催確定！】**\n${def.emoji} **${def.name}${nameBracket}** は第1戦メンバーが ${firstMatchCount}名 集まりました！21:00より開始します。ポータルのバランサーでチーム分けを行います。${attendeeMentions}`,
          allowed_mentions: { users: attendeeIds },
        };
      }

      // A-2. 第2戦から開催確定
      if (lobbyStatus.isMatch2Ready) {
        const match2Ids = idsIn([...(lobbyStatus.match1Lines || []).filter((l) => !/1戦のみ/.test(l)), ...(lobbyStatus.match2LateLines || [])]);
        return {
          ...base,
          type: 'MATCH2_CONFIRMED',
          action: `${actionLabel} 第2戦から開催確定`,
          isReady: true,
          content: `🎉 **【本日20:00 判定:${namePrefix} 第2戦から開催確定！】**\n${def.emoji} **${def.name}${nameBracket}** は第1戦が ${firstMatchCount}/${DAY_CAPACITY}名 のため、**第2戦から**開催します（第2戦は ${lobbyStatus.match2Count}名）。開始時刻は主催者からの案内をお待ちください。` +
            (match2Ids.length ? `\n\n集合をお願いします 🎮 ${match2Ids.map((id) => `<@${id}>`).join(' ')}` : ''),
          allowed_mentions: { users: match2Ids },
        };
      }

      // A-3. 観戦枠への参加依頼
      if (firstMatchCount + spectatorLinesForMatch1.length >= DAY_CAPACITY) {
        const spectatorIds = idsIn(spectatorLinesForMatch1);
        return {
          ...base,
          type: 'SPECTATOR_REQUEST',
          action: `${actionLabel} 観戦枠への参加依頼`,
          isReady: false,
          content: `🙋 **【参加のお願い】${def.name}${nameBracket}**\n` +
            `第1戦の出場対象は ${firstMatchCount}/${DAY_CAPACITY}名 で、あと **${shortfall}名** 足りません。\n` +
            `観戦希望の方が入ってくれれば開催できます。出られそうな方は、下のボタンを押して第1戦へエントリーをお願いします🙏\n` +
            `集まらなければ20:30に最終判定を行います。\n` +
            extensionTargetMarker(base.targetKey) +
            (spectatorIds.length ? `\n\n${spectatorIds.map((id) => `<@${id}>`).join(' ')}` : ''),
          components: [
            {
              type: 1,
              components: [
                {
                  type: 2,
                  label: `🙋${namePrefix}の第1戦に参加する！ (あと${shortfall}名)`,
                  style: 3,
                  custom_id: buildSpectatorAcceptCustomId(def.key, lobbyKey, cardMessageId)
                }
              ]
            }
          ],
          allowed_mentions: { users: spectatorIds },
        };
      }

      // B. 助っ人募集
      if (firstMatchCount >= 8 && lateCount >= 1) {
        return {
          ...base,
          type: 'HELP_RECRUIT',
          action: `${actionLabel} 助っ人募集`,
          isReady: false,
          content: `🚨 <@&${CONFIG.NOTIFICATION_ROLE_ID}> **【21:00開始の第1試合${namePrefix}の助っ人をピンポイント募集中！】**\n\n` +
            `・**${def.shortName}${nameBracket}**: 第1試合（21:00〜）があと **${shortfall}名** 不足！（2戦目からは途中参加の方が ${lateCount}名 合流予定✨）\n` +
            `💡 **「21:00から1試合だけならできる！」という方はいませんか？**\n` +
            `下のボタンから1戦だけ助っ人エントリーをお願いします！`,
          components: [
            {
              type: 1,
              components: [
                {
                  type: 2,
                  label: `⏱️ 【助っ人急募】1戦だけ参加する！ (あと${shortfall}名)`,
                  style: 1,
                  custom_id: buildHelpRecruitCustomId(def.joinPrefix, cardMessageId)
                }
              ]
            }
          ],
          allowed_mentions: { roles: [CONFIG.NOTIFICATION_ROLE_ID] },
        };
      }

      // C. 中止
      const entryIds = idsIn(lobbyStatus.eligibleLines);
      const cancelMentions = entryIds.length > 0
        ? `\n\n通知: ${entryIds.map((id) => `<@${id}>`).join(' ')}`
        : '';

      const cancelLobbyNote = lobbyName ? `（※開催確定したロビーは予定通り進行します）\n\n` : `\n\n`;

      return {
        ...base,
        type: 'CANCEL',
        action: `${actionLabel} 中止`,
        isReady: false,
        content: `🛑 **【本日の${def.name}${nameBracket}は中止です】**\n\n` +
          `20:00時点で${lobbyName ? `${lobbyName}の` : ''}第1試合の参加者が ${firstMatchCount}/${DAY_CAPACITY}名 と集まらなかったため、本日の${lobbyName || def.name}は中止とします。\n` +
          `エントリーしてくださった皆さん、ありがとうございました。\n` +
          cancelLobbyNote +
          `💡 集まれる人で遊びたい場合は、下のボタンから通常募集を立てられます。` +
          cancelMentions,
        components: [
          {
            type: 1,
            components: [
              { type: 2, label: "⚔️ 通常募集を立てる", style: 1, custom_id: "portal_recruit" }
            ]
          }
        ],
        allowed_mentions: { users: entryIds },
      };
    }

    let decisions = [];
    if (dayKey === 'sat') {
      const combined = summary.status.combined;
      if (combined?.mode === 'BOTH') {
        decisions = [
          evaluateLobbyDecision({
            lobbyKey: 'high',
            lobbyName: '上位帯ロビー',
            lobbyStatus: summary.status.high,
            spectatorLines: summary.status.spectator?.lines,
            def,
            cardMessageId: summary.messageId,
          }),
          evaluateLobbyDecision({
            lobbyKey: 'low',
            lobbyName: '中初級帯ロビー',
            lobbyStatus: summary.status.low,
            spectatorLines: summary.status.spectator?.lines,
            def,
            cardMessageId: summary.messageId,
          }),
        ];
      } else if (combined?.mode === 'HIGH_ONLY' || combined?.mode === 'LOW_ONLY') {
        decisions = [
          evaluateLobbyDecision({
            lobbyKey: 'high',
            lobbyName: '上位帯ロビー',
            lobbyStatus: summary.status.high,
            spectatorLines: summary.status.spectator?.lines,
            def,
            cardMessageId: summary.messageId,
          }),
          evaluateLobbyDecision({
            lobbyKey: 'low',
            lobbyName: '中初級帯ロビー',
            lobbyStatus: summary.status.low,
            spectatorLines: summary.status.spectator?.lines,
            def,
            cardMessageId: summary.messageId,
          }),
        ];
      } else if (combined?.mode === 'COMBINED_LOWER' || combined?.mode === 'COMBINED_UPPER') {
        const isLower = combined.mode === 'COMBINED_LOWER';
        const baseTitle = isLower ? '中初級ベース（上位はオフレーン調整）' : '上位ベース（中初級から繰り上げ）';
        const breakdownText = isLower
          ? `中初級 ${combined.lowNativeM1Count}名＋上位サポ ${combined.supportHighCount}名`
          : `上位 ${combined.highNativeM1Count}名＋中初級繰上 ${combined.promotableLowCount}名`;
        const attendeeIds = idsIn(combined.selectedLines);
        const excludedIds = idsIn(combined.excludedLines);
        const excludedNames = excludedIds.map((id) => {
          const p = summary.playerMap ? (typeof summary.playerMap.get === 'function' ? summary.playerMap.get(id) : summary.playerMap[id]) : null;
          return p?.name || `ID:${id}`;
        });
        const nameSuffix = excludedNames.length > 0 ? `（${excludedNames.map((n) => `${n}さん`).join('、')}）` : '';
        const excludeNote = excludedIds.length > 0
          ? `\nℹ️ 条件外（${isLower ? '通常上位' : '上の帯NG'}）の方 ${excludedIds.length}名${nameSuffix} は今回は見学・次回優先枠となります。${isLower ? '' : '（※見学VCも歓迎・日曜お祭り枠も募集中です）'}`
          : '';
        const attendeeMentions = attendeeIds.length > 0
          ? `\n\n集合をお願いします 🎮 ${attendeeIds.map((id) => `<@${id}>`).join(' ')}`
          : '';
        decisions = [{
          targetKey: 'combined',
          targetLabel: EXTENSION_TARGET_LABELS.combined,
          firstMatchCount: combined.match1ActiveCount,
          shortfall: Math.max(0, DAY_CAPACITY - combined.match1ActiveCount),
          lateCount: 0,
          cancelEntryIds: attendeeIds,
          type: 'CONFIRMED',
          action: `合同1卓 開催確定（${isLower ? '中初級ベース' : '上位ベース'}）`,
          isReady: true,
          content: `🎉 **【本日20:00 判定: 合同1卓 開催確定！】**\n${def.emoji} **${def.name}** は合計 **${combined.match1ActiveCount}名**（${breakdownText}）集まったため、**${baseTitle}** で1卓開催します！21:00より開始します。ポータルのバランサーでチーム分けを行います。${excludeNote}${attendeeMentions}`,
          allowed_mentions: { users: attendeeIds },
        }];
      } else if (combined?.mode === 'COMBINED_MATCH2_LOWER' || combined?.mode === 'COMBINED_MATCH2_UPPER') {
        const isLower = combined.mode === 'COMBINED_MATCH2_LOWER';
        const baseTitle = isLower ? '中初級ベース（上位はオフレーン調整）' : '上位ベース（中初級から繰り上げ）';
        const attendeeIds = idsIn(combined.selectedLines);
        const excludedIds = idsIn(combined.excludedLines);
        const excludedNames = excludedIds.map((id) => {
          const p = summary.playerMap ? (typeof summary.playerMap.get === 'function' ? summary.playerMap.get(id) : summary.playerMap[id]) : null;
          return p?.name || `ID:${id}`;
        });
        const nameSuffix = excludedNames.length > 0 ? `（${excludedNames.map((n) => `${n}さん`).join('、')}）` : '';
        const excludeNote = excludedIds.length > 0
          ? `\nℹ️ 条件外（${isLower ? '通常上位' : '上の帯NG'}）の方 ${excludedIds.length}名${nameSuffix} は今回は見学・次回優先枠となります。${isLower ? '' : '（※見学VCも歓迎・日曜お祭り枠も募集中です）'}`
          : '';
        const attendeeMentions = attendeeIds.length > 0
          ? `\n\n集合をお願いします 🎮 ${attendeeIds.map((id) => `<@${id}>`).join(' ')}`
          : '';
        decisions = [{
          targetKey: 'combined',
          targetLabel: EXTENSION_TARGET_LABELS.combined,
          firstMatchCount: combined.bestCount ?? 0,
          shortfall: combined.bestShortfall ?? DAY_CAPACITY,
          lateCount: 0,
          cancelEntryIds: attendeeIds,
          type: 'MATCH2_CONFIRMED',
          action: `合同1卓 第2戦から開催確定（${isLower ? '中初級ベース' : '上位ベース'}）`,
          isReady: true,
          content: `🎉 **【本日20:00 判定: 合同1卓 第2戦から開催確定！】**\n${def.emoji} **${def.name}** は第2戦から **${combined.match2ActiveCount}名** 揃うため、**${baseTitle}** で第2戦から開催します！開始時刻は主催者からの案内をお待ちください。${excludeNote}${attendeeMentions}`,
          allowed_mentions: { users: attendeeIds },
        }];
      } else {
        // RECRUITING（合同1卓でも厳格保護により10名未満）
        const playerMap = summary.playerMap;
        const specM1Lines = (summary.status.spectator?.lines || []).filter((l) => !/2戦目/.test(l));
        const getSpecPlayer = (l) => {
          const id = extractDiscordId(l);
          return id && playerMap ? (typeof playerMap.get === 'function' ? playerMap.get(id) : playerMap[id]) : null;
        };
        const specForUpper = specM1Lines.filter((l) => {
          const p = getSpecPlayer(l);
          const isUpper = p && p.mmr != null ? Number(p.mmr) >= BAND_BOUNDARY_MMR : /【プラ|【エメ|【ダイヤ|【マス|【グラマス|【チャレ/.test(l);
          if (isUpper) return true;
          return normalizeTierPromotionPref(p?.tier_promotion_pref) !== 'never';
        });
        // 2026-12-24 統一仕様: フラグに関係なく上位帯全員を中初級ベース卓の補充候補とする（オフレーン制限維持）
        const specForLower = [...specM1Lines];

        const lowerReach = (combined?.lowerBaseM1Count ?? 0) + specForLower.length >= DAY_CAPACITY;
        const upperReach = (combined?.upperBaseM1Count ?? 0) + specForUpper.length >= DAY_CAPACITY;

        if (lowerReach || upperReach) {
          const useLower = lowerReach && (!upperReach || (combined.lowNativeM1Count >= combined.highNativeM1Count));
          const targetSpecs = useLower ? specForLower : specForUpper;
          const baseCount = useLower ? combined.lowerBaseM1Count : combined.upperBaseM1Count;
          const sf = Math.max(1, DAY_CAPACITY - baseCount);
          const specIds = idsIn(targetSpecs);
          const baseLabel = useLower ? '中初級ベース' : '上位ベース';
          const acceptKey = useLower ? 'combined_lower' : 'combined_upper';
          decisions = [{
            targetKey: 'combined',
            targetLabel: EXTENSION_TARGET_LABELS.combined,
            firstMatchCount: baseCount,
            shortfall: sf,
            lateCount: (summary.status.high?.match2LateLines?.length ?? 0) + (summary.status.low?.match2LateLines?.length ?? 0),
            cancelEntryIds: idsIn([
              ...(summary.status.high?.eligibleLines || []),
              ...(summary.status.low?.eligibleLines || []),
            ]),
            type: 'SPECTATOR_REQUEST',
            action: `合同1卓（${baseLabel}）観戦枠への参加依頼`,
            isReady: false,
            content: `🙋 **【参加のお願い】${def.name}（${baseLabel}）**\n` +
              `現在、第1戦の出場対象は ${baseCount}/${DAY_CAPACITY}名 で、あと **${sf}名** 足りません。\n` +
              `観戦希望の方が入ってくれれば開催できます。出られそうな方は、下のボタンを押して第1戦へエントリーをお願いします🙏\n` +
              `集まらなければ20:30に最終判定を行います。\n` +
              extensionTargetMarker('combined') +
              (specIds.length ? `\n\n${specIds.map((id) => `<@${id}>`).join(' ')}` : ''),
            components: [{
              type: 1,
              components: [{
                type: 2,
                label: `🙋 ${baseLabel}の第1戦に参加する！ (あと${sf}名)`,
                style: 3,
                custom_id: buildSpectatorAcceptCustomId(def.key, acceptKey, summary.messageId),
              }]
            }],
            allowed_mentions: { users: specIds },
          }];
        } else {
          const bestCount = combined?.bestCount ?? 0;
          const bestSf = combined?.bestShortfall ?? DAY_CAPACITY;
          const totalLateCount = (summary.status.high?.match2LateLines?.length ?? 0) + (summary.status.low?.match2LateLines?.length ?? 0);
          if (bestCount >= 8 && totalLateCount >= 1) {
            const baseLabel = combined?.bestBase === 'lower' ? '中初級ベース' : '上位ベース';
            decisions = [{
              targetKey: 'combined',
              targetLabel: EXTENSION_TARGET_LABELS.combined,
              firstMatchCount: bestCount,
              shortfall: bestSf,
              lateCount: totalLateCount,
              cancelEntryIds: idsIn([
                ...(summary.status.high?.eligibleLines || []),
                ...(summary.status.low?.eligibleLines || []),
              ]),
              type: 'HELP_RECRUIT',
              action: `合同1卓（${baseLabel}）助っ人募集`,
              isReady: false,
              content: `🚨 <@&${CONFIG.NOTIFICATION_ROLE_ID}> **【21:00開始の第1試合（${baseLabel}）の助っ人をピンポイント募集中！】**\n\n` +
                `・**${def.shortName}**: 第1試合（21:00〜）があと **${bestSf}名** 不足！（2戦目からは途中参加の方が ${totalLateCount}名 合流予定✨）\n` +
                `💡 **「21:00から1試合だけならできる！」という方はいませんか？**\n` +
                `下のボタンから1戦だけ助っ人エントリーをお願いします！`,
              components: [{
                type: 1,
                components: [{
                  type: 2,
                  label: `⏱️ 【助っ人急募】1戦だけ参加する！ (あと${bestSf}名)`,
                  style: 1,
                  custom_id: buildHelpRecruitCustomId(def.joinPrefix, summary.messageId),
                }]
              }],
              allowed_mentions: { roles: [CONFIG.NOTIFICATION_ROLE_ID] },
            }];
          } else {
            const allEntryIds = idsIn([
              ...(summary.status.high?.eligibleLines || []),
              ...(summary.status.low?.eligibleLines || []),
            ]);
            const cancelMentions = allEntryIds.length > 0
              ? `\n\n通知: ${allEntryIds.map((id) => `<@${id}>`).join(' ')}`
              : '';
            decisions = [{
              targetKey: 'combined',
              targetLabel: EXTENSION_TARGET_LABELS.combined,
              firstMatchCount: bestCount,
              shortfall: bestSf,
              lateCount: totalLateCount,
              cancelEntryIds: allEntryIds,
              type: 'CANCEL',
              action: '合同1卓 中止（厳格保護・人数未達）',
              isReady: false,
              content: `🛑 **【本日の${def.name}は中止です】**\n\n` +
                `20:00時点で合同1卓の成立条件（10名・厳格保護適用）を満たさなかったため、本日の定期カスタムは中止とします。\n` +
                `（現在：上位帯 ${combined?.highNativeM1Count ?? 0}名 ／ 中初級帯 ${combined?.lowNativeM1Count ?? 0}名）\n` +
                `エントリーしてくださった皆さん、ありがとうございました。\n\n` +
                `💡 集まれる人で遊びたい場合は、下のボタンから通常募集を立てられます。` +
                cancelMentions,
              components: [{
                type: 1,
                components: [
                  { type: 2, label: "⚔️ 通常募集を立てる", style: 1, custom_id: "portal_recruit" }
                ]
              }],
              allowed_mentions: { users: allEntryIds },
            }];
          }
        }
      }
    } else {
      // 日曜（お祭り枠・単一集計）
      const sunDecision = evaluateLobbyDecision({
        lobbyKey: 'all',
        lobbyName: '',
        lobbyStatus: summary.status.breakdown || {
          match1Count: summary.status.joined,
          match2LateLines: [],
          match1Lines: summary.lines,
          eligibleLines: summary.lines,
          isMatch1Ready: summary.status.isReady,
          isMatch2Ready: false,
        },
        spectatorLines: summary.status.spectator?.lines,
        def,
        cardMessageId: summary.messageId,
      });
      decisions = [sunDecision];
    }

    const postChannelId = summary.channelId || channelId;
    const replyTo = summary.messageId ? { message_reference: { message_id: summary.messageId, fail_if_not_exists: false } } : {};
    const todayJst = todayJstStr;
    const skipCancel = NO_CANCEL_NOTICE_DATES.includes(todayJst);

    // SPEC 48: 20:00本判定が丸ごと落ちて判定告知が無い日は、20:30最終判定が全対象を拾う
    if (phase === 'final2030' && extensionTargets.size === 0 && !hadEarlierDecision) {
      extensionTargets = new Set(decisions.map((d) => d.targetKey));
      console.log('[Check2000] 20:30最終判定: 本判定の告知が無いため全対象を最終判定します');
    }
    // SPEC 48 ＋ 決定16: 段階に応じて決定を変換する（19:30助っ人募集 / 20:00判定延長・代替移行 / 20:30最終判定）
    decisions = transformCheckDecisions(decisions, phase, {
      def,
      cardMessageId: summary.messageId,
      extensionTargets,
      portalUrl: getPortalUrl(env),
    });
    if (decisions.length === 0) {
      const reason = phase === 'pre1930'
        ? '助っ人募集の対象なし（8〜9名で未確定の対象がない）'
        : '判定延長の対象なし（20:00で確定・中止済み）';
      console.log(`[Check2000] ${phaseLabel}: ${reason}のため投稿なし`);
      return { action: 'skipped', reason };
    }

    // チャンネルの自浄: 過去のリマインド・催促を削除して最新の判定メッセージ1通に保つ
    // （延長対象の走査は自浄前に済ませてある）
    await cleanupOldReminderMessages(env, postChannelId);

    const outcomes = [];
    for (const d of decisions) {
      if (d.type === 'CANCEL' && skipCancel) {
        console.log(`[Check2000] ${todayJst} は中止告知を出さない日のため${d.action}をスキップ`);
        continue;
      }
      const postRes = await fetchWithRetry(`https://discord.com/api/v10/channels/${postChannelId}/messages`, {
        method: 'POST',
        headers: { 'Authorization': `Bot ${env.DISCORD_TOKEN}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          content: d.content,
          ...(d.embeds ? { embeds: d.embeds } : {}),
          components: d.components || [],
          allowed_mentions: d.allowed_mentions || {},
          ...replyTo,
        })
      });
      outcomes.push(postOutcome(postRes, d.action));
      console.log(`[Check2000] ${d.action} を投稿しました: ${def.name}`);
    }

    // SPEC 48: 助っ人募集を新規に開始したら管理者へ通知する（DM優先、失敗時は管理者通知チャンネル）
    const newlyStartedHelp = decisions.filter(
      (d) => d.type === 'HELP_RECRUIT' && !extensionTargets.has(d.targetKey)
    );
    if (newlyStartedHelp.length > 0 && outcomes.some((o) => o.action === 'posted')) {
      const lines = newlyStartedHelp.map((d) =>
        `・${def.name}（${d.targetLabel}）: 現在${d.firstMatchCount}/${DAY_CAPACITY}名、あと${Math.max(1, DAY_CAPACITY - d.firstMatchCount)}名`
      );
      const adminContent =
        `🙋 **カスタム助っ人募集を自動投稿しました**\n${lines.join('\n')}\n` +
        `判定は20:30まで延長します（20:30に最終判定、集まらなければ中止）。`;
      const dmOk = await sendDirectMessage(env.DISCORD_TOKEN, CONFIG.ADMIN_ID, adminContent)
        .catch(() => false);
      if (!dmOk) {
        await notifyAdminNotice(env, 'カスタム助っ人募集を自動投稿しました', adminContent, {
          action: `checkCustomStatus(${phaseLabel})`,
        }).catch((e) => console.warn('[Check2000] 管理者通知に失敗:', e));
      }
    }

    // 合同1卓（上位ベース）確定時、繰り上げ対象の中初級参加者へ個別DM＆定着追跡ログを記録（冪等）
    if (
      dayKey === 'sat' &&
      (summary.status?.combined?.mode === 'COMBINED_UPPER' || summary.status?.combined?.mode === 'COMBINED_MATCH2_UPPER') &&
      decisions.some((d) => d.isReady && d.type !== 'CANCEL') &&
      outcomes.some((o) => o.action === 'posted')
    ) {
      const msgKey = summary.messageId || `sat_${todayJst}`;
      await notifyAndLogCombinedPromotions(env, {
        messageId: msgKey,
        channelId: postChannelId,
        combined: summary.status.combined,
        playerMap: summary.playerMap,
      }).catch((e) => console.warn('[Check2000] 繰り上げ個別通知エラー:', e));

      const excludedIds = idsIn(summary.status.combined.excludedLines);
      if (excludedIds.length > 0) {
        await notifyAndLogCombinedExclusions(env, {
          messageId: msgKey,
          channelId: postChannelId,
          combined: summary.status.combined,
          excludedIds,
          playerMap: summary.playerMap,
        }).catch((e) => console.warn('[Check2000] 上の帯NG見送り個別通知エラー:', e));
      }
    }

    // 中止告知の後のカード締め切り / 開催確定時のカード再描画（20:00判定後の LoL ID 表示反映）:
    // 全ての決定が中止（type === 'CANCEL'）になった場合のみカード全体を締め切る。
    // SPECTATOR_REQUEST / HELP_RECRUIT 等の継続募集状態では誤クローズせず開いたまま維持する。
    const cardAction = resolveCheck2000CardAction(decisions);
    // SPEC 48: 最終判定で延長対象だけが中止でも、別ロビーが開催確定済みならカード全体は閉じない
    const suppressClose = phase === 'final2030' && hadEarlierConfirmed;
    if (cardAction === 'close' && !suppressClose && !skipCancel && summary.messageId) {
      await closePeriodicCard(env, postChannelId, summary.messageId)
        .catch((e) => console.warn('[Check2000] 中止したカードの締め切りに失敗:', e));
    } else if (cardAction === 'redraw_confirmed' && summary.messageId && summary.message?.embeds?.[0]) {
      try {
        const updatedEmbed = structuredClone(summary.message.embeds[0]);
        const interestedUsers = summary.recruitId
          ? await fetchInterestedUsers(env, summary.recruitId).catch(() => [])
          : [];
        applyDayCardState(updatedEmbed, dayKey, summary.lines, {
          playerMap: summary.playerMap,
          showIgn: true,
          interestedCount: interestedUsers.length,
          portalUrl: getPortalUrl(env),
        });
        await fetchWithRetry(`https://discord.com/api/v10/channels/${postChannelId}/messages/${summary.messageId}`, {
          method: 'PATCH',
          headers: { 'Authorization': `Bot ${env.DISCORD_TOKEN}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            embeds: [updatedEmbed],
            components: buildDayRecruitComponents(dayKey),
            allowed_mentions: { roles: [] },
          }),
        });
      } catch (patchErr) {
        console.warn('[Check2000] 開催確定後のカードLoL ID再描画に失敗:', patchErr);
      }
    }

    await syncPeriodicChannelTopic(env, { summaries: [summary], force: true, now: new Date() })
      .catch((e) => console.warn('[Check2000] チャンネルトピック更新エラー:', e));

    const hasError = outcomes.some((o) => o.action === 'error');
    const summaryReason = outcomes.map((o) => o.reason).filter(Boolean).join(' / ') || '判定完了';
    return { action: hasError ? 'error' : 'posted', reason: summaryReason };

  } catch (err) {
    console.error('[Check2000] error:', err);
    // 20:00判定は「開催/中止」を告知する最重要処理。ここが落ちると誰にも何も届かないまま
    // 試合時刻を迎えるため、必ず管理者へ通知する（consoleはWorkersで保存されず追跡不能）
    await notifyAdminError(env, err, { action: `checkCustomStatus(${phaseLabel})` });
    return { action: 'error', reason: String(err?.message || err).slice(0, 200) };
  }
}

// 定期実行の記録（bot_cron_runs.detail）に残す結果。Discord への投稿が失敗していたら error にし、
// pg_cron の保険がやり直せるようにする（2026-10-20）
function postOutcome(res, label) {
  if (res && !res.ok) return { action: 'error', reason: `${label}の投稿に失敗 (${res.status})` };
  return { action: 'posted', reason: label };
}
