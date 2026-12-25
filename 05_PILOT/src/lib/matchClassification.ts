/**
 * 試合分類（拾い勝ち / 不可抗力負け / 勝負試合）の決定的判定エンジン。
 *
 * 【方針（SPEC 55 更新準拠）】
 * - 根拠なしの断定分類は禁止し、すべての判定に実数値根拠（15分チームG差・他4レーンG差・
 *   自分対面G差・15分他味方デス数・trollDetector検知結果等）を併記する。
 * - 閾値は 30/30/40 の割合へ無理に合わせず、既存の確定閾値群
 *   （trollDetector.ts / REVIEW_GROUNDING_THRESHOLDS / coachTrends.ts）と整合する実数値基準を
 *   単一定数 MATCH_CLASSIFICATION_THRESHOLDS に集約し、実試合データ分布で較正可能にする。
 * - タイムライン等の根拠データが欠損している場合は、事故検知が無い限り「勝負試合」扱いとし、
 *   根拠なしに拾い勝ち・不可抗力負けへ断定しない。
 */

import {
  detectAlliesTroll,
  detectEnemyTroll,
  type RawParticipant,
  type TrollAnalysisResult,
} from './trollDetector';
import {
  computeEarlyLaneDeathsBy15m,
  type EarlyLaneDeaths15m,
} from './coachReviewGrounding';

export type MatchClassificationCategory = 'free_win' | 'unavoidable_loss' | 'contested';

export const MATCH_CLASSIFICATION_LABELS: Record<
  MatchClassificationCategory,
  { label: '拾い勝ち' | '不可抗力負け' | '勝負試合'; shortLabel: '拾い勝ち' | '不可抗力' | '勝負試合' }
> = {
  free_win: { label: '拾い勝ち', shortLabel: '拾い勝ち' },
  unavoidable_loss: { label: '不可抗力負け', shortLabel: '不可抗力' },
  contested: { label: '勝負試合', shortLabel: '勝負試合' },
};

/** 勝敗まで含めた表示ラベル。カテゴリは3分類のまま、勝負試合だけ勝敗で分ける（SPEC 61・2026-12-25本人指摘）。 */
export type MatchClassificationDisplayLabel =
  | '拾い勝ち'
  | '不可抗力負け'
  | '勝負勝ち'
  | '勝負負け'
  | '勝負試合';
export type MatchClassificationDisplayShortLabel =
  | '拾い勝ち'
  | '不可抗力'
  | '勝負勝ち'
  | '勝負負け'
  | '勝負試合';

/** カテゴリ＋勝敗から表示ラベルを返す。勝敗不明の勝負試合は「勝負試合」のまま断定しない。 */
export function classificationLabel(
  category: MatchClassificationCategory,
  win?: boolean | null,
): { label: MatchClassificationDisplayLabel; shortLabel: MatchClassificationDisplayShortLabel } {
  if (category === 'contested' && typeof win === 'boolean') {
    const label = win ? '勝負勝ち' : '勝負負け';
    return { label, shortLabel: label };
  }
  return MATCH_CLASSIFICATION_LABELS[category];
}

/**
 * 弱点集計における試合分類ごとの重み。
 *
 * 【除外(0.0)ではなく重み付け(0.35)を採用した理由】
 * 1. coachTrends / coachTimelineAudit は直近3〜20試合を対象としており、完全除外すると
 *    連敗・事故続きの期間に母数が最小件数(3戦)を下回って集計不能になりやすい。
 * 2. 不可抗力負けの中でも「低視界」「孤立デス」などの反復的な個人癖は弱いシグナルとして
 *    残す価値がある一方、重みを 0.35（勝負試合の約1/3）へ落とすことで、1〜2戦の事故試合に
 *    起因する弱点が勝負試合の課題を押し退けて上位を占有するのを防げる。
 */
export const MATCH_CLASSIFICATION_WEIGHTS: Record<MatchClassificationCategory, number> = {
  contested: 1.0,
  free_win: 1.0,
  unavoidable_loss: 0.35,
};

/**
 * 試合分類の決定的閾値（単一の真実の源）。
 * - 既存基準との整合:
 *   - REVIEW_GROUNDING_THRESHOLDS.UNCONTESTABLE_GOLD_DIFF_SUM = -2000（近接2レーン合計）
 *   - coachTrends.ts BEHIND_GOLD_THRESHOLD = -1500（明確劣勢デス閾値）
 *   - LANE_GOLD_THRESHOLDS.big = 1000（単一レーン大差）
 */
