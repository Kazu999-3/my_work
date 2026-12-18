export interface RecruitmentActivityRow {
  id?: string | number;
  user_id: string;
  user_name?: string | null;
  action: string;
  message_id?: string | null;
  created_at: string;
}

export interface CombinedPromotionItem {
  id: string;
  userId: string;
  userName: string;
  messageId: string | null;
  promotedAt: string;
  rejoinedWithin4Weeks: boolean;
  rejoinedAt: string | null;
}

export interface CombinedPromotionSummary {
  total: number;
  rejoinedCount: number;
  retentionPct: number;
  items: CombinedPromotionItem[];
}

const FOUR_WEEKS_MS = 28 * 24 * 60 * 60 * 1000;

/**
 * 合同卓（上位ベース）へ繰り上げ参加した中初級参加者のその後4週間以内の再参加表明を決定的に集計する。
 * 同じログ配列に対して常に同じ結果を返す（現在時刻に依存しない）。
 */
export function summarizeCombinedPromotions(
  logs: RecruitmentActivityRow[],
  limit = 30,
): CombinedPromotionSummary {
  const safeLogs = Array.isArray(logs) ? logs : [];

  // ユーザーごとの JOIN 時刻（昇順）を索引化
  const joinsByUser = new Map<string, { ms: number; iso: string }[]>();
  for (const row of safeLogs) {
    if (row?.action !== 'JOIN' || !row.user_id || !row.created_at) continue;
    const ms = new Date(row.created_at).getTime();
    if (!Number.isFinite(ms)) continue;
    const uid = String(row.user_id);
    const list = joinsByUser.get(uid) || [];
    list.push({ ms, iso: row.created_at });
    joinsByUser.set(uid, list);
  }
  for (const list of joinsByUser.values()) {
    list.sort((a, b) => a.ms - b.ms);
  }

  // COMBINED_PROMOTE ログを新しい順に並べ、同一 (user_id, message_id) は重複排除
  const promoteRows = safeLogs
    .filter((r) => r?.action === 'COMBINED_PROMOTE' && r.user_id && r.created_at)
    .map((r) => ({ row: r, ms: new Date(r.created_at).getTime() }))
    .filter((x) => Number.isFinite(x.ms))
    .sort((a, b) => b.ms - a.ms || String(a.row.user_id).localeCompare(String(b.row.user_id)));

  const seenKey = new Set<string>();
  const items: CombinedPromotionItem[] = [];

  for (const { row, ms } of promoteRows) {
    const uid = String(row.user_id);
    const msgId = row.message_id ? String(row.message_id) : null;
    const dedupKey = msgId ? `${uid}:${msgId}` : `${uid}:${row.created_at}`;
    if (seenKey.has(dedupKey)) continue;
    seenKey.add(dedupKey);

    const windowEndMs = ms + FOUR_WEEKS_MS;
    const userJoins = joinsByUser.get(uid) || [];
    const nextJoin = userJoins.find((j) => j.ms > ms && j.ms <= windowEndMs) || null;

    items.push({
      id: row.id != null ? String(row.id) : dedupKey,
      userId: uid,
      userName: row.user_name || '名前なし',
      messageId: msgId,
      promotedAt: row.created_at,
      rejoinedWithin4Weeks: Boolean(nextJoin),
      rejoinedAt: nextJoin ? nextJoin.iso : null,
    });

    if (items.length >= limit) break;
  }

  const total = items.length;
  const rejoinedCount = items.filter((i) => i.rejoinedWithin4Weeks).length;
  const retentionPct = total > 0 ? Math.round((rejoinedCount / total) * 100) : 0;

  return {
    total,
    rejoinedCount,
    retentionPct,
    items,
  };
}

export interface OneTimeFollowupItem {
  name: string;
  firstDay: string;
  daysSince: number;
}

const ONE_DAY_MS = 24 * 60 * 60 * 1000;

/**
 * 初参加1回きりで14〜28日空いているアクティブメンバーを抽出する（決定的な純関数）。
 */
export function extractOneTimeFollowups(
  daysOf: Map<string, string[]>,
  activePlayerNames: Set<string>,
  nowMs: number,
  limit = 10,
): OneTimeFollowupItem[] {
  const result: OneTimeFollowupItem[] = [];
  for (const [name, days] of daysOf.entries()) {
    if (!activePlayerNames.has(name) || days.length !== 1) continue;
    const firstDay = days[0];
    const firstMs = Date.parse(`${firstDay}T00:00:00+09:00`);
    if (!Number.isFinite(firstMs)) continue;
    const daysSince = Math.floor((nowMs - firstMs) / ONE_DAY_MS);
    if (daysSince >= 14 && daysSince <= 28) {
      result.push({ name, firstDay, daysSince });
    }
  }
  return result
    .sort((a, b) => b.firstDay.localeCompare(a.firstDay) || a.name.localeCompare(b.name))
    .slice(0, limit);
}
