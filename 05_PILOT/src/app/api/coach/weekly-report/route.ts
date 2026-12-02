import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabaseClient';
import { fetchPuuidByRiotId, fetchLeagueByPuuid } from '@/lib/riot';
import { getTargetTier } from '@/lib/coachSettings';
import {
  getJstWeekRange,
  summarizeWeeklyMatches,
  summarizeWeeklyLpProgress,
  toAbsLp,
  type SoloqMatchRow,
  type LpHistoryRow,
} from '@/lib/weeklyReport';

export const dynamic = 'force-dynamic';

/**
 * Pilot 指示文34: 週間レポートカード用の読み取り専用集計 API。
 *
 * - 新規の定期実行やデータ収集・DB書き込みは一切行わない。
 * - soloq_match_history（ソロのみ）・soloq_lp_history・coach_analyses（ソロ分）・
 *   ktm_settings(target_tier)・現在ソロQランクから今週（月曜始まり）の進捗を集計して返す。
 */
export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const summoner = (searchParams.get('summoner') || '').trim();
    const weekRange = getJstWeekRange();

    if (!summoner || !summoner.includes('#')) {
      return NextResponse.json({
        success: true,
        hasRiotId: false,
        weekRange: {
          thisWeekStartDate: weekRange.thisWeekStartDate,
          thisWeekEndDate: weekRange.thisWeekEndDate,
        },
      });
    }

    if (!supabase) {
      return NextResponse.json({ error: 'Supabaseクライアントが未初期化です' }, { status: 500 });
    }
    const apiKey = process.env.RIOT_API_KEY;
    if (!apiKey) {
      return NextResponse.json({ error: 'RIOT_API_KEY が未設定です' }, { status: 500 });
    }

    const [gameName, tagLine] = summoner.split('#');
    const puuid = await fetchPuuidByRiotId(gameName.trim(), tagLine.trim(), apiKey);

    // 既存データのみ並列読み取り（書き込みなし）
    const [matchRes, lpRes, reviewRes, targetTierRaw, leagues] = await Promise.all([
      supabase
        .from('soloq_match_history')
        .select('game_start_timestamp, win, champion, kills, deaths, assists')
        .eq('puuid', puuid)
        .gte('game_start_timestamp', weekRange.lastWeekStartIso)
        .order('game_start_timestamp', { ascending: false })
        .limit(300),
      supabase
        .from('soloq_lp_history')
        .select('snapshot_date, abs_lp, tier, division, lp')
        .eq('puuid', puuid)
        .order('snapshot_date', { ascending: true })
        .limit(120),
      supabase
        .from('coach_analyses')
        .select('id', { count: 'exact', head: true })
        .eq('puuid', puuid)
        .or('queue_id.is.null,queue_id.eq.420')
        .gte('created_at', weekRange.thisWeekStartIso),
      getTargetTier(),
      fetchLeagueByPuuid(puuid, apiKey).catch(() => []),
    ]);

    const matchRows = (matchRes.data || []) as SoloqMatchRow[];
    const lpRows = (lpRes.data || []) as LpHistoryRow[];
    const weeklySoloReviewsCount = typeof reviewRes.count === 'number' ? reviewRes.count : 0;

    const soloLeague = Array.isArray(leagues)
      ? (leagues as any[]).find((r) => r.queueType === 'RANKED_SOLO_5x5')
      : null;

    const currentRankLabel = soloLeague
      ? `${soloLeague.tier} ${soloLeague.rank} (${soloLeague.leaguePoints}LP)`
      : null;
    const currentAbsLp = soloLeague
      ? toAbsLp(soloLeague.tier, soloLeague.rank, soloLeague.leaguePoints)
      : null;

    const matchSummary = summarizeWeeklyMatches(
      matchRows,
      weekRange.thisWeekStartMs,
      weekRange.lastWeekStartMs,
    );

    const rankProgress = summarizeWeeklyLpProgress({
      lpRows,
      weekRange,
      currentRankLabel,
      currentAbsLp,
      targetTierRaw,
    });

    return NextResponse.json({
      success: true,
      hasRiotId: true,
      summoner,
      weekRange: {
        thisWeekStartDate: weekRange.thisWeekStartDate,
        thisWeekEndDate: weekRange.thisWeekEndDate,
      },
      matchSummary,
      rankProgress,
      weeklySoloReviewsCount,
    });
  } catch (e: any) {
    console.error('[coach/weekly-report] Error:', e);
    return NextResponse.json(
      { error: e?.message || '週間レポートの取得に失敗しました' },
      { status: 500 },
    );
  }
}
