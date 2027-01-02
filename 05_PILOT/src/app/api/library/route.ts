import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabaseClient';
import { calculateFreshness } from '@/lib/patchFreshness';
import { detectArticleLane, LANE_CONFIG, LaneKey } from '@/lib/laneDetector';
import { detectArticleMatchup } from '@/lib/matchupDetector';
import { apiErrorResponse } from '@/lib/apiError';

export const dynamic = 'force-dynamic';

function isLolRecord(item: any): boolean {
  if (item.champion && item.champion !== 'Unknown' && item.champion !== 'null') return true;
  const source = (item.source_url || '').toLowerCase();
  if (source.includes('_lol') || source.includes('leagueoflegends')) return true;
  const genre = (item.genre || '').toLowerCase();
  if (genre.includes('lol') || genre.includes('マクロ') || genre.includes('ビルド') || genre.includes('メカニクス')) return true;
  const tagsStr = (item.tags || []).join(' ').toLowerCase();
  if (tagsStr.includes('lol') || tagsStr.includes('jg') || tagsStr.includes('league') || tagsStr.includes('マクロ') || tagsStr.includes('ビルド')) return true;
  const title = (item.title || '').toLowerCase();
  const lolWords = [
    'lol', 'league', 'jg', 'jungle', 'gank', 'lane', 'patch', 'パッチ', 'ガンク',
    'ジャングル', 'レーン', 'ドラゴン', 'バロン', 'サモナー', 'チャレンジャー',
    'マスター', 'ダイヤ', 'ランク', 'ソロq', 'ビルド', 'ルーン', 'coach', 'kirei',
    '対面', 'ピック', 'elo', 'midgame', 'early game', 'late game', 'challenger',
    'macro', 'micro', 'smite', 'roam', 'dive', 'wave', 'troll', 'carry', 'inting', 'hardstuck'
  ];
  return lolWords.some(w => title.includes(w));
}

function extractYoutubeId(url: string): string | null {
  if (!url) return null;
  const m = url.match(/(?:youtu\.be\/|youtube\.com\/(?:embed\/|v\/|watch\?v=|watch\?.+&v=))([a-zA-Z0-9_-]{11})/);
  return m ? m[1] : null;
}

// ── キャッシュ層（Egress・ログ爆発防止） ─────────────────────────
// 15分間キャッシュ: YouTubeキューのチャンネル名・公開日辞書
let cachedQueueMaps: {
  channelMap: Record<string, string>;
  videoIdMap: Record<string, string>;
  publishedMap: Record<string, string>;
  videoIdPublishedMap: Record<string, string>;
  timestamp: number;
} | null = null;
const QUEUE_CACHE_TTL_MS = 15 * 60 * 1000;

// 60秒間キャッシュ: ライブラリの全件リッチ化済みアイテム（デフォルト一覧時）
let cachedAllArticles: {
  rows: any[];
  timestamp: number;
} | null = null;
const ARTICLES_CACHE_TTL_MS = 60 * 1000;

