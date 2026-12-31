import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabaseClient';
import { normalizePilotProfile, normalizeRiotIdString } from '@/lib/pilotProfile';
import { fetchPuuidByRiotId } from '@/lib/riot';
import {
  buildScouterTags,
  extractMatchupNotesFromStrategy,
  extractRecentMistakeFocus,
  extractTopWeaknesses,
  formatBridgeBenchmark,
  formatBridgeMission,
  isRemakeDuration,
  normalizeNextMatchRuleForBridge,
  normalizeRoleForBenchmark,
} from '@/lib/overlayCoachBridge';
import { getTargetTier, tierNeedsDivision } from '@/lib/coachSettings';
import { BENCHMARK_WINDOW_DAYS } from '@/lib/coachTargetMetrics';
import { computeHudFiveMatchEffect, sanitizeHudSessionLog } from '@/lib/hudSessionLog';
import { GET as runSoloqCoachCron } from '@/app/api/cron/soloq-coach/route';
import { GET as runCoachMission } from '@/app/api/coach/mission/route';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

async function resolveOwnerRiotId(explicitRiotId?: string | null): Promise<string> {
  const normalizedExplicit = normalizeRiotIdString(explicitRiotId);
  if (normalizedExplicit) return normalizedExplicit;

  if (supabase) {
    const { data } = await supabase
      .from('ktm_settings')
      .select('value')
      .eq('key', 'pilot_profile')
      .maybeSingle();
    if (data?.value) {
      const profile = normalizePilotProfile(data.value);
      if (profile.riotId) return profile.riotId;
    }
  }

  const gn = (process.env.RIOT_GAME_NAME || '').trim();
  const tl = (process.env.RIOT_TAG_LINE || '').trim();
  return gn && tl ? `${gn}#${tl}` : '';
}

async function resolveOwnerPuuid(riotId: string): Promise<string | null> {
  if (!riotId || !riotId.includes('#') || !supabase) return null;

  // 1. ktm_settings のキャッシュを優先（Riot APIコール削減）
  const { data: cachedRow } = await supabase
    .from('ktm_settings')
    .select('value')
    .eq('key', 'soloq_owner_puuid')
    .maybeSingle();
  const cached = cachedRow?.value as { riotId?: string; puuid?: string } | null;
  if (cached?.riotId?.toLowerCase() === riotId.toLowerCase() && cached?.puuid) {
    return String(cached.puuid);
  }

  // 2. coach_missions の最新レコードから逆引き（Riot API不使用フォールバック）
  const { data: mRow } = await supabase
    .from('coach_missions')
    .select('puuid')
    .ilike('riot_id', riotId)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (mRow?.puuid) return String(mRow.puuid);

  // 3. 最終手段: Riot API で解決
  const apiKey = process.env.RIOT_API_KEY;
  if (!apiKey) return null;
  const [gn, tl] = riotId.split('#');
  try {
    const puuid = await fetchPuuidByRiotId(gn.trim(), tl.trim(), apiKey);
    await supabase
      .from('ktm_settings')
      .upsert(
        { key: 'soloq_owner_puuid', value: { riotId, puuid }, updated_at: new Date().toISOString() },
        { onConflict: 'key' },
      );
    return puuid;
  } catch {
    return null;
  }
}

/**
 * GET /api/overlay/coach-bridge?my=<Champ>&enemy=<Champ>&riotId=<optional>
 * PyQt6 Sovereign HUD および Web版 /overlay 共通の軽量ブリーフィングAPI（LLM不使用・1リクエスト完結）。
 */
