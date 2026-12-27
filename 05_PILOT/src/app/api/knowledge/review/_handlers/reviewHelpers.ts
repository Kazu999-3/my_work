export const NO_CHAMPION = 'Unknown';
export const DEFAULT_PAGE_SIZE = 50;

// 🛡️ Zero Egress 防衛キャッシュ（審査中の同一・連続クエリによるSupabase転送量を90%以上遮断）
export const reviewCache: {
  channelMapCache: { channelMap: Record<string, string>; videoIdMap: Record<string, string>; timestamp: number } | null;
  pendingItemsCache: { data: any[]; timestamp: number } | null;
  edgeTasksCache: { data: any[]; timestamp: number } | null;
} = {
  channelMapCache: null,
  pendingItemsCache: null,
  edgeTasksCache: null,
};

export const CACHE_TTL_PENDING_MS = 3 * 1000; // 3秒（重複承認防止・即時反映重視）
export const CACHE_TTL_CHANNELS_MS = 15 * 60 * 1000; // 15分

export function invalidateReviewCache() {
  reviewCache.pendingItemsCache = null;
  reviewCache.edgeTasksCache = null;
}

export function extractYoutubeId(url: string): string | null {
  if (!url) return null;
  const m = url.match(/(?:youtu\.be\/|youtube\.com\/(?:embed\/|v\/|watch\?v=|watch\?.+&v=))([a-zA-Z0-9_-]{11})/);
  return m ? m[1] : null;
}

// 再解析（2026-10-19）＆分解（2026-10-26）: 採用しなかった版や分解済みの親記事に付けるタグ。行は消さず、ライブラリ・承認待ちから隠す
export const SUPERSEDED_TAGS = ['__DELETED__', '__SUPERSEDED__', '__DECOMPOSED__'];
export const REANALYZE_REASONS = ['thin', 'focus', 'generic', 'wrong', 'other'];
export const REANALYZE_FOCUS = ['build', 'skill', 'laning', 'jungle', 'objective', 'macro', 'teamfight', 'matchup', 'mindset'];

export function withTags(tags: string[] | null | undefined, add: string[]): string[] {
  const base = Array.isArray(tags) ? tags : [];
  return Array.from(new Set([...base, ...add]));
}

// SPEC 58: 一括処理（auto_pass / auto_archive）の除外条件を GET 一覧と一致させる。
const RETRYABLE_REANALYZE_ERROR_RE = /タイムアウト|時間制限|429|RESOURCE_EXHAUSTED|利用上限|過負荷|一時エラー/;

export async function fetchRunningReanalysisIds(db: any): Promise<Set<number>> {
  const since = new Date(Date.now() - 7 * 24 * 3600 * 1000).toISOString();
  const { data } = await db
    .from('edge_tasks')
    .select('status, payload, error_message, created_at')
    .eq('task_type', 'article_reanalyze')
    .or(`created_at.gte.${since},status.in.(pending,running)`)
    .order('created_at', { ascending: true })
    .limit(1000);
  const running = new Set<number>();
  for (const t of data || []) {
    const aid = Number(t?.payload?.article_id);
    if (!aid) continue;
    const effectiveStatus =
      t.status === 'failed' && RETRYABLE_REANALYZE_ERROR_RE.test(String(t.error_message || ''))
        ? 'pending'
        : t.status;
    if (effectiveStatus === 'pending' || effectiveStatus === 'running') running.add(aid);
  }
  return running;
}

export function backlogExclusionReason(
  row: any,
  draftOriginalIds: Set<number>,
  runningReanalysisIds: Set<number>
): string | null {
  const tags = Array.isArray(row?.tags) ? row.tags : [];
  if (tags.some((t: string) => SUPERSEDED_TAGS.includes(t))) return 'superseded_or_deleted';
  if (draftOriginalIds.has(row.id)) return 'has_reanalysis_draft';
  const rootId: number = row.reanalysis_of ?? row.id;
  if (runningReanalysisIds.has(rootId) || runningReanalysisIds.has(row.id)) return 'reanalysis_in_progress';
  return null;
}

export function draftOriginalIdSet(rows: any[]): Set<number> {
  const ids = new Set<number>();
  for (const r of rows) {
    if (r.reanalysis_of != null) ids.add(r.reanalysis_of);
  }
  return ids;
}
