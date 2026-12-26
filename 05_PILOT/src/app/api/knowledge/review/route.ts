import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabaseClient';
import { getRoster, resolveRosterChampions, resolveRosterChampion, getChampionNameJa } from '@/lib/championRoster';
import { integrateArticles, formatChampionArticleSection, INTEGRATED_TAG } from '@/lib/knowledgeIntegrate';
import { evaluateAutoApproveEligibility, AUTO_APPROVED_TAG, ROLLED_BACK_TAG } from '@/lib/autoApproveFilter';
import { detectArticleLane, LANE_CONFIG, LaneKey } from '@/lib/laneDetector';
import { detectArticleMatchup } from '@/lib/matchupDetector';
import { integrateMatchupArticle } from '@/lib/matchupMemo';
import { formatLaneGuideSection, mergeArticleToLaneGuide, appendSectionToLaneGuide } from '@/lib/laneGuideIntegrate';
import { previewChampionFactsMerge, executeChampionFactsMerge, FactFieldKey } from '@/lib/championFactsMerge';
import { decomposeArticle, saveDecomposedInsights, DecomposedInsight } from '@/lib/knowledgeDecompose';
import { assessArticleDensity, extractArticleSummary, detectIsShortVideo } from '@/lib/articleDensity';
import { calculateFreshness } from '@/lib/patchFreshness';
import { detectChampionsFromText } from '@/lib/championDetector';
import { detectOtherGameArticle } from '@/lib/otherGameFilter';
import { summarizeReviewBacklog } from '@/app/admin/review/_review/backlogSummary';
import {
  evaluateAutoArchiveEligibility,
  computeReviewPriority,
  planAutoDecompose,
  estimateUnknownChampion,
  AUTO_ARCHIVED_TAG,
  AUTO_DECOMPOSED_TAG,
  AUTO_DECOMPOSE_MAX_BATCH,
  ARCHIVE_REASON_TAGS,
  AUTO_ARCHIVE_MIN_AGE_DAYS,
} from '@/lib/reviewBacklogPolicy';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;


function extractYoutubeId(url: string): string | null {
  if (!url) return null;
  const m = url.match(/(?:youtu\.be\/|youtube\.com\/(?:embed\/|v\/|watch\?v=|watch\?.+&v=))([a-zA-Z0-9_-]{11})/);
  return m ? m[1] : null;
}

const NO_CHAMPION = 'Unknown';
const DEFAULT_PAGE_SIZE = 50;

// 🛡️ Zero Egress 防衛キャッシュ（審査中の同一・連続クエリによるSupabase転送量を90%以上遮断）
let channelMapCache: { channelMap: Record<string, string>; videoIdMap: Record<string, string>; timestamp: number } | null = null;
let pendingItemsCache: { data: any[]; timestamp: number } | null = null;
let edgeTasksCache: { data: any[]; timestamp: number } | null = null;
const CACHE_TTL_PENDING_MS = 3 * 1000; // 3秒（重複承認防止・即時反映重視）
const CACHE_TTL_CHANNELS_MS = 15 * 60 * 1000; // 15分

export function invalidateReviewCache() {
  pendingItemsCache = null;
  edgeTasksCache = null;
}

// 再解析（2026-10-19）＆分解（2026-10-26）: 採用しなかった版や分解済みの親記事に付けるタグ。行は消さず、ライブラリ・承認待ちから隠す
const SUPERSEDED_TAGS = ['__DELETED__', '__SUPERSEDED__', '__DECOMPOSED__'];
const REANALYZE_REASONS = ['thin', 'focus', 'generic', 'wrong', 'other'];
const REANALYZE_FOCUS = ['build', 'skill', 'laning', 'jungle', 'objective', 'macro', 'teamfight', 'matchup', 'mindset'];

function withTags(tags: string[] | null | undefined, add: string[]): string[] {
  const base = Array.isArray(tags) ? tags : [];
  return Array.from(new Set([...base, ...add]));
}

// SPEC 58: 一括処理（auto_pass / auto_archive）の除外条件を GET 一覧と一致させる。
// GET で隠れている記事（削除・旧版・分解済みタグ／再解析版のある元記事／再解析進行中）を
// 裏で承認・アーカイブしない。dryRun でも書き込みは一切しない（GET の自動復旧は行わない）。
const RETRYABLE_REANALYZE_ERROR_RE = /タイムアウト|時間制限|429|RESOURCE_EXHAUSTED|利用上限|過負荷|一時エラー/;

async function fetchRunningReanalysisIds(db: any): Promise<Set<number>> {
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
    // GET と同じく、再試行可能なエラーで failed のものは進行中扱い（ここでは復旧の書き込みはしない）
    const effectiveStatus =
      t.status === 'failed' && RETRYABLE_REANALYZE_ERROR_RE.test(String(t.error_message || ''))
        ? 'pending'
        : t.status;
    if (effectiveStatus === 'pending' || effectiveStatus === 'running') running.add(aid);
  }
  return running;
}

