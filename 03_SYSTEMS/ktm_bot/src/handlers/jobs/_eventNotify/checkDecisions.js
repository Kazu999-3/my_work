import { CONFIG, getPortalUrl } from '../../../config.js';
import { DAY_CAPACITY } from '../../../utils/recruitmentStatus.js';
import { buildAltMenuVoteEmbed, buildAltMenuVoteComponents, buildAltFestivalPickUrl } from '../../buttons/altMenuVote.js';
import { KTM_RULE_COPY } from '../../../../../../shared/ktm_rules_copy.mjs';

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

