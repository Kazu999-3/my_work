import { NextRequest, NextResponse } from 'next/server';
import {
  fetchPuuidByRiotId,
  fetchCoachMatchIds,
  fetchMatchDetails,
  fetchMatchTimeline,
} from '@/lib/riot';
import {
  analyzeLaneBreakdown,
  type LaneDiffReport,
} from '@/lib/laneDiffAnalyzer';
import { supabase } from '@/lib/supabaseClient';
import { apiErrorResponse } from '@/lib/apiError';

export const dynamic = 'force-dynamic';
export const maxDuration = 45;

// メモリキャッシュ (TTL: 10分)
interface CacheEntry {
  data: LaneDiffReport;
  expiresAt: number;
}
const diffCache = new Map<string, CacheEntry>();
const CACHE_TTL_MS = 10 * 60 * 1000;

export async function GET(request: NextRequest) {
  try {
    const apiKey = process.env.RIOT_API_KEY;
    if (!apiKey) {
      return NextResponse.json({ error: 'RIOT_API_KEY が設定されていません。' }, { status: 500 });
    }

    const { searchParams } = new URL(request.url);
    let puuid = searchParams.get('puuid') || '';
    const riotId = searchParams.get('riotId') || '';
    let matchId = searchParams.get('matchId') || '';

    if (!puuid && riotId) {
      const [gName = '', tLine = 'JP1'] = riotId.split('#').map((s) => s.trim());
      try {
        puuid = await fetchPuuidByRiotId(gName, tLine || 'JP1', apiKey);
      } catch (e: any) {
        return apiErrorResponse(e, 'Riot ID の解決に失敗しました', 404, '[lol/lane-diff]', { allowSafeJapanese: true });
      }
    }

    if (!puuid) {
      return NextResponse.json({ error: 'puuid または riotId が必要です。' }, { status: 400 });
    }

    // matchId が指定されていない場合は直近の試合（ソロQ優先、無ければDB最新フォールバック）を取得
    if (!matchId) {
      try {
        const matches = await fetchCoachMatchIds(puuid, apiKey, 1);
        if (matches && matches.length > 0) {
          matchId = matches[0];
        }
      } catch (e) {
        console.warn('[lane-diff] fetchCoachMatchIds failed, falling back to DB:', e);
      }
      if (!matchId && supabase && riotId) {
        const { data: latestRow } = await supabase
          .from('coach_analyses')
          .select('match_id')
          .ilike('summoner_name', riotId)
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle();
        if (latestRow?.match_id) matchId = latestRow.match_id;
      }
      if (!matchId) {
        return NextResponse.json({ error: '直近の試合履歴が見つかりません。' }, { status: 404 });
      }
    }

    const cacheKey = `${puuid}_${matchId}`;
    const cached = diffCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return NextResponse.json(
        {
          success: true,
          source: 'cache',
          report: cached.data,
          matchClassification: cached.data.matchClassification ?? null,
        },
        {
          headers: {
            'Cache-Control': 'private, max-age=300, stale-while-revalidate=600',
          },
        }
      );
    }

    // Riot API 同時バーストによる429を回避するため直列取得
    const matchDetails = await fetchMatchDetails(matchId, apiKey);
    const timelineData = matchDetails ? await fetchMatchTimeline(matchId, apiKey) : null;

    if (!matchDetails || !timelineData) {
      return NextResponse.json({ error: '試合詳細またはタイムラインの取得に失敗しました。' }, { status: 404 });
    }

    const report = analyzeLaneBreakdown(matchDetails, timelineData, puuid);
    if (!report) {
      return NextResponse.json({ error: 'レーン戦データの解析に失敗しました。' }, { status: 422 });
    }

    diffCache.set(cacheKey, { data: report, expiresAt: Date.now() + CACHE_TTL_MS });

    return NextResponse.json(
      {
        success: true,
        source: 'live',
        report,
        matchClassification: report.matchClassification ?? null,
      },
      {
        headers: {
          'Cache-Control': 'private, max-age=300, stale-while-revalidate=600',
        },
      }
    );
  } catch (error: any) {
    console.error('Lane Diff API Error:', error);
    return apiErrorResponse(error, '内部エラーが発生しました。', 500, '[lol/lane-diff]', { allowSafeJapanese: true });
  }
}