export const MATCH_CLASSIFICATION_THRESHOLDS = {
  /** ゴールド差を計測する基準分（試合が15分未満なら最終フレームを使用） */
  SNAPSHOT_MINUTE: 15,
  /** 不可抗力負け: 15分チーム合計G差の閾値 */
  UNAVOIDABLE_LOSS_TEAM_GOLD_DIFF: -3500,
  /** 不可抗力負け: 15分他4レーン合計G差の閾値（チームG差と併用） */
  UNAVOIDABLE_LOSS_OTHER_LANES_GOLD_DIFF: -3000,
  /** 不可抗力負け: 15分他4レーン合計G差＋他味方デス併用時のG差閾値 */
  UNAVOIDABLE_LOSS_COLLAPSE_OTHER_LANES_GOLD: -3000,
  /** 不可抗力負け: 15分他味方（自分除く）デス数の閾値 */
  UNAVOIDABLE_LOSS_OTHER_ALLY_DEATHS_15M: 8,
  /**
   * 不可抗力負け自己ガード（割合ベース、SPEC 61・2026-12-25本人判断）:
   * 自分の負け分が他4レーン合計の負け分のこの割合以下なら自分は主因でない。
   * 2/3は両方ビハインド時にチーム合計の40%以下（他レーンが自分の1.5倍以上負けている）と等価。
   * 絶対値-1500は崩壊規模に連動せず、チーム-5,624/他-3,682/自分-1,942（チームの34.5%）等の
   * 「全体が崩れた中で自分も負けた」試合を勝負試合に残していたため割合へ変更した。
   */
  UNAVOIDABLE_LOSS_SELF_DEFICIT_MAX_RATIO_TO_OTHER: 2 / 3,
  /**
   * 拾い勝ち: 15分チーム合計G差の閾値。
   * チームG差＝他レーンG差＋自分G差のため、+3500だと自分ビハインド時に二重に厳しくなり、
   * 他レーン+3066・自分-233・KP28%の実試合（SPEC 61、2026-12-25較正）が漏れた。
   * 主ゲートは他レーン+3000のまま、チーム全体の大差確認として+2500に置く。
   */
  FREE_WIN_TEAM_GOLD_DIFF: 2500,
  /** 拾い勝ち: 15分他4レーン合計G差の閾値 */
  FREE_WIN_OTHER_LANES_GOLD_DIFF: 3000,
  /** 拾い勝ちガード: 自分対面G差がこの値以下なら「他レーン主導の勝ち」とみなす */
  FREE_WIN_SELF_GOLD_MAX: 0,
  /** 拾い勝ちガード（低関与）: KPがこの値以下かつ与ダメ割合が閾値以下 */
  FREE_WIN_LOW_KP_PCT: 40,
  FREE_WIN_LOW_DAMAGE_SHARE_PCT: 15,
  /**
   * 拾い勝ち高関与ガード（SPEC 61・2026-12-25本人判断）:
   * KPがこの値以上なら、自分対面G差が負けていても拾い勝ちにしない。
   * JG/SUPはガンク・ロームで他レーンのリードを作っても自分のゴールド差に出にくく、
   * KP55%・自分-492Gの実試合（JP1_608006396）が拾い勝ちになっていた。
   * 50%はチームキルの過半数に関与という線（勝利43件のKP中央値49.5%）。
   * 敵事故経路には適用しない。
   */
  FREE_WIN_HIGH_KP_PCT: 50,
  /** coach_analyses フォールバック: 15分以内デス時のチームG差がこの値以下の敗北を不可抗力負け扱い */
  FALLBACK_EARLY_DEATH_TEAM_GOLD_DIFF: -3500,
  FALLBACK_EARLY_DEATH_MAX_MINUTE: 15,
} as const;

export interface MatchClassificationEvidence {
  win: boolean;
  snapshotMinute: number | null;
  teamGoldDiff15m: number | null;
  otherLanesGoldDiff15m: number | null;
  selfGoldDiff15m: number | null;
  earlyAllyNonSelfDeaths15m: number | null;
  selfKillParticipationPct: number | null;
  selfDamageSharePct: number | null;
  allyTrollDetected: boolean;
  allyTrollSeverity: 'severe' | 'moderate' | 'none';
  allyTrollSummary: string | null;
  enemyTrollDetected: boolean;
  enemyTrollSeverity: 'severe' | 'moderate' | 'none';
  enemyTrollSummary: string | null;
  hasTimelineData: boolean;
}

export interface MatchClassificationResult {
  category: MatchClassificationCategory;
  label: MatchClassificationDisplayLabel;
  shortLabel: MatchClassificationDisplayShortLabel;
  weaknessWeight: number;
  reasons: string[];
  evidenceBadges: string[];
  summaryLine: string;
  evidence: MatchClassificationEvidence;
}

export interface MatchClassificationInput {
  win: boolean;
  snapshotMinute?: number | null;
  teamGoldDiff15m?: number | null;
  otherLanesGoldDiff15m?: number | null;
  selfGoldDiff15m?: number | null;
  earlyAllyNonSelfDeaths15m?: number | null;
  selfKillParticipationPct?: number | null;
  selfDamageSharePct?: number | null;
  alliesTroll?: TrollAnalysisResult | null;
  enemyTroll?: TrollAnalysisResult | null;
  hasTimelineData?: boolean;
}

export interface GoldDiffSnapshot {
  snapshotMinute: number | null;
  teamGoldDiff: number | null;
  otherLanesGoldDiff: number | null;
  selfGoldDiff: number | null;
}

/**
 * 不可抗力負けの自己ガード（割合ベース）: 自分が敗北の主因でないかを判定する。
 * - 自分G差不明、または自分が対面リード・互角（0以上）なら主因でない。
 * - 自分ビハインド時は、自分の負け分が他4レーン合計の負け分の maxRatio 以下なら主因でない。
 *   他レーンG差が不明・他レーンが負けていない場合は割合を証明できないため主因でないと断定しない。
 */
export function isSelfNotMainCauseOfLoss(
  selfGoldDiff15m: number | null,
  otherLanesGoldDiff15m: number | null,
  maxRatio: number = MATCH_CLASSIFICATION_THRESHOLDS.UNAVOIDABLE_LOSS_SELF_DEFICIT_MAX_RATIO_TO_OTHER,
): boolean {
  if (selfGoldDiff15m == null || selfGoldDiff15m >= 0) return true;
  if (otherLanesGoldDiff15m == null || otherLanesGoldDiff15m >= 0) return false;
  return -selfGoldDiff15m <= -otherLanesGoldDiff15m * maxRatio;
}

/**
 * 拾い勝ちの関与ガード: 他レーン主導の大差勝ちで「自分は運ばれた」と言えるかを判定する。
 * - 自分対面0G以下、または低関与（KP40%以下かつ与ダメ割合15%以下）なら運ばれた扱い。
 * - ただしKP50%以上（チームキルの過半数に関与）は高関与として、自分ゴールドが
 *   負けていても運ばれたとは断定しない（SPEC 61・2026-12-25本人判断）。
 *   JG/SUPの関与は自分のゴールド差に出にくく、KPが実態を表すため。
 * - KP不明の場合は高関与を証明できないため、従来どおり自分ゴールドのみで判定する。
 */
