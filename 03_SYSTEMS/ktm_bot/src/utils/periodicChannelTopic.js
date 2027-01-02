import { CONFIG } from '../config.js';
import { fetchSupabase } from './supabase.js';
import { resolveWeekendTargets } from './recruitmentStatus.js';
import { isAfterDayDecisionTime } from '../ui/embeds.js';

export const PERIODIC_TOPIC_STATE_KEY = 'periodic_channel_topic_state';
export const TOPIC_COOLDOWN_MS = 10 * 60 * 1000;

/**
 * 週末定期カスタムの集計状況から #定期カスタム のチャンネルトピック文言を組み立てる純粋関数
 */
export function buildPeriodicChannelTopic(summaries, now = new Date(), options = {}) {
  const list = Array.isArray(summaries) ? summaries.filter((s) => s && s.status && s.target) : [];
  if (list.length === 0) {
    return '⚔️ 週末定期カスタム（毎週土日 21:00〜）';
  }

  const jstDay = new Date(now.getTime() + 9 * 3600 * 1000).getUTCDay();
  const preferredKey = jstDay === 0 ? 'sun' : 'sat';
  const primary = list.find((s) => s.target.dayKey === preferredKey) || list[0];
  const { target, status } = primary;
  const afterDecision = typeof options?.afterDecision === 'boolean'
    ? options.afterDecision
    : isAfterDayDecisionTime(target.dayKey, now);

  if (target.dayKey === 'sat') {
    const high = status.high || { isReady: false, remaining: 10 };
    const low = status.low || { isReady: false, remaining: 10 };
    const lowRem = low.match1Remaining ?? low.remaining ?? 10;
    const highRem = high.match1Remaining ?? high.remaining ?? 10;
    const shortfall = status.combined?.bestShortfall ?? status.remaining ?? 10;

    if (high.isReady && low.isReady) {
      return '✅ 土曜21:00カスタム 両ロビー開催確定！（上位・中初級）';
    }
    if (high.isReady) {
      return afterDecision
        ? '✅ 土曜21:00カスタム 上位帯開催確定・中初級帯中止'
        : `✅ 土曜21:00カスタム 上位帯開催確定・中初級帯あと${lowRem}名`;
    }
    if (low.isReady) {
      return afterDecision
        ? '✅ 土曜21:00カスタム 中初級帯開催確定・上位帯中止'
        : `✅ 土曜21:00カスタム 中初級帯開催確定・上位帯あと${highRem}名`;
    }
    if (status.combined?.isReady) {
      const mode = status.combined.mode;
      const isLower = mode === 'COMBINED_LOWER' || mode === 'COMBINED_MATCH2_LOWER';
      if (!afterDecision) {
        return isLower
          ? `✅ 🍀 土曜21:00カスタム【中初級ベース】合同1卓開催確定！中初級帯あと${lowRem}名`
          : `✅ 土曜21:00カスタム 合同1卓開催確定！中初級帯あと${lowRem}名`;
      }
      if (isLower) {
        return '✅ 🍀 土曜21:00カスタム【中初級ベース】合同1卓開催確定！';
      }
      if (mode === 'COMBINED_UPPER' || mode === 'COMBINED_MATCH2_UPPER') {
        return '✅ 土曜21:00カスタム 合同1卓開催確定！（上位ベース）';
      }
      return '✅ 土曜21:00カスタム 合同1卓開催確定！';
    }
    if (afterDecision) {
      return '🛑 土曜21:00カスタム 本日は中止';
    }
    return `⚔️ 土曜21:00カスタム受付中・中初級帯あと${lowRem}名（全体あと${shortfall}名）`;
  }

  const rem = status.breakdown?.match1Remaining ?? status.remaining ?? 10;
  if (status.isReady) {
    return '✅ 日曜21:00お祭りカスタム 開催確定！';
  }
  if (afterDecision) {
    return '🛑 日曜21:00お祭りカスタム 本日は中止';
  }
  return `🎪 日曜21:00お祭りカスタム受付中・あと${rem}名`;
}

/**
 * #定期カスタム チャンネルのトピックを実カード（台帳）に連動して更新する。
 * レート制限（10分間に2回まで）対策として 10分クールダウン＋同文言スキップ＋429時サイレントスキップを行う。
 */
export async function syncPeriodicChannelTopic(env, { summaries = null, force = false, now = new Date() } = {}) {
  const botToken = env?.DISCORD_TOKEN || env?.DISCORD_BOT_TOKEN;
  const channelId = CONFIG.PERIODIC_RECRUIT_CHANNEL_ID || CONFIG.MATCH_CHANNEL_ID;
  if (!botToken || !channelId) {
    return { ok: false, skipped: true, reason: 'missing_config' };
  }

  let resolvedSummaries = summaries;
  if (!resolvedSummaries) {
    try {
      const { fetchRecentBotMessages, loadDayRecruitmentSummary } = await import('../handlers/jobs/periodicCards.js');
      const recentMessages = await fetchRecentBotMessages(env, channelId);
      const targets = resolveWeekendTargets();
      resolvedSummaries = [];
      for (const target of targets) {
        const summary = await loadDayRecruitmentSummary(env, target, recentMessages);
        if (summary) resolvedSummaries.push(summary);
      }
    } catch (e) {
      console.warn('[ChannelTopic] 集計読み込みに失敗:', e?.message || e);
      return { ok: false, skipped: true, reason: 'summary_load_failed' };
    }
  }

  const topic = buildPeriodicChannelTopic(resolvedSummaries, now);

  try {
    const rows = await fetchSupabase(env, 'ktm_settings', `key=eq.${PERIODIC_TOPIC_STATE_KEY}&select=value`);
    const prev = rows?.[0]?.value;
    if (prev?.topic === topic) {
      return { ok: true, skipped: true, reason: 'unchanged', topic };
    }
    if (!force && prev?.updated_at) {
      const elapsed = now.getTime() - Date.parse(prev.updated_at);
      if (Number.isFinite(elapsed) && elapsed < TOPIC_COOLDOWN_MS) {
        return { ok: true, skipped: true, reason: 'cooldown', topic };
      }
    }
  } catch (e) {
    console.warn('[ChannelTopic] 前回状態取得に失敗（更新試行は続行）:', e?.message || e);
  }

  try {
    const res = await fetch(`https://discord.com/api/v10/channels/${channelId}`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bot ${botToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ topic }),
      signal: AbortSignal.timeout(10_000),
    });

    if (res.status === 429) {
      console.warn('[ChannelTopic] Discord 429 rate limit: トピック更新を次回へ見送ります');
      return { ok: false, skipped: true, reason: 'rate_limited_429', topic };
    }
    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      console.warn(`[ChannelTopic] トピック更新失敗 (${res.status}): ${detail.slice(0, 150)}`);
      return { ok: false, skipped: true, reason: `http_${res.status}`, topic };
    }
  } catch (e) {
    console.warn('[ChannelTopic] トピック更新通信エラー:', e?.message || e);
    return { ok: false, skipped: true, reason: 'network_error', topic };
  }

  await fetchSupabase(
    env,
    'ktm_settings',
    'on_conflict=key',
    'POST',
    {
      key: PERIODIC_TOPIC_STATE_KEY,
      value: { topic, updated_at: now.toISOString() },
      updated_at: now.toISOString(),
    },
    { Prefer: 'resolution=merge-duplicates,return=representation' }
  ).catch(() => {});

  return { ok: true, updated: true, topic };
}
