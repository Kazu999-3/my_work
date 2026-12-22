/**
 * Pilot VOD解析再設計 Phase 2:
 * - 誤訳補正・3カテゴリ分解プロンプト構築
 * - situation_tag 固定10語彙
 * - 境界重複統合（オーバーラップ2分での二重抽出対策）
 * - 承認・却下ログ基盤
 */

import type { VodChunk } from './vodChunker';

export const KNOWLEDGE_CATEGORIES = ['build', 'matchup', 'decision_reason'] as const;
export type KnowledgeCategory = (typeof KNOWLEDGE_CATEGORIES)[number];

export const SITUATION_TAGS = [
  'early_death',
  'rapid_death',
  'gank_response',
  'wave_management',
  'object_setup',
  'tempo_conversion',
  'teamfight_positioning',
  'build_choice',
  'matchup_trade',
  'macro_rotation',
] as const;
export type SituationTag = (typeof SITUATION_TAGS)[number];

export function isValidSituationTag(tag: string): tag is SituationTag {
  return (SITUATION_TAGS as readonly string[]).includes(tag);
}

export function isValidKnowledgeCategory(category: string): category is KnowledgeCategory {
  return (KNOWLEDGE_CATEGORIES as readonly string[]).includes(category);
}

export interface ProposedTagCandidate {
  tag: string;
  reason: string;
}

export interface ExtractedVodInsight {
  id: string;
  videoId: string;
  chunkId: string;
  category: KnowledgeCategory;
  championId: string;
  enemyChampionId: string | null;
  role: 'TOP' | 'JUNGLE' | 'MID' | 'ADC' | 'SUP';
  situationTag: SituationTag;
  targetEntities: string[];
  timestampSec: number;
  timestampLabel: string;
  ruleSummary: string;
  condition: string;
  exception: string | null;
  actionTrigger: string;
  originalQuote?: string;
  translatedQuote?: string;
  confidenceScore: number;
  proposedTag?: ProposedTagCandidate;
}

export interface MergedVodInsight extends ExtractedVodInsight {
  mergedFromIds: string[];
  supplementalConditions: string[];
}

export interface VodPromptContext {
  championId?: string;
  enemyChampionId?: string | null;
  role?: 'TOP' | 'JUNGLE' | 'MID' | 'ADC' | 'SUP';
}

/**
 * Stage 2: 原文字幕＋翻訳字幕の突合による誤訳補正・3カテゴリ分解プロンプトを構築する
 */
export function buildVodPhase2ExtractionPrompt(
  chunk: VodChunk,
  context: VodPromptContext = {}
): string {
  const subtitleLines = chunk.segments
    .map((seg) => {
      const translated = seg.translatedText ? ` | JA: ${seg.translatedText}` : '';
      return `[${seg.startTime}] ORIG: ${seg.originalText}${translated}`;
    })
    .join('\n');

  return [
    'あなたはLoLコーチング動画の解析エキスパートです。',
    '以下の字幕（ORIG: 原文 / JA: 翻訳文）を読み、翻訳文の誤訳・LoL専門用語のズレを原文から補正した上で、実戦で再現可能な知見を抽出してください。',
    '',
    `対象コンテキスト: champion=${context.championId ?? 'auto'}, enemy=${context.enemyChampionId ?? 'none'}, role=${context.role ?? 'auto'}`,
    '',
    '【抽出カテゴリ（3軸のみ）】',
    '- build: アイテム/ルーン選択とその採用条件・理由',
    '- matchup: 対面チャンピオンとの有利不利、レベル帯別・ウェーブ別の立ち回り',
    '- decision_reason: ガンク・オブジェクト・リコール・ファイト等の判断基準（「なぜそうしたか」）',
    '',
    '【situation_tag（以下の10語彙のみ使用可・根拠がない場合は付与禁止）】',
    SITUATION_TAGS.join(', '),
    '',
    '【新概念がある場合】',
    '上記10語彙に収まらない新メタ概念がある場合のみ、proposedTag: { tag, reason } を別枠で提案してください。',
    '',
    '【字幕データ】',
    subtitleLines,
  ].join('\n');
}

function normalizeEntityKey(entity: string): string {
  return entity.trim().toLowerCase().replace(/\s+/g, '_');
}

function hasEntityOverlap(a: string[], b: string[]): boolean {
  if (a.length === 0 || b.length === 0) return false;
  const setA = new Set(a.map(normalizeEntityKey));
  return b.some((item) => setA.has(normalizeEntityKey(item)));
}

function computeDetailRichness(insight: ExtractedVodInsight): number {
  let score = 0;
  score += insight.condition.trim().length;
  score += insight.exception ? insight.exception.trim().length + 20 : 0;
  score += insight.ruleSummary.trim().length * 0.5;
  score += insight.targetEntities.length * 10;
  return score;
}

