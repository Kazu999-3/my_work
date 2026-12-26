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
  buildNormalCoachTargets,
  QUEUE_SOLO_DUO,
  QUEUE_FLEX,
  NORMAL_SR_QUEUE_IDS,
} from '@/lib/coachQueueHelper';
import { normalizePilotProfile } from '@/lib/pilotProfile';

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
      matchIds: string[];
      unanalyzed: string[];
    }

    const queueConfigs: QueueJobConfig[] = [
      {
        key: 'solo',
        riotId,
        gameName,
        tagLine,
        puuid,
        isSubAccount: false,
        defaultQueueId: QUEUE_SOLO_DUO,
        label: 'ソロQ',
        markerKey: 'soloq_last_analyzed_match',
        matchIds: soloMatchIds,
        unanalyzed: selectUnanalyzedMatchIds(soloMatchIds, soloLastAnalyzed),
      },
      {
        key: 'flex',
        riotId,
        gameName,
        tagLine,
        puuid,
        isSubAccount: false,
        defaultQueueId: QUEUE_FLEX,
        label: 'フレックス',
        markerKey: 'flex_last_analyzed_match',
        matchIds: flexMatchIds,
        unanalyzed: selectUnanalyzedMatchIds(flexMatchIds, flexLastAnalyzed),
      },
    ];

    const subFromProfile = profile?.subRiotIds?.length ? profile.subRiotIds.join(',') : null;
    // SPEC 65: メインアカウント（Kazurin#4036）のノーマルもランクとは別枠で解析する。
    // マーカーはアカウント別なのでソロQ・フレックスの進行には影響しない。
    const normalTargets = buildNormalCoachTargets(riotId, subFromProfile ?? process.env.COACH_NORMAL_RIOT_IDS);
    const latestNormalByRiotId: Record<string, string | null> = {};
    for (const target of normalTargets) {
      try {
        const subCacheKey = `coach_puuid_cache:${target.riotId.toLowerCase()}`;
        const subPuuid = await resolveCachedPuuid(subCacheKey, target.riotId, target.gameName, target.tagLine, apiKey);
        const normalMatchIds = await fetchNormalMatchIds(subPuuid, apiKey, 10);
        latestNormalByRiotId[target.riotId] = normalMatchIds[0] ?? null;
        const markerKey = `normal_last_analyzed_match:${target.riotId.toLowerCase()}`;
        const lastAnalyzed = await getSetting(markerKey);
        queueConfigs.push({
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
          matchIds: normalMatchIds,
          unanalyzed: selectUnanalyzedMatchIds(normalMatchIds, lastAnalyzed),
        });
      } catch (subErr: any) {
        console.warn(`[soloq-coach] ノーマル対象 ${target.riotId} の取得をスキップ:`, subErr?.message || subErr);
      }
    }

    const totalGamesFound = queueConfigs.reduce((sum, q) => sum + q.matchIds.length, 0);
    if (totalGamesFound === 0) {
      return NextResponse.json({ noGame: true, elapsedMs: Date.now() - startedAt });
    }

    const totalPending = queueConfigs.reduce((sum, q) => sum + q.unanalyzed.length, 0);
    if (totalPending === 0) {
      return NextResponse.json({
        noNew: true,
        latest: {
          solo: soloMatchIds[0] ?? null,
          flex: flexMatchIds[0] ?? null,
          normal: latestNormalByRiotId,
        },
        elapsedMs: Date.now() - startedAt,
      });
    }

    const analyzedList: string[] = [];
    const byQueue = { solo: 0, flex: 0, normal: 0 };
    const remaining = {
      solo: queueConfigs.filter((q) => q.key === 'solo').reduce((s, q) => s + q.unanalyzed.length, 0),
      flex: queueConfigs.filter((q) => q.key === 'flex').reduce((s, q) => s + q.unanalyzed.length, 0),
      normal: queueConfigs.filter((q) => q.key === 'normal').reduce((s, q) => s + q.unanalyzed.length, 0),
    };
    let skippedNonSrNormal = 0;
    let truncated = false;

    for (const q of queueConfigs) {
      if (truncated) break;

      for (const targetMatchId of q.unanalyzed) {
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

          await setSetting(q.markerKey, targetMatchId);
          analyzedList.push(targetMatchId);
          byQueue[q.key] += 1;
          remaining[q.key] = Math.max(0, remaining[q.key] - 1);
        } catch (matchErr: any) {
          if (matchErr instanceof SkippedQueueError) {
            await setSetting(q.markerKey, targetMatchId);
            skippedNonSrNormal += 1;
            remaining[q.key] = Math.max(0, remaining[q.key] - 1);
            continue;
          }
          console.error(`[soloq-coach] Match ${targetMatchId} (${q.label}/${q.riotId}) processing error:`, matchErr);
          if (/レート制限|高負荷|429|503|Too Many Requests|RESOURCE_EXHAUSTED|fetch failed|timeout/i.test(matchErr?.message || '')) {
            break;
          }
        }
      }
    }

    return NextResponse.json({
      success: true,
      count: analyzedList.length,
      analyzed: analyzedList,
      byQueue,
      skippedNonSrNormal,
      remaining,
      truncated,
      elapsedMs: Date.now() - startedAt,
    });
  } catch (err: any) {
    console.error('[soloq-coach] error:', err);
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
