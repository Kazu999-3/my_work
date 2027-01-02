import { NextRequest, NextResponse } from 'next/server';
import { apiErrorResponse } from '@/lib/apiError';
import { supabase } from '@/lib/supabaseClient';
import { buildNoteEvidenceBox, type NoteEvidenceClipItem } from '@/lib/noteEvidenceBox';

export const dynamic = 'force-dynamic';

const cache = new Map<string, { data: unknown; expiry: number }>();
const CACHE_TTL_MS = 10 * 60 * 1000;

/**
 * GET /api/note/evidence-box?champion=<任意>
 * coach_analyses の実測ログと承認済み動画時刻リンクから、note記事用の根拠ボックスMarkdownを生成する。
 */
export async function GET(req: NextRequest) {
  try {
    if (!supabase) {
      return NextResponse.json({ ok: false, error: 'Supabaseクライアント未初期化' }, { status: 500 });
    }
    const { searchParams } = new URL(req.url);
    const champion = (searchParams.get('champion') || '').trim();
    const cacheKey = champion.toLowerCase() || '__all__';
    const hit = cache.get(cacheKey);
    if (hit && hit.expiry > Date.now()) {
      return NextResponse.json(hit.data);
    }

    const [analysesRes, clipsRes] = await Promise.all([
      supabase
        .from('coach_analyses')
        .select('champion, win, kills, deaths, assists, cs_per_min, vision_per_min, role')
        .order('created_at', { ascending: false })
        .limit(200),
      supabase
        .from('personal_knowledge')
        .select('title, source_url, champion')
        .eq('review_status', 'approved')
        .not('source_url', 'is', null)
        .order('created_at', { ascending: false })
        .limit(40),
    ]);

    const rows = Array.isArray(analysesRes.data) ? analysesRes.data : [];
    const champLower = champion.toLowerCase();
    const clips: NoteEvidenceClipItem[] = (clipsRes.data || [])
      .filter((r: any) => {
        if (!r?.source_url || !String(r.source_url).includes('http')) return false;
        if (!champLower) return true;
        return (
          String(r.champion || '').toLowerCase() === champLower ||
          String(r.title || '').toLowerCase().includes(champLower)
        );
      })
      .slice(0, 2)
      .map((r: any) => ({
        title: String(r.title || '参考解説動画'),
        url: String(r.source_url),
      }));

    const summary = buildNoteEvidenceBox({
      rows,
      championFilter: champion || null,
      clips,
    });

    const payload = { ok: true, summary };
    cache.set(cacheKey, { data: payload, expiry: Date.now() + CACHE_TTL_MS });
    return NextResponse.json(payload);
  } catch (err: any) {
    return apiErrorResponse(err, '実戦データ根拠ボックスの生成に失敗しました', 500, '[GET /api/note/evidence-box]', { extra: { ok: false }, allowSafeJapanese: true });
  }
}
