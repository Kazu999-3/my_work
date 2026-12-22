/**
 * VOD解析再設計 SPEC Phase 1: 長時間チャンク分割・原文字幕+翻訳字幕基盤・複合シグナル足切り・Budget Cap
 */

export const VOD_CHUNK_DURATION_SEC = 1800; // 30分
export const VOD_CHUNK_OVERLAP_SEC = 120; // 前後2分オーバーラップ
export const VOD_BUDGET_CAP_CHUNKS = 4; // 1動画1実行あたり最大4チャンク（2時間分相当）
export const VOD_SHORT_VIDEO_THRESHOLD_SEC = 3600; // 1時間未満は単一チャンク互換
export const VOD_MAX_CHUNK_CHARS = 24000; // 1チャンク入力上限の安全弁

export interface SubtitleSegment {
  startSec: number;
  startTime: string; // "MM:SS" or "HH:MM:SS"
  originalText: string;
  translatedText?: string;
}

export interface VodChunk {
  chunkId: string;
  index: number;
  startSec: number;
  endSec: number;
  windowStartSec: number;
  windowEndSec: number;
  segments: SubtitleSegment[];
}

export type SkipReasonCode =
  | 'LOW_CAUSAL_SIGNAL'
  | 'SHORT_UTTERANCE_ONLY'
  | 'SILENCE_OR_QUEUE';

export interface ChunkSignalScore {
  causalScore: number;
  densityScore: number;
  timeBaselineScore: number;
  totalScore: number;
}

export interface ChunkAuditLog {
  reasonCode: SkipReasonCode;
  scoreBreakdown: ChunkSignalScore;
  representativeTime: string;
  snippet: string; // 先頭100〜150字
}

export type ChunkStatus = 'pending' | 'completed' | 'skipped' | 'failed';

export interface ChunkProgressRecord {
  videoId: string;
  chunkId: string;
  status: ChunkStatus;
  auditLog?: ChunkAuditLog;
  updatedAt: string;
  errorMessage?: string;
}

export interface ChunkEvaluationResult {
  passed: boolean;
  score: ChunkSignalScore;
  auditLog?: ChunkAuditLog;
}

export interface BudgetSelectionResult {
  selected: Array<{ chunk: VodChunk; score: ChunkSignalScore }>;
  skipped: Array<{ chunk: VodChunk; auditLog: ChunkAuditLog }>;
  remainingPendingCount: number;
  budgetPaused: boolean;
}

const CAUSAL_PATTERNS_EN = /\b(because|if|so that|need to|have to|should|reason|when|unless|instead|therefore|since)\b/gi;
const CAUSAL_PATTERNS_JA = /(なぜなら|だから|なので|場合は|なら|すべき|必要|理由|意識|判断|選択|対策|有利|不利)/g;

/**
 * 秒数を MM:SS または HH:MM:SS 形式にフォーマットする
 */
