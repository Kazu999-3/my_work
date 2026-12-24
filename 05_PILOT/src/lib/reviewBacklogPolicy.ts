// 承認滞留解消の判定ポリシー（SPEC 58）。
// 自動アーカイブの対象判定と、優先度ソートの合成スコアを純粋関数で持つ。
// 実行（DB更新）は route.ts 側。ここでは数値根拠のある決定的判定だけを行う。

import { assessArticleDensity, detectIsShortVideo } from './articleDensity';
import { calculateFreshness } from './patchFreshness';

export const AUTO_ARCHIVED_TAG = '__AUTO_ARCHIVED__';
export const ARCHIVE_REASON_TAGS = {
  triage_skip: '__ARCHIVE_REASON_TRIAGE_SKIP__',
  old_patch: '__ARCHIVE_REASON_OLD_PATCH__',
} as const;
export type ArchiveReason = keyof typeof ARCHIVE_REASON_TAGS;

/** 自動アーカイブの対象になる経過日数の下限（作成からこの日数を超えたもの） */
export const AUTO_ARCHIVE_MIN_AGE_DAYS = 90;

const SUPERSEDED_TAGS = ['__DELETED__', '__SUPERSEDED__', '__DECOMPOSED__'];

export interface ArchiveCandidate {
  id: number;
  title?: string | null;
  content?: string | null;
  raw_content?: string | null;
  tags?: string[] | null;
  is_atomic?: boolean | null;
  source_url?: string | null;
  analysis_meta?: any;
  created_at?: string | null;
}

export interface ArchiveDecision {
  eligible: boolean;
  /** 対象になった理由（eligible のとき1つ以上） */
  reasons: ArchiveReason[];
  /** 対象外の理由キー（skippedReasons 集計用） */
  skipReason?: string;
  ageDays: number;
}

export function ageDaysFrom(createdAt: string | null | undefined, now: Date = new Date()): number {
  if (!createdAt) return 0;
  const t = new Date(createdAt).getTime();
  if (!Number.isFinite(t)) return 0;
  return Math.max(0, Math.floor((now.getTime() - t) / (24 * 3600 * 1000)));
}

/**
 * 自動アーカイブ対象の判定（SPEC 58 §3.4）。
 * 対象: 作成から90日超 かつ（triage=skip または 旧パッチ）。
 * 分割知見（is_atomic）・削除/旧版/分解済みタグ・アーカイブ済みは対象外。
 * 再解析進行中・再解析版のある元記事の除外は route.ts 側で行う（DB状態が要るため）。
 */
export function evaluateAutoArchiveEligibility(
  row: ArchiveCandidate | null | undefined,
  options: { now?: Date; minAgeDays?: number; currentCalendarPatch?: string } = {}
): ArchiveDecision {
  const now = options.now ?? new Date();
  if (!row) return { eligible: false, reasons: [], skipReason: 'empty_row', ageDays: 0 };
  const ageDays = ageDaysFrom(row.created_at, now);
  const tags = Array.isArray(row.tags) ? row.tags : [];
  if (tags.some((t) => SUPERSEDED_TAGS.includes(t))) {
    return { eligible: false, reasons: [], skipReason: 'superseded_or_deleted', ageDays };
  }
  if (tags.includes(AUTO_ARCHIVED_TAG)) {
    return { eligible: false, reasons: [], skipReason: 'already_archived', ageDays };
  }
  if (row.is_atomic) {
    return { eligible: false, reasons: [], skipReason: 'atomic_item', ageDays };
  }
  const minAgeDays = typeof options.minAgeDays === 'number' ? options.minAgeDays : AUTO_ARCHIVE_MIN_AGE_DAYS;
  if (ageDays <= minAgeDays) {
    return { eligible: false, reasons: [], skipReason: 'not_old_enough', ageDays };
  }

  const body = row.content || row.raw_content || '';
  const isShort = detectIsShortVideo({
    source_url: row.source_url,
    tags: row.tags,
    title: row.title,
    analysis_meta: row.analysis_meta,
  });
  const density = assessArticleDensity(body, row.analysis_meta, { isShort, isAtomic: !!row.is_atomic });
  const freshness = calculateFreshness(row.title || '', body, row.created_at, options.currentCalendarPatch);

  const reasons: ArchiveReason[] = [];
  if (density.triage === 'skip') reasons.push('triage_skip');
  if (freshness.isOldPatch) reasons.push('old_patch');
  if (reasons.length === 0) {
    return { eligible: false, reasons: [], skipReason: 'no_archive_reason', ageDays };
  }
  return { eligible: true, reasons, ageDays };
}

/**
 * 優先度ソート（GET sort=priority、SPEC 58 §3.5）の合成スコア。大きいほど先に見る。
 * triage（approve 300 / check 150 / skip 0）＞ 鮮度（fresh 100 / moderate 50 / stale 0）
 * ＞ 経過日数（上限40。同条件では古いものを先にし、上位軸を逆転させない）。
 */
export function computeReviewPriority(input: {
  triage?: 'approve' | 'check' | 'skip' | null;
  freshness?: 'fresh' | 'moderate' | 'stale' | null;
  created_at?: string | null;
  now?: Date;
}): number {
  const triageScore = input.triage === 'approve' ? 300 : input.triage === 'check' ? 150 : 0;
  const freshnessScore = input.freshness === 'fresh' ? 100 : input.freshness === 'moderate' ? 50 : 0;
  const ageScore = Math.min(ageDaysFrom(input.created_at, input.now ?? new Date()), 40);
  return triageScore + freshnessScore + ageScore;
}
