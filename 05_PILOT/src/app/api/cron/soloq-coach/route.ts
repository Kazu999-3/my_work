import { NextResponse } from 'next/server';
import { supabase as supabaseClient } from '@/lib/supabaseClient';
import {
  fetchPuuidByRiotId,
  fetchRankedSoloMatchIds,
  fetchRankedFlexMatchIds,
  fetchNormalMatchIds,
} from '@/lib/riot';
import { runPostGameReview, SkippedQueueError } from '@/lib/coachPostGame';
import {
  selectUnanalyzedMatchIds,
  orderUnanalyzedForProcessing,
  contiguousMarkerAfter,
  buildNormalCoachTargets,
  QUEUE_SOLO_DUO,
  QUEUE_FLEX,
  NORMAL_SR_QUEUE_IDS,
} from '@/lib/coachQueueHelper';
import { normalizePilotProfile } from '@/lib/pilotProfile';
import { apiErrorResponse } from '@/lib/apiError';

const supabase = supabaseClient!;

export const dynamic = 'force-dynamic';
export const maxDuration = 300;
const TIME_BUDGET_MS = 240_000;

async function getSetting(key: string): Promise<any> {
  const { data } = await supabase.from('ktm_settings').select('value').eq('key', key).maybeSingle();
  return data?.value ?? null;
}

async function setSetting(key: string, value: any) {
  await supabase.from('ktm_settings').upsert({ key, value, updated_at: new Date().toISOString() }, { onConflict: 'key' });
}

async function resolveCachedPuuid(
  cacheKey: string,
  riotId: string,
  gameName: string,
  tagLine: string,
  apiKey: string,
): Promise<string> {
  const cached = await getSetting(cacheKey);
  if (cached?.riotId === riotId && cached?.puuid) {
    return String(cached.puuid);
  }
  const puuid = await fetchPuuidByRiotId(gameName, tagLine, apiKey);
  await setSetting(cacheKey, { riotId, puuid });
  return puuid;
}

/**
 * 05_PILOT 完結型 ソロQ・フレックス・ノーマル試合後の自動振り返り生成 API。
 * proxy.ts により PILOT_SECRET_TOKEN / SERVICE_ROLE_KEY の Bearer 認証またはセッションで保護される。
 */
