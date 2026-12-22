/**
 * VOD解析実行パイプライン（Phase 1 -> Phase 2 -> Phase 3a KnowledgeCard）
 * vodChunker.ts（チャンク分割・Budget Cap）と vodPhase2.ts（誤訳補正プロンプト・境界重複統合）を接続する。
 */

import {
  normalizeSubtitleSegments,
  splitVodIntoChunks,
  selectChunksForProcessing,
  type VodChunk,
  type ChunkProgressRecord,
  type BudgetSelectionResult,
} from './vodChunker';
import {
  buildVodPhase2ExtractionPrompt,
  mergeBoundaryDuplicateInsights,
  type ExtractedVodInsight,
  type MergedVodInsight,
  type VodPromptContext,
} from './vodPhase2';
import { computeEffectiveScore, type KnowledgeCard } from './knowledgeCard';

export type ChunkInsightExtractor = (
  chunk: VodChunk,
  prompt: string
) => Promise<ExtractedVodInsight[]>;

export interface VodPipelineResult {
  videoId: string;
  budget: BudgetSelectionResult;
  rawInsights: ExtractedVodInsight[];
  mergedInsights: MergedVodInsight[];
  knowledgeCards: KnowledgeCard[];
  progressRecords: ChunkProgressRecord[];
}

/**
 * MergedVodInsight を KnowledgeCard へ変換する
 */
export function toKnowledgeCard(
  insight: MergedVodInsight,
  nowIso: string = new Date().toISOString()
): KnowledgeCard {
  const baseMetrics = {
    confidenceScore: insight.confidenceScore,
    helpfulCount: 0,
    missCount: 0,
    knownCount: 0,
    recurrenceBeforeRate: null,
    recurrenceAfterRate: null,
  };
  const timePhase =
    insight.timestampSec < 840 ? 'early' : insight.timestampSec < 1500 ? 'mid' : 'late';

  return {
    id: `kc-${insight.id}`,
    category: insight.category,
    championId: insight.championId,
    enemyChampionId: insight.enemyChampionId,
    role: insight.role,
    situationTag: insight.situationTag,
    targetEntities: insight.targetEntities,
    timePhase,
    ruleSummary: insight.ruleSummary,
    condition: insight.condition,
    exception: insight.exception,
    actionTrigger: insight.actionTrigger,
    source: {
      videoId: insight.videoId,
      timestampSec: insight.timestampSec,
      timestampLabel: insight.timestampLabel,
      originalQuote: insight.originalQuote,
      translatedQuote: insight.translatedQuote,
    },
    metrics: {
      ...baseMetrics,
      effectiveScore: computeEffectiveScore(baseMetrics),
    },
    status: 'active',
    updatedAt: nowIso,
  };
}

/**
 * VOD解析実行経路:
 * 1. 字幕正規化 -> チャンク分割 -> 複合シグナル足切り & Budget Cap（Phase 1）
 * 2. 選定チャンクごとに Phase 2 誤訳補正プロンプト構築 -> 抽出実行
 * 3. 境界重複統合（Phase 2） -> KnowledgeCard 変換（Phase 3a）
 */
export async function runVodAnalysisPipeline(params: {
  videoId: string;
  rawSegments: Array<{ startSec: number; originalText: string; translatedText?: string }>;
  totalDurationSec?: number;
  progressMap?: Record<string, ChunkProgressRecord>;
  budgetCap?: number;
  context?: VodPromptContext;
  extractChunk: ChunkInsightExtractor;
  nowIso?: string;
}): Promise<VodPipelineResult> {
  const nowIso = params.nowIso ?? new Date().toISOString();
  const segments = normalizeSubtitleSegments(params.rawSegments);
  const totalDurationSec =
    params.totalDurationSec ??
    (segments.length > 0 ? segments[segments.length - 1].startSec + 1 : 0);
  const chunks = splitVodIntoChunks(segments, totalDurationSec);
  const budget = selectChunksForProcessing(
    chunks,
    params.progressMap ?? {},
    totalDurationSec,
    params.budgetCap
  );

  const progressRecords: ChunkProgressRecord[] = budget.skipped.map(({ chunk, auditLog }) => ({
    videoId: params.videoId,
    chunkId: chunk.chunkId,
    status: 'skipped',
    auditLog,
    updatedAt: nowIso,
  }));

  const rawInsights: ExtractedVodInsight[] = [];
  for (const { chunk } of budget.selected) {
    const prompt = buildVodPhase2ExtractionPrompt(chunk, params.context ?? {});
    try {
      const extracted = await params.extractChunk(chunk, prompt);
      rawInsights.push(...extracted);
      progressRecords.push({
        videoId: params.videoId,
        chunkId: chunk.chunkId,
        status: 'completed',
        updatedAt: nowIso,
      });
    } catch (err) {
      progressRecords.push({
        videoId: params.videoId,
        chunkId: chunk.chunkId,
        status: 'failed',
        errorMessage: err instanceof Error ? err.message : String(err),
        updatedAt: nowIso,
      });
    }
  }

  const mergedInsights = mergeBoundaryDuplicateInsights(rawInsights);
  const knowledgeCards = mergedInsights.map((m) => toKnowledgeCard(m, nowIso));

  return {
    videoId: params.videoId,
    budget,
    rawInsights,
    mergedInsights,
    knowledgeCards,
    progressRecords,
  };
}