export function isSelfCarriedInWin(
  selfGoldDiff15m: number | null,
  selfKillParticipationPct: number | null,
  selfDamageSharePct: number | null,
  highKpPct: number = MATCH_CLASSIFICATION_THRESHOLDS.FREE_WIN_HIGH_KP_PCT,
): boolean {
  const T = MATCH_CLASSIFICATION_THRESHOLDS;
  if (selfKillParticipationPct != null && selfKillParticipationPct >= highKpPct) return false;
  return (
    (selfGoldDiff15m != null && selfGoldDiff15m <= T.FREE_WIN_SELF_GOLD_MAX) ||
    (selfKillParticipationPct != null &&
      selfDamageSharePct != null &&
      selfKillParticipationPct <= T.FREE_WIN_LOW_KP_PCT &&
      selfDamageSharePct <= T.FREE_WIN_LOW_DAMAGE_SHARE_PCT)
  );
}

/** 自分の負け分が他4レーン負け分の何%か（両方ビハインド時のみ。それ以外は null）。 */
function selfDeficitRatioPct(
  selfGoldDiff15m: number | null,
  otherLanesGoldDiff15m: number | null,
): number | null {
  if (selfGoldDiff15m == null || selfGoldDiff15m >= 0) return null;
  if (otherLanesGoldDiff15m == null || otherLanesGoldDiff15m >= 0) return null;
  return Math.round((-selfGoldDiff15m / -otherLanesGoldDiff15m) * 100);
}

function fmtSignedGold(v: number): string {
  const rounded = Math.round(v);
  return `${rounded >= 0 ? '+' : ''}${rounded.toLocaleString()}G`;
}

function formatTrollSummary(troll: TrollAnalysisResult | null | undefined): string | null {
  if (!troll?.detected) return null;
  const p = troll.trollPlayer;
  const reason = troll.reasons[0] || '';
  if (p) {
    return `${p.championName}(${p.lane}) ${p.kdaStr}${reason ? ` / ${reason}` : ''}`;
  }
  return reason || troll.verdictTitle;
}

function buildEvidenceBadges(evidence: MatchClassificationEvidence): string[] {
  const badges: string[] = [];
  const minTag = evidence.snapshotMinute != null ? `${evidence.snapshotMinute}分` : '15分';

  if (evidence.teamGoldDiff15m != null) {
    badges.push(`${minTag}チームG差 ${fmtSignedGold(evidence.teamGoldDiff15m)}`);
  }
  if (evidence.otherLanesGoldDiff15m != null) {
    badges.push(`他4レーンG差 ${fmtSignedGold(evidence.otherLanesGoldDiff15m)}`);
  }
  if (evidence.selfGoldDiff15m != null) {
    badges.push(`自分対面G差 ${fmtSignedGold(evidence.selfGoldDiff15m)}`);
  }
  if (evidence.earlyAllyNonSelfDeaths15m != null) {
    badges.push(`15分他味方デス ${evidence.earlyAllyNonSelfDeaths15m}回`);
  }
  if (evidence.selfKillParticipationPct != null) {
    badges.push(`KP ${evidence.selfKillParticipationPct}%`);
  }
  if (evidence.allyTrollDetected && evidence.allyTrollSummary) {
    badges.push(`味方事故(${evidence.allyTrollSeverity === 'severe' ? '重度' : '中度'}): ${evidence.allyTrollSummary}`);
  }
  if (evidence.enemyTrollDetected && evidence.enemyTrollSummary) {
    badges.push(`敵事故(${evidence.enemyTrollSeverity === 'severe' ? '重度' : '中度'}): ${evidence.enemyTrollSummary}`);
  }
  if (!evidence.hasTimelineData) {
    badges.push('15分タイムライン未取得');
  }
  return badges;
}

/**
 * 数値入力から試合分類を決定的に判定するコア純粋関数。
 */
