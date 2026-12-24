import { NextResponse } from 'next/server';
import { supabaseAdmin as supabase } from '../../../../lib/supabaseAdmin';
import {
  fetchPuuidByRiotId,
  fetchRankedSoloMatchIds,
  fetchRankedFlexMatchIds,
  fetchNormalMatchIds,
} from '../../../../lib/riot';
import { runPostGameReview, SkippedQueueError } from '../../../../lib/coachPostGame';
import { createAdminNotification } from '../../../../lib/notify';
import {
  selectUnanalyzedMatchIds,
  parseNormalCoachRiotIds,
  QUEUE_SOLO_DUO,
  QUEUE_FLEX,
  NORMAL_SR_QUEUE_IDS,
} from '../../../../lib/coachQueueHelper';

// ============================================================
// [2026-12-24 05_PILOT へ移設済み・移行互換のため残置]
// 現行の本番呼び出し元（ktm_bot runCoachDailyJob / soloq-coach-poll.yml）は
// https://ktm-pilot.vercel.app/api/cron/soloq-coach へ移行済み。
// ソロQ試合後の自動分析 (課題#47)
//
// Vercel Cron(日次)が叩く。オーナーの最新ランク戦が前回分析済みと違えば、
// コーチページの「🔍 試合後」ボタンと同じ本格分析(弱点判定・デス発生タイミング・
// 対面ナレッジ込み)を実行してcoach_analysesへ保存し、ポータル通知(ベル+プッシュ)で知らせる。
// 以前はここだけ簡易版(KDA/CSのみ)の別ロジックだったため、手動でボタンを
// 押さない限り「傾向」タブの集計データが一切増えなかった。今はこのCronが
// 自動でcoach_analysesを埋めるので、「振り返り」も「傾向」も自動的に貯まる。
// Discord DM通知は不要とのことで廃止済み(ポータル通知のみ)。
// 状態(最後に分析した試合ID)は ktm_settings に保存し、二重通知を防ぐ。
// 認証: Vercel Cron は Authorization: Bearer CRON_SECRET を付与する。
// ============================================================

export const dynamic = 'force-dynamic';
// 未分析の試合を順にGeminiで分析するため、複数試合が溜まると60秒では足りずに打ち切られていた（2026-10-15、
// Vercel の 60秒タイムアウトとして記録）。待ち時間は課金対象のCPU時間にほぼならないので上限を広げる。
export const maxDuration = 300;
// Vercel 300秒上限で強制終了される前に安全に途中打ち切りし、翌日の実行で続きから再開するための時間予算（240秒）。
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

export async function GET(req: Request) {
  // CRON_SECRET未設定時fail-openパターンの修正(2026-08-05発覚、api/cron/route.tsと同じ修正)。
  // Gemini呼び出しを伴うため、外部から連打されるとクォータ枯渇に直結する。
  const auth = req.headers.get('authorization') || '';
  const cronSecret = process.env.CRON_SECRET;
  const bearerOk = !!cronSecret && auth === `Bearer ${cronSecret}`;
  // 2026-09-29: User-Agent に `vercel-cron` が含まれるだけで通す経路を撤去（誰でも偽装できるため
  // 認証として機能していなかった）。Vercel は CRON_SECRET 設定時にCron実行で自動的に
  // Bearer を付けるため、vercel.json の定期実行はそのまま動く。
  if (!bearerOk) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const startedAt = Date.now();
  try {
    const apiKey = process.env.RIOT_API_KEY!;
    const gameName = process.env.RIOT_GAME_NAME!;
    const tagLine = process.env.RIOT_TAG_LINE!;
    if (!apiKey || !gameName || !tagLine) return NextResponse.json({ error: 'Riot環境変数が未設定' }, { status: 500 });

    // puuid は Riot ID が変わらない限り同じなので保存して使い回す。2026-10-20: 毎時 Riot ID から引き直しており、
    // 他の同期と重なった回に回数制限（429）で 500 になっていた（毎朝の健康診断に毎日出ていた）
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

    // 2026-12-02 (Pilot 指示文29): 対象をソロ(420)直近10試合＋フレックス(440)直近10試合に拡張。
    // 2026-12-10: サブアカウント（既定 Kazu#4036）のノーマル戦（サモナーズリフト 400/430/480/490）直近10試合も追加。
    // 未分析マーカーはキュー・アカウント別に独立管理し、1試合完了ごとに進めて途中打ち切り後も翌日に再開できるようにする。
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

    // ノーマル対象サブアカウント（例: Kazu#4036）の試合を取得
    const normalTargets = parseNormalCoachRiotIds(process.env.COACH_NORMAL_RIOT_IDS);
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

    // 未分析の試合をキューごとに古い順で処理し、完了した分だけマーカーを進める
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
            const weaknessLine2 = weaknesses.length > 0 ? `⚠️ ${weaknesses.join(' / ')}\n\n` : '';
            const accountSuffix = q.isSubAccount ? ` [${q.riotId}]` : '';
            await createAdminNotification({
              type: 'coach_review',
              title: `${result.win ? '🏆' : '💀'} ${q.label}振り返り${accountSuffix} (${result.champion})`,
              body: `KDA ${result.kda} (${result.kdaRatio}) / CS ${result.csPerMin}\n${weaknessLine2}${advice}`.slice(0, 500),
              url: matchupMemoPath,
              icon: `https://ddragon.leagueoflegends.com/cdn/img/champion/splash/${result.champion}_0.jpg`,
              data: {
                matchId: targetMatchId,
                queueId: result.queueId ?? q.defaultQueueId,
                riotId: q.riotId,
                champion: result.champion,
                enemyChampion: result.enemyChampion,
                win: result.win,
              },
            });
          } catch (e) {
            console.warn('[soloq-coach] ポータル通知の送信に失敗:', e);
          }

          await setSetting(q.markerKey, targetMatchId);
          analyzedList.push(targetMatchId);
          byQueue[q.key] += 1;
          remaining[q.key] = Math.max(0, remaining[q.key] - 1);
        } catch (matchErr: any) {
          if (matchErr instanceof SkippedQueueError) {
            // type=normal に混入した ARAM 等の非サモナーズリフト試合は AI を呼ばずマーカーだけ進める
            await setSetting(q.markerKey, targetMatchId);
            skippedNonSrNormal += 1;
            remaining[q.key] = Math.max(0, remaining[q.key] - 1);
            continue;
          }
          console.error(`[soloq-coach] Match ${targetMatchId} (${q.label}/${q.riotId}) processing error:`, matchErr);
          // 一時的な失敗（Gemini/Riotのレート制限・高負荷）なら、ここで打ち切って次回この試合から再試行する。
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
