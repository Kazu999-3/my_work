import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabaseClient';
import { buildDraftRecommendations, type OpggLaneMetaEntry } from '@/lib/draftAdvisor';
import { MY_POOL_CHAMPIONS } from '@/lib/mypoolCounters';
import { extractPersonalMatchupMemos, stripPersonalMatchupMemos } from '@/app/pregame/_pregame/pregameHelpers';
import opggLaneMeta from '@/data/opgg_lane_meta.json';

function resolveOpggLaneKey(role: string): string {
  const r = String(role || 'JUNGLE').toUpperCase();
  if (r === 'TOP') return 'TOP';
  if (r === 'JUNGLE' || r === 'JG') return 'JUNGLE';
  if (r === 'MID' || r === 'MIDDLE') return 'MID';
  if (r === 'ADC' || r === 'BOT' || r === 'BOTTOM') return 'ADC';
  if (r === 'SUP' || r === 'SUPPORT' || r === 'UTILITY') return 'SUPPORT';
  return 'JUNGLE';
}

export const dynamic = 'force-dynamic';

/**
 * POST /api/overlay/draft-advice
 * チャンピオンピック画面（LCU champ-select または手動シミュ）の敵味方情報から
 * 構成診断・対面カウンター・味方シナジー統合の推奨ピックTOP3を返す。
 */
export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const myRole = typeof body.myRole === 'string' ? body.myRole : 'JUNGLE';
    const allyChampions: string[] = Array.isArray(body.allyChampions)
      ? body.allyChampions.map(String).filter(Boolean).slice(0, 5)
      : [];
    const enemyChampions: string[] = Array.isArray(body.enemyChampions)
      ? body.enemyChampions.map(String).filter(Boolean).slice(0, 5)
      : [];
    const bannedChampions: string[] = Array.isArray(body.bannedChampions)
      ? body.bannedChampions.map(String).filter(Boolean).slice(0, 10)
      : [];
    const poolChampions: string[] = Array.isArray(body.poolChampions) && body.poolChampions.length > 0
      ? body.poolChampions.map(String).filter(Boolean).slice(0, 12)
      : MY_POOL_CHAMPIONS.map((c) => c.id);

    // Zero Egress防衛: 敵チャンプが確定している時のみ、候補プール×敵チャンプの軽量メモを最大20件取得
    const matchupMemos: Record<string, Record<string, string>> = {};
    if (supabase && enemyChampions.length > 0 && poolChampions.length > 0) {
      const { data: sentinelRows } = await supabase
        .from('matchup_sentinel')
        .select('my_champion, enemy_champion, strategy')
        .in('my_champion', poolChampions)
        .in('enemy_champion', enemyChampions)
        .limit(20);

      for (const row of sentinelRows || []) {
        const my = String(row.my_champion || '');
        const en = String(row.enemy_champion || '');
        const raw = String(row.strategy || '');
        if (!my || !en || !raw) continue;
        const personal = extractPersonalMatchupMemos(raw);
        let oneLine = '';
        if (personal.length > 0) {
          oneLine = personal[0].text;
        } else {
          const cleaned = stripPersonalMatchupMemos(raw)
            .split('\n')
            .map((l) => l.replace(/^[-*•#\s]+/, '').trim())
            .find((l) => l.length >= 6);
          if (cleaned) oneLine = cleaned;
        }
        if (oneLine) {
          if (!matchupMemos[my]) matchupMemos[my] = {};
          matchupMemos[my][en] = oneLine.length > 48 ? `${oneLine.slice(0, 48)}…` : oneLine;
        }
      }
    }

    const laneKey = resolveOpggLaneKey(myRole);
    const lanesMap = (opggLaneMeta as any)?.lanes || {};
    const laneMeta = (lanesMap[laneKey] || lanesMap.JUNGLE || null) as Record<string, OpggLaneMetaEntry> | null;

    const advice = buildDraftRecommendations({
      myRole,
      allyChampions,
      enemyChampions,
      bannedChampions,
      poolChampions,
      matchupMemos,
      laneMeta,
    });

    return NextResponse.json({ ok: true, advice, metaFetchedAt: (opggLaneMeta as any)?.fetchedAt || null });
  } catch (e: any) {
    return NextResponse.json(
      { ok: false, error: e?.message || 'ドラフトアドバイス算出に失敗しました' },
      { status: 500 },
    );
  }
}
