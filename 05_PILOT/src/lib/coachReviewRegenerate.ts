import type { PostGameReviewResult } from './coachPostGame';
import { toClassificationBadgeInfo } from './matchClassification';

/**
 * 再生成APIのリクエストボディから matchId を抽出し、妥当性を検証する。
 * `matchId` と `match_id` の両方を受け付ける。
 */
export function parseRegenerateMatchId(body: Record<string, unknown> | null | undefined): {
  ok: true;
  matchId: string;
} | {
  ok: false;
  error: string;
} {
  const raw = body?.matchId ?? body?.match_id;
  const matchId = typeof raw === 'string' ? raw.trim() : '';
  if (!matchId) {
    return { ok: false, error: 'match_id を指定してください。' };
  }
  if (!/^[A-Za-z0-9_-]+$/.test(matchId)) {
    return { ok: false, error: 'match_id の形式が不正です。' };
  }
  return { ok: true, matchId };
}

/**
 * runPostGameReview の結果を CoachReviewPanel の Analysis 表示形式へ整形する。
 */
export function formatRegeneratedAnalysis(
  review: PostGameReviewResult,
  createdAt: string = new Date().toISOString(),
) {
  return {
    matchId: review.matchId,
    queueId: review.result.queueId ?? null,
    win: review.result.win,
    champion: review.result.champion,
    enemyChampion: review.result.enemyChampion,
    role: review.result.role,
    kda: review.result.kda,
    kdaRatio: review.result.kdaRatio,
    csPerMin: review.result.csPerMin,
    visionPerMin: review.result.visionPerMin,
    weaknesses: review.weaknesses,
    advice: review.advice,
    focus: review.focus,
    focusAchieved: review.focusAchieved,
    matchClassification: review.matchClassification
      ? toClassificationBadgeInfo(review.matchClassification)
      : null,
    notes: '',
    createdAt,
  };
}