export function formatTimestamp(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${pad(h)}:${pad(m)}:${pad(rem)}` : `${pad(m)}:${pad(rem)}`;
}

/**
 * 字幕セグメント配列を正規化する（原文字幕＋翻訳字幕の併記基盤）
 */
export function normalizeSubtitleSegments(
  rawSegments: Array<{
    startSec: number;
    originalText: string;
    translatedText?: string;
  }>
): SubtitleSegment[] {
  return rawSegments
    .filter((seg) => Number.isFinite(seg.startSec) && seg.startSec >= 0)
    .map((seg) => ({
      startSec: seg.startSec,
      startTime: formatTimestamp(seg.startSec),
      originalText: (seg.originalText || '').trim(),
      translatedText: seg.translatedText ? seg.translatedText.trim() : undefined,
    }))
    .filter((seg) => seg.originalText.length > 0 || (seg.translatedText && seg.translatedText.length > 0))
    .sort((a, b) => a.startSec - b.startSec);
}

/**
 * 動画をチャンク分割する（1時間未満は単一チャンク互換、1時間以上は30分＋前後2分オーバーラップ）
 */
export function splitVodIntoChunks(
  segments: SubtitleSegment[],
  totalDurationSec: number
): VodChunk[] {
  const safeDuration = Math.max(
    totalDurationSec,
    segments.length > 0 ? segments[segments.length - 1].startSec + 1 : 0
  );

  // 1時間未満は既存フロー互換の単一チャンク
  if (safeDuration < VOD_SHORT_VIDEO_THRESHOLD_SEC) {
    return [
      {
        chunkId: 'chunk-1',
        index: 1,
        startSec: 0,
        endSec: safeDuration,
        windowStartSec: 0,
        windowEndSec: safeDuration,
        segments: [...segments],
      },
    ];
  }

  const chunks: VodChunk[] = [];
  const count = Math.ceil(safeDuration / VOD_CHUNK_DURATION_SEC);

  for (let i = 0; i < count; i++) {
    const startSec = i * VOD_CHUNK_DURATION_SEC;
    const endSec = Math.min(safeDuration, (i + 1) * VOD_CHUNK_DURATION_SEC);
    const windowStartSec = Math.max(0, startSec - VOD_CHUNK_OVERLAP_SEC);
    const windowEndSec = Math.min(safeDuration, endSec + VOD_CHUNK_OVERLAP_SEC);

    const chunkSegments = segments.filter(
      (s) => s.startSec >= windowStartSec && s.startSec < windowEndSec
    );

    chunks.push({
      chunkId: `chunk-${i + 1}`,
      index: i + 1,
      startSec,
      endSec,
      windowStartSec,
      windowEndSec,
      segments: chunkSegments,
    });
  }

  return chunks;
}

/**
 * チャンクの複合シグナルを評価し、ローカル足切り（下位除外）を行う
 */
export function evaluateChunkSignal(
  chunk: VodChunk,
  totalDurationSec: number
): ChunkEvaluationResult {
  const segs = chunk.segments;
  const combinedText = segs
    .map((s) => `${s.originalText} ${s.translatedText || ''}`.trim())
    .join(' ');

  // 1. 因果・条件構文の出現（原文＋翻訳文）
  const enMatches = combinedText.match(CAUSAL_PATTERNS_EN)?.length || 0;
  const jaMatches = combinedText.match(CAUSAL_PATTERNS_JA)?.length || 0;
  const causalScore = enMatches * 2 + jaMatches * 2;

  // 2. 連続発話・説明密度（15文字以上の実質発話数と平均文字数）
  const substantiveSegs = segs.filter(
    (s) => Math.max(s.originalText.length, s.translatedText?.length || 0) >= 15
  );
  const densityScore = substantiveSegs.length;

  // 3. 時間帯ベースライン（序盤0〜5分、終盤に下駄）
  let timeBaselineScore = 0;
  if (chunk.startSec < 300) {
    timeBaselineScore += 4;
  }
  if (totalDurationSec >= VOD_SHORT_VIDEO_THRESHOLD_SEC && chunk.endSec >= totalDurationSec - 300) {
    timeBaselineScore += 3;
  }

  const totalScore = causalScore + densityScore + timeBaselineScore;

  // 足切り判定
  let reasonCode: SkipReasonCode | null = null;
  if (segs.length < 3 || combinedText.trim().length < 60) {
    reasonCode = 'SILENCE_OR_QUEUE';
  } else if (substantiveSegs.length < 2) {
    reasonCode = 'SHORT_UTTERANCE_ONLY';
  } else if (causalScore === 0 && totalScore < 8) {
    reasonCode = 'LOW_CAUSAL_SIGNAL';
  }

  const score: ChunkSignalScore = {
    causalScore,
    densityScore,
    timeBaselineScore,
    totalScore,
  };

  if (reasonCode) {
    const firstSeg = segs[0];
    const snippetSource = firstSeg
      ? (firstSeg.translatedText || firstSeg.originalText)
      : '';
    const snippet = snippetSource.slice(0, 140);
    return {
      passed: false,
      score,
      auditLog: {
        reasonCode,
        scoreBreakdown: score,
        representativeTime: firstSeg ? firstSeg.startTime : formatTimestamp(chunk.startSec),
        snippet,
      },
    };
  }

  return { passed: true, score };
}

/**
 * 途中再開・足切り・Budget Cap（最大4チャンク）を適用して処理対象チャンクを選択する
 */
export function selectChunksForProcessing(
  chunks: VodChunk[],
  progressMap: Record<string, ChunkProgressRecord>,
  totalDurationSec: number,
  budgetCap: number = VOD_BUDGET_CAP_CHUNKS
): BudgetSelectionResult {
  const passedList: Array<{ chunk: VodChunk; score: ChunkSignalScore }> = [];
  const skippedList: Array<{ chunk: VodChunk; auditLog: ChunkAuditLog }> = [];

  for (const chunk of chunks) {
    const existing = progressMap[chunk.chunkId];
    // すでに completed または skipped のものはスキップ（救済時は pending に戻るため対象になる）
    if (existing && (existing.status === 'completed' || existing.status === 'skipped')) {
      continue;
    }

    const evalResult = evaluateChunkSignal(chunk, totalDurationSec);
    if (evalResult.passed) {
      passedList.push({ chunk, score: evalResult.score });
    } else if (evalResult.auditLog) {
      skippedList.push({ chunk, auditLog: evalResult.auditLog });
    }
  }

  // 複合シグナルスコアが高い順に優先処理
  passedList.sort((a, b) => {
    if (b.score.totalScore !== a.score.totalScore) {
      return b.score.totalScore - a.score.totalScore;
    }
    return a.chunk.index - b.chunk.index;
  });

  const cap = Math.max(1, budgetCap);
  const selected = passedList.slice(0, cap);
  const remainingPendingCount = Math.max(0, passedList.length - selected.length);

  return {
    selected,
    skipped: skippedList,
    remainingPendingCount,
    budgetPaused: remainingPendingCount > 0,
  };
}
