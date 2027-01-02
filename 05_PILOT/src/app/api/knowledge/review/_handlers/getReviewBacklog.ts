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

import {
  NO_CHAMPION,
  DEFAULT_PAGE_SIZE,
  reviewCache,
  CACHE_TTL_PENDING_MS,
  CACHE_TTL_CHANNELS_MS,
  extractYoutubeId,
  SUPERSEDED_TAGS,
  withTags,
  invalidateReviewCache,
} from './reviewHelpers';
import { apiErrorResponse } from '@/lib/apiError';

export async function handleGetReview(req: NextRequest) {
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

    if (reviewCache.channelMapCache && (now - reviewCache.channelMapCache.timestamp < CACHE_TTL_CHANNELS_MS)) {
      channelMap = reviewCache.channelMapCache.channelMap;
      videoIdMap = reviewCache.channelMapCache.videoIdMap;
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
      reviewCache.channelMapCache = { channelMap, videoIdMap, timestamp: now };
    }

    // 2. 未承認記事（pending）の取得（直近更新時はキャッシュバイパス）
    const bypassCache = searchParams.has('t') || searchParams.has('_');
    let allRows: any[] = [];
    if (!bypassCache && reviewCache.pendingItemsCache && (now - reviewCache.pendingItemsCache.timestamp < CACHE_TTL_PENDING_MS)) {
      allRows = reviewCache.pendingItemsCache.data;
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
      reviewCache.pendingItemsCache = { data: allRows, timestamp: now };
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
    if (reviewCache.edgeTasksCache && (now - reviewCache.edgeTasksCache.timestamp < CACHE_TTL_PENDING_MS)) {
      taskRows = reviewCache.edgeTasksCache.data;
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
      reviewCache.edgeTasksCache = { data: taskRows, timestamp: now };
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
        () => console.info(`[ReanalyzeSelfHeal] ${tasksToSelfHeal.length}件のタイムアウト/過負荷タスクをpendingに自動復旧しました`),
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

    const CORE_POOL_18 = new Set([
      'jarvaniv', 'zyra', 'lillia', 'graves', 'amumu', 'shyvana', 'nocturne', 'monkeyking',
      'aatrox', 'viego', 'leesin', 'khazix', 'kindred', 'xinzhao', 'darius', 'jax', 'fiora', 'yorick',
    ]);
    const isMultiItem = (i: any) => Boolean(i.isMultiChampion);
    const isDeterminedItem = (i: any) => !i.isMultiChampion && (!i.isLaneGeneral || !!i.detectedChampionsJa);
    const isUnknownItem = (i: any) => !i.isMultiChampion && !(!i.isLaneGeneral || !!i.detectedChampionsJa);
    const isCoreFreshItem = (i: any) => {
      const champKey = String(i.champion || '').trim().toLowerCase();
      const inCorePool = CORE_POOL_18.has(champKey);
      const isFresh = i.freshness?.status !== 'outdated' && i.freshness?.level !== 'stale';
      const isNotThin = i.density?.level !== 'thin';
      return inCorePool && isFresh && isNotThin;
    };

    const qualityCounts = {
      multi: enrichedItems.filter(isMultiItem).length,
      determined: enrichedItems.filter(isDeterminedItem).length,
      unknown: enrichedItems.filter(isUnknownItem).length,
      coreFresh: enrichedItems.filter(isCoreFreshItem).length,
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
    if (quality === 'core_fresh') filtered = filtered.filter(isCoreFreshItem);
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
    return apiErrorResponse(e, '取得に失敗しました', 500, '[knowledge/review/_handlers/getReviewBacklog.ts]', { allowSafeJapanese: true });
  }
}
