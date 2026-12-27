import { supabaseAdmin } from './supabaseAdmin';

// ============================================================
// いま募集中リスト（2026-12-27 本人指示）
// Bot が記録する recruitments 台帳（status='open'・定期カスタム以外）を
// トップページに表示する。参加操作は Discord の募集カード側のみ。
// 期限切れ除外は Bot の自動消灯（開始予定または投稿から3時間）と同じ基準。
// ============================================================

const GUILD_ID = '1485636149379858567';
const STALE_MS = 3 * 60 * 60 * 1000;

export interface ActiveRecruitment {
  id: string;
  mode: string;
  maxCount: number;
  joinedCount: number;
  spectatorCount: number;
  ownerName: string;
  /** 開始予定の表示文字列（JST）。未定は「集まり次第」 */
  startLabel: string;
  messageUrl: string | null;
}

interface RecruitmentRow {
  id: string;
  discord_message_id: string | null;
  discord_channel_id: string | null;
  owner_discord_id: string;
  mode: string | null;
  max_count: number | null;
  start_at: string | null;
  created_at: string;
}

interface ParticipantRow {
  recruitment_id: string;
  discord_id: string;
  user_name: string | null;
  style: string | null;
  is_cancelled: boolean | null;
}

/** 開始予定（なければ投稿）から3時間過ぎたら期限切れ（Bot自動消灯と同じ基準） */
export function isStaleRecruitment(
  row: Pick<RecruitmentRow, 'start_at' | 'created_at'>,
  now: Date,
): boolean {
  const base = row.start_at ? new Date(row.start_at).getTime() : new Date(row.created_at).getTime();
  if (Number.isNaN(base)) return true;
  return now.getTime() - base > STALE_MS;
}

/** 開始予定の JST 表示。未定・不正は「集まり次第」 */
export function formatStartLabel(startAt: string | null, now: Date): string {
  if (!startAt) return '集まり次第';
  const t = new Date(startAt).getTime();
  if (Number.isNaN(t)) return '集まり次第';
  const jst = new Date(t + 9 * 3600 * 1000);
  const nowJst = new Date(now.getTime() + 9 * 3600 * 1000);
  const hhmm = `${String(jst.getUTCHours()).padStart(2, '0')}:${String(jst.getUTCMinutes()).padStart(2, '0')}`;
  const sameDay =
    jst.getUTCFullYear() === nowJst.getUTCFullYear() &&
    jst.getUTCMonth() === nowJst.getUTCMonth() &&
    jst.getUTCDate() === nowJst.getUTCDate();
  if (sameDay) return `今日 ${hhmm}〜`;
  return `${jst.getUTCMonth() + 1}/${jst.getUTCDate()} ${hhmm}〜`;
}

/** 台帳行＋参加者行から表示用リストへ（純関数・テスト対象） */
export function buildActiveRecruitments(
  rows: RecruitmentRow[],
  participants: ParticipantRow[],
  now: Date,
): ActiveRecruitment[] {
  const byRecruitment = new Map<string, ParticipantRow[]>();
  for (const p of participants) {
    if (p.is_cancelled) continue;
    const list = byRecruitment.get(p.recruitment_id) || [];
    list.push(p);
    byRecruitment.set(p.recruitment_id, list);
  }
  return rows
    .filter((r) => r.mode !== '定期カスタム' && !isStaleRecruitment(r, now))
    .map((r) => {
      const parts = byRecruitment.get(r.id) || [];
      const joined = parts.filter((p) => p.style !== 'spectator');
      const spectators = parts.filter((p) => p.style === 'spectator');
      const owner = parts.find((p) => p.discord_id === r.owner_discord_id);
      return {
        id: r.id,
        mode: r.mode || 'ノーマル',
        maxCount: r.max_count || 5,
        joinedCount: joined.length,
        spectatorCount: spectators.length,
        ownerName: owner?.user_name || '不明',
        startLabel: formatStartLabel(r.start_at, now),
        messageUrl:
          r.discord_channel_id && r.discord_message_id
            ? `https://discord.com/channels/${GUILD_ID}/${r.discord_channel_id}/${r.discord_message_id}`
            : null,
      };
    });
}

/**
 * 募集中リストを取得する。取得失敗時は null（トップ側でセクション非表示）。
 * 0件は空配列。
 */
export async function loadActiveRecruitments(now = new Date()): Promise<ActiveRecruitment[] | null> {
  if (!supabaseAdmin) return null;
  try {
    const { data: rows, error } = await supabaseAdmin
      .from('recruitments')
      .select('id, discord_message_id, discord_channel_id, owner_discord_id, mode, max_count, start_at, created_at')
      .eq('status', 'open')
      .neq('mode', '定期カスタム')
      .order('created_at', { ascending: false })
      .limit(20);
    if (error || !rows) return null;
    const fresh = (rows as RecruitmentRow[]).filter((r) => !isStaleRecruitment(r, now));
    if (fresh.length === 0) return [];
    const { data: parts, error: partError } = await supabaseAdmin
      .from('recruitment_participants')
      .select('recruitment_id, discord_id, user_name, style, is_cancelled')
      .in('recruitment_id', fresh.map((r) => r.id))
      .eq('is_cancelled', false);
    if (partError) return null;
    return buildActiveRecruitments(fresh, (parts || []) as ParticipantRow[], now);
  } catch {
    return null;
  }
}
