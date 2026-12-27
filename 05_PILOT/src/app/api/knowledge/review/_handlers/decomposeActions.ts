import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabaseClient';
import { getRoster, resolveRosterChampions, resolveRosterChampion, getChampionNameJa } from '@/lib/championRoster';
import { integrateArticles, formatChampionArticleSection, INTEGRATED_TAG } from '@/lib/knowledgeIntegrate';
import { evaluateAutoApproveEligibility, AUTO_APPROVED_TAG, ROLLED_BACK_TAG } from '@/lib/autoApproveFilter';
import { detectArticleLane, LANE_CONFIG, LaneKey } from '@/lib/laneDetector';
import { detectArticleMatchup } from '@/lib/matchupDetector';
import { integrateMatchupArticle } from '@/lib/matchupMemo';
import { formatLaneGuideSection, mergeArticleToLaneGuide, appendSectionToLaneGuide } from '@/lib/laneGuideIntegrate';
import { previewChampionFactsMerge, executeChampionFactsMerge, FactFieldKey } from '@/lib/championFactsMerge';
import { decomposeArticle, saveDecomposedInsights, DecomposedInsight } from '@/lib/knowledgeDecompose';
import { assessArticleDensity, extractArticleSummary, detectIsShortVideo } from '@/lib/articleDensity';
import { calculateFreshness } from '@/lib/patchFreshness';
import { detectChampionsFromText } from '@/lib/championDetector';
import { detectOtherGameArticle } from '@/lib/otherGameFilter';
import { summarizeReviewBacklog } from '@/app/admin/review/_review/backlogSummary';
import {
  evaluateAutoArchiveEligibility,
  computeReviewPriority,
  planAutoDecompose,
  estimateUnknownChampion,
  AUTO_ARCHIVED_TAG,
  AUTO_DECOMPOSED_TAG,
  AUTO_DECOMPOSE_MAX_BATCH,
  ARCHIVE_REASON_TAGS,
  AUTO_ARCHIVE_MIN_AGE_DAYS,
} from '@/lib/reviewBacklogPolicy';

import {
  NO_CHAMPION,
  SUPERSEDED_TAGS,
  withTags,
  invalidateReviewCache,
  fetchRunningReanalysisIds,
  backlogExclusionReason,
  draftOriginalIdSet,
} from './reviewHelpers';