function backlogExclusionReason(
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

function draftOriginalIdSet(rows: any[]): Set<number> {
  const ids = new Set<number>();
  for (const r of rows) {
    if (r.reanalysis_of != null) ids.add(r.reanalysis_of);
  }
  return ids;
}

export async function GET(req: NextRequest) {
  try {
    if (!supabase) return NextResponse.json({ error: 'Supabaseクライアントが未初期化です' }, { status: 500 });
    const { searchParams } = new URL(req.url);

    // 🤖 最近の自動承認一覧（1クリック取り消し画面用・2026-12-12）
    if (searchParams.get('mode') === 'recent_auto') {
      const recentLimit = Math.min(50, Math.max(1, parseInt(searchParams.get('limit') || '30', 10) || 30));
      // SPEC 63: ID指定検索。一括分解の後など直近一覧に載らない記事も取り消せるようにする
      const searchId = Number(searchParams.get('id'));
      let recentQuery = supabase
        .from('personal_knowledge')
        .select('id, title, champion, source_url, tags, created_at, review_status')
        .eq('review_status', 'approved')
        .contains('tags', [AUTO_APPROVED_TAG]);
      if (Number.isFinite(searchId) && searchId > 0) {
        recentQuery = recentQuery.eq('id', searchId);
      }
      const { data: rows, error: recErr } = await recentQuery
        .order('id', { ascending: false })
        .limit(recentLimit);
      if (recErr) throw recErr;

      const list = (rows || []).filter(
        (r: any) => !(Array.isArray(r.tags) && (r.tags.includes('__DELETED__') || r.tags.includes(ROLLED_BACK_TAG)))
      );
      const ids = list.map((r: any) => String(r.id));
      const revCounts: Record<string, number> = {};
      if (ids.length > 0) {
        const { data: revs } = await supabase
          .from('knowledge_revisions')
          .select('source_id')
          .in('source_id', ids);
        for (const rev of revs || []) {
          if (rev.source_id) revCounts[rev.source_id] = (revCounts[rev.source_id] || 0) + 1;
        }
      }

      const items = await Promise.all(
        list.map(async (r: any) => {
          const champId = r.champion ? await resolveRosterChampion(r.champion) : null;
          const championNameJa = champId ? await getChampionNameJa(champId) : (r.champion || '不明');
          return {
            id: r.id,
            title: r.title || '(無題)',
            champion: champId || r.champion || '',
            championNameJa,
            source_url: r.source_url || null,
            created_at: r.created_at,
            revisionCount: revCounts[String(r.id)] || 0,
          };
        })
      );

      return NextResponse.json({ success: true, total: items.length, items });
    }

    const offset = Math.max(0, parseInt(searchParams.get('offset') || '0', 10) || 0);
    const limit = Math.min(100, Math.max(1, parseInt(searchParams.get('limit') || String(DEFAULT_PAGE_SIZE), 10)));
    const champion = searchParams.get('champion') || '';
    const type = searchParams.get('type') || ''; // 'video' | 'atomic'
    const channelFilter = searchParams.get('channel') || '';
    const laneFilter = searchParams.get('lane') || ''; // 'COMMON' | 'TOP' | 'JG' | 'MID' | 'ADC' | 'SUP'
    const queryKeyword = (searchParams.get('q') || '').trim().toLowerCase();
    const sort = searchParams.get('sort') || 'created_asc'; // 'created_asc' | 'created_desc' | 'channel_asc' | 'volume_desc' | 'title_asc' | 'facts_desc' | 'priority'（SPEC 58、既定は created_asc のまま）
    const quality = searchParams.get('quality') || ''; // 'thin'（薄い可能性） | 'reanalyzed'（再解析版） | 'approve' | 'check' | 'skip'（承認の目安。2026-10-20）

    // 1. youtube_queue からチャンネル名辞書をロード（キャッシュ活用）
    const now = Date.now();
    let channelMap: Record<string, string> = {};
    let videoIdMap: Record<string, string> = {};

    if (channelMapCache && (now - channelMapCache.timestamp < CACHE_TTL_CHANNELS_MS)) {
      channelMap = channelMapCache.channelMap;
      videoIdMap = channelMapCache.videoIdMap;
    } else {
      const sb = supabase;
      const Q_PAGE = 1000;
      const firstQ = await sb
        .from('youtube_queue')
        .select('url, channel_name', { count: 'exact' })
        .order('updated_at', { ascending: false })
        .range(0, Q_PAGE - 1);
      const queueRows: any[] = [...(firstQ.data || [])];
      const totalQ = Math.min(firstQ.count ?? queueRows.length, Q_PAGE * 5);
      if (totalQ > Q_PAGE) {
        const restPages = Math.ceil(totalQ / Q_PAGE) - 1;
        const restRes = await Promise.all(
          Array.from({ length: restPages }, (_, idx) => {
            const from = (idx + 1) * Q_PAGE;
            return sb
              .from('youtube_queue')
              .select('url, channel_name')
              .order('updated_at', { ascending: false })
              .range(from, from + Q_PAGE - 1);
          })
        );
        for (const r of restRes) {
          if (r.data) queueRows.push(...r.data);
        }
      }

      for (const qr of queueRows) {
        if (qr.url) {
          const trimmedUrl = qr.url.trim();
          const vid = extractYoutubeId(trimmedUrl);
          if (qr.channel_name) {
            const trimmedCh = qr.channel_name.trim();
            channelMap[trimmedUrl] = trimmedCh;
            if (vid) videoIdMap[vid] = trimmedCh;
          }
        }
      }
      channelMapCache = { channelMap, videoIdMap, timestamp: now };
    }

    // 2. 未承認記事（pending）の取得（直近更新時はキャッシュバイパス）
    const bypassCache = searchParams.has('t') || searchParams.has('_');
    let allRows: any[] = [];
    if (!bypassCache && pendingItemsCache && (now - pendingItemsCache.timestamp < CACHE_TTL_PENDING_MS)) {
      allRows = pendingItemsCache.data;
    } else {
      // ops-dashboard と実効未承認件数を完全一致させるため、200件打ち切りを廃止しページングで全件取得
      const PENDING_PAGE = 1000;
      const fetched: any[] = [];
      for (let page = 0; page < 3; page++) {
        const { data, error } = await supabase
          .from('personal_knowledge')
          .select('id, title, content, champion, parent_id, is_atomic, source_url, tags, created_at, reanalysis_of, analysis_meta')
          .eq('review_status', 'pending')
          .or('tags.is.null,tags.not.cs.{__DELETED__}')
          .order('created_at', { ascending: true })
          .order('id', { ascending: true })
          .range(page * PENDING_PAGE, page * PENDING_PAGE + PENDING_PAGE - 1);
        if (error) throw error;
        if (!data || data.length === 0) break;
        fetched.push(...data);
        if (data.length < PENDING_PAGE) break;
      }
      allRows = fetched;
      pendingItemsCache = { data: allRows, timestamp: now };
    }

    // champion / type フィルターはインメモリで高速処理（Supabaseクエリ不要）
    if (champion) {
      allRows = allRows.filter((r) => r.champion === champion);
    }
    if (type === 'atomic') {
      allRows = allRows.filter((r) => r.is_atomic);
    }
    if (type === 'video') {
      allRows = allRows.filter((r) => !r.is_atomic);
    }

    // 進行中・失敗した再解析の依頼（キャッシュ活用、直近7日＋未完了全件）
    const reanalysisTasks: Record<number, { status: string; error: string | null; createdAt: string }> = {};
    const runningTaskArticleIds = new Set<number>();
    let taskRows: any[] = [];
    if (edgeTasksCache && (now - edgeTasksCache.timestamp < CACHE_TTL_PENDING_MS)) {
      taskRows = edgeTasksCache.data;
    } else {
      const since = new Date(Date.now() - 7 * 24 * 3600 * 1000).toISOString();
      const { data } = await supabase
        .from('edge_tasks')
        .select('id, status, payload, error_message, created_at')
        .eq('task_type', 'article_reanalyze')
        .or(`created_at.gte.${since},status.in.(pending,running)`)
        .order('created_at', { ascending: true })
        .limit(1000);
      taskRows = data || [];
      edgeTasksCache = { data: taskRows, timestamp: now };
    }
    const tasksToSelfHeal: string[] = [];
    for (const t of taskRows || []) {
      const aid = Number((t as any).payload?.article_id);
      if (!aid) continue;
      const errMsg = String(t.error_message || '');
      const isRetryableError =
        t.status === 'failed' &&
        (errMsg.includes('タイムアウト') ||
         errMsg.includes('時間制限') ||
         errMsg.includes('429') ||
         errMsg.includes('RESOURCE_EXHAUSTED') ||
         errMsg.includes('利用上限') ||
         errMsg.includes('過負荷') ||
         errMsg.includes('一時エラー'));

      if (isRetryableError && t.id) {
        tasksToSelfHeal.push(t.id);
      }

      const effectiveStatus = isRetryableError ? 'pending' : t.status;
      reanalysisTasks[aid] = { status: effectiveStatus, error: t.error_message, createdAt: t.created_at };
      if (effectiveStatus === 'pending' || effectiveStatus === 'running') {
        runningTaskArticleIds.add(aid);
      }
    }

    // タイムアウトや一時過負荷で failed に落ちていたタスクを自動で pending に復旧（解析キュー維持）
    if (tasksToSelfHeal.length > 0) {
      void Promise.resolve(
        supabase
          .from('edge_tasks')
          .update({
            status: 'pending',
            executor: null,
            error_message: 'タイムアウト/一時過負荷のため解析キューに自動復帰中',
            updated_at: new Date().toISOString(),
          })
          .in('id', tasksToSelfHeal)
      ).then(
        () => console.log(`[ReanalyzeSelfHeal] ${tasksToSelfHeal.length}件のタイムアウト/過負荷タスクをpendingに自動復旧しました`),
        (e: unknown) => console.error('[ReanalyzeSelfHeal] 復旧エラー:', e)
      );
    }

    // 再解析（2026-10-19）: 再解析版がある記事は元の記事を一覧から外し、再解析版のカードで新旧を比べる
    const draftByOriginal = new Map<number, any>();
    for (const r of allRows) {
      if (r.reanalysis_of == null) continue;
      const cur = draftByOriginal.get(r.reanalysis_of);
      if (!cur || new Date(r.created_at) > new Date(cur.created_at)) draftByOriginal.set(r.reanalysis_of, r);
    }
    const rowById = new Map<number, any>(allRows.map((r: any) => [r.id, r]));
    const rawRows = allRows
      .filter((r: any) => !draftByOriginal.has(r.id))
      .filter((r: any) => {
        const tags = Array.isArray(r.tags) ? r.tags : [];
        return !tags.some((t: string) => SUPERSEDED_TAGS.includes(t));
      })
      // 🚀 2026-11-02: 再解析依頼をかけた記事は初回解析キューへ移動した扱いとし、承認待ち一覧から除外する
      .filter((r: any) => {
        const rootId: number = r.reanalysis_of ?? r.id;
        const isQueued = runningTaskArticleIds.has(rootId) || runningTaskArticleIds.has(r.id);
        if (quality === 'reanalyzing') {
          return isQueued;
        }
        return !isQueued;
      });

    // 元の記事が承認済み等で一覧に無い場合も比較できるよう取ってくる
    const missingOriginalIds = Array.from(draftByOriginal.keys()).filter((id) => !rowById.has(id));
    if (missingOriginalIds.length > 0) {
      const { data: origRows } = await supabase
        .from('personal_knowledge')
        .select('id, title, content, created_at, analysis_meta, tags, is_atomic')
        .in('id', missingOriginalIds);
      for (const o of origRows || []) rowById.set(o.id, o);
    }

    // 親記事タイトルのマッピング
    const parentIds = Array.from(new Set(rawRows.map((r: any) => r.parent_id).filter(Boolean)));
    let parentTitles: Record<string, string> = {};
    if (parentIds.length > 0) {
      const { data: parents } = await supabase.from('personal_knowledge').select('id, title').in('id', parentIds);
      parentTitles = Object.fromEntries((parents || []).map((p: any) => [String(p.id), p.title]));
    }

    const roster = await getRoster().catch(() => []);

    // 3. 各記事のチャンネル名、レーン判定、文字数を解決
    const enrichedItems = await Promise.all(
      rawRows.map(async (r: any) => {
        // チャンネル特定
        let ch = '';
        const src = (r.source_url || '').trim();
        const srcVid = extractYoutubeId(src);

        if (src && channelMap[src]) {
          ch = channelMap[src];
        } else if (srcVid && videoIdMap[srcVid]) {
          ch = videoIdMap[srcVid];
        } else if (r.content) {
          const m = r.content.match(/>\s*-\s*\*\*チャンネル\*\*:\s*([^\n\r]+)/);
          if (m) {
            ch = m[1].trim();
          } else {
            const vidMatch = r.content.match(/(?:youtu\.be\/|youtube\.com\/(?:embed\/|v\/|watch\?v=|watch\?.+&v=))([a-zA-Z0-9_-]{11})/);
            if (vidMatch && videoIdMap[vidMatch[1]]) {
              ch = videoIdMap[vidMatch[1]];
            }
          }
        }

        // 表記揺れ統一
        if (ch.toLowerCase() === 'kireilol') ch = 'Coach Kirei';
        if (ch.toLowerCase() === 'coach kirei') ch = 'Coach Kirei';

        const detection = await detectArticleLane({
          title: r.title,
          content: r.content,
          tags: r.tags,
          champion: r.champion,
        });

        // 対面判定（VS記事・相手チャンピオン検出）
        const matchupDetection = await detectArticleMatchup({
          title: r.title,
          content: r.content,
          tags: r.tags,
          champion: r.champion,
        });

        // 検出されたチャンピオンの日本語表示名
        const detectedChampsJa = await Promise.all(
          detection.detectedChampions.map((c) => getChampionNameJa(c))
        );

        // 既存の champion カラムを解決した日本語名
        const currentChampParts = String(r.champion || '')
          .split(/[,、/|]+/)
          .filter(Boolean);
        const currentChampNamesJa = await Promise.all(
          currentChampParts.map((c) => getChampionNameJa(c))
        );

        const charCount = (r.content || '').length;
        const isShort = detectIsShortVideo({ source_url: r.source_url, tags: r.tags, title: r.title, analysis_meta: r.analysis_meta });
        const density = assessArticleDensity(r.content || '', r.analysis_meta, { isShort, isAtomic: !!r.is_atomic });

        // 再解析版なら元の記事（比較用）、元の記事なら進行中・失敗した再解析の依頼
        const rootId: number = r.reanalysis_of ?? r.id;
        const original = r.reanalysis_of != null ? rowById.get(r.reanalysis_of) : null;
        const task = reanalysisTasks[rootId] || reanalysisTasks[r.id];
        const taskForCard = task && (task.status === 'pending' || task.status === 'running'
          || (task.status === 'failed' && new Date(task.createdAt) > new Date(r.created_at)))
          ? task : null;

        const isReanalyzed = r.reanalysis_of != null
          || (Array.isArray(r.tags) && r.tags.includes('再解析'))
          || !!r.analysis_meta?.reanalysis
          || (r.title || '').includes('(再解析');

        let reanalysisStatus: 'reanalyzed' | 'running' | 'failed' | 'unreanalyzed' = 'unreanalyzed';
        if (isReanalyzed) {
          reanalysisStatus = 'reanalyzed';
        } else if (task && (task.status === 'pending' || task.status === 'running')) {
          reanalysisStatus = 'running';
        } else if (task && task.status === 'failed') {
          reanalysisStatus = 'failed';
        }

        const articleSummary = extractArticleSummary(r.content || '');
        const champDetect = detectChampionsFromText(r.title || '', articleSummary);
        const hasMultiTag = Array.isArray(r.tags) && (r.tags.includes('複数チャンピオン') || r.tags.includes('ティアリスト'));
        const hasMultipleChampsInCol = currentChampParts.length > 1;
        const isMultiChampion = !r.is_atomic && (hasMultiTag || hasMultipleChampsInCol || !!champDetect.isMultiChampion || !!r.analysis_meta?.is_multi_champion);
        const multiReason = champDetect.multiReason || (hasMultipleChampsInCol ? `${currentChampParts.length}体のチャンピオン (${currentChampNamesJa.join(', ')})` : hasMultiTag ? '複数チャンピオンタグ付き' : undefined);

        return {
          ...r,
          analysis_meta: r.analysis_meta || null,
          density,
          reanalysisStatus,
          reanalysisTask: taskForCard,
          reanalysisOriginal: original
            ? {
                id: original.id,
                title: original.title,
                content: original.content,
                density: assessArticleDensity(original.content || '', original.analysis_meta, { isShort, isAtomic: !!original.is_atomic }),
              }
            : null,
          channel: ch || '不明',
          char_count: charCount,
          isShortVideo: isShort,
          parentTitle: r.parent_id ? parentTitles[String(r.parent_id)] || null : null,
          isLaneGeneral: !r.champion || r.champion === NO_CHAMPION,
          currentChampNamesJa: currentChampNamesJa.join(', '),
          detectedLane: detection.lane,
          laneLabel: detection.laneLabel,
          isLaneMacro: detection.isLaneMacro,
          macroReason: detection.macroReason,
          detectedChampions: detection.detectedChampions,
          detectedChampionsJa: detectedChampsJa.join(', '),
          isMatchup: matchupDetection.isMatchup,
          enemyChampion: matchupDetection.enemyChampion,
          enemyChampionJa: matchupDetection.enemyChampionJa,
          matchupLabel: matchupDetection.label,
          isMultiChampion,
          multiReason,
          allDetectedChampions: champDetect.allChampions || [],
          priorityScore: 0,
        };
      })
    );

    // 4. チャンネル一覧＆件数の集計（全件ベース）
    const channelCounts: Record<string, number> = {};
    const laneCounts: Record<string, number> = {
      ALL: enrichedItems.length,
      COMMON: 0,
      TOP: 0,
      JG: 0,
      MID: 0,
      ADC: 0,
      SUP: 0,
    };

    for (const item of enrichedItems) {
      const chName = item.channel || '不明';
      channelCounts[chName] = (channelCounts[chName] || 0) + 1;
      const l = item.detectedLane as LaneKey;
      if (laneCounts[l] !== undefined) {
        laneCounts[l]++;
      }
    }

    const channels = Object.entries(channelCounts)
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => {
        // 不明は末尾に配置、それ以外は件数降順
        if (a.name === '不明') return 1;
        if (b.name === '不明') return -1;
        return b.count - a.count;
      });

    const isMultiItem = (i: any) => Boolean(i.isMultiChampion);
    const isDeterminedItem = (i: any) => !i.isMultiChampion && (!i.isLaneGeneral || !!i.detectedChampionsJa);
    const isUnknownItem = (i: any) => !i.isMultiChampion && !(!i.isLaneGeneral || !!i.detectedChampionsJa);

    const qualityCounts = {
      multi: enrichedItems.filter(isMultiItem).length,
      determined: enrichedItems.filter(isDeterminedItem).length,
      unknown: enrichedItems.filter(isUnknownItem).length,
      thin: enrichedItems.filter((i) => i.density.level === 'thin').length,
      reanalyzed: enrichedItems.filter((i) => i.reanalysisStatus === 'reanalyzed').length,
      reanalyzing: runningTaskArticleIds.size,
      approve: enrichedItems.filter((i) => i.density.triage === 'approve').length,
      check: enrichedItems.filter((i) => i.density.triage === 'check').length,
      skip: enrichedItems.filter((i) => i.density.triage === 'skip').length,
    };

    // 5. フィルタリング適用
    let filtered = enrichedItems;
    if (quality === 'multi') filtered = filtered.filter(isMultiItem);
    if (quality === 'determined') filtered = filtered.filter(isDeterminedItem);
    if (quality === 'unknown') filtered = filtered.filter(isUnknownItem);
    if (quality === 'thin') filtered = filtered.filter((i) => i.density.level === 'thin');
    if (quality === 'reanalyzed') filtered = filtered.filter((i) => i.reanalysisStatus === 'reanalyzed');
    if (quality === 'reanalyzing') filtered = filtered.filter((i) => i.reanalysisStatus === 'running');
    if (quality === 'approve' || quality === 'check' || quality === 'skip') filtered = filtered.filter((i) => i.density.triage === quality);

    // チャンネルフィルター
    if (channelFilter) {
      filtered = filtered.filter((item) => item.channel === channelFilter);
    }

    // レーンフィルター
    if (laneFilter && laneFilter !== 'ALL') {
      filtered = filtered.filter((item) => item.detectedLane === laneFilter);
    }

    // キーワード検索（タイトル、本文、チャンネル名、チャンピオン名）
    if (queryKeyword) {
      filtered = filtered.filter((item) => {
        const titleMatch = (item.title || '').toLowerCase().includes(queryKeyword);
        const contentMatch = (item.content || '').toLowerCase().includes(queryKeyword);
        const channelMatch = (item.channel || '').toLowerCase().includes(queryKeyword);
        const champMatch = (item.currentChampNamesJa || '').toLowerCase().includes(queryKeyword) ||
          (item.detectedChampionsJa || '').toLowerCase().includes(queryKeyword);
        return titleMatch || contentMatch || channelMatch || champMatch;
      });
    }

    // 6. ソート適用
    // SPEC 58: priority は triage・鮮度・経過日数の合成（reviewBacklogPolicy.computeReviewPriority）
    if (sort === 'priority') {
      const nowDate = new Date();
      for (const item of filtered) {
        const freshness = calculateFreshness(item.title || '', item.content || '', item.created_at);
        item.priorityScore = computeReviewPriority({
          triage: item.density?.triage,
          freshness: freshness.freshness,
          created_at: item.created_at,
          now: nowDate,
        });
      }
    }
    filtered.sort((a, b) => {
      switch (sort) {
        case 'priority':
          return (b.priorityScore || 0) - (a.priorityScore || 0)
            || (new Date(a.created_at).getTime() - new Date(b.created_at).getTime());
        case 'facts_desc':
          return (b.density?.factCount || 0) - (a.density?.factCount || 0) || ((b.char_count || 0) - (a.char_count || 0));
        case 'created_desc':
          return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
        case 'channel_asc':
          return a.channel.localeCompare(b.channel, 'ja') || (new Date(a.created_at).getTime() - new Date(b.created_at).getTime());
        case 'volume_desc':
          return (b.char_count || 0) - (a.char_count || 0);
        case 'title_asc':
          return (a.title || '').localeCompare(b.title || '', 'ja');
        case 'created_asc':
        default:
          return new Date(a.created_at).getTime() - new Date(b.created_at).getTime();
      }
    });

    // 7. ページネーション切り出し
    const pagedItems = filtered.slice(offset, offset + limit);

    // 8. 教本インテリジェンス全体の蓄積進捗 (bibleStats) の集計
    let bibleStats = {
      totalApproved: 0,
      totalPending: enrichedItems.length,
      todayApproved: 0,
      topChampions: [] as Array<{ champion: string; nameJa: string; count: number }>,
    };

    try {
      const todayStart = new Date();
      todayStart.setHours(0, 0, 0, 0);

      const { data: approvedRows } = await supabase
        .from('personal_knowledge')
        .select('champion, updated_at, created_at')
        .eq('review_status', 'approved');

      if (approvedRows) {
        bibleStats.totalApproved = approvedRows.length;
        const champCountMap: Record<string, number> = {};

        for (const r of approvedRows) {
          const t = new Date(r.updated_at || r.created_at).getTime();
          if (t >= todayStart.getTime()) {
            bibleStats.todayApproved++;
          }
          if (r.champion && r.champion !== NO_CHAMPION) {
            const parts = String(r.champion).split(/[,、/|]+/).map((s) => s.trim()).filter(Boolean);
            for (const p of parts) {
              champCountMap[p] = (champCountMap[p] || 0) + 1;
            }
          }
        }

        bibleStats.topChampions = await Promise.all(
          Object.entries(champCountMap)
            .sort((a, b) => b[1] - a[1])
            .slice(0, 8)
            .map(async ([champ, count]) => ({
              champion: champ,
              nameJa: await getChampionNameJa(champ),
              count,
            }))
        );
      }
    } catch (statsErr) {
      console.warn('[knowledge/review] bibleStats 集計エラー（スキップ）:', statsErr);
    }

    const backlogSummary = summarizeReviewBacklog(enrichedItems);

    return NextResponse.json({
      success: true,
      total: filtered.length,
      totalAll: enrichedItems.length,
      items: pagedItems,
      channels,
      laneCounts,
      qualityCounts,
      backlogSummary,
      bibleStats,
      roster,
      laneConfig: LANE_CONFIG,
    });
  } catch (e: any) {
    console.error('[knowledge/review] GET Error:', e);
    return NextResponse.json({ error: e.message || '取得に失敗しました' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    if (!supabase) return NextResponse.json({ error: 'Supabaseクライアントが未初期化です' }, { status: 500 });
    const db = supabase;
    const body = await req.json();
    const { action } = body;

    // ──────────────────────────────────────────
    // 0. 複数チャンピオンへのナレッジ分解アクション
    // ──────────────────────────────────────────
    if (action === 'decompose_preview') {
      const { id, title, content, source_url, champion } = body;
      let targetTitle = title;
      let targetContent = content;
      let targetUrl = source_url;
      let targetChampion = champion || '';

      if (id && (!targetContent || !targetTitle)) {
        const { data: row, error: fetchErr } = await db
          .from('personal_knowledge')
          .select('title, content, raw_content, source_url, champion')
          .eq('id', id)
          .single();
        if (fetchErr || !row) {
          return NextResponse.json({ error: '記事の取得に失敗しました' }, { status: 404 });
        }
        targetTitle = row.title;
        targetContent = row.content || row.raw_content || '';
        targetUrl = row.source_url;
        targetChampion = row.champion || '';
      }

      const insights = await decomposeArticle({
        id,
        title: targetTitle,
        content: targetContent,
        source_url: targetUrl,
        champion: targetChampion,
      });

      return NextResponse.json({
        success: true,
        parentTitle: targetTitle,
        insights,
      });
    }

    if (action === 'decompose_save') {
      const { parentId, insights, source_url } = body;
      if (!parentId || !Array.isArray(insights) || insights.length === 0) {
        return NextResponse.json({ error: 'parentId と insights（配列）が必要です' }, { status: 400 });
      }

      const saveRes = await saveDecomposedInsights(db, Number(parentId), insights as DecomposedInsight[], source_url, { autoApprove: true });
      invalidateReviewCache();
      const champsStr = saveRes.integratedChamps?.length > 0 ? ` (${saveRes.integratedChamps.join(', ')})` : '';
      const matchStr = saveRes.integratedMatchups?.length > 0 ? ` ⚔️ 対面DB（${saveRes.integratedMatchups.join(', ')}）` : '';
      return NextResponse.json({
        success: true,
        message: `${saveRes.count}件の分割知見を教本へ直接統合しました${champsStr}${matchStr}`,
        count: saveRes.count,
        savedIds: saveRes.savedIds,
        integratedChamps: saveRes.integratedChamps,
        integratedMatchups: saveRes.integratedMatchups,
        // SPEC 58 §3.7: 分解された子知見の中身と除外分を返す
        children: saveRes.children,
        skippedChildren: saveRes.skippedChildren,
        skippedLowQuality: saveRes.skippedLowQuality,
      });
    }

    // ──────────────────────────────────────────
    // 0.5 ワンクリック自動分解＆直接統合（確認不要で即座にAI分解して教本へ格納）
    // ──────────────────────────────────────────
    if (action === 'decompose_auto') {
      const { id } = body;
      if (!id) return NextResponse.json({ error: 'idが必要です' }, { status: 400 });

      const { data: row, error: fetchErr } = await db
        .from('personal_knowledge')
        .select('id, title, content, raw_content, source_url, champion, tags, transcript, analysis_meta')
        .eq('id', id)
        .single();

      if (fetchErr || !row) {
        return NextResponse.json({ error: '記事の取得に失敗しました' }, { status: 404 });
      }

      // SPEC 63: 別ゲーム（TFT等）は分解も通常承認フォールバックもしない
      const otherGame = detectOtherGameArticle(row);
      if (otherGame) {
        return NextResponse.json({
          success: false,
          decomposed: false,
          reason: 'other_game',
          message: `別ゲーム（${otherGame.game}）の記事のため自動分解しません。承認待ちのまま残します（自動アーカイブで掃除できます）`,
        });
      }

      const targetTitle = row.title;
      const targetContent = row.content || row.raw_content || '';
      const targetUrl = row.source_url;

      // 1. 自動分解を実行（元字幕 transcript と抽出事実 analysis_meta を一次情報として渡す）
      let insights: DecomposedInsight[] = [];
      try {
        insights = await decomposeArticle({
          id: row.id,
          title: targetTitle,
          content: targetContent,
          source_url: targetUrl,
          champion: row.champion,
          transcript: row.transcript,
          analysis_meta: row.analysis_meta,
        });
      } catch (decErr) {
        console.warn('[decompose_auto] 分解エラー、通常承認へフォールバック:', decErr);
      }

      // 2. 品質ゲートを通過した分解知見がある場合のみ各教本へ直接統合
      if (insights && insights.length > 0) {
        const extraTags = body.autoApproved ? [AUTO_APPROVED_TAG] : [];
        const saveRes = await saveDecomposedInsights(db, Number(id), insights, targetUrl, { autoApprove: true, extraTags });
        invalidateReviewCache();
        if (saveRes.count > 0) {
          const champsStr = saveRes.integratedChamps?.length > 0 ? ` (${saveRes.integratedChamps.join(', ')})` : '';
          const matchStr = saveRes.integratedMatchups?.length > 0 ? ` ⚔️ 対面DB（${saveRes.integratedMatchups.join(', ')}）` : '';
          const skipStr = saveRes.skippedLowQuality > 0 ? `（薄口除外: ${saveRes.skippedLowQuality}件）` : '';
          return NextResponse.json({
            success: true,
            decomposed: true,
            message: `⚡ ${saveRes.count}件の知見に自動分解し、教本へ直接統合しました${champsStr}${matchStr}${skipStr}`,
            count: saveRes.count,
            skippedLowQuality: saveRes.skippedLowQuality,
            savedIds: saveRes.savedIds,
            integratedChamps: saveRes.integratedChamps,
            integratedMatchups: saveRes.integratedMatchups,
            children: saveRes.children,
            skippedChildren: saveRes.skippedChildren,
          });
        }
        return NextResponse.json({
          success: false,
          decomposed: false,
          skippedLowQuality: saveRes.skippedLowQuality,
          skippedChildren: saveRes.skippedChildren,
          message: `分解された知見がすべて品質基準未満（薄口 ${saveRes.skippedLowQuality}件）のため、自動統合を見送りました`,
        });
      }

      // 3. もし分解知見が0件だった場合は安全に通常承認
      await db
        .from('personal_knowledge')
        .update({ review_status: 'approved' })
        .eq('id', id);
      try {
        await integrateArticles(db, [row]);
      } catch (intErr) {
        console.warn('[decompose_auto] フォールバック通常承認エラー:', intErr);
      }
      invalidateReviewCache();
      return NextResponse.json({
        success: true,
        decomposed: false,
        message: `記事を通常承認しました（分解対象知見なし）`,
      });
    }

    // ──────────────────────────────────────────
    // 0-B. オートパス（条件合致の良質記事の一括自動承認）
    // ──────────────────────────────────────────
    // ──────────────────────────────────────────
    // 0.5. 自動承認の1クリック取り消し（ロールバック・2026-12-12）
    // ──────────────────────────────────────────
    if (action === 'rollback_auto') {
      const id = Number(body.id);
      if (!Number.isFinite(id) || id <= 0) {
        return NextResponse.json({ error: '取り消し対象の記事IDが不正です' }, { status: 400 });
      }
      const nextStatus: 'rejected' | 'pending' = body.nextStatus === 'pending' ? 'pending' : 'rejected';

      const { data: row, error: fetchErr } = await db
        .from('personal_knowledge')
        .select('id, title, champion, tags')
        .eq('id', id)
        .maybeSingle();
      if (fetchErr) throw fetchErr;
      if (!row) {
        return NextResponse.json({ error: `記事 #${id} が見つかりませんでした` }, { status: 404 });
      }

      // 0. 親記事に紐づく分割子知見（parent_id = id）も一括ロールバック対象に含める
      const { data: childRows } = await db
        .from('personal_knowledge')
        .select('id, tags')
        .eq('parent_id', id);
      const childIds = (childRows || []).map((c: any) => Number(c.id)).filter((n: number) => Number.isFinite(n));
      const allArticleIds = [id, ...childIds];
      const allSourceIds = allArticleIds.map(String);

      // 1. knowledge_revisions からこの記事（および分割子知見）に紐づく変更前テキストを復元
      const { data: revisions, error: revErr } = await db
        .from('knowledge_revisions')
        .select('id, target_type, target_key, field, before_text, created_at')
        .in('source_id', allSourceIds)
        .order('created_at', { ascending: false });
      if (revErr) throw revErr;

      const ALLOWED_FACT_FIELDS = new Set([
        'strengths',
        'weaknesses',
        'power_spikes',
        'build_runes',
        'pick_recommendation',
      ]);
      // 同一 (target_type, target_key, field) が複数ある場合は最も古い before_text へ戻す
      const earliestByTarget = new Map<string, any>();
      for (const rev of revisions || []) {
        const key = `${rev.target_type}::${rev.target_key}::${rev.field}`;
        earliestByTarget.set(key, rev);
      }

      let restoredGuides = 0;
      let restoredFacts = 0;
      const restoreErrors: string[] = [];

      for (const rev of earliestByTarget.values()) {
        try {
          if (rev.target_type === 'matchup_sentinel' && rev.field === 'strategy') {
            const { error: uErr } = await db
              .from('matchup_sentinel')
              .update({ strategy: rev.before_text ?? '' })
              .eq('matchup_id', rev.target_key);
            if (uErr) throw uErr;
            restoredGuides++;
          } else if (rev.target_type === 'champion_fact' && ALLOWED_FACT_FIELDS.has(rev.field)) {
            const { error: uErr } = await db
              .from('champion_facts')
              .update({ [rev.field]: rev.before_text ?? '', updated_at: new Date().toISOString() })
              .eq('champion', rev.target_key);
            if (uErr) throw uErr;
            restoredFacts++;
          }
        } catch (e: any) {
          restoreErrors.push(`${rev.target_type}:${rev.target_key}.${rev.field} (${e?.message || e})`);
        }
      }

      // 2. champion_notes の該当記事（および分割子知見）エントリを削除
      await db.from('champion_notes').delete().in('source_article_id', allArticleIds);

      // 3. personal_knowledge のステータス・タグを更新（親記事＋分割子知見を一括更新）
      const currentTags: string[] = Array.isArray(row.tags) ? row.tags : [];
      const cleanedTags = currentTags.filter(
        (t) => t !== INTEGRATED_TAG && t !== AUTO_APPROVED_TAG && t !== '__DECOMPOSED__' && t !== '__SUPERSEDED__'
      );
      const nextTags =
        nextStatus === 'pending'
          ? cleanedTags.filter((t) => t !== '__DELETED__' && t !== ROLLED_BACK_TAG)
          : withTags(cleanedTags, ['__DELETED__', ROLLED_BACK_TAG]);

      const { error: pkErr } = await db
        .from('personal_knowledge')
        .update({ review_status: nextStatus, tags: nextTags })
        .eq('id', id);
      if (pkErr) throw pkErr;

      // 分割子知見は常に無効化（__DELETED__ + __ROLLED_BACK__）して再承認時の二重残存を防ぐ
      if (childIds.length > 0) {
        for (const c of childRows || []) {
          const cTags: string[] = Array.isArray(c.tags) ? c.tags : [];
          const nextChildTags = withTags(
            cTags.filter((t) => t !== INTEGRATED_TAG && t !== AUTO_APPROVED_TAG),
            ['__DELETED__', ROLLED_BACK_TAG],
          );
          await db
            .from('personal_knowledge')
            .update({ review_status: 'rejected', tags: nextChildTags })
            .eq('id', c.id);
        }
      }

      invalidateReviewCache();

      return NextResponse.json({
        success: true,
        id,
        nextStatus,
        restoredGuides,
        restoredFacts,
        restoreErrors,
        message:
          nextStatus === 'pending'
            ? `↩ 「${row.title || `#${id}`}」の統合を取り消し、未承認一覧へ戻しました（教本復元:${restoredGuides}件 / 辞典項目復元:${restoredFacts}件）`
            : `↩ 「${row.title || `#${id}`}」の統合を取り消し、不採用にしました（教本復元:${restoredGuides}件 / 辞典項目復元:${restoredFacts}件）`,
      });
    }

    if (action === 'auto_pass') {
      const minLength = typeof body.minLength === 'number' ? Math.max(300, body.minLength) : 800;
      const batchLimit = typeof body.limit === 'number' ? Math.min(100, Math.max(1, body.limit)) : 10;
      const excludeOldPatch = body.excludeOldPatch !== false;
      // SPEC 58: dryRun既定。明示的に dryRun:false を送ったときだけ実行する
      const isDryRun = body.dryRun !== false;

      // 1. pending の記事を取得（最大1000件走査）
      const { data: pendingRows, error: fetchErr } = await db
        .from('personal_knowledge')
        .select('id, title, content, raw_content, champion, tags, source_url, reanalysis_of, is_atomic, analysis_meta, created_at')
        .eq('review_status', 'pending')
        .order('id', { ascending: false })
        .limit(1000);

      if (fetchErr) throw fetchErr;

      // SPEC 58: GET一覧と同じ除外（SUPERSEDEDタグ・再解析版のある元記事・再解析進行中）
      const draftOriginalIds = draftOriginalIdSet(pendingRows || []);
      const runningReanalysisIds = await fetchRunningReanalysisIds(db);

      // 2. 安全基準でフィルタリング（単一チャンプ特定 & 濃厚 & 複数タグなし & 現行パッチ相当 & triage!=skip）
      const eligibleRows: any[] = [];
      const multiCandidates: { id: number; title: string }[] = [];
      const skippedReasons: Record<string, number> = {};
      const INVALID_CHAMPION_VALUES = new Set(['', 'UNKNOWN', 'NONE', 'NULL', 'なし', '未設定', '全般', '共通', '未指定']);
      for (const row of pendingRows || []) {
        const exclusion = backlogExclusionReason(row, draftOriginalIds, runningReanalysisIds);
        if (exclusion) {
          skippedReasons[exclusion] = (skippedReasons[exclusion] || 0) + 1;
          continue;
        }

        const rawChamp = String(row?.champion || '').trim();
        const championColumnInvalid = INVALID_CHAMPION_VALUES.has(rawChamp.toUpperCase());
        let resolved: string | null = null;
        let championWriteBack = false;
        let detectedMulti = false;
        if (!championColumnInvalid && !rawChamp.includes(',') && !rawChamp.includes('、') && !rawChamp.includes('/')) {
          resolved = await resolveRosterChampion(rawChamp);
        } else if (championColumnInvalid) {
          // SPEC 58: champion欄が無効でも、タイトル＋要約からちょうど1体だけ検出できれば対象化し、
          // 承認時に champion 欄へ書き戻す（GETの「チャンプ確定」分類と対象を一致させる）
          const summary = extractArticleSummary(row.content || row.raw_content || '');
          const detection = detectChampionsFromText(row.title || '', summary);
          const detected = detection.allChampions || [];
          if (detected.length === 1 && !detection.isMultiChampion) {
            resolved = await resolveRosterChampion(detected[0].id);
            championWriteBack = !!resolved;
          } else if (detected.length >= 2 || detection.isMultiChampion) {
            detectedMulti = true;
          }
        }
        const decision = evaluateAutoApproveEligibility(row, resolved, {
          minLength,
          excludeOldPatch,
        });
        if (!decision.eligible) {
          const reasonKey = decision.reason || 'other';
          skippedReasons[reasonKey] = (skippedReasons[reasonKey] || 0) + 1;

          // 複数チャンピオン記事で品質条件を満たすものは自動分解候補として記録（最大5件）。
          // 分解案の全件確認と実行は auto_decompose（SPEC 58 §3.6）で行う。
          if (
            (reasonKey === 'multi_champion_tag' || reasonKey === 'multiple_champions' || detectedMulti) &&
            multiCandidates.length < 5
          ) {
            const bodyLen = (row.content || row.raw_content || '').trim().length;
            const density = assessArticleDensity(row.content || row.raw_content || '', row.analysis_meta);
            const freshness = calculateFreshness(row.title || '', row.content || '', row.created_at);
            if (bodyLen >= minLength && density.level !== 'thin' && density.triage !== 'skip' && (!excludeOldPatch || !freshness.isOldPatch)) {
              multiCandidates.push({ id: row.id, title: row.title || '(無題)' });
            }
          }
          continue;
        }
        eligibleRows.push({ ...row, resolvedChampion: resolved, pass: decision.pass ?? 1, championWriteBack });
      }

      const totalEligible = eligibleRows.length;
      const passBreakdown = {
        pass1: eligibleRows.filter((r) => r.pass === 1).length,
        pass2: eligibleRows.filter((r) => r.pass === 2).length,
      };
      const championWriteBackCount = eligibleRows.filter((r) => r.championWriteBack).length;

      // 対象チャンピオン別の件数サマリー
      const champBreakdown: Record<string, number> = {};
      eligibleRows.forEach((r) => {
        champBreakdown[r.resolvedChampion] = (champBreakdown[r.resolvedChampion] || 0) + 1;
      });
      const topEligibleChampions = Object.entries(champBreakdown)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 5)
        .map(([name, count]) => `${name} (${count}件)`);

      if (isDryRun) {
        return NextResponse.json({
          success: true,
          dryRun: true,
          excludeOldPatch,
          totalEligible,
          passBreakdown,
          championWriteBackCount,
          multiCandidates,
          skippedReasons,
          topEligibleChampions,
          sample: eligibleRows.slice(0, 5).map((r) => ({
            id: r.id,
            title: r.title,
            champion: r.resolvedChampion,
            length: (r.content || '').length,
            pass: r.pass,
            championWriteBack: r.championWriteBack,
          })),
          // SPEC 58 §3.7: 実行するとどの記事がどのチャンプへ承認されるか全件確認できるようにする
          eligible: eligibleRows.map((r) => ({
            id: r.id,
            title: r.title || '(無題)',
            champion: r.resolvedChampion,
            length: (r.content || r.raw_content || '').trim().length,
            pass: r.pass,
            championWriteBack: r.championWriteBack,
          })),
        });
      }

      if (totalEligible === 0) {
        return NextResponse.json({
          success: true,
          processedCount: 0,
          remainingCount: 0,
          approvedItems: [],
          passBreakdown,
          championWriteBackCount,
          multiCandidates,
          skippedReasons,
          message: 'オートパスの安全基準（単一チャンプ特定・800字以上、または400字以上＋事実8件以上・現行パッチ相当）を満たす記事はありませんでした',
        });
      }

      // バッチ上限件数だけ承認実行
      const targetBatch = eligibleRows.slice(0, batchLimit);

      // 承認ステータス＋自動承認タグへ並列更新（個別タグを保持して付与。
      // 本文検出で特定した記事は champion 欄へ書き戻す）
      const approvedRows: any[] = (
        await Promise.all(
          targetBatch.map(async (row) => {
            const nextTags = withTags(row.tags, [AUTO_APPROVED_TAG]);
            const update: Record<string, any> = { review_status: 'approved', tags: nextTags };
            if (row.championWriteBack && row.resolvedChampion) update.champion = row.resolvedChampion;
            const { data: upRow, error: upErr } = await db
              .from('personal_knowledge')
              .update(update)
              .eq('id', row.id)
              .select('id, title, content, raw_content, champion, tags, source_url, reanalysis_of')
              .single();
            if (upErr) throw upErr;
            return upRow;
          })
        )
      ).filter(Boolean);

      // 再解析版の場合は旧版を履歴化
      const supersededRoots = approvedRows.map((r: any) => r.reanalysis_of).filter((v: any) => v != null);
      if (supersededRoots.length > 0) {
        const approvedIds = approvedRows.map((r: any) => r.id);
        const { data: olds } = await db
          .from('personal_knowledge')
          .select('id, tags')
          .or(`id.in.(${supersededRoots.join(',')}),reanalysis_of.in.(${supersededRoots.join(',')})`);
        await Promise.all(
          (olds || [])
            .filter((o: any) => !approvedIds.includes(o.id))
            .map((o: any) =>
              db.from('personal_knowledge').update({ tags: withTags(o.tags, SUPERSEDED_TAGS) }).eq('id', o.id)
            )
        );
      }

      // トラックA: チャンピオン教本統合（記事単位で knowledge_revisions.source_id 記録）
      const champResult = await integrateArticles(db, approvedRows);

      // トラックB, C, D を並行実行
      const factTasks = approvedRows.map(async (row) => {
        try {
          const champList = await resolveRosterChampions(row.champion);
          const articleText = row.content || row.raw_content || '';
          if (champList.length > 0 && articleText.length >= 100) {
            for (const champId of champList) {
              await executeChampionFactsMerge(db, champId, row.title || '(無題)', articleText, row.id);
            }
          }
        } catch {}
      });

      const laneTasks = approvedRows.map(async (row) => {
        try {
          const detection = await detectArticleLane({
            title: row.title,
            content: row.content,
            tags: row.tags,
            champion: row.champion,
          });
          if (detection.isLaneMacro) {
            await mergeArticleToLaneGuide(db, detection.lane, row);
          }
        } catch {}
      });

      const matchupTasks = approvedRows.map(async (row) => {
        try {
          const champList = await resolveRosterChampions(row.champion);
          const myChamp = champList[0];
          if (!myChamp) return;
          const detection = await detectArticleMatchup({
            title: row.title,
            content: row.content,
            tags: row.tags,
            champion: myChamp,
          });
          if (detection.isMatchup && detection.enemyChampion) {
            const lane = (await detectArticleLane({ title: row.title, content: row.content, champion: myChamp })).lane;
            await integrateMatchupArticle({
              myChampion: myChamp,
              enemyChampion: detection.enemyChampion,
              title: row.title || '(無題)',
              content: row.content || '',
              lane,
              sourceUrl: row.source_url,
            });
          }
        } catch {}
      });

      const timeoutPromise = new Promise((resolve) => setTimeout(resolve, 8000));
      await Promise.race([
        Promise.allSettled([...factTasks, ...laneTasks, ...matchupTasks]),
        timeoutPromise,
      ]);

      invalidateReviewCache();

      const batchById = new Map(targetBatch.map((r: any) => [r.id, r]));
      const approvedItems = await Promise.all(
        approvedRows.map(async (r: any) => {
          const champId = r.champion ? await resolveRosterChampion(r.champion) : null;
          const championNameJa = champId ? await getChampionNameJa(champId) : (r.champion || '不明');
          const batchRow = batchById.get(r.id);
          return {
            id: r.id,
            title: r.title || '(無題)',
            champion: champId || r.champion || '',
            championNameJa,
            source_url: r.source_url || null,
            // SPEC 58 §3.7: どのパスで・書き戻しがあったかまで結果に残す
            pass: batchRow?.pass ?? null,
            championWriteBack: !!batchRow?.championWriteBack,
          };
        })
      );

      const remainingCount = totalEligible - targetBatch.length;
      return NextResponse.json({
        success: true,
        processedCount: targetBatch.length,
        remainingCount,
        integratedChampions: champResult.integrated.length,
        approvedItems,
        passBreakdown,
        championWriteBackCount,
        multiCandidates,
        skippedReasons,
        message: `⚡ ${targetBatch.length}件の良質記事を自動承認して教本へ統合しました（残り対象: ${remainingCount}件）`,
      });
    }

    // ──────────────────────────────────────────
    // 0-C. 自動アーカイブ（SPEC 58 §3.4）: 作成90日超かつ（triage=skip または旧パッチ）を
    // 行を消さずに rejected＋タグ化する。dryRun既定、実行は dryRun:false 明示のみ。
    // ──────────────────────────────────────────
    if (action === 'auto_archive') {
      const isDryRun = body.dryRun !== false;
      const batchLimit = typeof body.limit === 'number' ? Math.min(100, Math.max(1, body.limit)) : 30;
      const minAgeDays = typeof body.minAgeDays === 'number' ? Math.max(0, body.minAgeDays) : AUTO_ARCHIVE_MIN_AGE_DAYS;

      const { data: pendingRows, error: fetchErr } = await db
        .from('personal_knowledge')
        .select('id, title, content, raw_content, champion, tags, source_url, reanalysis_of, is_atomic, analysis_meta, created_at')
        .eq('review_status', 'pending')
        .order('created_at', { ascending: true })
        .limit(1000);
      if (fetchErr) throw fetchErr;

      const draftOriginalIds = draftOriginalIdSet(pendingRows || []);
      const runningReanalysisIds = await fetchRunningReanalysisIds(db);

      const eligibleRows: any[] = [];
      const skippedReasons: Record<string, number> = {};
      for (const row of pendingRows || []) {
        const exclusion = backlogExclusionReason(row, draftOriginalIds, runningReanalysisIds);
        if (exclusion) {
          skippedReasons[exclusion] = (skippedReasons[exclusion] || 0) + 1;
          continue;
        }
        const decision = evaluateAutoArchiveEligibility(row, { minAgeDays });
        if (!decision.eligible) {
          const reasonKey = decision.skipReason || 'other';
          skippedReasons[reasonKey] = (skippedReasons[reasonKey] || 0) + 1;
          continue;
        }
        eligibleRows.push({ ...row, archiveReasons: decision.reasons, ageDays: decision.ageDays });
      }

      const totalEligible = eligibleRows.length;
      const reasonBreakdown = {
        triageSkipOnly: eligibleRows.filter((r) => r.archiveReasons.length === 1 && r.archiveReasons[0] === 'triage_skip').length,
        oldPatchOnly: eligibleRows.filter((r) => r.archiveReasons.length === 1 && r.archiveReasons[0] === 'old_patch').length,
        both: eligibleRows.filter((r) => r.archiveReasons.length >= 2).length,
        // SPEC 63: 別ゲームは日数問わず対象
        otherGame: eligibleRows.filter((r) => r.archiveReasons.includes('other_game')).length,
      };
      const sample = eligibleRows.slice(0, 5).map((r) => ({
        id: r.id,
        title: r.title || '(無題)',
        ageDays: r.ageDays,
        reasons: r.archiveReasons,
      }));
      // SPEC 58 §3.7: 対象全件（どの記事がなぜアーカイブされるか）を返す
      const eligible = eligibleRows.map((r) => ({
        id: r.id,
        title: r.title || '(無題)',
        champion: r.champion || '',
        ageDays: r.ageDays,
        reasons: r.archiveReasons,
      }));

      if (isDryRun) {
        return NextResponse.json({
          success: true,
          dryRun: true,
          minAgeDays,
          totalEligible,
          reasonBreakdown,
          skippedReasons,
          sample,
          eligible,
        });
      }

      if (totalEligible === 0) {
        return NextResponse.json({
          success: true,
          processedCount: 0,
          remainingCount: 0,
          reasonBreakdown,
          skippedReasons,
          sample,
          message: `自動アーカイブ対象（作成${minAgeDays}日超かつ見送り候補または旧パッチ）はありませんでした`,
        });
      }

      const targetBatch = eligibleRows.slice(0, batchLimit);
      await Promise.all(
        targetBatch.map(async (row) => {
          const reasonTags = row.archiveReasons.map((r: string) => ARCHIVE_REASON_TAGS[r as keyof typeof ARCHIVE_REASON_TAGS]);
          const { error: upErr } = await db
            .from('personal_knowledge')
            .update({ review_status: 'rejected', tags: withTags(row.tags, [AUTO_ARCHIVED_TAG, ...reasonTags]) })
            .eq('id', row.id)
            .eq('review_status', 'pending');
          if (upErr) throw upErr;
        })
      );
      invalidateReviewCache();

      const remainingCount = totalEligible - targetBatch.length;
      return NextResponse.json({
        success: true,
        processedCount: targetBatch.length,
        remainingCount,
        reasonBreakdown,
        skippedReasons,
        sample,
        // SPEC 58 §3.7: 実際にアーカイブした記事の明細
        archivedItems: targetBatch.map((r: any) => ({
          id: r.id,
          title: r.title || '(無題)',
          champion: r.champion || '',
          ageDays: r.ageDays,
          reasons: r.archiveReasons,
        })),
        message: `🗄️ ${targetBatch.length}件をアーカイブしました（行は残し、復元可能。残り対象: ${remainingCount}件）`,
      });
    }

    // 自動アーカイブの復元（SPEC 58 §3.4）: __AUTO_ARCHIVED__ 付き rejected だけを pending に戻す
    if (action === 'restore_archive') {
      const rawIds = Array.isArray(body.ids) ? body.ids : body.id != null ? [body.id] : [];
      const ids = Array.from(new Set(rawIds.map((v: any) => Number(v)).filter((n: number) => Number.isFinite(n) && n > 0)));
      if (ids.length === 0) {
        return NextResponse.json({ error: '復元対象の記事IDが必要です' }, { status: 400 });
      }
      const { data: rows, error: fetchErr } = await db
        .from('personal_knowledge')
        .select('id, title, tags, review_status')
        .in('id', ids);
      if (fetchErr) throw fetchErr;

      const archiveTags = new Set<string>([AUTO_ARCHIVED_TAG, ...Object.values(ARCHIVE_REASON_TAGS)]);
      const targets = (rows || []).filter(
        (r: any) => r.review_status === 'rejected' && Array.isArray(r.tags) && r.tags.includes(AUTO_ARCHIVED_TAG)
      );
      await Promise.all(
        targets.map(async (row: any) => {
          const nextTags = (Array.isArray(row.tags) ? row.tags : []).filter((t: string) => !archiveTags.has(t));
          const { error: upErr } = await db
            .from('personal_knowledge')
            .update({ review_status: 'pending', tags: nextTags })
            .eq('id', row.id)
            .eq('review_status', 'rejected');
          if (upErr) throw upErr;
        })
      );
      invalidateReviewCache();

      return NextResponse.json({
        success: true,
        restoredCount: targets.length,
        skippedCount: ids.length - targets.length,
        restoredIds: targets.map((r: any) => r.id),
        // SPEC 58 §3.7: 復元できた記事と、できなかったID
        restoredItems: targets.map((r: any) => ({ id: r.id, title: r.title || '(無題)' })),
        skippedIds: ids.filter((id) => !targets.some((r: any) => r.id === id)),
        message: targets.length > 0
          ? `↩ ${targets.length}件をアーカイブから承認待ちへ戻しました`
          : '復元できる記事がありませんでした（自動アーカイブ済みの記事IDを指定してください）',
      });
    }

    // ──────────────────────────────────────────
    // 0-D. 複数チャンプ自動分解（SPEC 58 §3.6）: 分解案を dryRun で全件確認してから、
    // 確認済みIDだけを一括分解する。dryRun既定で、dryRunでは LLM・書き込みを一切しない。
    // 失敗・品質ゲート全落ちは pending のまま残し、通常承認へフォールバックしない。
    // ──────────────────────────────────────────
    if (action === 'auto_decompose') {
      const isDryRun = body.dryRun !== false;
      const excludeOldPatch = body.excludeOldPatch !== false;
      const minLength = typeof body.minLength === 'number' ? Math.max(300, body.minLength) : 800;
      const planOptions = { minLength, excludeOldPatch };

      if (isDryRun) {
        // pending の記事を取得（最大1000件走査。滞留の古いものから分解案に載せる）
        const { data: pendingRows, error: fetchErr } = await db
          .from('personal_knowledge')
          .select('id, title, content, raw_content, champion, tags, source_url, reanalysis_of, is_atomic, analysis_meta, created_at')
          .eq('review_status', 'pending')
          .order('created_at', { ascending: true })
          .limit(1000);
        if (fetchErr) throw fetchErr;

        const draftOriginalIds = draftOriginalIdSet(pendingRows || []);
        const runningReanalysisIds = await fetchRunningReanalysisIds(db);

        const plan: any[] = [];
        const skippedReasons: Record<string, number> = {};
        const unknownEntries: any[] = [];
        for (const row of pendingRows || []) {
          const exclusion = backlogExclusionReason(row, draftOriginalIds, runningReanalysisIds);
          if (exclusion) {
            skippedReasons[exclusion] = (skippedReasons[exclusion] || 0) + 1;
            continue;
          }
          const decision = planAutoDecompose(row, planOptions);
          if (decision.eligible) {
            plan.push({
              id: row.id,
              title: row.title || '(無題)',
              length: decision.bodyLength,
              pass: decision.pass ?? 1,
              champions: decision.champions,
            });
          } else {
            const reasonKey = decision.skipReason || 'other';
            skippedReasons[reasonKey] = (skippedReasons[reasonKey] || 0) + 1;
          }
          // 未特定記事は推定候補を dryRun 表示するだけ（実行対象にはしない。SPEC 58 §3.6）
          if (!decision.isMultiChampion) {
            const estimate = estimateUnknownChampion(row, planOptions);
            if (estimate.isUnknown) {
              unknownEntries.push({
                id: row.id,
                title: row.title || '(無題)',
                classification: estimate.classification,
                candidates: estimate.candidates.slice(0, 3),
                autoPassReady: !!estimate.autoPassReady,
              });
            }
          }
        }

        const unknownByClass = (cls: string) => unknownEntries.filter((e) => e.classification === cls);
        return NextResponse.json({
          success: true,
          dryRun: true,
          excludeOldPatch,
          totalEligible: plan.length,
          passBreakdown: {
            pass1: plan.filter((p) => p.pass === 1).length,
            pass2: plan.filter((p) => p.pass === 2).length,
          },
          plan,
          skippedReasons,
          unknown: {
            total: unknownEntries.length,
            breakdown: {
              singleCandidate: unknownByClass('single_candidate').length,
              multiCandidate: unknownByClass('multi_candidate').length,
              unidentified: unknownByClass('unidentified').length,
            },
            singleCandidateAutoPassReady: unknownEntries.filter(
              (e) => e.classification === 'single_candidate' && e.autoPassReady
            ).length,
            sample: [
              ...unknownByClass('single_candidate').slice(0, 4),
              ...unknownByClass('multi_candidate').slice(0, 3),
              ...unknownByClass('unidentified').slice(0, 3),
            ],
          },
        });
      }

      // 実行: dryRun で確認したIDが必須（画面に見えていない記事を裏で分解しない）
      const rawIds = Array.isArray(body.ids) ? body.ids : [];
      const confirmedIds: number[] = Array.from(
        new Set(rawIds.map((v: any) => Number(v)).filter((n: number) => Number.isFinite(n) && n > 0))
      );
      if (confirmedIds.length === 0) {
        return NextResponse.json(
          { error: '実行対象の記事ID（ids）が必要です。先に dryRun で分解案を確認してください' },
          { status: 400 }
        );
      }
      // 実行件数の上限指定（SPEC 58 §3.6 段階実行）: ids の先頭から limit 件だけ実行する
      let limit: number | null = null;
      if (body.limit !== undefined && body.limit !== null) {
        limit = Number(body.limit);
        if (!Number.isInteger(limit) || limit <= 0) {
          return NextResponse.json(
            { error: '実行件数の上限（limit）は正の整数で指定してください' },
            { status: 400 }
          );
        }
      }
      const ids = limit === null ? confirmedIds : confirmedIds.slice(0, limit);
      if (ids.length > AUTO_DECOMPOSE_MAX_BATCH) {
        return NextResponse.json(
          { error: `1回の実行は最大${AUTO_DECOMPOSE_MAX_BATCH}件までです（${ids.length}件指定）` },
          { status: 400 }
        );
      }

      const { data: targetRows, error: fetchErr } = await db
        .from('personal_knowledge')
        .select('id, title, content, raw_content, champion, tags, source_url, reanalysis_of, is_atomic, analysis_meta, created_at, transcript, review_status')
        .in('id', ids);
      if (fetchErr) throw fetchErr;
      const rowById = new Map((targetRows || []).map((r: any) => [r.id, r]));

      // 再解析版のある元記事・再解析進行中の除外（dryRun と同じ条件で再判定する）
      const { data: draftRows } = await db
        .from('personal_knowledge')
        .select('reanalysis_of')
        .eq('review_status', 'pending')
        .in('reanalysis_of', ids);
      const draftOriginalIds = new Set((draftRows || []).map((r: any) => r.reanalysis_of));
      const runningReanalysisIds = await fetchRunningReanalysisIds(db);

      const results: any[] = [];
      for (const id of ids) {
        const row = rowById.get(id);
        if (!row) {
          results.push({ id, status: 'skipped', reason: 'not_found' });
          continue;
        }
        if (row.review_status !== 'pending') {
          results.push({ id, title: row.title || '(無題)', status: 'skipped', reason: 'not_pending' });
          continue;
        }
        const exclusion = backlogExclusionReason(row, draftOriginalIds, runningReanalysisIds);
        if (exclusion) {
          results.push({ id, title: row.title || '(無題)', status: 'skipped', reason: exclusion });
          continue;
        }
        const decision = planAutoDecompose(row, planOptions);
        if (!decision.eligible) {
          results.push({ id, title: row.title || '(無題)', status: 'skipped', reason: decision.skipReason || 'other' });
          continue;
        }

        // 1件＝LLM 1回。失敗しても pending のまま残し、次の記事へ進む（リトライしない）
        let insights: DecomposedInsight[];
        try {
          insights = await decomposeArticle({
            id: row.id,
            title: row.title,
            content: row.content || row.raw_content || '',
            source_url: row.source_url,
            champion: row.champion,
            transcript: row.transcript,
            analysis_meta: row.analysis_meta,
          });
        } catch (decErr: any) {
          console.warn(`[auto_decompose] #${id} 分解エラー（pendingのまま）:`, decErr);
          results.push({
            id,
            title: row.title || '(無題)',
            status: 'failed',
            reason: 'llm_error',
            message: String(decErr?.message || decErr).slice(0, 200),
          });
          continue;
        }

        try {
          const saveRes = await saveDecomposedInsights(db, id, insights, row.source_url, {
            autoApprove: true,
            extraTags: [AUTO_APPROVED_TAG, AUTO_DECOMPOSED_TAG],
          });
          if (saveRes.count === 0) {
            // 全て品質ゲート落ち。親は pending のまま（saveDecomposedInsights が親を更新しない）
            results.push({
              id,
              title: row.title || '(無題)',
              status: 'failed',
              reason: 'quality_gate_all_skipped',
              skippedLowQuality: saveRes.skippedLowQuality,
              skippedChildren: saveRes.skippedChildren,
            });
            continue;
          }
          // 親記事にも監査タグを付け、「最近の自動承認」から rollback_auto で戻せるようにする
          try {
            const { data: parent } = await db
              .from('personal_knowledge')
              .select('tags')
              .eq('id', id)
              .maybeSingle();
            if (parent) {
              await db
                .from('personal_knowledge')
                .update({ tags: withTags(parent.tags, [AUTO_APPROVED_TAG, AUTO_DECOMPOSED_TAG]) })
                .eq('id', id);
            }
          } catch (tagErr) {
            console.warn(`[auto_decompose] #${id} 親記事タグ付け警告:`, tagErr);
          }
          results.push({
            id,
            title: row.title || '(無題)',
            status: 'decomposed',
            childCount: saveRes.count,
            skippedLowQuality: saveRes.skippedLowQuality,
            integratedChamps: saveRes.integratedChamps,
            integratedMatchups: saveRes.integratedMatchups,
            // SPEC 58 §3.7: 子知見の中身と除外分
            children: saveRes.children,
            skippedChildren: saveRes.skippedChildren,
          });
        } catch (saveErr: any) {
          console.warn(`[auto_decompose] #${id} 保存エラー（pendingのまま）:`, saveErr);
          results.push({
            id,
            title: row.title || '(無題)',
            status: 'failed',
            reason: 'save_error',
            message: String(saveErr?.message || saveErr).slice(0, 200),
          });
        }
      }
      if (results.some((r) => r.status === 'decomposed')) invalidateReviewCache();

      const decomposedCount = results.filter((r) => r.status === 'decomposed').length;
      const failedCount = results.filter((r) => r.status === 'failed').length;
      const skippedCount = results.filter((r) => r.status === 'skipped').length;
      return NextResponse.json({
        success: true,
        dryRun: false,
        limit,
        confirmedCount: confirmedIds.length,
        targetCount: ids.length,
        decomposedCount,
        failedCount,
        skippedCount,
        results,
        message: `🧩 ${decomposedCount}件を自動分解して統合しました（失敗${failedCount}件・見送り${skippedCount}件は承認待ちのまま）`,
      });
    }

    // ──────────────────────────────────────────
    // 1. プレビュー生成アクション
    // ──────────────────────────────────────────
    if (action === 'preview') {
      const { title, content, champion, enemyChampion, lane, includeLaneGuide, includeFactMerge, source_url } = body;
      const cleanTitle = String(title || '(無題)').trim();
      const cleanContent = String(content || '').trim();
      const targetLane = (lane || 'COMMON') as LaneKey;

      // チャンピオン教本プレビュー
      const resolvedChamps = await resolveRosterChampions(champion);
      const championPreviews = await Promise.all(
        resolvedChamps.map(async (champId) => {
          const champNameJa = await getChampionNameJa(champId);
          return {
            id: champId,
            name: champNameJa,
            matchupId: `champ_${champId}_global`,
            sectionText: formatChampionArticleSection(cleanTitle, cleanContent),
          };
        })
      );

      // 対面DBプレビュー
      let matchupPreviews: any[] = [];
      let resolvedEnemy: string | null = null;
      if (enemyChampion && typeof enemyChampion === 'string' && enemyChampion.trim()) {
        resolvedEnemy = await resolveRosterChampion(enemyChampion.trim());
      }
      if (!resolvedEnemy && resolvedChamps.length > 0) {
        const matchupDetection = await detectArticleMatchup({
          title: cleanTitle,
          content: cleanContent,
          champion: resolvedChamps[0],
        });
        if (matchupDetection.isMatchup && matchupDetection.enemyChampion) {
          resolvedEnemy = matchupDetection.enemyChampion;
        }
      }

      if (resolvedEnemy && resolvedChamps.length > 0) {
        const myChamp = resolvedChamps[0];
        const myChampJa = await getChampionNameJa(myChamp);
        const enemyJa = await getChampionNameJa(resolvedEnemy);
        matchupPreviews.push({
          matchupId: `${myChamp}_vs_${resolvedEnemy}`,
          champion: myChamp,
          championJa: myChampJa,
          enemy: resolvedEnemy,
          enemyJa,
          lane: targetLane,
          sectionText: formatChampionArticleSection(cleanTitle, cleanContent),
        });
      }

      // 各項目（champion_facts: 強み・弱み等）のマージプレビュー
      let factPreviews: any[] = [];
      if (includeFactMerge !== false && resolvedChamps.length > 0 && cleanContent.length >= 100) {
        factPreviews = await Promise.all(
          resolvedChamps.map((champId) =>
            previewChampionFactsMerge(db, champId, cleanTitle, cleanContent)
          )
        );
      }

      // レーンガイドプレビュー
      let laneGuidePreview = null;
      if (includeLaneGuide) {
        // AI抽出に失敗したら本文を流用せず、理由をプレビューに出す（2026-10-06）
        let laneSectionText = '';
        let laneError: string | null = null;
        try {
          laneSectionText = await formatLaneGuideSection(
            {
              id: 0,
              title: cleanTitle,
              content: cleanContent,
              champion: resolvedChamps.join(', ') || null,
              source_url: source_url || null,
            },
            targetLane
          );
        } catch (e: any) {
          laneError = e?.message || String(e);
        }

        // 既存のレーンガイド本文を取得
        const { data: guideRow } = await db
          .from('lane_guides')
          .select('title, body, source_count')
          .eq('lane', targetLane)
          .maybeSingle();

        const existingBody = guideRow?.body || '';
        const mergedBody = laneSectionText ? appendSectionToLaneGuide(existingBody, laneSectionText) : existingBody;

        laneGuidePreview = {
          lane: targetLane,
          laneLabel: LANE_CONFIG[targetLane]?.label || targetLane,
          sectionText: laneSectionText,
          existingBody: existingBody,
          mergedBody: mergedBody,
          sourceCount: guideRow?.source_count || 0,
          error: laneError,
        };
      }

      return NextResponse.json({
        success: true,
        championPreviews,
        matchupPreviews,
        factPreviews,
        laneGuidePreview,
      });
    }

    // ──────────────────────────────────────────
    // 2. 却下アクション
    // ──────────────────────────────────────────
    const ids: number[] = (Array.isArray(body.ids) ? body.ids : body.id ? [body.id] : [])
      .map(Number).filter((n: number) => Number.isFinite(n) && n > 0).slice(0, 200);
    if (ids.length === 0) return NextResponse.json({ error: '対象の id / ids が必要です' }, { status: 400 });

    // ──────────────────────────────────────────
    // 再解析（2026-10-19 / 一括対応 2026-10-29）: 依頼・旧版のまま（再解析版を破棄）
    // ──────────────────────────────────────────
    if (action === 'reanalyze') {
      const reason = REANALYZE_REASONS.includes(body.reason) ? body.reason : 'thin';
      const focus = Array.isArray(body.focus) ? body.focus.filter((f: string) => REANALYZE_FOCUS.includes(f)) : [];
      const note = typeof body.note === 'string' ? body.note.trim().slice(0, 500) : '';
      const model = body.model === 'high' ? 'high' : 'standard';

      // 対象記事を一括取得
      const { data: rows, error: rowErr } = await db
        .from('personal_knowledge')
        .select('id, source_url, review_status, reanalysis_of, is_atomic, tags')
        .in('id', ids);
      if (rowErr) throw rowErr;

      const validRows = (rows || []).filter((row) => {
        if (!row || row.review_status !== 'pending' || (row.tags || []).includes('__DELETED__')) return false;
        if (row.is_atomic || !/youtu/.test(row.source_url || '')) return false;
        return true;
      });

      if (validRows.length === 0) {
        return NextResponse.json({ error: '再解析可能な承認待ち記事（YouTube動画）が見つかりません' }, { status: 400 });
      }

      // すでに再解析中（pending / running）のタスクがあるか確認
      const { data: runningTasks } = await db
        .from('edge_tasks')
        .select('payload')
        .eq('task_type', 'article_reanalyze')
        .in('status', ['pending', 'running']);

      const runningArticleIds = new Set(
        (runningTasks || [])
          .map((t: any) => t.payload?.article_id)
          .filter(Boolean)
      );

      const tasksToInsert: {
        task_type: string;
        status: string;
        payload: {
          article_id: number;
          base_id: number;
          reason: string;
          focus: string[];
          note: string;
          model: string;
        };
      }[] = [];

      let alreadyRunningCount = 0;
      for (const row of validRows) {
        const rootId: number = row.reanalysis_of ?? row.id;
        if (runningArticleIds.has(rootId)) {
          alreadyRunningCount++;
          continue;
        }
        // 同一バッチ内での重複防止
        runningArticleIds.add(rootId);
        tasksToInsert.push({
          task_type: 'article_reanalyze',
          status: 'pending',
          payload: { article_id: rootId, base_id: row.id, reason, focus, note, model },
        });
      }

      if (tasksToInsert.length === 0) {
        return NextResponse.json({ error: '選択された記事はすべて現在再解析中です。完了までお待ちください' }, { status: 409 });
      }

      const { error: insErr } = await db.from('edge_tasks').insert(tasksToInsert);
      if (insErr) throw insErr;
      invalidateReviewCache();

      const msg = tasksToInsert.length === 1
        ? '再解析を依頼しました。数分で新しい版が届きます（届いたら通知ベルでお知らせします）'
        : `${tasksToInsert.length}件の再解析をまとめて依頼しました！常駐ワーカーで順次処理されます${alreadyRunningCount > 0 ? `（${alreadyRunningCount}件は既に再解析中のためスキップ）` : ''}`;

      return NextResponse.json({
        success: true,
        enqueuedCount: tasksToInsert.length,
        alreadyRunningCount,
        message: msg,
      });
    }

    if (action === 'discard_reanalysis') {
      const id = Number(body.id);
      const { data: row, error: rowErr } = await db
        .from('personal_knowledge')
        .select('id, tags, reanalysis_of, review_status')
        .eq('id', id)
        .maybeSingle();
      if (rowErr) throw rowErr;
      if (!row || row.reanalysis_of == null || row.review_status !== 'pending') {
        return NextResponse.json({ error: '承認待ちの再解析版が見つかりません' }, { status: 404 });
      }
      const { error: upErr } = await db
        .from('personal_knowledge')
        .update({ tags: withTags(row.tags, SUPERSEDED_TAGS) })
        .eq('id', id);
      if (upErr) throw upErr;
      return NextResponse.json({ success: true, message: '再解析版を使わず、元の記事に戻しました（再解析版は履歴として残しています）' });
    }

    if (action === 'reject') {
      // SPEC 58 §3.7: 消す前に明細を取っておき、何を却下したか結果に残す
      const { data: targetRows } = await supabase
        .from('personal_knowledge')
        .select('id, title, champion')
        .in('id', ids)
        .eq('review_status', 'pending');
      const { error, count } = await supabase
        .from('personal_knowledge')
        .delete({ count: 'exact' })
        .in('id', ids)
        .eq('review_status', 'pending');
      if (error) throw error;
      invalidateReviewCache();
      const rejectedItems = (targetRows || []).map((r: any) => ({
        id: r.id,
        title: r.title || '(無題)',
        champion: r.champion || '',
      }));
      return NextResponse.json({
        success: true,
        count: count ?? 0,
        rejectedItems,
        skippedIds: ids.filter((id) => !rejectedItems.some((r) => r.id === id)),
        message: `${count ?? 0}件を却下しました`,
      });
    }

    // ──────────────────────────────────────────
    // 3. 承認 ＆ 統合（教本・対面DB・項目マージ・レーンガイド）
    // ──────────────────────────────────────────
    if (action !== 'approve') return NextResponse.json({ error: '無効な action です' }, { status: 400 });

    const update: Record<string, any> = { review_status: 'approved' };
    let explicitLane: LaneKey | null = null;
    let explicitEnemy: string | null = null;
    let explicitIncludeLaneGuide: boolean | null = null;
    let explicitIncludeFactMerge: boolean = true;
    let customLaneSectionText: string | undefined = undefined;
    let customFactOverrides: Record<string, Partial<Record<FactFieldKey, string>>> | undefined = undefined;

    // 単一記事承認時の手動修正パラメータ
    if (ids.length === 1) {
      if (typeof body.title === 'string' && body.title.trim()) {
        update.title = body.title.trim();
      }
      if (typeof body.content === 'string') {
        update.content = body.content.trim();
      }
      if (typeof body.lane === 'string' && body.lane in LANE_CONFIG) {
        explicitLane = body.lane as LaneKey;
      }
      if (typeof body.enemyChampion === 'string') {
        explicitEnemy = body.enemyChampion.trim() || null;
      }
      if (typeof body.includeLaneGuide === 'boolean') {
        explicitIncludeLaneGuide = body.includeLaneGuide;
      }
      if (typeof body.includeFactMerge === 'boolean') {
        explicitIncludeFactMerge = body.includeFactMerge;
      }
      if (typeof body.customLaneSectionText === 'string' && body.customLaneSectionText.trim()) {
        customLaneSectionText = body.customLaneSectionText.trim();
      }
      if (body.customFactOverrides && typeof body.customFactOverrides === 'object') {
        customFactOverrides = body.customFactOverrides;
      }

      if (typeof body.champion === 'string') {
        const rawChamp = body.champion.trim();
        const upper = rawChamp.toUpperCase();
        const isNonChamp = !rawChamp || ['UNKNOWN', 'NONE', 'NULL', 'なし', '未設定', '全般', '共通', '未指定'].includes(upper);
        
        if (isNonChamp) {
          update.champion = NO_CHAMPION;
        } else {
          const resolved = await resolveRosterChampions(rawChamp);
          if (resolved.length === 0) {
            // レーンガイド統合がONなら、チャンピオン無しとして許容して統合を続行する
            if (explicitIncludeLaneGuide) {
              update.champion = NO_CHAMPION;
            } else {
              return NextResponse.json({ error: `「${rawChamp}」に該当するチャンピオンが見つかりません（チャンピオン無しの場合は空欄または「Unknown」にしてください）` }, { status: 400 });
            }
          } else {
            update.champion = resolved.join(', ');
          }
        }
      }
    }

    const { data: rows, error } = await supabase
      .from('personal_knowledge')
      .update(update)
      .in('id', ids)
      .eq('review_status', 'pending')
      .select('id, title, content, raw_content, champion, tags, source_url, reanalysis_of');
    if (error) throw error;

    const targetRows = rows || [];

    // 再解析版を承認した時は、元の記事（と同じ元から作った他の版）を履歴として隠す（2026-10-19）
    const supersededRoots = targetRows.map((r: any) => r.reanalysis_of).filter((v: any) => v != null);
    if (supersededRoots.length > 0) {
      const approvedIds = targetRows.map((r: any) => r.id);
      const { data: olds } = await db
        .from('personal_knowledge')
        .select('id, tags')
        .or(`id.in.(${supersededRoots.join(',')}),reanalysis_of.in.(${supersededRoots.join(',')})`);
      for (const o of olds || []) {
        if (approvedIds.includes(o.id)) continue;
        await db.from('personal_knowledge').update({ tags: withTags(o.tags, SUPERSEDED_TAGS) }).eq('id', o.id);
      }
    }
    if (targetRows.length === 0) {
      return NextResponse.json({ success: true, count: 0, message: '対象記事がありませんでした' });
    }

    // トラックA: チャンピオン教本（matchup_sentinel & champion_notes）へ統合
    const champResult = await integrateArticles(db, targetRows);

    // トラックB（各項目AI差分マージ）、トラックC（レーンガイド統合）、トラックD（対面DB統合）を並行実行
    let factUpdatedChamps = 0;
    let laneIntegratedCount = 0;
    let matchupIntegratedCount = 0;
    const subErrors: string[] = [];
    const laneDetails: string[] = [];
    const matchupDetails: string[] = [];

    const factTasks = explicitIncludeFactMerge
      ? targetRows.map(async (row) => {
          const champList = await resolveRosterChampions(row.champion);
          const articleText = row.content || row.raw_content || '';
          if (champList.length > 0 && articleText.length >= 100) {
            for (const champId of champList) {
              try {
                const champOverride = customFactOverrides ? customFactOverrides[champId] : undefined;
                const factRes = await executeChampionFactsMerge(
                  db,
                  champId,
                  row.title || '(無題)',
                  articleText,
                  row.id,
                  champOverride
                );
                if (factRes.success && factRes.updatedFields.length > 0) {
                  factUpdatedChamps++;
                } else if (!factRes.success) {
                  subErrors.push(`${champId} 辞典項目マージ失敗: ${factRes.error || '不明'}`);
                }
              } catch (factErr: any) {
                console.warn(`[knowledge/review] 項目マージ失敗 (${champId}):`, factErr);
                subErrors.push(`${champId} 辞典項目マージ失敗: ${factErr?.message || factErr}`);
              }
            }
          }
        })
      : [];

    const laneTasks = targetRows.map(async (row) => {
      try {
        const detection = await detectArticleLane({
          title: row.title,
          content: row.content,
          tags: row.tags,
          champion: row.champion,
        });

        const shouldIntegrateLane = (explicitIncludeLaneGuide !== null && ids.length === 1)
          ? explicitIncludeLaneGuide
          : detection.isLaneMacro;

        const targetLane = (explicitLane !== null && ids.length === 1)
          ? explicitLane
          : detection.lane;

        if (shouldIntegrateLane) {
          const laneRes = await mergeArticleToLaneGuide(
            db,
            targetLane,
            {
              id: row.id,
              title: row.title,
              content: row.content,
              raw_content: row.raw_content,
              champion: row.champion,
              source_url: row.source_url,
            },
            customLaneSectionText
          );

          if (laneRes.success && laneRes.updated) {
            laneIntegratedCount++;
            if (!laneDetails.includes(targetLane)) laneDetails.push(targetLane);
          }
          if (!laneRes.success) {
            subErrors.push(`レーンガイド(${targetLane})統合失敗: ${laneRes.error || '不明'}`);
          }
        }
      } catch (laneErr: any) {
        console.warn(`[knowledge/review] レーンガイドマージ失敗:`, laneErr);
        subErrors.push(`レーンガイド統合失敗: ${laneErr?.message || laneErr}`);
      }
    });

    // トラックD: 対面DB（matchup_sentinel の ${myChamp}_vs_${enemy} 行）への統合
    const matchupTasks = targetRows.map(async (row) => {
      try {
        const champList = await resolveRosterChampions(row.champion);
        const myChamp = champList[0];
        if (!myChamp) return;

        let enemyToIntegrate = explicitEnemy && ids.length === 1 ? explicitEnemy : null;
        if (!enemyToIntegrate) {
          const detection = await detectArticleMatchup({
            title: row.title,
            content: row.content,
            tags: row.tags,
            champion: myChamp,
          });
          if (detection.isMatchup && detection.enemyChampion) {
            enemyToIntegrate = detection.enemyChampion;
          }
        }

        if (enemyToIntegrate) {
          const resolvedEnemy = await resolveRosterChampion(enemyToIntegrate);
          if (resolvedEnemy && resolvedEnemy.toLowerCase() !== myChamp.toLowerCase()) {
            const laneForMatchup = (explicitLane !== null && ids.length === 1)
              ? explicitLane
              : (await detectArticleLane({ title: row.title, content: row.content, champion: myChamp })).lane;

            const res = await integrateMatchupArticle({
              myChampion: myChamp,
              enemyChampion: resolvedEnemy,
              title: row.title || '(無題)',
              content: row.content || row.raw_content || '',
              lane: laneForMatchup,
              sourceUrl: row.source_url,
            });

            if (res.ok) {
              matchupIntegratedCount++;
              const label = `${myChamp} vs ${resolvedEnemy} [${laneForMatchup}]`;
              if (!matchupDetails.includes(label)) matchupDetails.push(label);
            } else {
              subErrors.push(`対面DB統合失敗 (${myChamp} vs ${resolvedEnemy}): ${res.error}`);
            }
          }
        }
      } catch (matchupErr: any) {
        console.warn(`[knowledge/review] 対面DBマージ失敗:`, matchupErr);
        subErrors.push(`対面DB統合失敗: ${matchupErr?.message || matchupErr}`);
      }
    });

    // LLM呼び出し（項目差分マージ等）は最大1.5秒でタイムアウトさせ、承認レスポンスを爆速化
    const timeoutPromise = new Promise((resolve) => setTimeout(resolve, 1500));
    await Promise.race([
      Promise.allSettled([...factTasks, ...laneTasks, ...matchupTasks]),
      timeoutPromise
    ]);

    const totalCount = targetRows.length;
    invalidateReviewCache();
    const champCount = champResult.integrated.length;
    const errors = [...champResult.errors, ...subErrors];

    const message = [
      `${totalCount}件を承認しました。`,
      champCount > 0 ? `📖 教本へ${champCount}件統合` : '',
      matchupIntegratedCount > 0 ? `⚔️ 対面DB（${matchupDetails.join(', ')}）へ${matchupIntegratedCount}件統合` : '',
      factUpdatedChamps > 0 ? `🧬 辞典各項目（強み・弱み等）を更新・履歴保存` : '',
      laneIntegratedCount > 0 ? `🗺️ レーンガイド（${laneDetails.join(', ')}）へ${laneIntegratedCount}件マージ` : '',
      champResult.skippedNoChampion.length > 0 && laneIntegratedCount === 0 ? `（チャンピオン無しはライブラリに保持）` : '',
    ].filter(Boolean).join('、');

    return NextResponse.json({
      success: errors.length === 0,
      count: totalCount,
      integratedChampions: champCount,
      integratedMatchups: matchupIntegratedCount,
      integratedLaneGuides: laneIntegratedCount,
      errors,
      // SPEC 58 §3.7: どの記事がどのチャンプへ承認されたかと統合先の内訳
      approvedItems: targetRows.map((r: any) => ({
        id: r.id,
        title: r.title || '(無題)',
        champion: r.champion || '',
      })),
      skippedIds: ids.filter((id) => !targetRows.some((r: any) => r.id === id)),
      integration: {
        champions: champResult.champions || [],
        matchupDetails,
        laneDetails,
        factUpdatedChamps,
      },
      message: message + (errors.length ? `。エラー: ${errors.join(' / ')}` : ''),
    });
  } catch (e: any) {
    console.error('[knowledge/review] POST Error:', e);
    return NextResponse.json({ error: e.message || '処理に失敗しました' }, { status: 500 });
  }
}