export function classifyMatch(input: MatchClassificationInput): MatchClassificationResult {
  const T = MATCH_CLASSIFICATION_THRESHOLDS;
  const alliesTroll = input.alliesTroll ?? null;
  const enemyTroll = input.enemyTroll ?? null;

  const teamGoldDiff15m =
    typeof input.teamGoldDiff15m === 'number' && Number.isFinite(input.teamGoldDiff15m)
      ? Math.round(input.teamGoldDiff15m)
      : null;
  const selfGoldDiff15m =
    typeof input.selfGoldDiff15m === 'number' && Number.isFinite(input.selfGoldDiff15m)
      ? Math.round(input.selfGoldDiff15m)
      : null;
  const otherLanesGoldDiff15m =
    typeof input.otherLanesGoldDiff15m === 'number' && Number.isFinite(input.otherLanesGoldDiff15m)
      ? Math.round(input.otherLanesGoldDiff15m)
      : teamGoldDiff15m != null && selfGoldDiff15m != null
        ? teamGoldDiff15m - selfGoldDiff15m
        : null;
  const earlyAllyNonSelfDeaths15m =
    typeof input.earlyAllyNonSelfDeaths15m === 'number' && Number.isFinite(input.earlyAllyNonSelfDeaths15m)
      ? Math.max(0, Math.round(input.earlyAllyNonSelfDeaths15m))
      : null;
  const selfKillParticipationPct =
    typeof input.selfKillParticipationPct === 'number' && Number.isFinite(input.selfKillParticipationPct)
      ? Math.round(input.selfKillParticipationPct)
      : null;
  const selfDamageSharePct =
    typeof input.selfDamageSharePct === 'number' && Number.isFinite(input.selfDamageSharePct)
      ? Math.round(input.selfDamageSharePct)
      : null;

  const snapshotMinute =
    typeof input.snapshotMinute === 'number' && Number.isFinite(input.snapshotMinute)
      ? Math.round(input.snapshotMinute)
      : teamGoldDiff15m != null
        ? T.SNAPSHOT_MINUTE
        : null;
  const hasTimelineData = input.hasTimelineData ?? (teamGoldDiff15m != null || otherLanesGoldDiff15m != null);

  const allyTrollDetected = Boolean(alliesTroll?.detected);
  const allyTrollSeverity = allyTrollDetected ? alliesTroll!.severity : 'none';
  const allyTrollSummary = formatTrollSummary(alliesTroll);

  const enemyTrollDetected = Boolean(enemyTroll?.detected);
  const enemyTrollSeverity = enemyTrollDetected ? enemyTroll!.severity : 'none';
  const enemyTrollSummary = formatTrollSummary(enemyTroll);

  const evidence: MatchClassificationEvidence = {
    win: Boolean(input.win),
    snapshotMinute,
    teamGoldDiff15m,
    otherLanesGoldDiff15m,
    selfGoldDiff15m,
    earlyAllyNonSelfDeaths15m,
    selfKillParticipationPct,
    selfDamageSharePct,
    allyTrollDetected,
    allyTrollSeverity,
    allyTrollSummary,
    enemyTrollDetected,
    enemyTrollSeverity,
    enemyTrollSummary,
    hasTimelineData,
  };

  const minTag = snapshotMinute != null ? `${snapshotMinute}分` : '15分';
  const reasons: string[] = [];
  let category: MatchClassificationCategory = 'contested';

  if (!evidence.win) {
    // ---- 敗北試合: 不可抗力負け vs 勝負試合 ----
    const selfNotMainCause = isSelfNotMainCauseOfLoss(selfGoldDiff15m, otherLanesGoldDiff15m);
    const selfRatioPct = selfDeficitRatioPct(selfGoldDiff15m, otherLanesGoldDiff15m);

    if (allyTrollDetected) {
      category = 'unavoidable_loss';
      reasons.push(
        `味方事故マッチ検知(${allyTrollSeverity === 'severe' ? '重度' : '中度'}): ${allyTrollSummary || '利敵/AFK要因'}`,
      );
    }

    if (
      teamGoldDiff15m != null &&
      teamGoldDiff15m <= T.UNAVOIDABLE_LOSS_TEAM_GOLD_DIFF &&
      (otherLanesGoldDiff15m == null || otherLanesGoldDiff15m <= T.UNAVOIDABLE_LOSS_OTHER_LANES_GOLD_DIFF) &&
      selfNotMainCause
    ) {
      category = 'unavoidable_loss';
      reasons.push(
        `${minTag}時点でチームG差${fmtSignedGold(teamGoldDiff15m)}${
          otherLanesGoldDiff15m != null ? `（他4レーン${fmtSignedGold(otherLanesGoldDiff15m)}` : ''
        }${
          selfGoldDiff15m != null ? ` / 自分対面${fmtSignedGold(selfGoldDiff15m)}` : ''
        }${selfRatioPct != null ? `（自分の負け分は他4レーンの${selfRatioPct}%）` : ''}${
          otherLanesGoldDiff15m != null ? '）' : ''
        }の大幅ビハインド`,
      );
    } else if (
      otherLanesGoldDiff15m != null &&
      otherLanesGoldDiff15m <= T.UNAVOIDABLE_LOSS_COLLAPSE_OTHER_LANES_GOLD &&
      earlyAllyNonSelfDeaths15m != null &&
      earlyAllyNonSelfDeaths15m >= T.UNAVOIDABLE_LOSS_OTHER_ALLY_DEATHS_15M &&
      selfNotMainCause
    ) {
      category = 'unavoidable_loss';
      reasons.push(
        `${minTag}時点で他4レーンG差${fmtSignedGold(otherLanesGoldDiff15m)}・他味方${earlyAllyNonSelfDeaths15m}デス${
          selfGoldDiff15m != null ? `（自分対面${fmtSignedGold(selfGoldDiff15m)}）` : ''
        }の序盤崩壊`,
      );
    }

    if (category === 'contested') {
      if (!hasTimelineData) {
        reasons.push('味方事故検知なし（15分タイムライン未取得のため勝負試合扱い）');
      } else if (
        !selfNotMainCause &&
        teamGoldDiff15m != null &&
        teamGoldDiff15m <= T.UNAVOIDABLE_LOSS_TEAM_GOLD_DIFF
      ) {
        reasons.push(
          `${minTag}チームG差${fmtSignedGold(teamGoldDiff15m)}だが、自分対面G差も${fmtSignedGold(selfGoldDiff15m!)}${
            selfRatioPct != null ? `（自分の負け分は他4レーンの${selfRatioPct}%）` : ''
          }のため改善余地のある勝負試合`,
        );
      } else {
        reasons.push(
          `味方事故検知なし・${minTag}チームG差${
            teamGoldDiff15m != null ? fmtSignedGold(teamGoldDiff15m) : '不明'
          }（不可抗力閾値${fmtSignedGold(T.UNAVOIDABLE_LOSS_TEAM_GOLD_DIFF)}以内）のため勝負試合`,
        );
      }
    }
  } else {
    // ---- 勝利試合: 拾い勝ち vs 勝負試合 ----
    if (enemyTrollDetected) {
      category = 'free_win';
      reasons.push(
        `敵チーム事故検知(${enemyTrollSeverity === 'severe' ? '重度' : '中度'}): ${enemyTrollSummary || '利敵/AFK要因'}`,
      );
    }

    const otherLanesDominated =
      teamGoldDiff15m != null &&
      teamGoldDiff15m >= T.FREE_WIN_TEAM_GOLD_DIFF &&
      otherLanesGoldDiff15m != null &&
      otherLanesGoldDiff15m >= T.FREE_WIN_OTHER_LANES_GOLD_DIFF;

    const selfWasCarried = isSelfCarriedInWin(
      selfGoldDiff15m,
      selfKillParticipationPct,
      selfDamageSharePct,
    );

    if (otherLanesDominated && selfWasCarried) {
      category = 'free_win';
      const selfDetail = [
        selfGoldDiff15m != null ? `自分対面${fmtSignedGold(selfGoldDiff15m)}` : null,
        selfKillParticipationPct != null ? `KP ${selfKillParticipationPct}%` : null,
        selfDamageSharePct != null ? `与ダメ割合${selfDamageSharePct}%` : null,
      ]
        .filter(Boolean)
        .join('・');
      reasons.push(
        `${minTag}時点でチームG差${fmtSignedGold(teamGoldDiff15m!)}（他4レーン${fmtSignedGold(otherLanesGoldDiff15m!)}）の一方的リードに対し${selfDetail}のため他レーン主導の拾い勝ち`,
      );
    }

    if (category === 'contested') {
      if (!hasTimelineData) {
        reasons.push('敵事故検知なし（15分タイムライン未取得のため勝負試合扱い）');
      } else if (otherLanesDominated && !selfWasCarried) {
        const highKpCarried =
          selfGoldDiff15m != null &&
          selfGoldDiff15m <= T.FREE_WIN_SELF_GOLD_MAX &&
          selfKillParticipationPct != null &&
          selfKillParticipationPct >= T.FREE_WIN_HIGH_KP_PCT;
        reasons.push(
          `${minTag}チームG差${fmtSignedGold(teamGoldDiff15m!)}の大幅リードかつ自分対面${
            selfGoldDiff15m != null ? fmtSignedGold(selfGoldDiff15m) : '優位'
          }${selfKillParticipationPct != null ? `・KP ${selfKillParticipationPct}%` : ''}${
            highKpCarried ? 'と高関与のため拾い勝ちにしない勝負試合' : 'で自ら主導した勝負試合'
          }`,
        );
      } else {
        reasons.push(
          `敵事故検知なし・${minTag}チームG差${
            teamGoldDiff15m != null ? fmtSignedGold(teamGoldDiff15m) : '不明'
          }（拾い勝ち閾値${fmtSignedGold(T.FREE_WIN_TEAM_GOLD_DIFF)}未満）のため勝負試合`,
        );
      }
    }
  }

  const meta = classificationLabel(category, evidence.win);
  const weaknessWeight = MATCH_CLASSIFICATION_WEIGHTS[category];
  const evidenceBadges = buildEvidenceBadges(evidence);
  const summaryLine = `【${meta.label}】（弱点集計重み×${weaknessWeight}）${reasons.join(' / ')}`;

  return {
    category,
    label: meta.label,
    shortLabel: meta.shortLabel,
    weaknessWeight,
    reasons,
    evidenceBadges,
    summaryLine,
    evidence,
  };
}

