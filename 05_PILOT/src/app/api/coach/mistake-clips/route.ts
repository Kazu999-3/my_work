import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabaseClient';
import { fetchPuuidByRiotId, RiotRateLimitError } from '@/lib/riot';
import { resolveCoachPlayedAt } from '@/lib/coachPlayedAt';
import {
  knowledgeCardFromRow,
  type KnowledgeCard,
  type KnowledgeCardRow,
} from '@/lib/knowledgeCard';
import {
  buildMistakeClipPairs,
  extractMistakeScenesFromAnalyses,
  extractTimestampClipsFromKnowledge,
  normalizeRoleForMistake,
  type CoachAnalysisForMistake,
  type LibraryKnowledgeRow,
  type LibraryTimestampClip,
} from '@/lib/mistakeClips';

export const dynamic = 'force-dynamic';

const SOURCE_CACHE_TTL_MS = 5 * 60 * 1000; // 5分メモリキャッシュ（Egress抑制）

interface CachedSources {
  fetchedAt: number;
  knowledgeCards: KnowledgeCard[];
  libraryClips: LibraryTimestampClip[];
}

let cachedSources: CachedSources | null = null;

async function loadExplanationSources(): Promise<{
  knowledgeCards: KnowledgeCard[];
  libraryClips: LibraryTimestampClip[];
}> {
  const now = Date.now();
  if (cachedSources && now - cachedSources.fetchedAt < SOURCE_CACHE_TTL_MS) {
    return {
      knowledgeCards: cachedSources.knowledgeCards,
      libraryClips: cachedSources.libraryClips,
    };
  }
  if (!supabase) {
    return { knowledgeCards: [], libraryClips: [] };
  }

  const [kcRes, pkRes] = await Promise.all([
    supabase
      .from('knowledge_cards')
      .select('*')
      .eq('status', 'active')
      .order('updated_at', { ascending: false })
      .limit(500),
    supabase
      .from('personal_knowledge')
      .select('id, title, source_url, tags, content')
      .eq('review_status', 'approved')
      .ilike('source_url', '%youtu%')
      .or('content.ilike.%?t=%,content.ilike.%[▶%')
      .order('created_at', { ascending: false })
      .limit(250),
  ]);

  if (kcRes.error) {
    console.error('[mistake-clips] knowledge_cards fetch error:', kcRes.error.message);
  }
  if (pkRes.error) {
    console.error('[mistake-clips] personal_knowledge fetch error:', pkRes.error.message);
  }

  const knowledgeCards = ((kcRes.data || []) as KnowledgeCardRow[]).map(knowledgeCardFromRow);
  const rawLibraryRows = ((pkRes.data || []) as LibraryKnowledgeRow[]).filter(
    (r) => !(Array.isArray(r.tags) && r.tags.includes('__DELETED__'))
  );
  const libraryClips = extractTimestampClipsFromKnowledge(rawLibraryRows, {
    maxClipsPerArticle: 8,
  });

  cachedSources = {
    fetchedAt: now,
    knowledgeCards,
    libraryClips,
  };

  return { knowledgeCards, libraryClips };
}

/**
 * GET /api/coach/mistake-clips
 *
 * 1) 横断ミス集モード（既定）:
 *    ?summoner=<名前#タグ>&limit=15
 *    coach_analyses.death_timeline から悪質デスを抽出し、解説動画の再生時刻リンクを対にして返す。
 *
 * 2) 単発試合VOD連動モード:
 *    ?mode=vod&champion=<ChampId>&role=<Role>&enemy=<任意>
 *    対象チャンピオン/ロールに関連する knowledgeCards と libraryClips の軽量サブセットを返す。
 */