export async function GET(req: NextRequest) {
  try {
    if (!supabase) {
      return NextResponse.json({ error: 'Supabaseクライアント未初期化' }, { status: 500 });
    }

    const { searchParams } = new URL(req.url);
    const myChamp = (searchParams.get('my') || '').trim();
    const enemyChamp = (searchParams.get('enemy') || '').trim();
    const roleParam = (searchParams.get('role') || '').trim();
    const riotId = await resolveOwnerRiotId(searchParams.get('riotId'));
    const puuid = await resolveOwnerPuuid(riotId);

    const matchupId = myChamp && enemyChamp ? `${myChamp}_vs_${enemyChamp}` : '';

    // 目標ランク（ベンチマーク比較用）を解決
    const targetTierRaw = await getTargetTier().catch(() => 'EMERALD IV');
    const [tierToken, divToken] = targetTierRaw.toUpperCase().split(/\s+/);
    const tierDiv = tierNeedsDivision(tierToken) ? divToken || 'IV' : '';
    const tierDisplay = `${tierToken}${tierDiv ? ` ${tierDiv}` : ''}`;

    // 並列で確定実測データのみを軽量取得
    const [ruleRes, missionRes, analysesRes, matchupRes, cardRes, benchRes, hudLogsRes] = await Promise.all([
      supabase
        .from('ktm_settings')
        .select('value')
        .eq('key', 'pilot_next_match_rule')
        .maybeSingle(),
      puuid
        ? supabase
            .from('coach_missions')
            .select('id, metric, target, baseline, role, action_rule, created_at')
            .eq('puuid', puuid)
            .eq('status', 'active')
            .order('created_at', { ascending: false })
            .limit(1)
            .maybeSingle()
        : Promise.resolve({ data: null }),
      puuid
        ? supabase
            .from('coach_analyses')
            // SPEC 82: DBに存在しない match_classification をselectするとPostgRESTエラーで全体が失敗するため含めない
            .select('win, champion, enemy_champion, weaknesses, death_timeline')
            .eq('puuid', puuid)
            .order('created_at', { ascending: false })
            .limit(30)
        : Promise.resolve({ data: [] }),
      matchupId
        ? supabase
            .from('matchup_sentinel')
            .select('strategy')
            .ilike('matchup_id', matchupId)
            .limit(1)
            .maybeSingle()
        : Promise.resolve({ data: null }),
      myChamp
        ? supabase
            .from('knowledge_cards')
            .select('action_trigger, situation_tag')
            .eq('status', 'active')
            .ilike('champion_id', myChamp)
            .order('updated_at', { ascending: false })
            .limit(1)
            .maybeSingle()
        : Promise.resolve({ data: null }),
      supabase.rpc('rank_benchmark_averages', {
        p_tier: tierToken,
        p_division: tierDiv,
        p_days: BENCHMARK_WINDOW_DAYS,
      }),
      supabase
        .from('ktm_settings')
        .select('value')
        .eq('key', 'pilot_hud_session_logs_v1')
        .maybeSingle(),
    ]);

    const nextMatchRule = normalizeNextMatchRuleForBridge(ruleRes.data?.value);
    const mission = formatBridgeMission(missionRes.data);
    const analysesRows = Array.isArray(analysesRes.data) ? analysesRes.data : [];
    const topWeaknesses = extractTopWeaknesses(analysesRows.slice(0, 20), 3);
    const recentMistakeFocus = extractRecentMistakeFocus(analysesRows);
    const scouterTags = buildScouterTags({
      analyses: analysesRows,
      myChampion: myChamp,
      enemyChampion: enemyChamp,
    });
    const matchupNotes = extractMatchupNotesFromStrategy(
      (matchupRes.data as { strategy?: string } | null)?.strategy,
      3,
    );
    const knowledgeTrigger =
      typeof (cardRes.data as { action_trigger?: string } | null)?.action_trigger === 'string'
        ? String((cardRes.data as { action_trigger?: string }).action_trigger).trim() || null
        : null;

    const targetRole = normalizeRoleForBenchmark(roleParam || mission?.role || 'JUNGLE');
    const benchRows = Array.isArray(benchRes.data) ? benchRes.data : [];
    const matchedBench = benchRows.find((r: any) => r?.role === targetRole) || null;
    const benchmark = formatBridgeBenchmark(matchedBench, tierDisplay, targetRole);

    const hudLogs = Array.isArray(hudLogsRes.data?.value)
      ? hudLogsRes.data.value
          .map(sanitizeHudSessionLog)
          .filter((x): x is NonNullable<typeof x> => Boolean(x))
      : [];
    const hudEffect = computeHudFiveMatchEffect(hudLogs);

    return NextResponse.json({
      ok: true,
      mission,
      nextMatchRule,
      topWeaknesses,
      recentMistakeFocus,
      matchupNotes,
      knowledgeTrigger,
      benchmark,
      scouterTags,
      hudRecurringAlert: hudEffect.recurringFocusAlert,
      meta: {
        riotId: riotId || null,
        myChampion: myChamp || null,
        enemyChampion: enemyChamp || null,
        role: targetRole,
        sampleMatchCount: analysesRows.length,
        fetchedAt: new Date().toISOString(),
      },
    });
  } catch (e: any) {
    console.error('[overlay/coach-bridge GET]', e);
    return NextResponse.json(
      { ok: false, error: 'AIコーチ情報の取得に失敗しました' },
      { status: 500 },
    );
  }
}

