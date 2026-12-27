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
  REANALYZE_REASONS,
  REANALYZE_FOCUS,
  withTags,
  invalidateReviewCache,
} from './reviewHelpers';

export async function handleSingleReviewActions(db: NonNullable<typeof supabase>, body: any): Promise<NextResponse> {
  const { action } = body;
    // ──────────────────────────────────────────
    // 1. プレビュー生成アクション
    // ──────────────────────────────────────────
    if (action === 'preview') {
      const { title, content, champion, enemyChampion, lane, includeLaneGuide, includeFactMerge, source_url } = body;
      const cleanTitle = String(title || '(無題)').trim();
      const cleanContent = String(content || '').trim();
      const targetLane = (lane || 'COMMON') as LaneKey;

      // チャンピオン教本プレビュー
      const resolvedChamps = await resolveRosterChampions(champion);
      const championPreviews = await Promise.all(
        resolvedChamps.map(async (champId) => {
          const champNameJa = await getChampionNameJa(champId);
          return {
            id: champId,
            name: champNameJa,
            matchupId: `champ_${champId}_global`,
            sectionText: formatChampionArticleSection(cleanTitle, cleanContent),
          };
        })
      );

      // 対面DBプレビュー
      let matchupPreviews: any[] = [];
      let resolvedEnemy: string | null = null;
      if (enemyChampion && typeof enemyChampion === 'string' && enemyChampion.trim()) {
        resolvedEnemy = await resolveRosterChampion(enemyChampion.trim());
      }
      if (!resolvedEnemy && resolvedChamps.length > 0) {
        const matchupDetection = await detectArticleMatchup({
          title: cleanTitle,
          content: cleanContent,
          champion: resolvedChamps[0],
        });
        if (matchupDetection.isMatchup && matchupDetection.enemyChampion) {
          resolvedEnemy = matchupDetection.enemyChampion;
        }
      }

      if (resolvedEnemy && resolvedChamps.length > 0) {
        const myChamp = resolvedChamps[0];
        const myChampJa = await getChampionNameJa(myChamp);
        const enemyJa = await getChampionNameJa(resolvedEnemy);
        matchupPreviews.push({
          matchupId: `${myChamp}_vs_${resolvedEnemy}`,
          champion: myChamp,
          championJa: myChampJa,
          enemy: resolvedEnemy,
          enemyJa,
          lane: targetLane,
          sectionText: formatChampionArticleSection(cleanTitle, cleanContent),
        });
      }

      // 各項目（champion_facts: 強み・弱み等）のマージプレビュー
      let factPreviews: any[] = [];
      if (includeFactMerge !== false && resolvedChamps.length > 0 && cleanContent.length >= 100) {
        factPreviews = await Promise.all(
          resolvedChamps.map((champId) =>
            previewChampionFactsMerge(db, champId, cleanTitle, cleanContent)
          )
        );
      }

      // レーンガイドプレビュー
      let laneGuidePreview = null;
      if (includeLaneGuide) {
        // AI抽出に失敗したら本文を流用せず、理由をプレビューに出す（2026-10-06）
        let laneSectionText = '';
        let laneError: string | null = null;
        try {
          laneSectionText = await formatLaneGuideSection(
            {
              id: 0,
              title: cleanTitle,
              content: cleanContent,
              champion: resolvedChamps.join(', ') || null,
              source_url: source_url || null,
            },
            targetLane
          );
        } catch (e: any) {
          laneError = e?.message || String(e);
        }

        // 既存のレーンガイド本文を取得
        const { data: guideRow } = await db
          .from('lane_guides')
          .select('title, body, source_count')
          .eq('lane', targetLane)
          .maybeSingle();

        const existingBody = guideRow?.body || '';
        const mergedBody = laneSectionText ? appendSectionToLaneGuide(existingBody, laneSectionText) : existingBody;

        laneGuidePreview = {
          lane: targetLane,
          laneLabel: LANE_CONFIG[targetLane]?.label || targetLane,
          sectionText: laneSectionText,
          existingBody: existingBody,
          mergedBody: mergedBody,
          sourceCount: guideRow?.source_count || 0,
          error: laneError,
        };
      }

      return NextResponse.json({
        success: true,
        championPreviews,
        matchupPreviews,
        factPreviews,
        laneGuidePreview,
      });
    }

    // ──────────────────────────────────────────
    // 2. 却下アクション
    // ──────────────────────────────────────────
    const ids: number[] = (Array.isArray(body.ids) ? body.ids : body.id ? [body.id] : [])
      .map(Number).filter((n: number) => Number.isFinite(n) && n > 0).slice(0, 200);
    if (ids.length === 0) return NextResponse.json({ error: '対象の id / ids が必要です' }, { status: 400 });

    // ──────────────────────────────────────────
    // 再解析（2026-10-19 / 一括対応 2026-10-29）: 依頼・旧版のまま（再解析版を破棄）
    // ──────────────────────────────────────────
    if (action === 'reanalyze') {
      const reason = REANALYZE_REASONS.includes(body.reason) ? body.reason : 'thin';
      const focus = Array.isArray(body.focus) ? body.focus.filter((f: string) => REANALYZE_FOCUS.includes(f)) : [];
      const note = typeof body.note === 'string' ? body.note.trim().slice(0, 500) : '';
      const model = body.model === 'high' ? 'high' : 'standard';

      // 対象記事を一括取得
      const { data: rows, error: rowErr } = await db
        .from('personal_knowledge')
        .select('id, source_url, review_status, reanalysis_of, is_atomic, tags')
        .in('id', ids);
      if (rowErr) throw rowErr;

      const validRows = (rows || []).filter((row) => {
        if (!row || row.review_status !== 'pending' || (row.tags || []).includes('__DELETED__')) return false;
        if (row.is_atomic || !/youtu/.test(row.source_url || '')) return false;
        return true;
      });

      if (validRows.length === 0) {
        return NextResponse.json({ error: '再解析可能な承認待ち記事（YouTube動画）が見つかりません' }, { status: 400 });
      }

      // すでに再解析中（pending / running）のタスクがあるか確認
      const { data: runningTasks } = await db
        .from('edge_tasks')
        .select('payload')
        .eq('task_type', 'article_reanalyze')
        .in('status', ['pending', 'running']);

      const runningArticleIds = new Set(
        (runningTasks || [])
          .map((t: any) => t.payload?.article_id)
          .filter(Boolean)
      );

      const tasksToInsert: {
        task_type: string;
        status: string;
        payload: {
          article_id: number;
          base_id: number;
          reason: string;
          focus: string[];
          note: string;
          model: string;
        };
      }[] = [];

      let alreadyRunningCount = 0;
      for (const row of validRows) {
        const rootId: number = row.reanalysis_of ?? row.id;
        if (runningArticleIds.has(rootId)) {
          alreadyRunningCount++;
          continue;
        }
        // 同一バッチ内での重複防止
        runningArticleIds.add(rootId);
        tasksToInsert.push({
          task_type: 'article_reanalyze',
          status: 'pending',
          payload: { article_id: rootId, base_id: row.id, reason, focus, note, model },
        });
      }

      if (tasksToInsert.length === 0) {
        return NextResponse.json({ error: '選択された記事はすべて現在再解析中です。完了までお待ちください' }, { status: 409 });
      }

      const { error: insErr } = await db.from('edge_tasks').insert(tasksToInsert);
      if (insErr) throw insErr;
      invalidateReviewCache();

      const msg = tasksToInsert.length === 1
        ? '再解析を依頼しました。数分で新しい版が届きます（届いたら通知ベルでお知らせします）'
        : `${tasksToInsert.length}件の再解析をまとめて依頼しました！常駐ワーカーで順次処理されます${alreadyRunningCount > 0 ? `（${alreadyRunningCount}件は既に再解析中のためスキップ）` : ''}`;

      return NextResponse.json({
        success: true,
        enqueuedCount: tasksToInsert.length,
        alreadyRunningCount,
        message: msg,
      });
    }

    if (action === 'discard_reanalysis') {
      const id = Number(body.id);
      const { data: row, error: rowErr } = await db
        .from('personal_knowledge')
        .select('id, tags, reanalysis_of, review_status')
        .eq('id', id)
        .maybeSingle();
      if (rowErr) throw rowErr;
      if (!row || row.reanalysis_of == null || row.review_status !== 'pending') {
        return NextResponse.json({ error: '承認待ちの再解析版が見つかりません' }, { status: 404 });
      }
      const { error: upErr } = await db
        .from('personal_knowledge')
        .update({ tags: withTags(row.tags, SUPERSEDED_TAGS) })
        .eq('id', id);
      if (upErr) throw upErr;
      return NextResponse.json({ success: true, message: '再解析版を使わず、元の記事に戻しました（再解析版は履歴として残しています）' });
    }

    if (action === 'reject') {
      // SPEC 58 §3.7: 消す前に明細を取っておき、何を却下したか結果に残す
      const { data: targetRows } = await db
        .from('personal_knowledge')
        .select('id, title, champion')
        .in('id', ids)
        .eq('review_status', 'pending');
      const { error, count } = await db
        .from('personal_knowledge')
        .delete({ count: 'exact' })
        .in('id', ids)
        .eq('review_status', 'pending');
      if (error) throw error;
      invalidateReviewCache();
      const rejectedItems = (targetRows || []).map((r: any) => ({
        id: r.id,
        title: r.title || '(無題)',
        champion: r.champion || '',
      }));
      return NextResponse.json({
        success: true,
        count: count ?? 0,
        rejectedItems,
        skippedIds: ids.filter((id) => !rejectedItems.some((r) => r.id === id)),
        message: `${count ?? 0}件を却下しました`,
      });
    }

    // ──────────────────────────────────────────
    // 3. 承認 ＆ 統合（教本・対面DB・項目マージ・レーンガイド）
    // ──────────────────────────────────────────
    if (action !== 'approve') return NextResponse.json({ error: '無効な action です' }, { status: 400 });

    const update: Record<string, any> = { review_status: 'approved' };
    let explicitLane: LaneKey | null = null;
    let explicitEnemy: string | null = null;
    let explicitIncludeLaneGuide: boolean | null = null;
    let explicitIncludeFactMerge: boolean = true;
    let customLaneSectionText: string | undefined = undefined;
    let customFactOverrides: Record<string, Partial<Record<FactFieldKey, string>>> | undefined = undefined;

    // 単一記事承認時の手動修正パラメータ
    if (ids.length === 1) {
      if (typeof body.title === 'string' && body.title.trim()) {
        update.title = body.title.trim();
      }
      if (typeof body.content === 'string') {
        update.content = body.content.trim();
      }
      if (typeof body.lane === 'string' && body.lane in LANE_CONFIG) {
        explicitLane = body.lane as LaneKey;
      }
      if (typeof body.enemyChampion === 'string') {
        explicitEnemy = body.enemyChampion.trim() || null;
      }
      if (typeof body.includeLaneGuide === 'boolean') {
        explicitIncludeLaneGuide = body.includeLaneGuide;
      }
      if (typeof body.includeFactMerge === 'boolean') {
        explicitIncludeFactMerge = body.includeFactMerge;
      }
      if (typeof body.customLaneSectionText === 'string' && body.customLaneSectionText.trim()) {
        customLaneSectionText = body.customLaneSectionText.trim();
      }
      if (body.customFactOverrides && typeof body.customFactOverrides === 'object') {
        customFactOverrides = body.customFactOverrides;
      }

      if (typeof body.champion === 'string') {
        const rawChamp = body.champion.trim();
        const upper = rawChamp.toUpperCase();
        const isNonChamp = !rawChamp || ['UNKNOWN', 'NONE', 'NULL', 'なし', '未設定', '全般', '共通', '未指定'].includes(upper);
        
        if (isNonChamp) {
          update.champion = NO_CHAMPION;
        } else {
          const resolved = await resolveRosterChampions(rawChamp);
          if (resolved.length === 0) {
            // レーンガイド統合がONなら、チャンピオン無しとして許容して統合を続行する
            if (explicitIncludeLaneGuide) {
              update.champion = NO_CHAMPION;
            } else {
              return NextResponse.json({ error: `「${rawChamp}」に該当するチャンピオンが見つかりません（チャンピオン無しの場合は空欄または「Unknown」にしてください）` }, { status: 400 });
            }
          } else {
            update.champion = resolved.join(', ');
          }
        }
      }
    }

    const { data: rows, error } = await db
      .from('personal_knowledge')
      .update(update)
      .in('id', ids)
      .eq('review_status', 'pending')
      .select('id, title, content, raw_content, champion, tags, source_url, reanalysis_of');
    if (error) throw error;

    const targetRows = rows || [];

    // 再解析版を承認した時は、元の記事（と同じ元から作った他の版）を履歴として隠す（2026-10-19）
    const supersededRoots = targetRows.map((r: any) => r.reanalysis_of).filter((v: any) => v != null);
    if (supersededRoots.length > 0) {
      const approvedIds = targetRows.map((r: any) => r.id);
      const { data: olds } = await db
        .from('personal_knowledge')
        .select('id, tags')
        .or(`id.in.(${supersededRoots.join(',')}),reanalysis_of.in.(${supersededRoots.join(',')})`);
      for (const o of olds || []) {
        if (approvedIds.includes(o.id)) continue;
        await db.from('personal_knowledge').update({ tags: withTags(o.tags, SUPERSEDED_TAGS) }).eq('id', o.id);
      }
    }
    if (targetRows.length === 0) {
      return NextResponse.json({ success: true, count: 0, message: '対象記事がありませんでした' });
    }

    // トラックA: チャンピオン教本（matchup_sentinel & champion_notes）へ統合
    const champResult = await integrateArticles(db, targetRows);

    // トラックB（各項目AI差分マージ）、トラックC（レーンガイド統合）、トラックD（対面DB統合）を並行実行
    let factUpdatedChamps = 0;
    let laneIntegratedCount = 0;
    let matchupIntegratedCount = 0;
    const subErrors: string[] = [];
    const laneDetails: string[] = [];
    const matchupDetails: string[] = [];

    const factTasks = explicitIncludeFactMerge
      ? targetRows.map(async (row) => {
          const champList = await resolveRosterChampions(row.champion);
          const articleText = row.content || row.raw_content || '';
          if (champList.length > 0 && articleText.length >= 100) {
            for (const champId of champList) {
              try {
                const champOverride = customFactOverrides ? customFactOverrides[champId] : undefined;
                const factRes = await executeChampionFactsMerge(
                  db,
                  champId,
                  row.title || '(無題)',
                  articleText,
                  row.id,
                  champOverride
                );
                if (factRes.success && factRes.updatedFields.length > 0) {
                  factUpdatedChamps++;
                } else if (!factRes.success) {
                  subErrors.push(`${champId} 辞典項目マージ失敗: ${factRes.error || '不明'}`);
                }
              } catch (factErr: any) {
                console.warn(`[knowledge/review] 項目マージ失敗 (${champId}):`, factErr);
                subErrors.push(`${champId} 辞典項目マージ失敗: ${factErr?.message || factErr}`);
              }
            }
          }
        })
      : [];

    const laneTasks = targetRows.map(async (row) => {
      try {
        const detection = await detectArticleLane({
          title: row.title,
          content: row.content,
          tags: row.tags,
          champion: row.champion,
        });

        const shouldIntegrateLane = (explicitIncludeLaneGuide !== null && ids.length === 1)
          ? explicitIncludeLaneGuide
          : detection.isLaneMacro;

        const targetLane = (explicitLane !== null && ids.length === 1)
          ? explicitLane
          : detection.lane;

        if (shouldIntegrateLane) {
          const laneRes = await mergeArticleToLaneGuide(
            db,
            targetLane,
            {
              id: row.id,
              title: row.title,
              content: row.content,
              raw_content: row.raw_content,
              champion: row.champion,
              source_url: row.source_url,
            },
            customLaneSectionText
          );

          if (laneRes.success && laneRes.updated) {
            laneIntegratedCount++;
            if (!laneDetails.includes(targetLane)) laneDetails.push(targetLane);
          }
          if (!laneRes.success) {
            subErrors.push(`レーンガイド(${targetLane})統合失敗: ${laneRes.error || '不明'}`);
          }
        }
      } catch (laneErr: any) {
        console.warn(`[knowledge/review] レーンガイドマージ失敗:`, laneErr);
        subErrors.push(`レーンガイド統合失敗: ${laneErr?.message || laneErr}`);
      }
    });

    // トラックD: 対面DB（matchup_sentinel の ${myChamp}_vs_${enemy} 行）への統合
    const matchupTasks = targetRows.map(async (row) => {
      try {
        const champList = await resolveRosterChampions(row.champion);
        const myChamp = champList[0];
        if (!myChamp) return;

        let enemyToIntegrate = explicitEnemy && ids.length === 1 ? explicitEnemy : null;
        if (!enemyToIntegrate) {
          const detection = await detectArticleMatchup({
            title: row.title,
            content: row.content,
            tags: row.tags,
            champion: myChamp,
          });
          if (detection.isMatchup && detection.enemyChampion) {
            enemyToIntegrate = detection.enemyChampion;
          }
        }

        if (enemyToIntegrate) {
          const resolvedEnemy = await resolveRosterChampion(enemyToIntegrate);
          if (resolvedEnemy && resolvedEnemy.toLowerCase() !== myChamp.toLowerCase()) {
            const laneForMatchup = (explicitLane !== null && ids.length === 1)
              ? explicitLane
              : (await detectArticleLane({ title: row.title, content: row.content, champion: myChamp })).lane;

            const res = await integrateMatchupArticle({
              myChampion: myChamp,
              enemyChampion: resolvedEnemy,
              title: row.title || '(無題)',
              content: row.content || row.raw_content || '',
              lane: laneForMatchup,
              sourceUrl: row.source_url,
            });

            if (res.ok) {
              matchupIntegratedCount++;
              const label = `${myChamp} vs ${resolvedEnemy} [${laneForMatchup}]`;
              if (!matchupDetails.includes(label)) matchupDetails.push(label);
            } else {
              subErrors.push(`対面DB統合失敗 (${myChamp} vs ${resolvedEnemy}): ${res.error}`);
            }
          }
        }
      } catch (matchupErr: any) {
        console.warn(`[knowledge/review] 対面DBマージ失敗:`, matchupErr);
        subErrors.push(`対面DB統合失敗: ${matchupErr?.message || matchupErr}`);
      }
    });

    // LLM呼び出し（項目差分マージ等）は最大1.5秒でタイムアウトさせ、承認レスポンスを爆速化
    const timeoutPromise = new Promise((resolve) => setTimeout(resolve, 1500));
    await Promise.race([
      Promise.allSettled([...factTasks, ...laneTasks, ...matchupTasks]),
      timeoutPromise
    ]);

    const totalCount = targetRows.length;
    invalidateReviewCache();
    const champCount = champResult.integrated.length;
    const errors = [...champResult.errors, ...subErrors];

    const message = [
      `${totalCount}件を承認しました。`,
      champCount > 0 ? `📖 教本へ${champCount}件統合` : '',
      matchupIntegratedCount > 0 ? `⚔️ 対面DB（${matchupDetails.join(', ')}）へ${matchupIntegratedCount}件統合` : '',
      factUpdatedChamps > 0 ? `🧬 辞典各項目（強み・弱み等）を更新・履歴保存` : '',
      laneIntegratedCount > 0 ? `🗺️ レーンガイド（${laneDetails.join(', ')}）へ${laneIntegratedCount}件マージ` : '',
      champResult.skippedNoChampion.length > 0 && laneIntegratedCount === 0 ? `（チャンピオン無しはライブラリに保持）` : '',
    ].filter(Boolean).join('、');

    return NextResponse.json({
      success: errors.length === 0,
      count: totalCount,
      integratedChampions: champCount,
      integratedMatchups: matchupIntegratedCount,
      integratedLaneGuides: laneIntegratedCount,
      errors,
      // SPEC 58 §3.7: どの記事がどのチャンプへ承認されたかと統合先の内訳
      approvedItems: targetRows.map((r: any) => ({
        id: r.id,
        title: r.title || '(無題)',
        champion: r.champion || '',
      })),
      skippedIds: ids.filter((id) => !targetRows.some((r: any) => r.id === id)),
      integration: {
        champions: champResult.champions || [],
        matchupDetails,
        laneDetails,
        factUpdatedChamps,
      },
      message: message + (errors.length ? `。エラー: ${errors.join(' / ')}` : ''),
    });
}
