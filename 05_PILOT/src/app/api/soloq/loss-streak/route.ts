// 認証は 05 の proxy.ts が担う。Riot ID は画面から渡す（lib/riotIdParam.ts）。
import { NextResponse } from 'next/server';
import { getRiotId, RIOT_ID_REQUIRED_MESSAGE } from '@/lib/riotIdParam';
import { supabase as supabaseClient } from '@/lib/supabaseClient';
const supabase = supabaseClient!;
import { fetchPuuidByRiotId } from '@/lib/riot';
import { calculateLossStreakStats, type LossStreakMatchRow } from '@/lib/lossStreakStats';
import { apiErrorResponse } from '@/lib/apiError';

// soloq_match_history を取得し、同一セッション内の連敗直後勝率を集計して返す読み取り専用API。
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  try {
    const apiKey = process.env.RIOT_API_KEY!;
    const riotId = getRiotId(req);
    if (!apiKey) return NextResponse.json({ error: 'RIOT_API_KEY が未設定です。' }, { status: 500 });
    if (!riotId) return NextResponse.json({ error: RIOT_ID_REQUIRED_MESSAGE }, { status: 400 });
    const { gameName, tagLine } = riotId;
    const puuid = await fetchPuuidByRiotId(gameName, tagLine, apiKey);

    // PostgREST 1,000件上限を超えた試合も集計できるようページング取得（最大5,000試合）
    const PAGE = 1000;
    const rows: LossStreakMatchRow[] = [];
    for (let p = 0; p < 5; p++) {
      const { data, error } = await supabase
        .from('soloq_match_history')
        .select('game_start_timestamp, win')
        .eq('puuid', puuid)
        .order('game_start_timestamp', { ascending: false })
        .range(p * PAGE, p * PAGE + PAGE - 1);
      if (error) throw error;
      if (!data || data.length === 0) break;
      rows.push(...(data as LossStreakMatchRow[]));
      if (data.length < PAGE) break;
    }

    const stats = calculateLossStreakStats(rows);

    return NextResponse.json({
      ...stats,
      totalGames: rows.length,
      oldestMatch: rows.length > 0 ? rows[rows.length - 1].game_start_timestamp : null,
      newestMatch: rows.length > 0 ? rows[0].game_start_timestamp : null,
    });
  } catch (err: any) {
    console.error('[soloq/loss-streak] error:', err);
    return apiErrorResponse(err, '処理中にエラーが発生しました。', 500, '[soloq/loss-streak]', { allowSafeJapanese: true });
  }
}
