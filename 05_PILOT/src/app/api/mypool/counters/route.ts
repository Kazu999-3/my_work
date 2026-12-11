import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabaseClient';
import { fetchPuuidByRiotId, fetchRankedSoloMatchIds, fetchRecentMatchIds, fetchMatchDetails } from '@/lib/riot';
import {
  MY_POOL_CHAMPIONS,
  selectTopDifficultJgCounters,
  aggregatePersonalMatchupRecord,
  extractCounterTacticsAndMemos,
  findSentinelStrategyForPair,
  type DDragonChampEntry,
  type LolalyticsCounterRaw,
  type CoachAnalysisSummaryRow,
} from '@/lib/mypoolCounters';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

const LOLALYTICS_BASE = 'https://a1.lolalytics.com/mega/';
const DEFAULT_PATCH = '30';
const DEFAULT_TIER = 'emerald_plus';
const CACHE_TTL_MS = 60 * 60 * 1000;

let ddragonCache: {
  at: number;
  version: string;
  champByKey: Map<number, DDragonChampEntry>;
} | null = null;

const counterCache = new Map<string, { at: number; counters: Record<string, LolalyticsCounterRaw> | null }>();

async function getDDragonChampMap() {
  if (ddragonCache && Date.now() - ddragonCache.at < CACHE_TTL_MS) {
    return ddragonCache;
  }
  const vRes = await fetch('https://ddragon.leagueoflegends.com/api/versions.json', {
    next: { revalidate: 3600 },
    signal: AbortSignal.timeout(10000),
  });
  const versions = await vRes.json();
  const version = versions[0];
  const cRes = await fetch(`https://ddragon.leagueoflegends.com/cdn/${version}/data/ja_JP/champion.json`, {
    next: { revalidate: 3600 },
    signal: AbortSignal.timeout(10000),
  });
  const cJson = await cRes.json();
  const champByKey = new Map<number, DDragonChampEntry>();
  for (const c of Object.values(cJson.data || {}) as any[]) {
    const key = parseInt(c.key, 10);
    champByKey.set(key, { id: String(c.id), key, name: String(c.name) });
  }
  ddragonCache = { at: Date.now(), version, champByKey };
  return ddragonCache;
}