/**
 * 境界重複判定（追加APIコスト0の決定論的ルール）
 * 同一動画内で「カテゴリ一致 ＋ 代表時刻差120秒以内 ＋ 主張の核が同一」の場合に重複とみなす。
 */
export function isBoundaryDuplicate(a: ExtractedVodInsight, b: ExtractedVodInsight): boolean {
  if (a.videoId !== b.videoId) return false;
  if (a.category !== b.category) return false;

  const timeDiff = Math.abs(a.timestampSec - b.timestampSec);
  if (timeDiff > 120) return false;

  if (a.situationTag !== b.situationTag) return false;

  // target_entities が両方ある場合は1つ以上重複で一致、片方が空の場合は時刻差60秒以内でフォールバック
  if (a.targetEntities.length > 0 && b.targetEntities.length > 0) {
    return hasEntityOverlap(a.targetEntities, b.targetEntities);
  }
  return timeDiff <= 60;
}

/**
 * 境界重複知見を統合する。
 * 情報量（条件分岐や根拠の具体性）が濃い方を正として採用し、片方にしかない補足条件をマージする。
 * 同等の場合は代表時刻が早い方を採用する。
 */
export function mergeBoundaryDuplicateInsights(
  insights: ExtractedVodInsight[]
): MergedVodInsight[] {
  const sorted = [...insights].sort((a, b) => a.timestampSec - b.timestampSec);
  const merged: MergedVodInsight[] = [];

  for (const item of sorted) {
    const matchIndex = merged.findIndex((existing) => isBoundaryDuplicate(existing, item));
    if (matchIndex === -1) {
      merged.push({
        ...item,
        mergedFromIds: [item.id],
        supplementalConditions: [],
      });
      continue;
    }

    const existing = merged[matchIndex];
    const existingRichness = computeDetailRichness(existing);
    const itemRichness = computeDetailRichness(item);

    const preferItem =
      itemRichness > existingRichness ||
      (itemRichness === existingRichness && item.timestampSec < existing.timestampSec);

    const primary = preferItem ? item : existing;
    const secondary = preferItem ? existing : item;

    const supplementalConditions = new Set<string>(existing.supplementalConditions);
    if (secondary.condition && secondary.condition !== primary.condition) {
      supplementalConditions.add(secondary.condition);
    }
    if (secondary.exception && secondary.exception !== primary.exception) {
      supplementalConditions.add(`例外: ${secondary.exception}`);
    }

    const mergedEntities = Array.from(
      new Set([...primary.targetEntities, ...secondary.targetEntities])
    );

    merged[matchIndex] = {
      ...primary,
      targetEntities: mergedEntities,
      exception: primary.exception ?? secondary.exception,
      confidenceScore: Math.max(primary.confidenceScore, secondary.confidenceScore),
      mergedFromIds: Array.from(new Set([...existing.mergedFromIds, item.id])),
      supplementalConditions: Array.from(supplementalConditions),
    };
  }

  return merged;
}

// --- 承認・却下ログ基盤 ---

export type InsightReviewDecision = 'approved' | 'rejected';

export interface InsightReviewLog {
  id: string;
  insightId: string;
  videoId: string;
  category: KnowledgeCategory;
  situationTag: SituationTag;
  confidenceScore: number;
  decision: InsightReviewDecision;
  reason?: string;
  reviewedAt: string;
}

export interface ReviewLogSummary {
  totalCount: number;
  approvedCount: number;
  rejectedCount: number;
  approvalRate: number;
  readyForThresholdTuning: boolean;
  bySituationTag: Record<string, { approved: number; rejected: number }>;
}

/**
 * 承認・却下ログを集計し、品質ゲート閾値調整の準備が整ったか（30件以上）を判定する
 */
export function summarizeReviewLogs(logs: InsightReviewLog[]): ReviewLogSummary {
  let approvedCount = 0;
  let rejectedCount = 0;
  const bySituationTag: Record<string, { approved: number; rejected: number }> = {};

  for (const log of logs) {
    if (!bySituationTag[log.situationTag]) {
      bySituationTag[log.situationTag] = { approved: 0, rejected: 0 };
    }
    if (log.decision === 'approved') {
      approvedCount += 1;
      bySituationTag[log.situationTag].approved += 1;
    } else {
      rejectedCount += 1;
      bySituationTag[log.situationTag].rejected += 1;
    }
  }

  const totalCount = logs.length;
  return {
    totalCount,
    approvedCount,
    rejectedCount,
    approvalRate: totalCount > 0 ? approvedCount / totalCount : 0,
    readyForThresholdTuning: totalCount >= 30,
    bySituationTag,
  };
}
