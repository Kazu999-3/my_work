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

export async function handleAutoBatchActions(db: NonNullable<typeof supabase>, body: any): Promise<NextResponse | null> {
  const { action } = body;
    // ──────────────────────────────────────────
    // 0-B. オートパス（条件合致の良質記事の一括自動承認）
    // ──────────────────────────────────────────
    // ──────────────────────────────────────────
    // 0.5. 自動承認の1クリック取り消し（ロールバック・2026-12-12）
    // ──────────────────────────────────────────
    if (action === 'rollback_auto') {
      const id = Number(body.id);
      if (!Number.isFinite(id) || id <= 0) {
        return NextResponse.json({ error: '取り消し対象の記事IDが不正です' }, { status: 400 });
      }
      const nextStatus: 'rejected' | 'pending' = body.nextStatus === 'pending' ? 'pending' : 'rejected';

      const { data: row, error: fetchErr } = await db
        .from('personal_knowledge')
        .select('id, title, champion, tags')
        .eq('id', id)
        .maybeSingle();
      if (fetchErr) throw fetchErr;
      if (!row) {
        return NextResponse.json({ error: `記事 #${id} が見つかりませんでした` }, { status: 404 });
      }

      // 0. 親記事に紐づく分割子知見（parent_id = id）も一括ロールバック対象に含める
      const { data: childRows } = await db
        .from('personal_knowledge')
        .select('id, tags')
        .eq('parent_id', id);
      const childIds = (childRows || []).map((c: any) => Number(c.id)).filter((n: number) => Number.isFinite(n));
      const allArticleIds = [id, ...childIds];
      const allSourceIds = allArticleIds.map(String);

      // 1. knowledge_revisions からこの記事（および分割子知見）に紐づく変更前テキストを復元
      const { data: revisions, error: revErr } = await db
        .from('knowledge_revisions')
        .select('id, target_type, target_key, field, before_text, created_at')
        .in('source_id', allSourceIds)
        .order('created_at', { ascending: false });
      if (revErr) throw revErr;

      const ALLOWED_FACT_FIELDS = new Set([
        'strengths',
        'weaknesses',
        'power_spikes',
        'build_runes',
        'pick_recommendation',
      ]);
      // 同一 (target_type, target_key, field) が複数ある場合は最も古い before_text へ戻す
      const earliestByTarget = new Map<string, any>();
      for (const rev of revisions || []) {
        const key = `${rev.target_type}::${rev.target_key}::${rev.field}`;
        earliestByTarget.set(key, rev);
      }

      let restoredGuides = 0;
      let restoredFacts = 0;
      const restoreErrors: string[] = [];

      for (const rev of earliestByTarget.values()) {
        try {
          if (rev.target_type === 'matchup_sentinel' && rev.field === 'strategy') {
            const { error: uErr } = await db
              .from('matchup_sentinel')
              .update({ strategy: rev.before_text ?? '' })
              .eq('matchup_id', rev.target_key);
            if (uErr) throw uErr;
            restoredGuides++;
          } else if (rev.target_type === 'champion_fact' && ALLOWED_FACT_FIELDS.has(rev.field)) {
            const { error: uErr } = await db
              .from('champion_facts')
              .update({ [rev.field]: rev.before_text ?? '', updated_at: new Date().toISOString() })
              .eq('champion', rev.target_key);
            if (uErr) throw uErr;
            restoredFacts++;
          }
        } catch (e: any) {
          restoreErrors.push(`${rev.target_type}:${rev.target_key}.${rev.field} (${e?.message || e})`);
        }
      }

      // 2. champion_notes の該当記事（および分割子知見）エントリを削除
      await db.from('champion_notes').delete().in('source_article_id', allArticleIds);

      // 3. personal_knowledge のステータス・タグを更新（親記事＋分割子知見を一括更新）
      const currentTags: string[] = Array.isArray(row.tags) ? row.tags : [];
      const cleanedTags = currentTags.filter(
        (t) => t !== INTEGRATED_TAG && t !== AUTO_APPROVED_TAG && t !== '__DECOMPOSED__' && t !== '__SUPERSEDED__'
      );
      const nextTags =
        nextStatus === 'pending'
          ? cleanedTags.filter((t) => t !== '__DELETED__' && t !== ROLLED_BACK_TAG)
          : withTags(cleanedTags, ['__DELETED__', ROLLED_BACK_TAG]);

      const { error: pkErr } = await db
        .from('personal_knowledge')
        .update({ review_status: nextStatus, tags: nextTags })
        .eq('id', id);
      if (pkErr) throw pkErr;

      // 分割子知見は常に無効化（__DELETED__ + __ROLLED_BACK__）して再承認時の二重残存を防ぐ
      if (childIds.length > 0) {
        for (const c of childRows || []) {
          const cTags: string[] = Array.isArray(c.tags) ? c.tags : [];
          const nextChildTags = withTags(
            cTags.filter((t) => t !== INTEGRATED_TAG && t !== AUTO_APPROVED_TAG),
            ['__DELETED__', ROLLED_BACK_TAG],
          );
          await db
            .from('personal_knowledge')
            .update({ review_status: 'rejected', tags: nextChildTags })
            .eq('id', c.id);
        }
      }

      invalidateReviewCache();

      return NextResponse.json({
        success: true,
        id,
        nextStatus,
        restoredGuides,
        restoredFacts,
        restoreErrors,
        message:
          nextStatus === 'pending'
            ? `↩ 「${row.title || `#${id}`}」の統合を取り消し、未承認一覧へ戻しました（教本復元:${restoredGuides}件 / 辞典項目復元:${restoredFacts}件）`
            : `↩ 「${row.title || `#${id}`}」の統合を取り消し、不採用にしました（教本復元:${restoredGuides}件 / 辞典項目復元:${restoredFacts}件）`,
      });
    }

    if (action === 'auto_pass') {
      const minLength = typeof body.minLength === 'number' ? Math.max(300, body.minLength) : 800;
      const batchLimit = typeof body.limit === 'number' ? Math.min(100, Math.max(1, body.limit)) : 10;
      const excludeOldPatch = body.excludeOldPatch !== false;
      // SPEC 58: dryRun既定。明示的に dryRun:false を送ったときだけ実行する
      const isDryRun = body.dryRun !== false;

      // 1. pending の記事を取得（最大1000件走査）
      const { data: pendingRows, error: fetchErr } = await db
        .from('personal_knowledge')
        .select('id, title, content, raw_content, champion, tags, source_url, reanalysis_of, is_atomic, analysis_meta, created_at')
        .eq('review_status', 'pending')
        .order('id', { ascending: false })
        .limit(1000);

      if (fetchErr) throw fetchErr;

      // SPEC 58: GET一覧と同じ除外（SUPERSEDEDタグ・再解析版のある元記事・再解析進行中）
      const draftOriginalIds = draftOriginalIdSet(pendingRows || []);
      const runningReanalysisIds = await fetchRunningReanalysisIds(db);

      // 2. 安全基準でフィルタリング（単一チャンプ特定 & 濃厚 & 複数タグなし & 現行パッチ相当 & triage!=skip）
      const eligibleRows: any[] = [];
      const multiCandidates: { id: number; title: string }[] = [];
      const skippedReasons: Record<string, number> = {};
      const INVALID_CHAMPION_VALUES = new Set(['', 'UNKNOWN', 'NONE', 'NULL', 'なし', '未設定', '全般', '共通', '未指定']);
      for (const row of pendingRows || []) {
        const exclusion = backlogExclusionReason(row, draftOriginalIds, runningReanalysisIds);
        if (exclusion) {
          skippedReasons[exclusion] = (skippedReasons[exclusion] || 0) + 1;
          continue;
        }

        const rawChamp = String(row?.champion || '').trim();
        const championColumnInvalid = INVALID_CHAMPION_VALUES.has(rawChamp.toUpperCase());
        let resolved: string | null = null;
        let championWriteBack = false;
        let detectedMulti = false;
        if (!championColumnInvalid && !rawChamp.includes(',') && !rawChamp.includes('、') && !rawChamp.includes('/')) {
          resolved = await resolveRosterChampion(rawChamp);
        } else if (championColumnInvalid) {
          // SPEC 58: champion欄が無効でも、タイトル＋要約からちょうど1体だけ検出できれば対象化し、
          // 承認時に champion 欄へ書き戻す（GETの「チャンプ確定」分類と対象を一致させる）
          const summary = extractArticleSummary(row.content || row.raw_content || '');
          const detection = detectChampionsFromText(row.title || '', summary);
          const detected = detection.allChampions || [];
          if (detected.length === 1 && !detection.isMultiChampion) {
            resolved = await resolveRosterChampion(detected[0].id);
            championWriteBack = !!resolved;
          } else if (detected.length >= 2 || detection.isMultiChampion) {
            detectedMulti = true;
          }
        }
        const decision = evaluateAutoApproveEligibility(row, resolved, {
          minLength,
          excludeOldPatch,
        });
        if (!decision.eligible) {
          const reasonKey = decision.reason || 'other';
          skippedReasons[reasonKey] = (skippedReasons[reasonKey] || 0) + 1;

          // 複数チャンピオン記事で品質条件を満たすものは自動分解候補として記録（最大5件）。
          // 分解案の全件確認と実行は auto_decompose（SPEC 58 §3.6）で行う。
          if (
            (reasonKey === 'multi_champion_tag' || reasonKey === 'multiple_champions' || detectedMulti) &&
            multiCandidates.length < 5
          ) {
            const bodyLen = (row.content || row.raw_content || '').trim().length;
            const density = assessArticleDensity(row.content || row.raw_content || '', row.analysis_meta);
            const freshness = calculateFreshness(row.title || '', row.content || '', row.created_at);
            if (bodyLen >= minLength && density.level !== 'thin' && density.triage !== 'skip' && (!excludeOldPatch || !freshness.isOldPatch)) {
              multiCandidates.push({ id: row.id, title: row.title || '(無題)' });
            }
          }
          continue;
        }
        eligibleRows.push({ ...row, resolvedChampion: resolved, pass: decision.pass ?? 1, championWriteBack });
      }

      const totalEligible = eligibleRows.length;
      const passBreakdown = {
        pass1: eligibleRows.filter((r) => r.pass === 1).length,
        pass2: eligibleRows.filter((r) => r.pass === 2).length,
      };
      const championWriteBackCount = eligibleRows.filter((r) => r.championWriteBack).length;

      // 対象チャンピオン別の件数サマリー
      const champBreakdown: Record<string, number> = {};
      eligibleRows.forEach((r) => {
        champBreakdown[r.resolvedChampion] = (champBreakdown[r.resolvedChampion] || 0) + 1;
      });
      const topEligibleChampions = Object.entries(champBreakdown)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 5)
        .map(([name, count]) => `${name} (${count}件)`);

      if (isDryRun) {
        return NextResponse.json({
          success: true,
          dryRun: true,
          excludeOldPatch,
          totalEligible,
          passBreakdown,
          championWriteBackCount,
          multiCandidates,
          skippedReasons,
          topEligibleChampions,
          sample: eligibleRows.slice(0, 5).map((r) => ({
            id: r.id,
            title: r.title,
            champion: r.resolvedChampion,
            length: (r.content || '').length,
            pass: r.pass,
            championWriteBack: r.championWriteBack,
          })),
          // SPEC 58 §3.7: 実行するとどの記事がどのチャンプへ承認されるか全件確認できるようにする
          eligible: eligibleRows.map((r) => ({
            id: r.id,
            title: r.title || '(無題)',
            champion: r.resolvedChampion,
            length: (r.content || r.raw_content || '').trim().length,
            pass: r.pass,
            championWriteBack: r.championWriteBack,
          })),
        });
      }

      if (totalEligible === 0) {
        return NextResponse.json({
          success: true,
          processedCount: 0,
          remainingCount: 0,
          approvedItems: [],
          passBreakdown,
          championWriteBackCount,
          multiCandidates,
          skippedReasons,
          message: 'オートパスの安全基準（単一チャンプ特定・800字以上、または400字以上＋事実8件以上・現行パッチ相当）を満たす記事はありませんでした',
        });
      }

      // バッチ上限件数だけ承認実行
      const targetBatch = eligibleRows.slice(0, batchLimit);

      // 承認ステータス＋自動承認タグへ並列更新（個別タグを保持して付与。
      // 本文検出で特定した記事は champion 欄へ書き戻す）
      const approvedRows: any[] = (
        await Promise.all(
          targetBatch.map(async (row) => {
            const nextTags = withTags(row.tags, [AUTO_APPROVED_TAG]);
            const update: Record<string, any> = { review_status: 'approved', tags: nextTags };
            if (row.championWriteBack && row.resolvedChampion) update.champion = row.resolvedChampion;
            const { data: upRow, error: upErr } = await db
              .from('personal_knowledge')
              .update(update)
              .eq('id', row.id)
              .select('id, title, content, raw_content, champion, tags, source_url, reanalysis_of')
              .single();
            if (upErr) throw upErr;
            return upRow;
          })
        )
      ).filter(Boolean);

      // 再解析版の場合は旧版を履歴化
      const supersededRoots = approvedRows.map((r: any) => r.reanalysis_of).filter((v: any) => v != null);
      if (supersededRoots.length > 0) {
        const approvedIds = approvedRows.map((r: any) => r.id);
        const { data: olds } = await db
          .from('personal_knowledge')
          .select('id, tags')
          .or(`id.in.(${supersededRoots.join(',')}),reanalysis_of.in.(${supersededRoots.join(',')})`);
        await Promise.all(
          (olds || [])
            .filter((o: any) => !approvedIds.includes(o.id))
            .map((o: any) =>
              db.from('personal_knowledge').update({ tags: withTags(o.tags, SUPERSEDED_TAGS) }).eq('id', o.id)
            )
        );
      }

      // トラックA: チャンピオン教本統合（記事単位で knowledge_revisions.source_id 記録）
      const champResult = await integrateArticles(db, approvedRows);

      // トラックB, C, D を並行実行
      const factTasks = approvedRows.map(async (row) => {
        try {
          const champList = await resolveRosterChampions(row.champion);
          const articleText = row.content || row.raw_content || '';
          if (champList.length > 0 && articleText.length >= 100) {
            for (const champId of champList) {
              await executeChampionFactsMerge(db, champId, row.title || '(無題)', articleText, row.id);
            }
          }
        } catch {}
      });

      const laneTasks = approvedRows.map(async (row) => {
        try {
          const detection = await detectArticleLane({
            title: row.title,
            content: row.content,
            tags: row.tags,
            champion: row.champion,
          });
          if (detection.isLaneMacro) {
            await mergeArticleToLaneGuide(db, detection.lane, row);
          }
        } catch {}
      });

      const matchupTasks = approvedRows.map(async (row) => {
        try {
          const champList = await resolveRosterChampions(row.champion);
          const myChamp = champList[0];
          if (!myChamp) return;
          const detection = await detectArticleMatchup({
            title: row.title,
            content: row.content,
            tags: row.tags,
            champion: myChamp,
          });
          if (detection.isMatchup && detection.enemyChampion) {
            const lane = (await detectArticleLane({ title: row.title, content: row.content, champion: myChamp })).lane;
            await integrateMatchupArticle({
              myChampion: myChamp,
              enemyChampion: detection.enemyChampion,
              title: row.title || '(無題)',
              content: row.content || '',
              lane,
              sourceUrl: row.source_url,
            });
          }
        } catch {}
      });

      const timeoutPromise = new Promise((resolve) => setTimeout(resolve, 8000));
      await Promise.race([
        Promise.allSettled([...factTasks, ...laneTasks, ...matchupTasks]),
        timeoutPromise,
      ]);

      invalidateReviewCache();

      const batchById = new Map(targetBatch.map((r: any) => [r.id, r]));
      const approvedItems = await Promise.all(
        approvedRows.map(async (r: any) => {
          const champId = r.champion ? await resolveRosterChampion(r.champion) : null;
          const championNameJa = champId ? await getChampionNameJa(champId) : (r.champion || '不明');
          const batchRow = batchById.get(r.id);
          return {
            id: r.id,
            title: r.title || '(無題)',
            champion: champId || r.champion || '',
            championNameJa,
            source_url: r.source_url || null,
            // SPEC 58 §3.7: どのパスで・書き戻しがあったかまで結果に残す
            pass: batchRow?.pass ?? null,
            championWriteBack: !!batchRow?.championWriteBack,
          };
        })
      );

      const remainingCount = totalEligible - targetBatch.length;
      return NextResponse.json({
        success: true,
        processedCount: targetBatch.length,
        remainingCount,
        integratedChampions: champResult.integrated.length,
        approvedItems,
        passBreakdown,
        championWriteBackCount,
        multiCandidates,
        skippedReasons,
        message: `⚡ ${targetBatch.length}件の良質記事を自動承認して教本へ統合しました（残り対象: ${remainingCount}件）`,
      });
    }

    // ──────────────────────────────────────────
    // 0-C. 自動アーカイブ（SPEC 58 §3.4）: 作成90日超かつ（triage=skip または旧パッチ）を
    // 行を消さずに rejected＋タグ化する。dryRun既定、実行は dryRun:false 明示のみ。
    // ──────────────────────────────────────────
    if (action === 'auto_archive') {
      const isDryRun = body.dryRun !== false;
      const batchLimit = typeof body.limit === 'number' ? Math.min(100, Math.max(1, body.limit)) : 30;
      const minAgeDays = typeof body.minAgeDays === 'number' ? Math.max(0, body.minAgeDays) : AUTO_ARCHIVE_MIN_AGE_DAYS;

      const { data: pendingRows, error: fetchErr } = await db
        .from('personal_knowledge')
        .select('id, title, content, raw_content, champion, tags, source_url, reanalysis_of, is_atomic, analysis_meta, created_at')
        .eq('review_status', 'pending')
        .order('created_at', { ascending: true })
        .limit(1000);
      if (fetchErr) throw fetchErr;

      const draftOriginalIds = draftOriginalIdSet(pendingRows || []);
      const runningReanalysisIds = await fetchRunningReanalysisIds(db);

      const eligibleRows: any[] = [];
      const skippedReasons: Record<string, number> = {};
      for (const row of pendingRows || []) {
        const exclusion = backlogExclusionReason(row, draftOriginalIds, runningReanalysisIds);
        if (exclusion) {
          skippedReasons[exclusion] = (skippedReasons[exclusion] || 0) + 1;
          continue;
        }
        const decision = evaluateAutoArchiveEligibility(row, { minAgeDays });
        if (!decision.eligible) {
          const reasonKey = decision.skipReason || 'other';
          skippedReasons[reasonKey] = (skippedReasons[reasonKey] || 0) + 1;
          continue;
        }
        eligibleRows.push({ ...row, archiveReasons: decision.reasons, ageDays: decision.ageDays });
      }

      const totalEligible = eligibleRows.length;
      const reasonBreakdown = {
        triageSkipOnly: eligibleRows.filter((r) => r.archiveReasons.length === 1 && r.archiveReasons[0] === 'triage_skip').length,
        oldPatchOnly: eligibleRows.filter((r) => r.archiveReasons.length === 1 && r.archiveReasons[0] === 'old_patch').length,
        both: eligibleRows.filter((r) => r.archiveReasons.length >= 2).length,
        // SPEC 63: 別ゲームは日数問わず対象
        otherGame: eligibleRows.filter((r) => r.archiveReasons.includes('other_game')).length,
      };
      const sample = eligibleRows.slice(0, 5).map((r) => ({
        id: r.id,
        title: r.title || '(無題)',
        ageDays: r.ageDays,
        reasons: r.archiveReasons,
      }));
      // SPEC 58 §3.7: 対象全件（どの記事がなぜアーカイブされるか）を返す
      const eligible = eligibleRows.map((r) => ({
        id: r.id,
        title: r.title || '(無題)',
        champion: r.champion || '',
        ageDays: r.ageDays,
        reasons: r.archiveReasons,
      }));

      if (isDryRun) {
        return NextResponse.json({
          success: true,
          dryRun: true,
          minAgeDays,
          totalEligible,
          reasonBreakdown,
          skippedReasons,
          sample,
          eligible,
        });
      }

      if (totalEligible === 0) {
        return NextResponse.json({
          success: true,
          processedCount: 0,
          remainingCount: 0,
          reasonBreakdown,
          skippedReasons,
          sample,
          message: `自動アーカイブ対象（作成${minAgeDays}日超かつ見送り候補または旧パッチ）はありませんでした`,
        });
      }

      const targetBatch = eligibleRows.slice(0, batchLimit);
      await Promise.all(
        targetBatch.map(async (row) => {
          const reasonTags = row.archiveReasons.map((r: string) => ARCHIVE_REASON_TAGS[r as keyof typeof ARCHIVE_REASON_TAGS]);
          const { error: upErr } = await db
            .from('personal_knowledge')
            .update({ review_status: 'rejected', tags: withTags(row.tags, [AUTO_ARCHIVED_TAG, ...reasonTags]) })
            .eq('id', row.id)
            .eq('review_status', 'pending');
          if (upErr) throw upErr;
        })
      );
      invalidateReviewCache();

      const remainingCount = totalEligible - targetBatch.length;
      return NextResponse.json({
        success: true,
        processedCount: targetBatch.length,
        remainingCount,
        reasonBreakdown,
        skippedReasons,
        sample,
        // SPEC 58 §3.7: 実際にアーカイブした記事の明細
        archivedItems: targetBatch.map((r: any) => ({
          id: r.id,
          title: r.title || '(無題)',
          champion: r.champion || '',
          ageDays: r.ageDays,
          reasons: r.archiveReasons,
        })),
        message: `🗄️ ${targetBatch.length}件をアーカイブしました（行は残し、復元可能。残り対象: ${remainingCount}件）`,
      });
    }

    // 自動アーカイブの復元（SPEC 58 §3.4）: __AUTO_ARCHIVED__ 付き rejected だけを pending に戻す
    if (action === 'restore_archive') {
      const rawIds = Array.isArray(body.ids) ? body.ids : body.id != null ? [body.id] : [];
      const ids = Array.from(new Set(rawIds.map((v: any) => Number(v)).filter((n: number) => Number.isFinite(n) && n > 0)));
      if (ids.length === 0) {
        return NextResponse.json({ error: '復元対象の記事IDが必要です' }, { status: 400 });
      }
      const { data: rows, error: fetchErr } = await db
        .from('personal_knowledge')
        .select('id, title, tags, review_status')
        .in('id', ids);
      if (fetchErr) throw fetchErr;

      const archiveTags = new Set<string>([AUTO_ARCHIVED_TAG, ...Object.values(ARCHIVE_REASON_TAGS)]);
      const targets = (rows || []).filter(
        (r: any) => r.review_status === 'rejected' && Array.isArray(r.tags) && r.tags.includes(AUTO_ARCHIVED_TAG)
      );
      await Promise.all(
        targets.map(async (row: any) => {
          const nextTags = (Array.isArray(row.tags) ? row.tags : []).filter((t: string) => !archiveTags.has(t));
          const { error: upErr } = await db
            .from('personal_knowledge')
            .update({ review_status: 'pending', tags: nextTags })
            .eq('id', row.id)
            .eq('review_status', 'rejected');
          if (upErr) throw upErr;
        })
      );
      invalidateReviewCache();

      return NextResponse.json({
        success: true,
        restoredCount: targets.length,
        skippedCount: ids.length - targets.length,
        restoredIds: targets.map((r: any) => r.id),
        // SPEC 58 §3.7: 復元できた記事と、できなかったID
        restoredItems: targets.map((r: any) => ({ id: r.id, title: r.title || '(無題)' })),
        skippedIds: ids.filter((id) => !targets.some((r: any) => r.id === id)),
        message: targets.length > 0
          ? `↩ ${targets.length}件をアーカイブから承認待ちへ戻しました`
          : '復元できる記事がありませんでした（自動アーカイブ済みの記事IDを指定してください）',
      });
    }


  return null;
}