export async function GET(req: NextRequest) {
  try {
    if (!supabase) {
      return NextResponse.json({ error: 'Supabaseクライアントが未初期化です' }, { status: 500 });
    }
    const sb = supabase;

    const { searchParams } = new URL(req.url);
    const q = searchParams.get('q') || '';
    const champion = searchParams.get('champion') || '';
    const category = searchParams.get('category') || 'lol'; // 'lol' | 'general' | 'all'
    const channel = searchParams.get('channel') || '';
    const laneFilter = (searchParams.get('lane') || 'ALL').toUpperCase(); // 'ALL' | 'TOP' | 'JG' | 'MID' | 'ADC' | 'SUP' | 'COMMON'
    const matchupOnly = searchParams.get('matchupOnly') === 'true' || searchParams.get('matchupOnly') === '1';
    const sort = searchParams.get('sort') || 'date_desc'; // 'date_desc' | 'date_asc' | 'published_desc' | 'published_asc' | 'volume_desc' | 'title_asc'
    const limit = parseInt(searchParams.get('limit') || '60', 10);
    const offset = parseInt(searchParams.get('offset') || '0', 10);
    // 元動画URLで記事を特定する（動画解析センターの「記事を見る」から詳細を直接開くため）
    const source = searchParams.get('source') || '';

    // チャンネル名および公開日辞書をキャッシュ経由でロード（Egress防衛）
    const now = Date.now();
    let channelMap: Record<string, string> = {};
    let videoIdMap: Record<string, string> = {};
    let publishedMap: Record<string, string> = {};
    let videoIdPublishedMap: Record<string, string> = {};

    // 1回リトライ付きの安全なクエリ実行ヘルパー（コールドスタート時の一時的な fetch failed 対策）
    const runWithRetry = async <T,>(fn: () => Promise<T>): Promise<T> => {
      try {
        return await fn();
      } catch {
        await new Promise((r) => setTimeout(r, 250));
        return await fn();
      }
    };

    if (cachedQueueMaps && now - cachedQueueMaps.timestamp < QUEUE_CACHE_TTL_MS) {
      channelMap = cachedQueueMaps.channelMap;
      videoIdMap = cachedQueueMaps.videoIdMap;
      publishedMap = cachedQueueMaps.publishedMap;
      videoIdPublishedMap = cachedQueueMaps.videoIdPublishedMap;
    } else {
      const Q_PAGE = 1000;
      const Q_MAX_PAGES = 5;
      const firstQ = await runWithRetry(async () =>
        sb
          .from('youtube_queue')
          .select('url, channel_name, published_at', { count: 'exact' })
          .order('id', { ascending: true })
          .range(0, Q_PAGE - 1)
      );
      const queueRows: any[] = [...(firstQ.data || [])];
      const totalQ = Math.min(firstQ.count ?? queueRows.length, Q_PAGE * Q_MAX_PAGES);
      if (totalQ > Q_PAGE) {
        const restPages = Math.ceil(totalQ / Q_PAGE) - 1;
        const restResults = await Promise.all(
          Array.from({ length: restPages }, (_, idx) => {
            const from = (idx + 1) * Q_PAGE;
            return runWithRetry(async () =>
              sb
                .from('youtube_queue')
                .select('url, channel_name, published_at')
                .order('id', { ascending: true })
                .range(from, from + Q_PAGE - 1)
            );
          })
        );
        for (const r of restResults) {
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

          if (qr.published_at) {
            publishedMap[trimmedUrl] = qr.published_at;
            if (vid) videoIdPublishedMap[vid] = qr.published_at;
          }
        }
      }
      cachedQueueMaps = { channelMap, videoIdMap, publishedMap, videoIdPublishedMap, timestamp: now };
    }

    // デフォルト一覧（q / source / champion 等の絞り込みが無い時）のみ 60 秒キャッシュを活用
    const isDefaultFetch = !q && !source && !champion;
    const sanitizePostgrest = (s: string) => s.replace(/[,()*%\\]/g, ' ').trim();
    const safeQ = q ? sanitizePostgrest(q) : '';
    const safeChampion = champion ? sanitizePostgrest(champion) : '';
    let enrichedRows: any[] = [];
    let allRowsCount = 0;

    if (isDefaultFetch && cachedAllArticles && now - cachedAllArticles.timestamp < ARTICLES_CACHE_TTL_MS) {
      enrichedRows = cachedAllArticles.rows;
      allRowsCount = enrichedRows.length;
    } else {
      // 🛡️ Egress 防衛: 一覧では巨大な本文 (content) を取得しない (15MB ➔ 0.15MB へ99%削減)
      // ※ PostgREST の 1 リクエスト上限 (1,000件) を超える記事が切り捨てられないよう、
      //    1ページ目で総件数を取得し、残りページを並列取得する（最大 10,000件・60秒キャッシュ維持）。
      const PAGE_SIZE = 1000;
      const MAX_PAGES = 10;

      const buildKnowledgePageQuery = (withCount: boolean) => {
        let pageQuery = sb
          .from('personal_knowledge')
          .select(
            'id, title, author, champion, source_url, tags, genre, created_at, reanalysis_of, review_status',
            withCount ? { count: 'exact' } : undefined
          )
          // 削除済み(__DELETED__)は出さない。ただしタグが ['__DELETED__'] だけの行は、旧ポータルの統合処理
          // （レーンガイド・辞典への統合）がタグを丸ごと置き換えて片付けた記事なので「統合済み」として出す（2026-10-07 ユーザー要望）。
          // 人が削除した記事は __USER_DELETED__ も付く（下の setDeleted）ため、ここには含まれない
          .or('tags.is.null,tags.not.cs.{__DELETED__},tags.eq.{__DELETED__}')
          .order('created_at', { ascending: false })
          .order('id', { ascending: false });

        if (safeQ) {
          pageQuery = pageQuery.or(`title.ilike.%${safeQ}%,raw_content.ilike.%${safeQ}%,content.ilike.%${safeQ}%`);
        }
        if (safeChampion) {
          pageQuery = pageQuery.ilike('champion', `%${safeChampion}%`);
        }
        if (source) {
          pageQuery = pageQuery.eq('source_url', source);
        }
        return pageQuery;
      };

      const firstRes = await runWithRetry(async () =>
        buildKnowledgePageQuery(true).range(0, PAGE_SIZE - 1)
      );
      if (firstRes.error) throw firstRes.error;

      const fetchedRows: any[] = [...(firstRes.data || [])];
      const totalEstimated = Math.min(firstRes.count ?? fetchedRows.length, PAGE_SIZE * MAX_PAGES);
      if (totalEstimated > PAGE_SIZE) {
        const remainingPages = Math.ceil(totalEstimated / PAGE_SIZE) - 1;
        const pageResults = await Promise.all(
          Array.from({ length: remainingPages }, (_, idx) => {
            const from = (idx + 1) * PAGE_SIZE;
            return runWithRetry(async () =>
              buildKnowledgePageQuery(false).range(from, from + PAGE_SIZE - 1)
            );
          })
        );
        for (const pr of pageResults) {
          if (pr.error) throw pr.error;
          if (pr.data) fetchedRows.push(...pr.data);
        }
      }

      const allRows = fetchedRows.filter(
        (r: any) => r.reanalysis_of == null || r.review_status === 'approved'
      );
      allRowsCount = allRows.length;

      // 各記事のチャンネル名、公開日、鮮度、レーン、対面情報を解決
      enrichedRows = await Promise.all(
        allRows.map(async (r: any) => {
          let ch = '';
          let pubDate: string | null = null;
          const src = (r.source_url || '').trim();
          const srcVid = extractYoutubeId(src);

          // チャンネル特定（YouTubeキュー → author フォールバック）
          if (src && channelMap[src]) {
            ch = channelMap[src];
          } else if (srcVid && videoIdMap[srcVid]) {
            ch = videoIdMap[srcVid];
          } else if (r.author && typeof r.author === 'string' && r.author.trim()) {
            ch = r.author.trim();
          }

          // 公開日時特定 (YouTubeキュー ➔ 取込日 created_at)
          if (src && publishedMap[src]) {
            pubDate = publishedMap[src];
          } else if (srcVid && videoIdPublishedMap[srcVid]) {
            pubDate = videoIdPublishedMap[srcVid];
          }

          // チャンネル名正規化（Kireiの表記揺れ統一など）
          if (ch.toLowerCase() === 'kireilol') ch = 'Coach Kirei';
          if (ch.toLowerCase() === 'coach kirei') ch = 'Coach Kirei';

          // 鮮度・パッチ情報の計算（本文なしでもタイトルと公開日で高精度に算出）
          const effectiveDate = pubDate || r.created_at;
          const freshnessInfo = calculateFreshness(r.title, '', effectiveDate);

          // レーン判定＆対面（VS）判定
          const laneInfo = await detectArticleLane({
            title: r.title,
            tags: r.tags,
            champion: r.champion,
          });

          const matchupInfo = await detectArticleMatchup({
            title: r.title,
            tags: r.tags,
            champion: r.champion,
          });

          return {
            ...r,
            // __DELETED__ / __INTEGRATED__ や reference:Y1 等の内部管理タグは画面に出さない
            tags: (r.tags || []).filter((t: string) => !/^__.+__$/.test(t) && !/^reference:/i.test(t)),
            integrated: isIntegratedTags(r.tags),
            channel: ch || 'その他・一般',
            char_count: 0,
            published_at: freshnessInfo.publishedAt || (r.created_at ? r.created_at.split('T')[0] : null),
            patch: freshnessInfo.estimatedPatch,
            is_explicit_patch: freshnessInfo.isExplicitPatch,
            freshness: freshnessInfo.freshness,
            is_old_patch: freshnessInfo.isOldPatch,
            days_ago: freshnessInfo.daysAgo,
            freshness_label: freshnessInfo.label,
            freshness_color: freshnessInfo.badgeColor,
            lane: laneInfo.lane,
            laneLabel: laneInfo.laneLabel,
            isMatchup: matchupInfo.isMatchup,
            enemyChampion: matchupInfo.enemyChampion,
            enemyChampionJa: matchupInfo.enemyChampionJa,
            matchupLabel: matchupInfo.label,
          };
        })
      );

      if (isDefaultFetch) {
        cachedAllArticles = { rows: enrichedRows, timestamp: now };
      }
    }

    let lolCount = 0;
    let generalCount = 0;
    for (const r of enrichedRows) {
      if (isLolRecord(r)) lolCount++;
      else generalCount++;
    }

    let filtered = enrichedRows;
    if (category === 'lol') {
      filtered = enrichedRows.filter(isLolRecord);
    } else if (category === 'general') {
      filtered = enrichedRows.filter((r: any) => !isLolRecord(r));
    }

    // レーン件数＆対面件数の集計（カテゴリ内ベース）
    const laneCounts: Record<string, number> = {
      ALL: filtered.length,
      TOP: 0,
      JG: 0,
      MID: 0,
      ADC: 0,
      SUP: 0,
      COMMON: 0,
      MATCHUP: 0,
    };
    for (const r of filtered) {
      const l = (r.lane || 'COMMON').toUpperCase();
      if (laneCounts[l] !== undefined) {
        laneCounts[l]++;
      }
      if (r.isMatchup) {
        laneCounts.MATCHUP++;
      }
    }

    // チャンネル集計（フィルタ前/カテゴリ内のチャンネル一覧と件数）
    const channelCountsMap: Record<string, number> = {};
    for (const r of filtered) {
      const ch = r.channel;
      channelCountsMap[ch] = (channelCountsMap[ch] || 0) + 1;
    }
    const channelList = Object.entries(channelCountsMap)
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count);

    // チャンネル指定フィルタ
    if (channel) {
      filtered = filtered.filter((r: any) => r.channel === channel);
    }

    // レーン指定フィルタ
    if (laneFilter && laneFilter !== 'ALL') {
      filtered = filtered.filter((r: any) => (r.lane || '').toUpperCase() === laneFilter);
    }

    // 対面記事のみフィルタ
    if (matchupOnly) {
      filtered = filtered.filter((r: any) => r.isMatchup);
    }

    // ソート処理
    if (sort === 'date_desc') {
      filtered.sort((a: any, b: any) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
    } else if (sort === 'date_asc') {
      filtered.sort((a: any, b: any) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());
    } else if (sort === 'published_desc') {
      filtered.sort((a: any, b: any) => {
        const timeA = a.published_at ? new Date(a.published_at).getTime() : new Date(a.created_at).getTime();
        const timeB = b.published_at ? new Date(b.published_at).getTime() : new Date(b.created_at).getTime();
        return timeB - timeA;
      });
    } else if (sort === 'published_asc') {
      filtered.sort((a: any, b: any) => {
        const timeA = a.published_at ? new Date(a.published_at).getTime() : new Date(a.created_at).getTime();
        const timeB = b.published_at ? new Date(b.published_at).getTime() : new Date(b.created_at).getTime();
        return timeA - timeB;
      });
    } else if (sort === 'volume_desc') {
      filtered.sort((a: any, b: any) => (b.char_count || 0) - (a.char_count || 0));
    } else if (sort === 'title_asc') {
      filtered.sort((a: any, b: any) => a.title.localeCompare(b.title, 'ja'));
    }

    const paged = filtered.slice(offset, offset + limit);

    return NextResponse.json({
      success: true,
      articles: paged,
      total: filtered.length,
      channels: channelList,
      counts: {
        lol: lolCount,
        general: generalCount,
        all: enrichedRows.length,
      },
      laneCounts,
      limit,
      offset,
    });
  } catch (e: any) {
    console.error('library APIエラー:', e);
    return apiErrorResponse(e, '内部エラー', 500, '[library]', { allowSafeJapanese: true });
  }
}

