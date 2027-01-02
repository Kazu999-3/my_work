import { assessArticleDensity } from './articleDensity';
import { calculateFreshness } from './patchFreshness';
import { detectOtherGameArticle } from './otherGameFilter';
import { detectNumericDirectionMismatch, isGenericTopicMismatchedChampion } from './articleQualityGuard';
import { getChampionJaName } from '@/app/_champions/champDisplayHelper';

export const AUTO_APPROVED_TAG = '__AUTO_APPROVED__';
export const ROLLED_BACK_TAG = '__ROLLED_BACK__';

/** 第二パス（SPEC 58）: 第一パス（既定800字）に届かなくても、事実が濃い記事を拾う下限 */
export const AUTO_APPROVE_SECOND_PASS_MIN_LENGTH = 400;
export const AUTO_APPROVE_SECOND_PASS_MIN_FACT_COUNT = 8;

const SUPERSEDED_TAGS = ['__DELETED__', '__SUPERSEDED__', '__DECOMPOSED__'];
const INVALID_CHAMPIONS = new Set(['', 'UNKNOWN', 'NONE', 'NULL', 'なし', '未設定', '全般', '共通', '未指定']);

export interface AutoApproveCandidate {
  id: number;
  title?: string | null;
  content?: string | null;
  raw_content?: string | null;
  champion?: string | null;
  tags?: string[] | null;
  is_atomic?: boolean | null;
  analysis_meta?: any;
  created_at?: string | null;
}

export interface AutoApproveOptions {
  minLength?: number;
  excludeOldPatch?: boolean;
  currentCalendarPatch?: string;
}

export interface AutoApproveDecision {
  eligible: boolean;
  reason?: string;
  /** 対象になったパス。1=通常（minLength以上）/ 2=第二パス（400字以上かつ事実8件以上） */
  pass?: 1 | 2;
}

/**
 * 自動承認（オプトアウト方式）の安全基準判定（純粋関数）。
 *
 * 安全基準:
 * - 分割知見 / 削除・旧版・分解済みタグなし
 * - 複数チャンピオン / ティアリストタグなし
 * - 単一チャンピオンに特定できる（champion欄が単一、または欄が無効でも
 *   呼び出し側が本文検出でちょうど1体に特定した resolvedChampion がある。
 *   カンマ区切り等の複数指定は除外）
 * - 文字数: 第一パス minLength 以上（既定 800）、または
 *   第二パス 400字以上かつ事実件数8件以上（SPEC 58）
 * - 密度判定が thin でなく、triage が skip でない（SPEC 58）
 * - excludeOldPatch=true の場合、旧パッチ（3パッチ以上前 / 旧シーズン）を除外
 */
export function evaluateAutoApproveEligibility(
  row: AutoApproveCandidate | null | undefined,
  resolvedChampion: string | null,
  options: AutoApproveOptions = {}
): AutoApproveDecision {
  if (!row) return { eligible: false, reason: 'empty_row' };
  const tags = Array.isArray(row.tags) ? row.tags : [];
  if (tags.some((t) => SUPERSEDED_TAGS.includes(t))) {
    return { eligible: false, reason: 'superseded_or_deleted' };
  }
  if (row.is_atomic) return { eligible: false, reason: 'atomic_item' };
  // SPEC 63: 別ゲーム（TFT等）はチャンプ名が共通でも自動承認しない
  if (detectOtherGameArticle(row)) return { eligible: false, reason: 'other_game' };
  if (tags.includes('複数チャンピオン') || tags.includes('ティアリスト')) {
    return { eligible: false, reason: 'multi_champion_tag' };
  }

  const rawChamp = String(row.champion || '').trim();
  if (rawChamp.includes(',') || rawChamp.includes('、') || rawChamp.includes('/')) {
    return { eligible: false, reason: 'multiple_champions' };
  }
  const championColumnInvalid = !rawChamp || INVALID_CHAMPIONS.has(rawChamp.toUpperCase());
  if (championColumnInvalid && !resolvedChampion) {
    // champion欄が無効で、本文検出でも1体に特定できていない（SPEC 58 §3.3）
    return { eligible: false, reason: 'unknown_champion' };
  }
  if (!resolvedChampion) {
    return { eligible: false, reason: 'unresolved_champion' };
  }

  const body = (row.content || row.raw_content || '').trim();
  const numCheck = detectNumericDirectionMismatch(body);
  if (numCheck.matched) {
    return { eligible: false, reason: 'numeric_contradiction' };
  }
  const champJa = getChampionJaName(resolvedChampion);
  if (isGenericTopicMismatchedChampion(row.title || '', resolvedChampion, champJa !== resolvedChampion ? champJa : null, row.analysis_meta?.facts)) {
    return { eligible: false, reason: 'generic_topic_champ_mismatch' };
  }
  const density = assessArticleDensity(body, row.analysis_meta);
  if (density.triage === 'skip') {
    return { eligible: false, reason: 'triage_skip' };
  }
  if (density.level === 'thin') {
    return { eligible: false, reason: 'thin_density' };
  }

  const minLength = typeof options.minLength === 'number' ? Math.max(300, options.minLength) : 800;
  let pass: 1 | 2;
  if (body.length >= minLength) {
    pass = 1;
  } else if (
    body.length >= AUTO_APPROVE_SECOND_PASS_MIN_LENGTH &&
    density.factCount !== null &&
    density.factCount >= AUTO_APPROVE_SECOND_PASS_MIN_FACT_COUNT
  ) {
    pass = 2;
  } else {
    return { eligible: false, reason: 'too_short' };
  }

  const excludeOldPatch = options.excludeOldPatch !== false;
  if (excludeOldPatch) {
    const freshness = calculateFreshness(
      row.title || '',
      body,
      row.created_at,
      options.currentCalendarPatch
    );
    if (freshness.isOldPatch) {
      return { eligible: false, reason: 'old_patch' };
    }
  }

  return { eligible: true, pass };
}
