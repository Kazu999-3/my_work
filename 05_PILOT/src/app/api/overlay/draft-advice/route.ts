import { NextRequest, NextResponse } from 'next/server';
import { apiErrorResponse } from '@/lib/apiError';
import { supabase } from '@/lib/supabaseClient';
import {
  buildDraftRecommendations,
  parseLolalyticsTierToLaneMeta,
  resolvePoolForRole,
  type OpggLaneMetaEntry,
} from '@/lib/draftAdvisor';
import { extractPersonalMatchupMemos, stripPersonalMatchupMemos } from '@/app/pregame/_pregame/pregameHelpers';
import opggLaneMeta from '@/data/opgg_lane_meta.json';

export const dynamic = 'force-dynamic';

const LOLALYTICS_BASE = 'https://a1.lolalytics.com/mega/';
const CACHE_TTL_MS = 60 * 60 * 1000;

let ddragonKeyCache: { at: number; map: Map<number, string> } | null = null;
const lolalyticsLaneCache = new Map<string, { at: number; meta: Record<string, OpggLaneMetaEntry> }>();

function resolveLaneKeys(role: string): { lolalytics: string; opgg: string } {
  const r = String(role || 'JUNGLE').trim().toUpperCase();
  if (r === 'TOP') return { lolalytics: 'top', opgg: 'TOP' };
  if (r === 'JUNGLE' || r === 'JG') return { lolalytics: 'jungle', opgg: 'JUNGLE' };
  if (r === 'MID' || r === 'MIDDLE') return { lolalytics: 'middle', opgg: 'MID' };
  if (r === 'ADC' || r === 'BOT' || r === 'BOTTOM') return { lolalytics: 'bottom', opgg: 'ADC' };
  if (r === 'SUP' || r === 'SUPPORT' || r === 'UTILITY') return { lolalytics: 'support', opgg: 'SUPPORT' };
  return { lolalytics: 'jungle', opgg: 'JUNGLE' };
}

async function getDDragonNumericKeyMap(): Promise<Map<number, string>> {
  if (ddragonKeyCache && Date.now() - ddragonKeyCache.at < CACHE_TTL_MS) {
    return ddragonKeyCache.map;
  }
  const vRes = await fetch('https://ddragon.leagueoflegends.com/api/versions.json', {
    signal: AbortSignal.timeout(4000),
  });
  const versions = await vRes.json();
  const version = versions?.[0] || '15.24.1';
  const cRes = await fetch(`https://ddragon.leagueoflegends.com/cdn/${version}/data/en_US/champion.json`, {
    signal: AbortSignal.timeout(5000),
  });
  const cJson = await cRes.json();
  const map = new Map<number, string>();
  for (const c of Object.values(cJson?.data || {}) as any[]) {
    const keyNum = parseInt(String(c?.key || ''), 10);
    if (Number.isFinite(keyNum) && c?.id) {
      map.set(keyNum, String(c.id));
    }
  }
  ddragonKeyCache = { at: Date.now(), map };
  return map;
}

async function fetchLolalyticsLaneMeta(lolalyticsLane: string): Promise<Record<string, OpggLaneMetaEntry> | null> {
  const cached = lolalyticsLaneCache.get(lolalyticsLane);
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) {
    return cached.meta;
  }
  try {
    const [keyMap, tierRes] = await Promise.all([
      getDDragonNumericKeyMap(),
      fetch(
        `${LOLALYTICS_BASE}?ep=tier&v=1&patch=30&tier=emerald_plus&queue=ranked&region=all&lane=${encodeURIComponent(lolalyticsLane)}`,
        { signal: AbortSignal.timeout(3500) },
      ),
    ]);
    if (!tierRes.ok) return null;
    const rawJson = await tierRes.json();
    const meta = parseLolalyticsTierToLaneMeta(rawJson, lolalyticsLane, keyMap);
    if (Object.keys(meta).length === 0) return null;
    lolalyticsLaneCache.set(lolalyticsLane, { at: Date.now(), meta });
    return meta;
  } catch {
    return null;
  }
}

/**
 * POST /api/overlay/draft-advice
 * チャンピオンピック画面（LCU champ-select または手動シミュ）の敵味方情報から
 * 配属ロール別プール × Lolalytics現メタ（フォールバックOP.GG）× 対面カウンター × 味方シナジー統合の
 * 推奨ピックTOP3 & おすすめBAN候補TOP3を返す。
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
    const customPool: string[] | undefined =
      Array.isArray(body.poolChampions) && body.poolChampions.length > 0
        ? body.poolChampions.map(String).filter(Boolean).slice(0, 12)
        : undefined;

    const effectivePool = resolvePoolForRole(myRole, customPool);

    // Zero Egress防衛: 敵チャンプが確定している時のみ、候補プール×敵チャンプの軽量メモを最大20件取得
    const matchupMemos: Record<string, Record<string, string>> = {};
    if (supabase && enemyChampions.length > 0 && effectivePool.length > 0) {
      const { data: sentinelRows } = await supabase
        .from('matchup_sentinel')
        .select('my_champion, enemy_champion, strategy')
        .in('my_champion', effectivePool)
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

    const { lolalytics: lolalyticsLane, opgg: opggLane } = resolveLaneKeys(myRole);
    const lolalyticsMeta = await fetchLolalyticsLaneMeta(lolalyticsLane);
    const lanesMap = (opggLaneMeta as any)?.lanes || {};
    const fallbackMeta = (lanesMap[opggLane] || lanesMap.JUNGLE || null) as Record<string, OpggLaneMetaEntry> | null;

    const laneMeta = lolalyticsMeta || fallbackMeta;
    const metaSource = lolalyticsMeta ? 'Lolalytics' : 'OP.GG';

    const advice = buildDraftRecommendations({
      myRole,
      allyChampions,
      enemyChampions,
      bannedChampions,
      poolChampions: customPool,
      matchupMemos,
      laneMeta,
      metaSource,
    });

    return NextResponse.json({ ok: true, advice, metaSource });
  } catch (e: any) {
    return apiErrorResponse(e, 'ドラフトアドバイス算出に失敗しました', 500, '[overlay/draft-advice]', { extra: { ok: false }, allowSafeJapanese: true });
  }
}