// 単一記事詳細取得 (POST)
export async function POST(req: NextRequest) {
  try {
    if (!supabase) {
      return NextResponse.json({ error: 'Supabaseクライアントが未初期化です' }, { status: 500 });
    }
    const sb = supabase;

    const body = await req.json();
    const { id } = body;

    if (!id) {
      return NextResponse.json({ error: 'idが必要です' }, { status: 400 });
    }

    // 2026-10-19: transcript（字幕の全文、最大3万字）を画面へ送らないよう列を指定する
    const { data, error } = await supabase
      .from('personal_knowledge')
      .select('id, created_at, title, content, raw_content, source_url, genre, tags, champion, author, parent_id, is_atomic, review_status, reanalysis_of')
      .eq('id', id)
      .single();

    if (error) throw error;

    let pubDate: string | null = null;
    if (data?.source_url) {
      const { data: qRow } = await supabase
        .from('youtube_queue')
        .select('published_at')
        .eq('url', data.source_url)
        .maybeSingle();
      if (qRow?.published_at) {
        pubDate = qRow.published_at;
      }
    }

    const freshnessInfo = calculateFreshness(data.title, data.content || '', pubDate || data.created_at);
    const laneInfo = await detectArticleLane({
      title: data.title,
      content: data.content,
      tags: data.tags,
      champion: data.champion,
    });
    const matchupInfo = await detectArticleMatchup({
      title: data.title,
      content: data.content,
      tags: data.tags,
      champion: data.champion,
    });

    const enrichedArticle = {
      ...data,
      published_at: freshnessInfo.publishedAt || (data.created_at ? data.created_at.split('T')[0] : null),
      patch: freshnessInfo.estimatedPatch,
      is_explicit_patch: freshnessInfo.isExplicitPatch,
      freshness: freshnessInfo.freshness,
      is_old_patch: freshnessInfo.isOldPatch,
      days_ago: freshnessInfo.daysAgo,
      freshness_label: freshnessInfo.label,
      freshness_color: freshnessInfo.badgeColor,
      lane: laneInfo.lane,
      laneLabel: laneInfo.laneLabel,
      isMatchup: matchupInfo.isMatchup,
      enemyChampion: matchupInfo.enemyChampion,
      enemyChampionJa: matchupInfo.enemyChampionJa,
      matchupLabel: matchupInfo.label,
    };

    return NextResponse.json({ success: true, article: enrichedArticle });
  } catch (e: any) {
    console.error('library 単一記事取得エラー:', e);
    return apiErrorResponse(e, '内部エラー', 500, '[library]', { allowSafeJapanese: true });
  }
}