async function fetchJgCountersForSlug(slug: string): Promise<Record<string, LolalyticsCounterRaw> | null> {
  const cached = counterCache.get(slug);
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) {
    return cached.counters;
  }
  try {
    const q = new URLSearchParams({
      ep: 'counter',
      v: '1',
      patch: DEFAULT_PATCH,
      tier: DEFAULT_TIER,
      queue: 'ranked',
      region: 'all',
      c: slug,
      lane: 'jungle',
    });
    const res = await fetch(`${LOLALYTICS_BASE}?${q.toString()}`, {
      next: { revalidate: 3600 },
    });
    if (!res.ok) return null;
    const json = await res.json();
    const counters = (json?.counters && typeof json.counters === 'object') ? json.counters : null;
    counterCache.set(slug, { at: Date.now(), counters });
    return counters;
  } catch (e) {
    console.warn(`[mypool/counters] Lolalytics fetch failed (${slug}):`, e);
    return null;
  }
}

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const summoner = (searchParams.get('summoner') || '').trim();
    const championsParam = (searchParams.get('champions') || '').trim();

    const { version, champByKey } = await getDDragonChampMap();

    // クエリでチャンピオン一覧（辞典のお気に入り等）が渡された場合は動的プールを構築（最大12体・未指定時は固定6体）
    const champByIdLower = new Map<string, DDragonChampEntry>();
    for (const c of champByKey.values()) {
      champByIdLower.set(c.id.toLowerCase(), c);
    }
    const knownPoolById = new Map(MY_POOL_CHAMPIONS.map((c) => [c.id.toLowerCase(), c]));
    let targetPool = MY_POOL_CHAMPIONS;
    if (championsParam) {
      const requested = championsParam
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 12);
      const dynamicPool = requested
        .map((rawId) => {
          const key = rawId.toLowerCase();
          if (knownPoolById.has(key)) return knownPoolById.get(key)!;
          const dd = champByIdLower.get(key);
          if (!dd) return null;
          const slug = dd.id === 'MonkeyKing' ? 'wukong' : dd.id.toLowerCase();
          return { id: dd.id, jpName: dd.name, lolalyticsSlug: slug, aliases: [dd.id, dd.name, slug] };
        })
        .filter((x): x is { id: string; jpName: string; lolalyticsSlug: string; aliases: string[] } => x !== null);
      if (dynamicPool.length > 0) {
        targetPool = dynamicPool;
      }
    }

    // 1. 対象プール分の Lolalytics 敵JGカウンターデータを並列取得
    const lolalyticsResults = await Promise.all(
      targetPool.map(async (champ) => ({
        champId: champ.id,
        raw: await fetchJgCountersForSlug(champ.lolalyticsSlug),
      })),
    );
    const rawByChampId = new Map(lolalyticsResults.map((r) => [r.champId, r.raw]));

    // 2. matchup_sentinel から対象プール分の対面知識を一括取得
    let sentinelRows: { champion?: string | null; enemy?: string | null; strategy?: string | null }[] = [];
    if (supabase) {
      try {
        const champFilterNames = Array.from(
          new Set(targetPool.flatMap((c) => [c.id, c.jpName, c.lolalyticsSlug])),
        );
        const orExpr = champFilterNames.map((n) => `champion.ilike.%${n}%`).join(',');
        const { data } = await supabase
          .from('matchup_sentinel')
          .select('champion, enemy, strategy')
          .or(orExpr)
          .not('strategy', 'is', null)
          .limit(300);
        sentinelRows = data || [];
      } catch (e) {
        console.warn('[mypool/counters] matchup_sentinel 取得失敗（続行）:', e);
      }
    }

    // 3. Riot ID が指定されている場合、coach_analyses から個人戦績を取得（キュー別）
    let personalRows: CoachAnalysisSummaryRow[] = [];
    let personalStatus: 'loaded' | 'no_riot_id' | 'error' = 'no_riot_id';
    if (summoner && summoner.includes('#') && supabase) {
      const apiKey = process.env.RIOT_API_KEY;
      if (apiKey) {
        try {
          const [gameName, tagLine] = summoner.split('#');
          const puuid = await fetchPuuidByRiotId(gameName.trim(), tagLine.trim(), apiKey);
          const { data, error } = await supabase
            .from('coach_analyses')
            .select('match_id, champion, enemy_champion, win, queue_id')
            .eq('puuid', puuid)
            .order('created_at', { ascending: false })
            .limit(1000);
          if (error) throw error;

          const seenMatchIds = new Set<string>();
          const mergedRows: CoachAnalysisSummaryRow[] = [];
          for (const r of (data || []) as any[]) {
            if (r.match_id && r.enemy_champion) {
              seenMatchIds.add(String(r.match_id));
            }
            if (r.enemy_champion) {
              mergedRows.push({
                champion: r.champion,
                enemy_champion: r.enemy_champion,
                win: r.win,
                queue_id: r.queue_id,
              });
            }
          }

          // SPEC 56: ランク戦＋直近全キューから未登録試合を5件チャンク＋350ms間隔で安全補完（429回避）
          try {
            const [rankedIds, recentIds] = await Promise.all([
              fetchRankedSoloMatchIds(puuid, apiKey, 40).catch(() => [] as string[]),
              fetchRecentMatchIds(puuid, apiKey, 30).catch(() => [] as string[]),
            ]);
            const uniqueIds = Array.from(new Set([...rankedIds, ...recentIds]));
            const missingIds = uniqueIds.filter((id) => !seenMatchIds.has(id)).slice(0, 25);
            for (let i = 0; i < missingIds.length; i += 5) {
              const chunk = missingIds.slice(i, i + 5);
              const details = await Promise.all(
                chunk.map((id) => fetchMatchDetails(id, apiKey).catch(() => null)),
              );
              for (const d of details) {
                if (!d || !Array.isArray(d.participants)) continue;
                const me = d.participants.find((p) => p.puuid === puuid);
                if (!me) continue;
                const opp = d.participants.find((p) => p.teamId !== me.teamId && p.lane === me.lane);
                if (!opp) continue;
                mergedRows.push({
                  champion: me.championName,
                  enemy_champion: opp.championName,
                  win: me.win,
                  queue_id: (d as any).queueId ?? 420,
                });
              }
              if (i + 5 < missingIds.length) {
                await new Promise((r) => setTimeout(r, 350));
              }
            }
          } catch (riotErr) {
            console.warn('[mypool/counters] 直近実試合の補完スキップ:', riotErr);
          }

          personalRows = mergedRows;
          personalStatus = 'loaded';
        } catch (e) {
          console.warn('[mypool/counters] coach_analyses 取得失敗（続行）:', e);
          personalStatus = 'error';
        }
      } else {
        personalStatus = 'error';
      }
    }

    // 4. 対象プール分の表示用データを構築
    const pool = targetPool.map((champ) => {
      const raw = rawByChampId.get(champ.id);
      const topDifficult = selectTopDifficultJgCounters(raw, champByKey, 3);

      const counters = topDifficult.map((counter) => {
        const strategy = findSentinelStrategyForPair(
          sentinelRows,
          champ,
          counter.enemyId,
          counter.enemyJpName,
        );
        const tactics = extractCounterTacticsAndMemos(strategy);
        const personal =
          personalStatus === 'loaded'
            ? aggregatePersonalMatchupRecord(personalRows, champ, counter.enemyId, counter.enemyJpName)
            : null;

        return {
          ...counter,
          personal,
          tacticPoints: tactics.tacticPoints,
          personalMemos: tactics.personalMemos,
          hasSentinelData: tactics.hasSentinelData,
        };
      });

      return {
        id: champ.id,
        jpName: champ.jpName,
        lolalyticsSlug: champ.lolalyticsSlug,
        hasLolalyticsData: counters.length > 0,
        counters,
      };
    });

    return NextResponse.json({
      success: true,
      ddragonVersion: version,
      source: 'Lolalytics',
      period: '過去30日 / Emerald+ / Global Ranked (JG対面)',
      personalStatus,
      fetchedAt: new Date().toISOString(),
      pool,
    });
  } catch (e: any) {
    console.error('[mypool/counters] Error:', e);
    return NextResponse.json(
      { error: e?.message || 'マイプール対策データの取得に失敗しました' },
      { status: 500 },
    );
  }
}