export interface MatchClassificationBadgeInfo {
  category: MatchClassificationCategory;
  label: MatchClassificationDisplayLabel;
  shortLabel: MatchClassificationDisplayShortLabel;
  weaknessWeight: number;
  evidenceBadges?: string[];
  summaryLine?: string;
}

/**
 * 分類結果から表示用バッジ情報を抽出する。
 */
export function toClassificationBadgeInfo(
  result: MatchClassificationResult,
): MatchClassificationBadgeInfo {
  return {
    category: result.category,
    label: result.label,
    shortLabel: result.shortLabel,
    weaknessWeight: result.weaknessWeight,
    evidenceBadges: result.evidenceBadges,
    summaryLine: result.summaryLine,
  };
}

/**
 * AIレビュー生成・試合後カード向けの分類別振り返り指針を返す。
 */
export function getClassificationReviewGuidance(
  result: Pick<MatchClassificationResult, 'category' | 'weaknessWeight'> & {
    evidence?: Pick<MatchClassificationEvidence, 'win'>;
  },
): string {
  switch (result.category) {
    case 'unavoidable_loss':
      return `不可抗力負け（弱点集計重み×${result.weaknessWeight}）：味方事故または他4レーン大幅劣勢が主因のため、チーム敗北の責任を過度に自己帰属させず、自分で制御可能だった序盤の判断・被害最小化に絞って振り返ること。`;
    case 'free_win':
      return `拾い勝ち（弱点集計重み×${result.weaknessWeight}）：敵事故または他4レーン主導で勝勢になった試合。勝ち結果だけで過信せず、再現性を高めるための自分の序盤関与・ファーム維持を確認すること。`;
    case 'contested':
    default: {
      const label = classificationLabel('contested', result.evidence?.win).label;
      return `${label}（弱点集計重み×${result.weaknessWeight}）：自分の判断が勝敗に直結した試合。勝敗分岐点・オブジェクト判断・デスの質を重点的に振り返ること。`;
    }
  }
}

/**
 * VODタブ（ファイト検証・対面JGトラッカー・VODピンポイント抽出）向けの分類別確認観点を返す。
 */
export function getClassificationVodGuidance(
  result: Pick<MatchClassificationResult, 'category' | 'weaknessWeight'> & {
    evidence?: Pick<MatchClassificationEvidence, 'win'>;
  },
): string {
  switch (result.category) {
    case 'unavoidable_loss':
      return `不可抗力負け（弱点集計重み×${result.weaknessWeight}）：他レーン崩壊後のデスは深追いせず、15分以前で自分で動かせた初動ルート・オブジェクト見切り判断だけを確認してください。`;
    case 'free_win':
      return `拾い勝ち（弱点集計重み×${result.weaknessWeight}）：チーム有利に頼らず再現できる初動クリア・オブジェクト変換・デス回避ができたかを確認してください。`;
    case 'contested':
    default: {
      const label = classificationLabel('contested', result.evidence?.win).label;
      return `${label}（弱点集計重み×${result.weaknessWeight}）：高重要度ポイントと分かれ目直前の30秒（視界・味方距離・寄りの判断）を最優先で検証してください。`;
    }
  }
}

/**
 * Riot Match-V5 の match + timeline から指定分（既定15分、未満終了時は最終フレーム）の
 * チームG差・他4レーンG差・自分対面G差を抽出する。
 * Riot Match-V5 生形式 (match.info.participants) とフラット形式 (match.participants) の両方に対応。
 */