export async function GET() {
  if (!supabase) {
    return NextResponse.json({ error: 'Supabaseクライアント未初期化' }, { status: 500 });
  }

  const startedAt = Date.now();
  try {
    const apiKey = process.env.RIOT_API_KEY!;
    if (!apiKey) return NextResponse.json({ error: 'RIOT_API_KEY が未設定' }, { status: 500 });

    // pilot_profile が設定されていれば優先使用し、未設定時は環境変数へフォールバック
    const rawProfile = await getSetting('pilot_profile');
    const profile = rawProfile ? normalizePilotProfile(rawProfile) : null;

    let gameName = process.env.RIOT_GAME_NAME || '';
    let tagLine = process.env.RIOT_TAG_LINE || '';
    if (profile?.riotId && profile.riotId.includes('#')) {
      const [gn, tl] = profile.riotId.split('#');
      if (gn && tl) {
        gameName = gn;
        tagLine = tl;
      }
    }
    if (!gameName || !tagLine) {
      return NextResponse.json({ error: 'Riot ID（pilot_profile または環境変数）が未設定' }, { status: 500 });
    }

    const riotId = `${gameName}#${tagLine}`;
    let puuid = '';
    try {
      puuid = await resolveCachedPuuid('soloq_owner_puuid', riotId, gameName, tagLine, apiKey);
    } catch (e: any) {
      if (/Too Many Requests/i.test(e?.message || '')) {
        return NextResponse.json({ skipped: true, reason: 'Riot APIの回数制限。次の回に回します' });
      }
      throw e;
    }

    const [soloMatchIds, flexMatchIds] = await Promise.all([
      fetchRankedSoloMatchIds(puuid, apiKey, 10),
      fetchRankedFlexMatchIds(puuid, apiKey, 10),
    ]);

    const [soloLastAnalyzed, flexLastAnalyzed] = await Promise.all([
      getSetting('soloq_last_analyzed_match'),
      getSetting('flex_last_analyzed_match'),
    ]);

    interface QueueJobConfig {
      key: 'solo' | 'flex' | 'normal';
      riotId: string;
      gameName: string;
      tagLine: string;
      puuid: string;
      isSubAccount: boolean;
      defaultQueueId: number;
      allowedQueueIds?: Set<number>;
      label: string;
      markerKey: string;
      markerValue: string | null;
      matchIds: string[];
      unanalyzed: string[];
      // SPEC 76: 解析済み（存在確認）・今回完了・対象外キューをまとめた完了集合。
      // マーカーはこの集合の古い側からの連続範囲でだけ進める。
      completed: Set<string>;
    }

    const asMarker = (v: any): string | null => (typeof v === 'string' && v ? v : null);
    const soloConfig: QueueJobConfig = {
      key: 'solo',
      riotId,
      gameName,
      tagLine,
      puuid,
      isSubAccount: false,
      defaultQueueId: QUEUE_SOLO_DUO,
      label: 'ソロQ',
      markerKey: 'soloq_last_analyzed_match',
      markerValue: asMarker(soloLastAnalyzed),
      matchIds: soloMatchIds,
      unanalyzed: selectUnanalyzedMatchIds(soloMatchIds, asMarker(soloLastAnalyzed)),
      completed: new Set<string>(),
    };
    const flexConfig: QueueJobConfig = {
      key: 'flex',
      riotId,
      gameName,
      tagLine,
      puuid,
      isSubAccount: false,
      defaultQueueId: QUEUE_FLEX,
      label: 'フレックス',
      markerKey: 'flex_last_analyzed_match',
      markerValue: asMarker(flexLastAnalyzed),
      matchIds: flexMatchIds,
      unanalyzed: selectUnanalyzedMatchIds(flexMatchIds, asMarker(flexLastAnalyzed)),
      completed: new Set<string>(),
    };

    const subFromProfile = profile?.subRiotIds?.length ? profile.subRiotIds.join(',') : null;
    // SPEC 65: メインアカウント（Kazurin#4036）のノーマルもランクとは別枠で解析する。
    // マーカーはアカウント別なのでソロQ・フレックスの進行には影響しない。
    const normalTargets = buildNormalCoachTargets(riotId, subFromProfile ?? process.env.COACH_NORMAL_RIOT_IDS);
    const latestNormalByRiotId: Record<string, string | null> = {};
    // SPEC 76: ノーマル取得エラーを黙って潰さず、応答と健康診断へ残す。
    const normalFetchErrors: { riotId: string; message: string }[] = [];
    const normalConfigs: QueueJobConfig[] = [];
    for (const target of normalTargets) {
      try {
        const subCacheKey = `coach_puuid_cache:${target.riotId.toLowerCase()}`;
        const subPuuid = await resolveCachedPuuid(subCacheKey, target.riotId, target.gameName, target.tagLine, apiKey);
        const normalMatchIds = await fetchNormalMatchIds(subPuuid, apiKey, 10, 0, undefined, (fetchErr: any) => {
          normalFetchErrors.push({
            riotId: target.riotId,
            message: String(fetchErr?.message || fetchErr),
          });
        });
        latestNormalByRiotId[target.riotId] = normalMatchIds[0] ?? null;
        const markerKey = `normal_last_analyzed_match:${target.riotId.toLowerCase()}`;
        const lastAnalyzed = await getSetting(markerKey);
        normalConfigs.push({
          key: 'normal',
          riotId: target.riotId,
          gameName: target.gameName,
          tagLine: target.tagLine,
          puuid: subPuuid,
          isSubAccount: target.riotId.toLowerCase() !== riotId.toLowerCase(),
          defaultQueueId: 400,
          allowedQueueIds: NORMAL_SR_QUEUE_IDS,
          label: 'ノーマル',
          markerKey,
          markerValue: asMarker(lastAnalyzed),
          matchIds: normalMatchIds,
          unanalyzed: selectUnanalyzedMatchIds(normalMatchIds, asMarker(lastAnalyzed)),
          completed: new Set<string>(),
        });
      } catch (subErr: any) {
        console.warn(`[soloq-coach] ノーマル対象 ${target.riotId} の取得をスキップ:`, subErr?.message || subErr);
        normalFetchErrors.push({
          riotId: target.riotId,
          message: String(subErr?.message || subErr),
        });
      }
    }

    // SPEC 76: フレックスは振り返り専用のため最後に回し、ノーマルを先にする。
    const queueConfigs: QueueJobConfig[] = [soloConfig, ...normalConfigs, flexConfig];
    const warnings: string[] = [];
    let alreadyAnalyzedSkipped = 0;

    // SPEC 76: 既に解析済みの試合を対象から外す。最新1件先行で完了した分や、
    // 途中失敗の後続完了分を翌日再解析しないための存在確認。
    for (const q of queueConfigs) {
      if (q.unanalyzed.length === 0) continue;
      const { data: existing, error: existingErr } = await supabase
        .from('coach_analyses')
        .select('match_id')
        .eq('puuid', q.puuid)
        .in('match_id', q.unanalyzed);
      if (existingErr) {
        warnings.push(`解析済み確認に失敗（${q.label}/${q.riotId}）: ${existingErr.message}`);
        continue;
      }
      for (const row of existing || []) {
        if (q.unanalyzed.includes(row.match_id)) q.completed.add(row.match_id);
      }
      alreadyAnalyzedSkipped += q.completed.size;
      const marker = contiguousMarkerAfter(q.unanalyzed, q.completed, q.markerValue);
      if (marker && marker !== q.markerValue) {
        await setSetting(q.markerKey, marker);
        q.markerValue = marker;
      }
    }

    const pendingOf = (q: QueueJobConfig) => q.unanalyzed.filter((id) => !q.completed.has(id));
    const remaining = {
      solo: queueConfigs.filter((q) => q.key === 'solo').reduce((sum, q) => sum + pendingOf(q).length, 0),
      flex: queueConfigs.filter((q) => q.key === 'flex').reduce((sum, q) => sum + pendingOf(q).length, 0),
      normal: queueConfigs.filter((q) => q.key === 'normal').reduce((sum, q) => sum + pendingOf(q).length, 0),
    };

    // SPEC 76: 実行結果を健康診断が読める形で残す。保存失敗で本処理は止めない。
    const recordLastRun = async (summary: Record<string, any>) => {
      try {
        await setSetting('soloq_coach_last_run', {
          at: new Date().toISOString(),
          normalFetchErrors,
          alreadyAnalyzedSkipped,
          warnings,
          ...summary,
        });
      } catch (e) {
        console.warn('[soloq-coach] 実行結果の記録に失敗:', e);
      }
    };

    const totalGamesFound = queueConfigs.reduce((sum, q) => sum + q.matchIds.length, 0);
    if (totalGamesFound === 0) {
      await recordLastRun({ count: 0, byQueue: { solo: 0, flex: 0, normal: 0 }, remaining, truncated: false });
      return NextResponse.json({
        noGame: true,
        normalFetchErrors,
        warnings,
        elapsedMs: Date.now() - startedAt,
      });
    }

    const totalPending = remaining.solo + remaining.flex + remaining.normal;
    if (totalPending === 0) {
      await recordLastRun({ count: 0, byQueue: { solo: 0, flex: 0, normal: 0 }, remaining, truncated: false });
      return NextResponse.json({
        noNew: true,
        latest: {
          solo: soloMatchIds[0] ?? null,
          flex: flexMatchIds[0] ?? null,
          normal: latestNormalByRiotId,
        },
        normalFetchErrors,
        alreadyAnalyzedSkipped,
        warnings,
        elapsedMs: Date.now() - startedAt,
      });
    }

    const analyzedList: string[] = [];
    const byQueue = { solo: 0, flex: 0, normal: 0 };
    let skippedNonSrNormal = 0;
    let truncated = false;
    let rateLimited = false;

    // SPEC 76: 第1段で各対象の最新1件を先に処理し、第2段で残りを古い順に処理する。
    // 時間予算で打ち切られても最新試合はその日の実行で解析される。
    const orderedByConfig = queueConfigs.map((q) => ({
      q,
      ordered: orderUnanalyzedForProcessing(pendingOf(q)),
    }));
    const plan: { q: QueueJobConfig; matchId: string }[] = [
      ...orderedByConfig.filter((x) => x.ordered.length > 0).map((x) => ({ q: x.q, matchId: x.ordered[0] })),
      ...orderedByConfig.flatMap((x) => x.ordered.slice(1).map((matchId) => ({ q: x.q, matchId }))),
    ];
    const blockedConfigs = new Set<QueueJobConfig>();

    const advanceMarker = async (q: QueueJobConfig) => {
      const marker = contiguousMarkerAfter(q.unanalyzed, q.completed, q.markerValue);
      if (marker && marker !== q.markerValue) {
        await setSetting(q.markerKey, marker);
        q.markerValue = marker;
      }
    };

    for (const { q, matchId: targetMatchId } of plan) {
      if (blockedConfigs.has(q)) continue;
      if (Date.now() - startedAt >= TIME_BUDGET_MS) {
        truncated = true;
        break;
      }

      try {
        const review = await runPostGameReview({
          matchId: targetMatchId,
          puuid: q.puuid,
          gameName: q.gameName,
          tagLine: q.tagLine,
          allowedQueueIds: q.allowedQueueIds,
        });
        const { result, weaknesses, advice } = review;

        const riotIdParam = q.isSubAccount ? `&riotId=${encodeURIComponent(q.riotId)}` : '';
        const matchupMemoPath = result.enemyChampion
          ? `/coach?tab=postgame&matchId=${encodeURIComponent(targetMatchId)}&champion=${encodeURIComponent(result.champion)}&enemy=${encodeURIComponent(result.enemyChampion)}${riotIdParam}`
          : `/coach?tab=postgame&matchId=${encodeURIComponent(targetMatchId)}${riotIdParam}`;

        try {
          const clsTag = review.matchClassification ? `【${review.matchClassification.label}】` : '';
          const weaknessLine = weaknesses.length > 0 ? `⚠️ ${weaknesses.join(' / ')}\n\n` : '';
          const accountSuffix = q.isSubAccount ? ` [${q.riotId}]` : '';
          await supabase.from('admin_notifications').insert({
            type: 'coach_review',
            title: `${result.win ? '🏆' : '💀'} ${q.label}振り返り${accountSuffix} (${result.champion})`,
            body: `${clsTag}KDA ${result.kda} (${result.kdaRatio}) / CS ${result.csPerMin}\n${weaknessLine}${advice}`.slice(0, 500),
            url: matchupMemoPath,
            read: false,
          });
        } catch (e) {
          console.warn('[soloq-coach] ベル通知の保存に失敗:', e);
        }

        q.completed.add(targetMatchId);
        await advanceMarker(q);
        analyzedList.push(targetMatchId);
        byQueue[q.key] += 1;
        remaining[q.key] = Math.max(0, remaining[q.key] - 1);
      } catch (matchErr: any) {
        if (matchErr instanceof SkippedQueueError) {
          q.completed.add(targetMatchId);
          await advanceMarker(q);
          skippedNonSrNormal += 1;
          remaining[q.key] = Math.max(0, remaining[q.key] - 1);
          continue;
        }
        console.error(`[soloq-coach] Match ${targetMatchId} (${q.label}/${q.riotId}) processing error:`, matchErr);
        if (/レート制限|高負荷|429|503|Too Many Requests|RESOURCE_EXHAUSTED|fetch failed|timeout/i.test(matchErr?.message || '')) {
          // この対象の残りは次回に回し、他の対象は続ける（従来のキュー単位breakと同等）。
          rateLimited = true;
          blockedConfigs.add(q);
        }
      }
    }

    await recordLastRun({
      count: analyzedList.length,
      byQueue,
      remaining,
      truncated,
      rateLimited,
      skippedNonSrNormal,
    });

    return NextResponse.json({
      success: true,
      count: analyzedList.length,
      analyzed: analyzedList,
      byQueue,
      skippedNonSrNormal,
      alreadyAnalyzedSkipped,
      normalFetchErrors,
      warnings,
      remaining,
      truncated,
      rateLimited,
      elapsedMs: Date.now() - startedAt,
    });
  } catch (err: any) {
    console.error('[soloq-coach] error:', err);
    return apiErrorResponse(err, '処理中にエラーが発生しました。', 500, '[cron/soloq-coach]', { allowSafeJapanese: true });
  }
}
