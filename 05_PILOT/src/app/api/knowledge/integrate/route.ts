import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabaseClient';
import { buildIntegrateBatchTagFilter, integrateArticles } from '@/lib/knowledgeIntegrate';
import { apiErrorResponse } from '@/lib/apiError';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

// 2026-12-27: 15件バッチが maxDuration 60秒を超えてタイムアウトし、dict-syncが失敗していた。
// 5件に下げてもワークフロー側が最大40回ループするため1実行で最大200件処理できる（SPEC 74）。
const BATCH_LIMIT_MAX = 3; // 2026-12-28: 再試行込みで60秒を超えたため5→3
const SELECT = 'id, title, content, raw_content, champion, tags, source_url, analysis_meta';

// 攻略ライブラリの記事をチャンピオン辞典へ統合する（旧ポータル knowledge/sync の後継）。
//   { ids: [..] }                          … 指定した記事を統合（承認画面の「承認して統合」）
//   { mode: 'batch', afterId, limit, onlyPending | onlyApproved }
//                                          … id 昇順に未統合の記事を順に統合（一括統合・定期実行用）。
//                                            レスポンスの nextAfterId を次回の afterId に渡す。
//                                            定期実行は onlyApproved（承認待ちを勝手に統合しない）。
// 認証は proxy.ts（Cookie、または GitHub Actions からの Bearer トークン）で行う。
export async function POST(req: NextRequest) {
  try {
    if (!supabase) return NextResponse.json({ error: 'Supabaseクライアントが未初期化です' }, { status: 500 });
    const body = await req.json().catch(() => ({}));

    let articles: any[] = [];
    let nextAfterId: number | null = null;
    let done = true;

    if (Array.isArray(body.ids)) {
      const ids = body.ids.map(Number).filter((n: number) => Number.isFinite(n) && n > 0).slice(0, 100);
      if (ids.length === 0) return NextResponse.json({ error: 'ids が空です' }, { status: 400 });
      const { data, error } = await supabase.from('personal_knowledge').select(SELECT).in('id', ids)
        .or('tags.is.null,tags.not.cs.{__DELETED__}');
      if (error) throw error;
      articles = data || [];
    } else if (body.mode === 'batch') {
      const afterId = Number(body.afterId) || 0;
      const limit = Math.min(BATCH_LIMIT_MAX, Math.max(1, Number(body.limit) || 15));
      let q = supabase.from('personal_knowledge').select(SELECT)
        .gt('id', afterId)
        // tags が NULL の記事に .not('tags','cs',..) を別に掛けると比較結果が NULL になって除外されるため、
        // 1つの or 条件にまとめる（旧ポータルの同期ではタグ無しの記事が永久に対象外だった）
        // __INTEGRATED__・__DECOMPOSED__・__SUPERSEDED__ 等を除外しないと、統合済み・分解済み親記事を毎回再統合してタイムアウトする
        .or(buildIntegrateBatchTagFilter())
        // チャンピオン未設定（Unknown・空）の記事は統合先が無く毎回スキップされるだけなのに、3時間おきに本文ごと読み直していた
        // （2026-10-19 時点で承認済み175件・月約200MBの転送）。チャンピオンが設定されれば自動で対象に戻る
        .not('champion', 'is', null)
        .not('champion', 'in', '("Unknown","")')
        .order('id', { ascending: true })
        .limit(limit);
      if (body.onlyPending) q = q.eq('review_status', 'pending');
      else if (body.onlyApproved) q = q.eq('review_status', 'approved');
      const { data, error } = await q;
      if (error) throw error;
      articles = data || [];
      done = articles.length < limit;
      nextAfterId = articles.length > 0 ? articles[articles.length - 1].id : null;
    } else {
      return NextResponse.json({ error: 'ids か mode:"batch" を指定してください' }, { status: 400 });
    }

    const result = await integrateArticles(supabase, articles);

    return NextResponse.json({
      success: result.errors.length === 0,
      processed: articles.length,
      integrated: result.integrated.length,
      integratedIds: result.integrated,
      skippedNoChampion: result.skippedNoChampion.length,
      champions: result.champions,
      errors: result.errors,
      nextAfterId: done ? null : nextAfterId,
      done,
    });
  } catch (e: any) {
    console.error('[knowledge/integrate] Error:', e);
    return apiErrorResponse(e, '統合に失敗しました', 500, '[knowledge/integrate]', { allowSafeJapanese: true });
  }
}