export async function handleDecomposeActions(db: NonNullable<typeof supabase>, body: any): Promise<NextResponse | null> {
  const { action } = body;
    // ──────────────────────────────────────────
    // 0. 複数チャンピオンへのナレッジ分解アクション
    // ──────────────────────────────────────────
    if (action === 'decompose_preview') {
      const { id, title, content, source_url, champion } = body;
      let targetTitle = title;
      let targetContent = content;
      let targetUrl = source_url;
      let targetChampion = champion || '';

      if (id && (!targetContent || !targetTitle)) {
        const { data: row, error: fetchErr } = await db
          .from('personal_knowledge')
          .select('title, content, raw_content, source_url, champion')
          .eq('id', id)
          .single();
        if (fetchErr || !row) {
          return NextResponse.json({ error: '記事の取得に失敗しました' }, { status: 404 });
        }
        targetTitle = row.title;
        targetContent = row.content || row.raw_content || '';
        targetUrl = row.source_url;
        targetChampion = row.champion || '';
      }

      const insights = await decomposeArticle({
        id,
        title: targetTitle,
        content: targetContent,
        source_url: targetUrl,
        champion: targetChampion,
      });

      return NextResponse.json({
        success: true,
        parentTitle: targetTitle,
        insights,
      });
    }

    if (action === 'decompose_save') {
      const { parentId, insights, source_url } = body;
      if (!parentId || !Array.isArray(insights) || insights.length === 0) {
        return NextResponse.json({ error: 'parentId と insights（配列）が必要です' }, { status: 400 });
      }

      const saveRes = await saveDecomposedInsights(db, Number(parentId), insights as DecomposedInsight[], source_url, { autoApprove: true });
      invalidateReviewCache();
      const champsStr = saveRes.integratedChamps?.length > 0 ? ` (${saveRes.integratedChamps.join(', ')})` : '';
      const matchStr = saveRes.integratedMatchups?.length > 0 ? ` ⚔️ 対面DB（${saveRes.integratedMatchups.join(', ')}）` : '';
      return NextResponse.json({
        success: true,
        message: `${saveRes.count}件の分割知見を教本へ直接統合しました${champsStr}${matchStr}`,
        count: saveRes.count,
        savedIds: saveRes.savedIds,
        integratedChamps: saveRes.integratedChamps,
        integratedMatchups: saveRes.integratedMatchups,
        // SPEC 58 §3.7: 分解された子知見の中身と除外分を返す
        children: saveRes.children,
        skippedChildren: saveRes.skippedChildren,
        skippedLowQuality: saveRes.skippedLowQuality,
      });
    }

    // ──────────────────────────────────────────
    // 0.5 ワンクリック自動分解＆直接統合（確認不要で即座にAI分解して教本へ格納）
    // ──────────────────────────────────────────
    if (action === 'decompose_auto') {
      const { id } = body;
      if (!id) return NextResponse.json({ error: 'idが必要です' }, { status: 400 });

      const { data: row, error: fetchErr } = await db
        .from('personal_knowledge')
        .select('id, title, content, raw_content, source_url, champion, tags, transcript, analysis_meta')
        .eq('id', id)
        .single();

      if (fetchErr || !row) {
        return NextResponse.json({ error: '記事の取得に失敗しました' }, { status: 404 });
      }

      // SPEC 63: 別ゲーム（TFT等）は分解も通常承認フォールバックもしない
      const otherGame = detectOtherGameArticle(row);
      if (otherGame) {
        return NextResponse.json({
          success: false,
          decomposed: false,
          reason: 'other_game',
          message: `別ゲーム（${otherGame.game}）の記事のため自動分解しません。承認待ちのまま残します（自動アーカイブで掃除できます）`,
        });
      }

      const targetTitle = row.title;
      const targetContent = row.content || row.raw_content || '';
      const targetUrl = row.source_url;

      // 1. 自動分解を実行（元字幕 transcript と抽出事実 analysis_meta を一次情報として渡す）
      let insights: DecomposedInsight[] = [];
      try {
        insights = await decomposeArticle({
          id: row.id,
          title: targetTitle,
          content: targetContent,
          source_url: targetUrl,
          champion: row.champion,
          transcript: row.transcript,
          analysis_meta: row.analysis_meta,
        });
      } catch (decErr) {
        console.warn('[decompose_auto] 分解エラー、通常承認へフォールバック:', decErr);
      }

      // 2. 品質ゲートを通過した分解知見がある場合のみ各教本へ直接統合
      if (insights && insights.length > 0) {
        const extraTags = body.autoApproved ? [AUTO_APPROVED_TAG] : [];
        const saveRes = await saveDecomposedInsights(db, Number(id), insights, targetUrl, { autoApprove: true, extraTags });
        invalidateReviewCache();
        if (saveRes.count > 0) {
          const champsStr = saveRes.integratedChamps?.length > 0 ? ` (${saveRes.integratedChamps.join(', ')})` : '';
          const matchStr = saveRes.integratedMatchups?.length > 0 ? ` ⚔️ 対面DB（${saveRes.integratedMatchups.join(', ')}）` : '';
          const skipStr = saveRes.skippedLowQuality > 0 ? `（薄口除外: ${saveRes.skippedLowQuality}件）` : '';
          return NextResponse.json({
            success: true,
            decomposed: true,
            message: `⚡ ${saveRes.count}件の知見に自動分解し、教本へ直接統合しました${champsStr}${matchStr}${skipStr}`,
            count: saveRes.count,
            skippedLowQuality: saveRes.skippedLowQuality,
            savedIds: saveRes.savedIds,
            integratedChamps: saveRes.integratedChamps,
            integratedMatchups: saveRes.integratedMatchups,
            children: saveRes.children,
            skippedChildren: saveRes.skippedChildren,
          });
        }
        return NextResponse.json({
          success: false,
          decomposed: false,
          skippedLowQuality: saveRes.skippedLowQuality,
          skippedChildren: saveRes.skippedChildren,
          message: `分解された知見がすべて品質基準未満（薄口 ${saveRes.skippedLowQuality}件）のため、自動統合を見送りました`,
        });
      }

      // 3. もし分解知見が0件だった場合は安全に通常承認
      await db
        .from('personal_knowledge')
        .update({ review_status: 'approved' })
        .eq('id', id);
      try {
        await integrateArticles(db, [row]);
      } catch (intErr) {
        console.warn('[decompose_auto] フォールバック通常承認エラー:', intErr);
      }
      invalidateReviewCache();
      return NextResponse.json({
        success: true,
        decomposed: false,
        message: `記事を通常承認しました（分解対象知見なし）`,
      });
    }


    // ──────────────────────────────────────────
    // 0-D. 複数チャンプ自動分解（SPEC 58 §3.6）: 分解案を dryRun で全件確認してから、
    // 確認済みIDだけを一括分解する。dryRun既定で、dryRunでは LLM・書き込みを一切しない。
    // 失敗・品質ゲート全落ちは pending のまま残し、通常承認へフォールバックしない。
    // ──────────────────────────────────────────
    if (action === 'auto_decompose') {
      const isDryRun = body.dryRun !== false;
      const excludeOldPatch = body.excludeOldPatch !== false;
      const minLength = typeof body.minLength === 'number' ? Math.max(300, body.minLength) : 800;
      const planOptions = { minLength, excludeOldPatch };

      if (isDryRun) {
        // pending の記事を取得（最大1000件走査。滞留の古いものから分解案に載せる）
        const { data: pendingRows, error: fetchErr } = await db
          .from('personal_knowledge')
          .select('id, title, content, raw_content, champion, tags, source_url, reanalysis_of, is_atomic, analysis_meta, created_at')
          .eq('review_status', 'pending')
          .order('created_at', { ascending: true })
          .limit(1000);
        if (fetchErr) throw fetchErr;

        const draftOriginalIds = draftOriginalIdSet(pendingRows || []);
        const runningReanalysisIds = await fetchRunningReanalysisIds(db);

        const plan: any[] = [];
        const skippedReasons: Record<string, number> = {};
        const unknownEntries: any[] = [];
        for (const row of pendingRows || []) {
          const exclusion = backlogExclusionReason(row, draftOriginalIds, runningReanalysisIds);
          if (exclusion) {
            skippedReasons[exclusion] = (skippedReasons[exclusion] || 0) + 1;
            continue;
          }
          const decision = planAutoDecompose(row, planOptions);
          if (decision.eligible) {
            plan.push({
              id: row.id,
              title: row.title || '(無題)',
              length: decision.bodyLength,
              pass: decision.pass ?? 1,
              champions: decision.champions,
            });
          } else {
            const reasonKey = decision.skipReason || 'other';
            skippedReasons[reasonKey] = (skippedReasons[reasonKey] || 0) + 1;
          }
          // 未特定記事は推定候補を dryRun 表示するだけ（実行対象にはしない。SPEC 58 §3.6）
          if (!decision.isMultiChampion) {
            const estimate = estimateUnknownChampion(row, planOptions);
            if (estimate.isUnknown) {
              unknownEntries.push({
                id: row.id,
                title: row.title || '(無題)',
                classification: estimate.classification,
                candidates: estimate.candidates.slice(0, 3),
                autoPassReady: !!estimate.autoPassReady,
              });
            }
          }
        }

        const unknownByClass = (cls: string) => unknownEntries.filter((e) => e.classification === cls);
        return NextResponse.json({
          success: true,
          dryRun: true,
          excludeOldPatch,
          totalEligible: plan.length,
          passBreakdown: {
            pass1: plan.filter((p) => p.pass === 1).length,
            pass2: plan.filter((p) => p.pass === 2).length,
          },
          plan,
          skippedReasons,
          unknown: {
            total: unknownEntries.length,
            breakdown: {
              singleCandidate: unknownByClass('single_candidate').length,
              multiCandidate: unknownByClass('multi_candidate').length,
              unidentified: unknownByClass('unidentified').length,
            },
            singleCandidateAutoPassReady: unknownEntries.filter(
              (e) => e.classification === 'single_candidate' && e.autoPassReady
            ).length,
            sample: [
              ...unknownByClass('single_candidate').slice(0, 4),
              ...unknownByClass('multi_candidate').slice(0, 3),
              ...unknownByClass('unidentified').slice(0, 3),
            ],
          },
        });
      }

      // 実行: dryRun で確認したIDが必須（画面に見えていない記事を裏で分解しない）
      const rawIds = Array.isArray(body.ids) ? body.ids : [];
      const confirmedIds: number[] = Array.from(
        new Set(rawIds.map((v: any) => Number(v)).filter((n: number) => Number.isFinite(n) && n > 0))
      );
      if (confirmedIds.length === 0) {
        return NextResponse.json(
          { error: '実行対象の記事ID（ids）が必要です。先に dryRun で分解案を確認してください' },
          { status: 400 }
        );
      }
      // 実行件数の上限指定（SPEC 58 §3.6 段階実行）: ids の先頭から limit 件だけ実行する
      let limit: number | null = null;
      if (body.limit !== undefined && body.limit !== null) {
        limit = Number(body.limit);
        if (!Number.isInteger(limit) || limit <= 0) {
          return NextResponse.json(
            { error: '実行件数の上限（limit）は正の整数で指定してください' },
            { status: 400 }
          );
        }
      }
      const ids = limit === null ? confirmedIds : confirmedIds.slice(0, limit);
      if (ids.length > AUTO_DECOMPOSE_MAX_BATCH) {
        return NextResponse.json(
          { error: `1回の実行は最大${AUTO_DECOMPOSE_MAX_BATCH}件までです（${ids.length}件指定）` },
          { status: 400 }
        );
      }

      const { data: targetRows, error: fetchErr } = await db
        .from('personal_knowledge')
        .select('id, title, content, raw_content, champion, tags, source_url, reanalysis_of, is_atomic, analysis_meta, created_at, transcript, review_status')
        .in('id', ids);
      if (fetchErr) throw fetchErr;
      const rowById = new Map((targetRows || []).map((r: any) => [r.id, r]));

      // 再解析版のある元記事・再解析進行中の除外（dryRun と同じ条件で再判定する）
      const { data: draftRows } = await db
        .from('personal_knowledge')
        .select('reanalysis_of')
        .eq('review_status', 'pending')
        .in('reanalysis_of', ids);
      const draftOriginalIds = new Set((draftRows || []).map((r: any) => r.reanalysis_of));
      const runningReanalysisIds = await fetchRunningReanalysisIds(db);

      const results: any[] = [];
      for (const id of ids) {
        const row = rowById.get(id);
        if (!row) {
          results.push({ id, status: 'skipped', reason: 'not_found' });
          continue;
        }
        if (row.review_status !== 'pending') {
          results.push({ id, title: row.title || '(無題)', status: 'skipped', reason: 'not_pending' });
          continue;
        }
        const exclusion = backlogExclusionReason(row, draftOriginalIds, runningReanalysisIds);
        if (exclusion) {
          results.push({ id, title: row.title || '(無題)', status: 'skipped', reason: exclusion });
          continue;
        }
        const decision = planAutoDecompose(row, planOptions);
        if (!decision.eligible) {
          results.push({ id, title: row.title || '(無題)', status: 'skipped', reason: decision.skipReason || 'other' });
          continue;
        }

        // 1件＝LLM 1回。失敗しても pending のまま残し、次の記事へ進む（リトライしない）
        let insights: DecomposedInsight[];
        try {
          insights = await decomposeArticle({
            id: row.id,
            title: row.title,
            content: row.content || row.raw_content || '',
            source_url: row.source_url,
            champion: row.champion,
            transcript: row.transcript,
            analysis_meta: row.analysis_meta,
          });
        } catch (decErr: any) {
          console.warn(`[auto_decompose] #${id} 分解エラー（pendingのまま）:`, decErr);
          results.push({
            id,
            title: row.title || '(無題)',
            status: 'failed',
            reason: 'llm_error',
            message: String(decErr?.message || decErr).slice(0, 200),
          });
          continue;
        }

        try {
          const saveRes = await saveDecomposedInsights(db, id, insights, row.source_url, {
            autoApprove: true,
            extraTags: [AUTO_APPROVED_TAG, AUTO_DECOMPOSED_TAG],
          });
          if (saveRes.count === 0) {
            // 全て品質ゲート落ち。親は pending のまま（saveDecomposedInsights が親を更新しない）
            results.push({
              id,
              title: row.title || '(無題)',
              status: 'failed',
              reason: 'quality_gate_all_skipped',
              skippedLowQuality: saveRes.skippedLowQuality,
              skippedChildren: saveRes.skippedChildren,
            });
            continue;
          }
          // 親記事にも監査タグを付け、「最近の自動承認」から rollback_auto で戻せるようにする
          try {
            const { data: parent } = await db
              .from('personal_knowledge')
              .select('tags')
              .eq('id', id)
              .maybeSingle();
            if (parent) {
              await db
                .from('personal_knowledge')
                .update({ tags: withTags(parent.tags, [AUTO_APPROVED_TAG, AUTO_DECOMPOSED_TAG]) })
                .eq('id', id);
            }
          } catch (tagErr) {
            console.warn(`[auto_decompose] #${id} 親記事タグ付け警告:`, tagErr);
          }
          results.push({
            id,
            title: row.title || '(無題)',
            status: 'decomposed',
            childCount: saveRes.count,
            skippedLowQuality: saveRes.skippedLowQuality,
            integratedChamps: saveRes.integratedChamps,
            integratedMatchups: saveRes.integratedMatchups,
            // SPEC 58 §3.7: 子知見の中身と除外分
            children: saveRes.children,
            skippedChildren: saveRes.skippedChildren,
          });
        } catch (saveErr: any) {
          console.warn(`[auto_decompose] #${id} 保存エラー（pendingのまま）:`, saveErr);
          results.push({
            id,
            title: row.title || '(無題)',
            status: 'failed',
            reason: 'save_error',
            message: String(saveErr?.message || saveErr).slice(0, 200),
          });
        }
      }
      if (results.some((r) => r.status === 'decomposed')) invalidateReviewCache();

      const decomposedCount = results.filter((r) => r.status === 'decomposed').length;
      const failedCount = results.filter((r) => r.status === 'failed').length;
      const skippedCount = results.filter((r) => r.status === 'skipped').length;
      return NextResponse.json({
        success: true,
        dryRun: false,
        limit,
        confirmedCount: confirmedIds.length,
        targetCount: ids.length,
        decomposedCount,
        failedCount,
        skippedCount,
        results,
        message: `🧩 ${decomposedCount}件を自動分解して統合しました（失敗${failedCount}件・見送り${skippedCount}件は承認待ちのまま）`,
      });
    }


  return null;
}