export function extractTeamGoldDiffsAtMinute(
  match:
    | {
        participants?: Array<{
          puuid: string;
          teamId: number;
          lane?: string;
          teamPosition?: string;
          individualPosition?: string;
          participantId?: number;
        }>;
        info?: {
          participants?: Array<{
            puuid: string;
            teamId: number;
            lane?: string;
            teamPosition?: string;
            individualPosition?: string;
            participantId?: number;
          }>;
        };
      }
    | null
    | undefined,
  timeline: { info?: { frames?: any[]; participants?: Array<{ participantId: number; puuid: string }> } } | null | undefined,
  myPuuid: string,
  targetMinute: number = MATCH_CLASSIFICATION_THRESHOLDS.SNAPSHOT_MINUTE,
): GoldDiffSnapshot {
  const empty: GoldDiffSnapshot = {
    snapshotMinute: null,
    teamGoldDiff: null,
    otherLanesGoldDiff: null,
    selfGoldDiff: null,
  };
  const frames = timeline?.info?.frames;
  const participants = match?.info?.participants ?? match?.participants;
  if (!Array.isArray(frames) || frames.length < 2 || !Array.isArray(participants) || participants.length === 0) {
    return empty;
  }

  const me = participants.find((p) => p.puuid === myPuuid);
  if (!me) return empty;

  const snapIdx = Math.min(targetMinute, frames.length - 1);
  const pFrames = frames[snapIdx]?.participantFrames;
  if (!pFrames) return empty;

  const pidByPuuid = new Map<string, number>();
  const tParticipants = timeline?.info?.participants || [];
  for (const tp of tParticipants) {
    if (tp?.puuid && typeof tp.participantId === 'number') {
      pidByPuuid.set(tp.puuid, tp.participantId);
    }
  }
  participants.forEach((p, idx) => {
    if (!pidByPuuid.has(p.puuid)) {
      pidByPuuid.set(p.puuid, typeof p.participantId === 'number' ? p.participantId : idx + 1);
    }
  });

  const goldOf = (puuid: string): number | null => {
    const pid = pidByPuuid.get(puuid);
    if (pid == null) return null;
    const pf = pFrames[String(pid)] ?? pFrames[pid];
    return typeof pf?.totalGold === 'number' ? pf.totalGold : null;
  };

  let myTeamGold = 0;
  let enemyTeamGold = 0;
  let myTeamCount = 0;
  let enemyTeamCount = 0;

  for (const p of participants) {
    const g = goldOf(p.puuid);
    if (g == null) continue;
    if (p.teamId === me.teamId) {
      myTeamGold += g;
      myTeamCount++;
    } else {
      enemyTeamGold += g;
      enemyTeamCount++;
    }
  }

  if (myTeamCount === 0 || enemyTeamCount === 0) return empty;
  const teamGoldDiff = Math.round(myTeamGold - enemyTeamGold);

  const resolveLane = (p: { lane?: string; teamPosition?: string; individualPosition?: string }) =>
    (p.teamPosition || p.individualPosition || p.lane || '').toUpperCase();
  const myLane = resolveLane(me);
  const opp = myLane
    ? participants.find(
        (p) => p.teamId !== me.teamId && resolveLane(p) === myLane,
      )
    : null;
  const myGold = goldOf(me.puuid);
  const oppGold = opp ? goldOf(opp.puuid) : null;
  const selfGoldDiff = myGold != null && oppGold != null ? Math.round(myGold - oppGold) : null;
  const otherLanesGoldDiff = selfGoldDiff != null ? teamGoldDiff - selfGoldDiff : null;

  const rawMin =
    typeof frames[snapIdx]?.timestamp === 'number'
      ? Math.round(frames[snapIdx].timestamp / 60000)
      : snapIdx;

  return {
    snapshotMinute: rawMin,
    teamGoldDiff,
    otherLanesGoldDiff,
    selfGoldDiff,
  };
}

function laneToEarlyDeathsKey(lane: string | undefined): keyof EarlyLaneDeaths15m['byLane'] | null {
  const u = (lane || '').toUpperCase();
  if (u === 'TOP') return 'TOP';
  if (u === 'JUNGLE' || u === 'JG') return 'JG';
  if (u === 'MIDDLE' || u === 'MID') return 'MID';
  if (u === 'BOTTOM' || u === 'BOT' || u === 'ADC') return 'ADC';
  if (u === 'UTILITY' || u === 'SUP' || u === 'SUPPORT') return 'SUP';
  return null;
}

type MatchLikeParticipant = Partial<RawParticipant> & {
  puuid: string;
  teamId: number;
  championName?: string;
  win?: boolean;
  participantId?: number;
  individualPosition?: string;
};

/**
 * Riot Match-V5 の match + timeline + 既存解析結果から試合分類を算出する統合ヘルパー。
 * Riot Match-V5 生形式 (match.info.participants) とフラット形式 (match.participants) の両方に対応。
 * 詳細スコア（laneDiffAnalyzer / tacticVerifier）・VODタブ（postgameJgMetrics）・
 * 深層分析API（postgame-deep-analytics）・AIレビュー生成（coachPostGame）の全経路から共有する。
 */