/**
 * POST /api/overlay/coach-bridge
 * 試合終了検知トリガー: 5分未満リメイクを除外し、自動振り返り（デス前15秒監査）＋1試合1課題ミッション更新を起動する。
 */
export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const gameTimeSec = body?.gameTimeSec;

    if (isRemakeDuration(gameTimeSec)) {
      return NextResponse.json({
        ok: true,
        skipped: true,
        reason: 'remake',
        message: '5分未満のリメイク試合のため同期をスキップしました',
      });
    }

    const riotId = await resolveOwnerRiotId(body?.riotId);

    // 1. 既存の自動振り返りエンジン（デス前15秒監査・レーン別G差・弱点抽出）を起動
    let reviewSync: Record<string, any> = { ok: false };
    try {
      const cronRes = await runSoloqCoachCron();
      const cronJson = await cronRes.json().catch(() => ({}));
      reviewSync = {
        ok: cronRes.ok,
        status: cronRes.status,
        analyzedCount: Number(cronJson?.analyzedCount || cronJson?.analyzed?.length || 0),
        skipped: Boolean(cronJson?.skipped),
        reason: cronJson?.reason || null,
      };
    } catch (e: any) {
      console.error('[overlay/coach-bridge POST] soloq-coach failed:', e);
      reviewSync = { ok: false, error: '振り返り同期に失敗しました' };
    }

    // 2. 既存の1試合1課題ミッション自動判定・次課題生成を起動
    let missionSync: Record<string, any> = { ok: false, mission: null, evaluated: null };
    if (riotId) {
      try {
        const missionUrl = new URL(
          `/api/coach/mission?riotId=${encodeURIComponent(riotId)}`,
          req.url,
        );
        const missionRes = await runCoachMission(new Request(missionUrl.toString()));
        const missionJson = await missionRes.json().catch(() => ({}));
        missionSync = {
          ok: missionRes.ok,
          status: missionRes.status,
          evaluated: missionJson?.evaluated || null,
          mission: formatBridgeMission(missionJson?.mission),
          notice: missionJson?.notice || null,
        };
      } catch (e: any) {
        console.error('[overlay/coach-bridge POST] coach-mission failed:', e);
        missionSync = { ok: false, error: 'ミッション更新に失敗しました' };
      }
    }

    // Riot Match-V5 反映待ちの判定（新規振り返り0件かつミッション未判定）
    const pending =
      Number(reviewSync.analyzedCount || 0) === 0 && !missionSync.evaluated && !reviewSync.skipped;

    return NextResponse.json({
      ok: true,
      pending,
      riotId: riotId || null,
      reviewSync,
      missionSync,
      syncedAt: new Date().toISOString(),
    });
  } catch (e: any) {
    console.error('[overlay/coach-bridge POST]', e);
    return NextResponse.json(
      { ok: false, error: '試合後同期トリガーの実行に失敗しました' },
      { status: 500 },
    );
  }
}
