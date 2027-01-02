import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabaseClient';
import { selectFeedbackScoutTargets } from '@/lib/feedbackScout';
import { apiErrorResponse } from '@/lib/apiError';

export const dynamic = 'force-dynamic';

const FOURTEEN_DAYS_MS = 14 * 24 * 3600 * 1000;
const SEVEN_DAYS_MS = 7 * 24 * 3600 * 1000;

/**
 * Loop B（実戦フィードバック）用 API。
 * GET: 直近7日の敗戦から知識不足の対面/チャンプを最大2体抽出して返す。
 * POST: スカウト完了したチャンプを記録し、14日間の重複スカウトを抑制する。
 */
export async function GET() {
  if (!supabase) {
    return NextResponse.json({ error: 'Supabaseクライアント未初期化' }, { status: 500 });
  }
  try {
    const since7d = new Date(Date.now() - SEVEN_DAYS_MS).toISOString();
    const [{ data: analyses }, { data: pkRows }, { data: queueRows }, { data: settingsRows }] = await Promise.all([
      // SPEC 65: 敗戦からのスカウト抽出はランク向けとしてソロQ（420／null）のみに絞る
      supabase
        .from('coach_analyses')
        .select('champion, enemy_champion, win, created_at')
        .or('queue_id.is.null,queue_id.eq.420')
        .gte('created_at', since7d)
        .order('created_at', { ascending: false })
        .limit(50),
      supabase
        .from('personal_knowledge')
        .select('champion')
        .or('tags.is.null,tags.not.cs.{__DELETED__}')
        .limit(2000),
      supabase
        .from('youtube_queue')
        .select('title')
        .in('status', ['pending', 'running', 'processing']),
      supabase
        .from('ktm_settings')
        .select('key, value')
        .in('key', ['pilot_fav_champions', 'loopb_recent_scouts']),
    ]);

    const knowledgeCounts: Record<string, number> = {};
    for (const r of pkRows || []) {
      const c = String((r as any).champion || '').trim().toLowerCase();
      if (c && c !== 'unknown') {
        knowledgeCounts[c] = (knowledgeCounts[c] || 0) + 1;
      }
    }

    let favorites: string[] = [];
    let recentMap: Record<string, number> = {};
    for (const s of settingsRows || []) {
      if (s.key === 'pilot_fav_champions' && Array.isArray(s.value)) {
        favorites = s.value;
      } else if (s.key === 'loopb_recent_scouts' && s.value && typeof s.value === 'object') {
        recentMap = s.value as Record<string, number>;
      }
    }

    const now = Date.now();
    const recentScoutedChamps = Object.entries(recentMap)
      .filter(([, ts]) => typeof ts === 'number' && now - ts < FOURTEEN_DAYS_MS)
      .map(([champ]) => champ);

    const targets = selectFeedbackScoutTargets({
      analyses: analyses || [],
      knowledgeCounts,
      pendingQueueTitles: (queueRows || []).map((q: any) => String(q.title || '')),
      recentScoutedChamps,
      favoriteChampions: favorites,
      threshold: 3,
      maxTargets: 2,
    });

    return NextResponse.json({ success: true, targets });
  } catch (e: any) {
    return apiErrorResponse(e, 'フィードバック抽出に失敗しました', 500, '[coach/feedback-scout]', { allowSafeJapanese: true });
  }
}

export async function POST(req: NextRequest) {
  if (!supabase) {
    return NextResponse.json({ error: 'Supabaseクライアント未初期化' }, { status: 500 });
  }
  try {
    const body = await req.json().catch(() => ({}));
    const list: string[] = Array.isArray(body?.scoutedChampions) ? body.scoutedChampions : [];
    const { data: curRow } = await supabase
      .from('ktm_settings')
      .select('value')
      .eq('key', 'loopb_recent_scouts')
      .maybeSingle();

    const now = Date.now();
    const nextMap: Record<string, number> = {};
    if (curRow?.value && typeof curRow.value === 'object') {
      for (const [k, ts] of Object.entries(curRow.value as Record<string, number>)) {
        if (typeof ts === 'number' && now - ts < FOURTEEN_DAYS_MS) {
          nextMap[k] = ts;
        }
      }
    }
    for (const c of list) {
      const clean = String(c || '').trim();
      if (clean) nextMap[clean] = now;
    }

    await supabase
      .from('ktm_settings')
      .upsert(
        { key: 'loopb_recent_scouts', value: nextMap, updated_at: new Date().toISOString() },
        { onConflict: 'key' },
      );
    return NextResponse.json({ success: true, recorded: list });
  } catch (e: any) {
    return apiErrorResponse(e, '記録に失敗しました', 500, '[coach/feedback-scout]', { allowSafeJapanese: true });
  }
}