export function classifyMatchFromMatchData(params: {
  match: {
    gameDuration?: number;
    participants?: MatchLikeParticipant[];
    info?: {
      gameDuration?: number;
      participants?: MatchLikeParticipant[];
    };
  };
  timeline?: { info?: { frames?: any[]; participants?: Array<{ participantId: number; puuid: string }> } } | null;
  myPuuid: string;
  alliesTroll?: TrollAnalysisResult | null;
  enemyTroll?: TrollAnalysisResult | null;
  earlyLaneDeaths15m?: EarlyLaneDeaths15m | null;
}): MatchClassificationResult {
  const { match, timeline, myPuuid } = params;
  const rawParticipants = match?.info?.participants ?? match?.participants ?? [];
  const gameDuration = Number(match?.info?.gameDuration ?? match?.gameDuration ?? 0) || 0;
  const meRaw = rawParticipants.find((p) => p.puuid === myPuuid);
  if (!meRaw) {
    return classifyMatch({ win: false, hasTimelineData: false });
  }

  const normalizedParticipants: Array<RawParticipant & { win?: boolean; participantId?: number; individualPosition?: string }> =
    rawParticipants.map((p) => ({
      ...p,
      puuid: p.puuid,
      teamId: p.teamId,
      championName: p.championName || 'Unknown',
      lane: p.lane || p.teamPosition || p.individualPosition,
      teamPosition: p.teamPosition || p.individualPosition || p.lane,
      kills: Number(p.kills) || 0,
      deaths: Number(p.deaths) || 0,
      assists: Number(p.assists) || 0,
      totalMinionsKilled: Number(p.totalMinionsKilled) || 0,
      neutralMinionsKilled: Number(p.neutralMinionsKilled) || 0,
      damageDealtToChampions: Number(p.damageDealtToChampions ?? p.totalDamageDealtToChampions ?? 0) || 0,
      totalDamageDealtToChampions: Number(p.totalDamageDealtToChampions ?? p.damageDealtToChampions ?? 0) || 0,
      win: Boolean(p.win),
      participantId: p.participantId,
      individualPosition: p.individualPosition,
    }));

  const me = normalizedParticipants.find((p) => p.puuid === myPuuid)!;
  const alliesTroll =
    params.alliesTroll ?? detectAlliesTroll(normalizedParticipants, myPuuid, gameDuration);
  const enemyTroll =
    params.enemyTroll ?? detectEnemyTroll(normalizedParticipants, myPuuid, gameDuration);

  const goldSnap = extractTeamGoldDiffsAtMinute(
    { participants: normalizedParticipants },
    timeline,
    myPuuid,
  );

  const myTeam = normalizedParticipants.filter((p) => p.teamId === me.teamId);
  const teamKills = myTeam.reduce((s, p) => s + (p.kills || 0), 0);
  const teamDamage = myTeam.reduce(
    (s, p) => s + (p.damageDealtToChampions || p.totalDamageDealtToChampions || 0),
    0,
  );
  const myDamage = me.damageDealtToChampions || me.totalDamageDealtToChampions || 0;
  const selfKillParticipationPct =
    teamKills > 0 ? Math.round((((me.kills || 0) + (me.assists || 0)) / teamKills) * 100) : null;
  const selfDamageSharePct = teamDamage > 0 ? Math.round((myDamage / teamDamage) * 100) : null;

  let earlyLaneDeaths15m = params.earlyLaneDeaths15m ?? null;
  if (!earlyLaneDeaths15m && Array.isArray(timeline?.info?.frames) && timeline.info.frames.length > 0) {
    const tParticipants =
      Array.isArray(timeline?.info?.participants) && timeline.info.participants.length > 0
        ? timeline.info.participants
        : normalizedParticipants.map((p, idx) => ({
            participantId: typeof p.participantId === 'number' ? p.participantId : idx + 1,
            puuid: p.puuid,
          }));
    earlyLaneDeaths15m = computeEarlyLaneDeathsBy15m(
      timeline.info.frames,
      normalizedParticipants,
      tParticipants,
      me.teamId,
    );
  }

  let earlyAllyNonSelfDeaths15m: number | null = null;
  if (earlyLaneDeaths15m) {
    const myKey = laneToEarlyDeathsKey(me.teamPosition || me.lane);
    const myEarlyDeaths = myKey ? earlyLaneDeaths15m.byLane[myKey] : 0;
    earlyAllyNonSelfDeaths15m = Math.max(0, earlyLaneDeaths15m.total - myEarlyDeaths);
  }

  return classifyMatch({
    win: Boolean(me.win),
    snapshotMinute: goldSnap.snapshotMinute,
    teamGoldDiff15m: goldSnap.teamGoldDiff,
    otherLanesGoldDiff15m: goldSnap.otherLanesGoldDiff,
    selfGoldDiff15m: goldSnap.selfGoldDiff,
    earlyAllyNonSelfDeaths15m,
    selfKillParticipationPct,
    selfDamageSharePct,
    alliesTroll,
    enemyTroll,
    hasTimelineData: goldSnap.teamGoldDiff != null,
  });
}

export interface CoachAnalysisClassificationRow {
  win?: boolean | null;
  death_timeline?: Array<{
    min?: number | null;
    timestampSec?: number | null;
    timestamp?: number | null;
    teamGoldDiffAtDeath?: number | null;
    matchClassification?: MatchClassificationCategory | null;
  }> | null;
  matchClassification?: Partial<Pick<MatchClassificationResult, 'category' | 'weaknessWeight'>> | null;
  match_classification?: Partial<Pick<MatchClassificationResult, 'category' | 'weaknessWeight'>> | null;
  alliesTroll?: TrollAnalysisResult | null;
  enemyTroll?: TrollAnalysisResult | null;
  teamGoldDiff15m?: number | null;
  otherLanesGoldDiff15m?: number | null;
  selfGoldDiff15m?: number | null;
}

/**
 * coach_analyses の蓄積行（試合詳細・フルタイムラインを持たない軽量行）から
 * 弱点集計用の分類と重みを決定的に解決するフォールバック関数。
 *
 * 1. 行に matchClassification / match_classification が付いていればそれを優先採用する。
 * 2. death_timeline 内に coachPostGame.ts で記録された matchClassification タグがあればそれを復元する。
 * 3. alliesTroll/enemyTroll の検知あり、または teamGoldDiff15m が渡されていれば classifyMatch() で判定する。
 * 4. それも無い場合は、敗北試合かつ death_timeline 内の15分以前デスに
 *    teamGoldDiffAtDeath <= -3500G の実測記録がある場合のみ「不可抗力負け」として軽量化する。
 * 5. 根拠データ不足時は断定せず「勝負試合（重み 1.0）」を返す。
 */