const DELETED_TAG = '__DELETED__';
const USER_DELETED_TAG = '__USER_DELETED__';
const INTEGRATED_TAG = '__INTEGRATED__';

/** レーンガイド・辞典に統合済みの記事か（現行の __INTEGRATED__ と、旧ポータルが ['__DELETED__'] に置き換えたもの） */
function isIntegratedTags(tags: unknown): boolean {
  if (!Array.isArray(tags)) return false;
  return tags.includes(INTEGRATED_TAG) || (tags.length === 1 && tags[0] === DELETED_TAG);
}

// 記事の削除（2026-10-06）。既存の運用に合わせ、行は消さず __DELETED__ タグを付ける論理削除にする。
// 辞典・レーンガイドに統合済みの記事は knowledge_revisions 等から出典として参照されているため、物理削除しない。
// 既存のタグは残す（旧ポータルの退避処理は tags を ['__DELETED__'] で丸ごと置き換えていたため、復元時にタグが失われた）。
async function setDeleted(id: unknown, deleted: boolean) {
  if (!supabase) throw new Error('Supabaseクライアントが未初期化です');
  if (!id) throw Object.assign(new Error('idが必要です'), { status: 400 });
  const { data: row, error: selErr } = await supabase.from('personal_knowledge').select('id, title, tags').eq('id', id).maybeSingle();
  if (selErr) throw selErr;
  if (!row) throw Object.assign(new Error('記事が見つかりません'), { status: 404 });
  const current: string[] = Array.isArray(row.tags) ? row.tags : [];
  // 削除には __USER_DELETED__ も付け、旧ポータルの「統合で片付けた ['__DELETED__']」と区別する（2026-10-07）。
  // 旧形式の統合済み記事を消す時は __INTEGRATED__ に置き換えておく（元に戻した時に統合済みのまま残り、3時間おきの自動統合で二重に統合されない）
  const base = current.length === 1 && current[0] === DELETED_TAG
    ? [INTEGRATED_TAG]
    : current.filter((t) => t !== DELETED_TAG && t !== USER_DELETED_TAG);
  const tags = deleted ? [...base, DELETED_TAG, USER_DELETED_TAG] : base;
  const { error } = await supabase.from('personal_knowledge').update({ tags }).eq('id', id);
  if (error) throw error;
  cachedAllArticles = null;
  return row.title as string;
}

export async function DELETE(req: NextRequest) {
  try {
    const { id } = await req.json().catch(() => ({}));
    const title = await setDeleted(id, true);
    return NextResponse.json({ success: true, message: `「${title}」をライブラリから削除しました` });
  } catch (e: any) {
    console.error('library 削除エラー:', e);
    return apiErrorResponse(e, '削除に失敗しました', e.status || 500, '[library]', { allowSafeJapanese: true });
  }
}

// 削除の取り消し
export async function PATCH(req: NextRequest) {
  try {
    const { id, restore } = await req.json().catch(() => ({}));
    if (restore !== true) return NextResponse.json({ error: 'restore: true を指定してください' }, { status: 400 });
    const title = await setDeleted(id, false);
    return NextResponse.json({ success: true, message: `「${title}」を元に戻しました` });
  } catch (e: any) {
    console.error('library 復元エラー:', e);
    return apiErrorResponse(e, '復元に失敗しました', e.status || 500, '[library]', { allowSafeJapanese: true });
  }
}