export async function GET(req: NextRequest) {
  try {
    if (!supabase) {
      return NextResponse.json(
        { error: 'サーバー設定の問題で処理できません。時間をおいて再試行してください。' },
        { status: 500 }
      );
    }

    const mode = req.nextUrl.searchParams.get('mode') || 'cross';

    if (mode === 'vod') {
      const champion = (req.nextUrl.searchParams.get('champion') || '').trim();
      const roleParam = req.nextUrl.searchParams.get('role');
      const role = normalizeRoleForMistake(roleParam);
      if (!champion) {
        return NextResponse.json(
          { error: 'champion を指定してください。' },
          { status: 400 }
        );
      }

      const { knowledgeCards, libraryClips } = await loadExplanationSources();
      const champLower = champion.toLowerCase();

      const filteredCards = knowledgeCards.filter(
        (c) => c.championId.toLowerCase() === champLower || c.role === role
      );
      const filteredLibrary = libraryClips
        .filter((clip) => {
          const hay = `${clip.articleTitle} ${clip.excerpt} ${clip.tags.join(' ')}`.toLowerCase();
          return (
            hay.includes(champLower) ||
            clip.inferredTags.length > 0
          );
        })
        .slice(0, 120);

      return NextResponse.json({
        mode: 'vod',
        champion,
        role,
        knowledgeCards: filteredCards,
        libraryClips: filteredLibrary,
      });
    }

    // 横断ミス集モード
    const summoner = (req.nextUrl.searchParams.get('summoner') || '').trim();
    if (!summoner || !summoner.includes('#')) {
      return NextResponse.json(
        { error: 'Riot ID（名前#タグ）を指定してください。' },
        { status: 400 }
      );
    }

    // サンプルID時は外部API呼び出しを避けて空応答を返す
    if (summoner === 'SampleSummoner#JP1') {
      return NextResponse.json({
        mode: 'cross',
        pairs: [],
        summary: {
          analyzedMatches: 0,
          totalScenes: 0,
          matchedScenes: 0,
          knowledgeCardCount: 0,
          libraryClipCount: 0,
        },
      });
    }

    const apiKey = process.env.RIOT_API_KEY;
    if (!apiKey) {
      return NextResponse.json(
        { error: 'サーバー設定の問題で処理できません。時間をおいて再試行してください。' },
        { status: 500 }
      );
    }

    const limitParam = Number(req.nextUrl.searchParams.get('limit') || 15);
    const limit = Math.min(30, Math.max(1, Number.isFinite(limitParam) ? Math.floor(limitParam) : 15));

    const [gameName, tagLine] = summoner.split('#');
    const puuid = await fetchPuuidByRiotId(gameName.trim(), tagLine.trim(), apiKey);

    const [analysesRes, sources] = await Promise.all([
      supabase
        .from('coach_analyses')
        .select('match_id, champion, enemy_champion, role, win, deaths, created_at, death_timeline, weaknesses')
        .eq('puuid', puuid)
        .order('created_at', { ascending: false })
        .limit(20),
      loadExplanationSources(),
    ]);

    if (analysesRes.error) {
      console.error('[mistake-clips] coach_analyses fetch error:', analysesRes.error.message);
      return NextResponse.json(
        { error: '試合履歴の読み込みに失敗しました。時間をおいて再試行してください。' },
        { status: 500 }
      );
    }

    const rawRows = (analysesRes.data || []) as CoachAnalysisForMistake[];
    const matchIds = rawRows.map((r) => r.match_id).filter(Boolean);
    const { playedAtByMatchId } = await resolveCoachPlayedAt({
      supabase,
      matchIds,
      apiKey,
    });
    const rows: CoachAnalysisForMistake[] = rawRows.map((r) => ({
      ...r,
      played_at: playedAtByMatchId.get(String(r.match_id || '')) ?? null,
    }));
    const scenes = extractMistakeScenesFromAnalyses(rows, {
      maxPerMatch: 3,
      maxTotal: limit,
    });
    const pairs = buildMistakeClipPairs(scenes, sources, { maxClipsPerScene: 2 });
    const matchedScenes = pairs.filter((p) => p.clips.length > 0).length;

    return NextResponse.json({
      mode: 'cross',
      pairs,
      summary: {
        analyzedMatches: rows.length,
        totalScenes: pairs.length,
        matchedScenes,
        knowledgeCardCount: sources.knowledgeCards.length,
        libraryClipCount: sources.libraryClips.length,
      },
    });
  } catch (err) {
    if (err instanceof RiotRateLimitError) {
      return NextResponse.json(
        { error: 'Riot API の利用上限に達しています。少し時間をおいて再試行してください。' },
        { status: 429 }
      );
    }
    console.error('[mistake-clips] unexpected error:', err);
    return NextResponse.json(
      { error: '再生時刻付きミス集の取得に失敗しました。時間をおいて再試行してください。' },
      { status: 500 }
    );
  }
}