export function resolveClassificationForAnalysisRow(
  row: CoachAnalysisClassificationRow,
): { category: MatchClassificationCategory; weaknessWeight: number } {
  const pre = row.matchClassification ?? row.match_classification;
  if (pre?.category && pre.category in MATCH_CLASSIFICATION_WEIGHTS) {
    const category = pre.category;
    const weight =
      typeof pre.weaknessWeight === 'number' && Number.isFinite(pre.weaknessWeight) && pre.weaknessWeight >= 0
        ? pre.weaknessWeight
        : MATCH_CLASSIFICATION_WEIGHTS[category];
    return { category, weaknessWeight: weight };
  }

  if (Array.isArray(row.death_timeline) && row.death_timeline.length > 0) {
    const tagged = row.death_timeline.find(
      (ev) => ev?.matchClassification && ev.matchClassification in MATCH_CLASSIFICATION_WEIGHTS,
    )?.matchClassification;
    if (tagged) {
      return {
        category: tagged,
        weaknessWeight: MATCH_CLASSIFICATION_WEIGHTS[tagged],
      };
    }
  }

  if (row.alliesTroll?.detected || row.enemyTroll?.detected || typeof row.teamGoldDiff15m === 'number') {
    const res = classifyMatch({
      win: Boolean(row.win),
      alliesTroll: row.alliesTroll,
      enemyTroll: row.enemyTroll,
      teamGoldDiff15m: row.teamGoldDiff15m,
      otherLanesGoldDiff15m: row.otherLanesGoldDiff15m,
      selfGoldDiff15m: row.selfGoldDiff15m,
      hasTimelineData: typeof row.teamGoldDiff15m === 'number',
    });
    return { category: res.category, weaknessWeight: res.weaknessWeight };
  }

  if (row.win === false && Array.isArray(row.death_timeline) && row.death_timeline.length > 0) {
    const T = MATCH_CLASSIFICATION_THRESHOLDS;
    let worstEarlyTeamGoldDiff: number | null = null;
    for (const ev of row.death_timeline) {
      if (typeof ev?.teamGoldDiffAtDeath !== 'number' || !Number.isFinite(ev.teamGoldDiffAtDeath)) continue;
      const min =
        typeof ev.min === 'number'
          ? ev.min
          : typeof ev.timestampSec === 'number'
            ? Math.floor(ev.timestampSec / 60)
            : typeof ev.timestamp === 'number'
              ? Math.floor(ev.timestamp / 60000)
              : null;
      if (min != null && min <= T.FALLBACK_EARLY_DEATH_MAX_MINUTE) {
        if (worstEarlyTeamGoldDiff === null || ev.teamGoldDiffAtDeath < worstEarlyTeamGoldDiff) {
          worstEarlyTeamGoldDiff = ev.teamGoldDiffAtDeath;
        }
      }
    }
    if (worstEarlyTeamGoldDiff !== null && worstEarlyTeamGoldDiff <= T.FALLBACK_EARLY_DEATH_TEAM_GOLD_DIFF) {
      return {
        category: 'unavoidable_loss',
        weaknessWeight: MATCH_CLASSIFICATION_WEIGHTS.unavoidable_loss,
      };
    }
  }

  return { category: 'contested', weaknessWeight: MATCH_CLASSIFICATION_WEIGHTS.contested };
}

export interface ClassificationDistributionSummary {
  total: number;
  counts: Record<MatchClassificationCategory, number>;
  /** 勝負試合の勝敗内訳（勝敗不明は contestedUnknown） */
  contestedWin: number;
  contestedLoss: number;
  contestedUnknown: number;
  ratesPct: Record<MatchClassificationCategory, number>;
  summaryLine: string;
}

/**
 * 複数試合の分類結果から実測分布（件数・割合%）を集計する較正ヘルパー。
 * 勝負試合は勝ち/負けの内訳も併記する（SPEC 61・2026-12-25本人指摘）。
 * 勝敗は `win` または `evidence.win` から取る。どちらも無ければ不明として数える。
 */
export function summarizeClassificationDistribution(
  results: Array<
    Pick<MatchClassificationResult, 'category'> & {
      win?: boolean | null;
      evidence?: Pick<MatchClassificationEvidence, 'win'>;
    }
  >,
): ClassificationDistributionSummary {
  const counts: Record<MatchClassificationCategory, number> = {
    free_win: 0,
    unavoidable_loss: 0,
    contested: 0,
  };
  let contestedWin = 0;
  let contestedLoss = 0;
  let contestedUnknown = 0;
  for (const r of results) {
    if (r.category in counts) counts[r.category]++;
    if (r.category === 'contested') {
      const win = typeof r.win === 'boolean' ? r.win : r.evidence?.win;
      if (win === true) contestedWin++;
      else if (win === false) contestedLoss++;
      else contestedUnknown++;
    }
  }
  const total = results.length;
  const pct = (c: number) => (total > 0 ? Math.round((c / total) * 1000) / 10 : 0);
  const ratesPct: Record<MatchClassificationCategory, number> = {
    free_win: pct(counts.free_win),
    unavoidable_loss: pct(counts.unavoidable_loss),
    contested: pct(counts.contested),
  };
  const contestedDetail =
    counts.contested === 0
      ? ''
      : contestedUnknown > 0
        ? `（勝ち${contestedWin}・負け${contestedLoss}・勝敗不明${contestedUnknown}）`
        : `（勝ち${contestedWin}・負け${contestedLoss}）`;
  return {
    total,
    counts,
    contestedWin,
    contestedLoss,
    contestedUnknown,
    ratesPct,
    summaryLine:
      total === 0
        ? '試合分類分布: データなし'
        : `計${total}戦: 拾い勝ち${counts.free_win}戦(${ratesPct.free_win}%) / 不可抗力負け${counts.unavoidable_loss}戦(${ratesPct.unavoidable_loss}%) / 勝負試合${counts.contested}戦(${ratesPct.contested}%)${contestedDetail}`,
  };
}
