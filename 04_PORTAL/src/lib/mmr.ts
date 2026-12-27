/**
 * KTM MMR計算ロジック (match.gs の TypeScript移植)
 */

import type { Role } from './balancer';
import type { SupabaseClient } from '@supabase/supabase-js';
import rawKtmTiers from '../shared/ktm_tiers.json';
import { fetchAllRows } from './fetchAll';
import { calculateSmoothedWinRate, calculateSurrenderMmrMitigation } from './balancer/mmrImprovement';
import { isEventMatch } from './matchType';


// BRONZEが以前UNRANKEDと同値(1200)になっていた(2026-08-08発覚)。自己申告でBRONZEを
// 選んだプレイヤーが、未申告(UNRANKED)より低いIRON(1100)寄りの扱いになる一方、
// UNRANKEDと区別が付かなくなるという矛盾があった。IRON(1100)〜SILVER(1350)の間の
// 値(1250)に是正し、全ティアを一意な値にする。
export const RANKS: Record<string, number> = {
  'UNRANKED': 1200, 'IRON': 1100, 'BRONZE': 1250, 'SILVER': 1350, 'GOLD': 1500,
  'PLATINUM': 1650, 'EMERALD': 1800, 'DIAMOND': 2000, 'MASTER': 2200,
  'GRANDMASTER': 2400, 'CHALLENGER': 2600
};

// highest_rankの選択肢一覧（管理画面のセレクトボックス用）。
// ディビジョン(I/II/III/IV)は不要とのユーザー判断のため、ティア名のみを選択肢にする。
// calculateInitialMmr()もhighestRank.split(' ')[0]でティア部分しか見ておらず、
// ディビジョンはMMR計算にも一切使われていなかった（表示上の情報でしかなかった）。
export const HIGHEST_RANK_OPTIONS: string[] = [
  'UNRANKED', 'IRON', 'BRONZE', 'SILVER', 'GOLD', 'PLATINUM', 'EMERALD', 'DIAMOND',
  'MASTER', 'GRANDMASTER', 'CHALLENGER',
];

// ランクの高さ比較用。highest_rank(=これまでの最高ランク)を同期で「下げない」ために使う。
const TIER_ORDER: Record<string, number> = {
  UNRANKED: -1, IRON: 0, BRONZE: 1, SILVER: 2, GOLD: 3, PLATINUM: 4,
  EMERALD: 5, DIAMOND: 6, MASTER: 7, GRANDMASTER: 8, CHALLENGER: 9,
};
const DIV_ORDER: Record<string, number> = { IV: 0, III: 1, II: 2, I: 3 };

/** "GOLD II" 等を比較可能な数値に。未ランク/不明は -1。 */
export function rankScore(rank?: string | null): number {
  if (!rank) return -1;
  const parts = rank.trim().toUpperCase().split(/\s+/);
  const t = TIER_ORDER[parts[0]];
  if (t === undefined) return -1;
  const d = DIV_ORDER[parts[1]] ?? 0; // Master以上は division 無し
  return t * 10 + d;
}

/**
 * 2つのランクのうち高い方を返す。Riot同期で「最高ランク」を現在ランクに置き換えて
 * 下げてしまう / 未ランク時にUNRANKEDで上書きする事故を防ぐための共通関数。
 */
export function higherRank(a?: string | null, b?: string | null): string {
  const sa = rankScore(a), sb = rankScore(b);
  if (sa < 0 && sb < 0) return 'UNRANKED';
  if (sa < 0) return b as string;
  if (sb < 0) return a as string;
  return sa >= sb ? (a as string) : (b as string);
}

export interface KtmTier {
  name: string;
  short?: string;
  min: number;
  color: string;
  bg: string;
}

export const KTM_TIERS: KtmTier[] = rawKtmTiers as KtmTier[];

// ランク名からTailwindの文字色クラスを判定するユーティリティ。
// balancer/page.tsxとktm-admin/page.tsxに同一実装が個別コピーされ、ドリフトリスクが
// あったため一元化(known-regression-patterns #4系、2026-08-10)。
export function getColorFromRankName(rank: string): string {
  const r = (rank || "").toUpperCase();
  if (r.includes("IRON")) return "text-muted-strong font-bold";
  if (r.includes("BRONZE")) return "text-primary-700 font-bold";
  if (r.includes("SILVER")) return "text-foreground-subtle font-bold";
  if (r.includes("GOLD")) return "text-primary-700 font-bold";
  if (r.includes("PLATINUM")) return "text-secondary-700 font-bold";
  if (r.includes("EMERALD")) return "text-success-700 font-bold";
  if (r.includes("DIAMOND")) return "text-primary-700 font-bold";
  if (r.includes("MASTER")) return "text-primary-700 font-bold";
  if (r.includes("GRANDMASTER")) return "text-danger-500 font-bold";
  if (r.includes("CHALLENGER")) return "text-primary-700 font-bold";
  return "text-faint font-medium";
}

export function getKtmRank(mmr: number): { name: string; color: string; bg: string } {
  const tier = KTM_TIERS.find(t => mmr >= t.min);
  return tier ? { name: tier.name, color: tier.color, bg: tier.bg } : { name: 'UNRANKED', color: 'text-faint', bg: 'bg-gray-800' };
}

/**
 * 登録ランク（PLATINUM, GOLD IV 等）から直接バッジ配色を取得する共通関数
 *
 * ⚠️ ここの寒色（sky / purple / blue）は `.claude/rules/ui-conventions.md` の
 * 寒色ネオン禁止に対する**意図的な例外**として維持している。
 * 2026-09-30にポータル全体の色統一（寒色→teal/amber）を行った際にここも機械的に
 * 置換したところ、CHALLENGER・DIAMOND・PLATINUM が3つとも teal になり、
 * 階級を色で見分けられなくなった。ランク色は装飾ではなくプレイヤーが読む
 * 意味のあるデータ（LoL公式の階級色）で、Diamondを金色にすると情報として誤りになる。
 * なお発光やborder-glowは使っておらず、`bg-X/10` と `border-X/30` の淡い塗りのみ。
 */
export function getRankBadgeStyle(rank?: string | null): { bg: string; color: string; border: string } {
  const r = (rank || '').toUpperCase().trim();
  if (r.includes('CHALLENGER')) return { bg: 'bg-sky-500/10', color: 'text-sky-600 dark:text-sky-400', border: 'border-sky-500/30' };
  if (r.includes('GRANDMASTER')) return { bg: 'bg-danger-500/10', color: 'text-danger-600 dark:text-danger-400', border: 'border-danger-edge-strong/30' };
  if (r.includes('MASTER')) return { bg: 'bg-purple-500/10', color: 'text-purple-600 dark:text-purple-400', border: 'border-purple-500/30' };
  if (r.includes('DIAMOND')) return { bg: 'bg-blue-500/10', color: 'text-blue-600 dark:text-blue-400', border: 'border-blue-500/30' };
  if (r.includes('EMERALD')) return { bg: 'bg-success-500/10', color: 'text-success-600 dark:text-success-400', border: 'border-success-edge-strong/30' };
  if (r.includes('PLATINUM')) return { bg: 'bg-secondary-500/10', color: 'text-secondary-600 dark:text-secondary-400', border: 'border-secondary-edge-strong/30' };
  if (r.includes('GOLD')) return { bg: 'bg-primary-500/10', color: 'text-primary-700 dark:text-primary-400', border: 'border-primary-edge-strong/30' };
  if (r.includes('SILVER')) return { bg: 'bg-slate-400/10', color: 'text-muted dark:text-faint', border: 'border-border/30' };
  if (r.includes('BRONZE')) return { bg: 'bg-primary-800/10', color: 'text-primary-800 dark:text-primary-600', border: 'border-primary-edge-strong/30' };
  if (r.includes('IRON')) return { bg: 'bg-zinc-500/10', color: 'text-muted dark:text-faint', border: 'border-zinc-500/30' };
  return { bg: 'bg-stone-500/10', color: 'text-muted', border: 'border-stone-500/30' };
}

/**
 * プレイヤーレコードから一番高いレーンのMMR（最高レーンMMR）を取得する共通関数
 */
export function getHighestLaneMmr(player: any): number {
  if (!player) return 1200;
  const laneMmrs = [
    player.mmr_top,
    player.mmr_jg,
    player.mmr_mid,
    player.mmr_adc,
    player.mmr_sup,
  ].map((v) => (v != null ? Number(v) : null)).filter((v): v is number => v !== null && !isNaN(v));

  if (laneMmrs.length > 0) {
    return Math.max(...laneMmrs);
  }
  return player.mmr != null ? Number(player.mmr) : 1200;
}


export interface RolePreferences {
  primary?: string;
  secondary?: string;
}

/**
 * プレイヤーの最高ランクとレーン習熟度から、各レーンの初期MMRを算出する
 */
export function calculateInitialMmr(highestRank: string | null, role: string, prefs: RolePreferences | null): number {
  const rankStr = highestRank ? highestRank.split(' ')[0].toUpperCase() : 'UNRANKED';
  const originalRankMmr = RANKS[rankStr] || 1200;
  
  // 初期レートの圧縮 (Soft Reset)
  const COMPRESSION_RATE = 0.8;
  const baseMmr = Math.round(1200 + (originalRankMmr - 1200) * COMPRESSION_RATE);

  if (!prefs) return baseMmr - 120;

  // 表記揺れ吸収
  const norm = (r: string) => {
    if (!r) return '';
    const upper = r.toUpperCase();
    if (upper === 'JUNGLE') return 'JG';
    if (upper === 'SUPPORT') return 'SUP';
    return upper;
  };

  const p = norm(prefs.primary as string);
  const s = norm(prefs.secondary as string);
  const r = norm(role);

  if (p === r) {
    return baseMmr; // メインレーンは減衰なし
  }
  // ALL/FILL/- の場合はすべてサブレーン扱いとする（実測勝率49.7%に合わせて適正化）
  if (p === 'ALL' || p === 'FILL' || p === '-') {
    return baseMmr - 80;
  }
  // 第2希望と一致、または第2希望が ALL/FILL（第2希望おまかせ）ならサブレーン扱い（-80）
  // ※ s === '-'（第2希望なし）の場合はここに入らず、下の完全オフロール（-120）へ進むのが正しい挙動
  if (s === r || s === 'ALL' || s === 'FILL') {
    return baseMmr - 80; // サブレーン（旧-100から緩和）
  }
  
  return baseMmr - 120; // 完全オフロール（旧-200から実測勝率53.6%に合わせて-120に大幅緩和）
}

export interface MmrCalcContext {
  // --- calculateNewMMR が実際に使う項目 ---
  currentMmr: number;
  opponentMmr: number;
  isWin: boolean;
  // K/D/A は未入力(null)と0を区別する(2026-12-27確定)。いずれか未入力ならKDAボーナス・デス0特例は適用しない
  kills: number | null;
  deaths: number | null;
  assists: number | null;
  matchupCount: number; // 相手との対面回数
  totalWinRate: number; // 全体勝率 (0~100)
  role: string;
  // --- 以下は現行の計算では未使用（将来のスタッツ加点用に型だけ残す / M1で任意化）。
  //     未使用の項目を毎試合計算する無駄を避けるため optional にした。 ---
  mainRank?: string;
  numGames?: number;
  visionScore?: number;
  cs?: number;
  damageDealt?: number;
  damageTaken?: number;
  objectiveDamage?: number;
  healShield?: number;
  teamTotalKills?: number;
  isDamageMvp?: boolean;
  isObjectiveMvp?: boolean;
  isTankMvp?: boolean;
  isHealMvp?: boolean;
  csd15?: number; // 15分時点での対面とのCS差
}

/**
 * KDAボーナス（2026-10-17 改訂）。
 * 位置づけ: 勝ち負けはチーム次第でどうしようもない場合があるので、その救済。
 * - 負けた試合: 負けた人の普通より活躍していれば減点を軽くする（最低 -3 は下がる。calculateNewMMR の下限）
 * - 勝った試合: 勝った人の普通より上回った時だけ上乗せ（キャリーした人が報われ、運ばれた人には付かない）
 *
 * 経緯: 以前は勝ち負け共通の基準 2.0（サポート +0.8）・最大 +15 だったが、勝った側の KDA は中央値 5.25 と
 * 自然に高く（77% が KDA 3 以上）、勝者のほぼ全員が満額を受け取り MMR 全体が膨らんでいた。いったん最大 +7.5 に
 * 半減したが、救済として弱くなりすぎるためユーザー判断で +15 に戻し、基準を「勝ち負け×ロール」の中央値に分けた。
 * バックテスト（133試合）では、予測のずれ 0.7061（旧 0.7098 / 半減 0.7080）で3方式のうち最も良かった。
 */
export const KDA_BONUS_MAX = 15;
/**
 * 勝ち負け×ロールごとの基準KDA（2026-11-15 改訂）。
 * - SUP: 5.7 ➔ 4.5（キルを取らずピール・視界取りを行うサポート職人が正当に報われるよう緩和）
 * - TOP: 3.5 ➔ 3.0（孤立レーンで耐え抜いて勝ったトップレーナーを適正評価）
 */
export const KDA_BASELINE_WIN: Record<string, number> = { TOP: 3.0, JG: 7.0, MID: 4.5, ADC: 5.8, SUP: 4.5 };
export const KDA_BASELINE_LOSS: Record<string, number> = { TOP: 1.2, JG: 1.6, MID: 1.0, ADC: 1.4, SUP: 1.1 };
const KDA_BASELINE_DEFAULT = { win: 5.25, loss: 1.3 }; // 勝ち・負け全体の中央値（ロール不明時）
export const kdaBaseline = (role: string | undefined, isWin: boolean) =>
  (isWin ? KDA_BASELINE_WIN : KDA_BASELINE_LOSS)[(role || '').toUpperCase()]
  ?? (isWin ? KDA_BASELINE_DEFAULT.win : KDA_BASELINE_DEFAULT.loss);
/** 同じロール・同じ結果の基準KDAからの加点。基準 +3.0 で上限 */
export const calculateKdaBonus = (kdaScore: number, role: string | undefined, isWin: boolean) =>
  Math.max(0, Math.min(KDA_BONUS_MAX, (kdaScore - kdaBaseline(role, isWin)) * 5));

/**
 * 勝敗の基本点(2026-12-27確定: 勝ち+14/負け-22、旧+18/-20)。
 * KDA記録100試合で1人1試合平均約+4膨らんでいた分(主因KDAボーナス平均+4.6)を相殺する。
 * calculateNewMMR と calculateNewMMRDetailed の両方がこの定数を使う(片方だけ変えると最終値と内訳がずれる)。
 */
export const MMR_BASE_WIN = 14;
export const MMR_BASE_LOSS = -22;

/**
 * 単試合KDA。デス0は (キル+アシスト)×1.2 が正式仕様(2026-12-27確定、MMR・履歴表示共通)。
 * K/D/Aのいずれかが未入力(null/undefined)なら null を返し、ボーナス・デス0特例を適用しない。
 * ※集計KDA(合計(K+A)÷合計デス、デス合計0ならK+A合計)は別定義。
 */
export function kdaScoreOrNull(
  kills: number | null | undefined,
  deaths: number | null | undefined,
  assists: number | null | undefined,
): number | null {
  if (kills == null || deaths == null || assists == null) return null;
  return deaths === 0 ? (kills + assists) * 1.2 : (kills + assists) / deaths;
}

/** 格上撃破ボーナス(+2〜+6)。対面MMR+200以上で、勝利または敗北時KDAが負け基準+1.0以上。KDA未入力の敗北は条件を満たさない。 */
export function calculateGiantKillingBonus(mmrDiff: number, isWin: boolean, kdaScore: number | null, role: string | undefined): number {
  if (mmrDiff >= 200 && (isWin || (kdaScore != null && kdaScore >= kdaBaseline(role, false) + 1.0))) {
    return Math.min(6, Math.max(2, Math.round(mmrDiff / 80)));
  }
  return 0;
}

export function calculateNewMMR(ctx: MmrCalcContext): number {
  const { currentMmr, opponentMmr, isWin, kills, deaths, assists, role, matchupCount } = ctx;

  // プレースメント: そのレーンでの試合数が5未満なら、対面ダンパーを無効化し変動を1.5倍にして
  // 早く適正レートへ寄せる(N5)。numGamesが渡されない場合は通常扱い。
  const isPlacement = (ctx.numGames ?? 0) < 5;

  // ① 勝敗のベースポイント (スタッツ加点がなくなった分、ベースを少し底上げ)
  let baseDelta = isWin ? MMR_BASE_WIN : MMR_BASE_LOSS;

  // ② 格差補正 (Elo Gravity)
  // 相手チームの同ロールとのMMR差分を計算
  const mmrDiff = opponentMmr - currentMmr;
  let eloBonus = 0;
  if (mmrDiff > 0) {
    // 相手が格上: 最大+15程度の補正
    eloBonus = Math.min(15, mmrDiff / 15);
  } else if (mmrDiff < 0) {
    // 相手が格下: 最大-10程度の補正
    eloBonus = Math.max(-10, mmrDiff / 20);
  }

  // 勝率のベイズ平滑化（試合数10未満の極端な偏りによるインフレペナルティ誤爆を防止）
  const numG = ctx.numGames ?? 0;
  const rawWr = ctx.totalWinRate ?? 50;
  const effectiveWinRate = numG > 0 && numG < 10
    ? calculateSmoothedWinRate(Math.round((rawWr / 100) * numG), numG)
    : rawWr;

  if (isWin) {
    baseDelta += eloBonus; // 格上に勝てば爆上がり、格下に勝っても少し上がり幅が減る程度
    // 高勝率(60%超)プレイヤーは勝ち幅も抑える(N6: M2の対称。インフレをより効かせる)
    if (effectiveWinRate > 60) {
      const winGainPenalty = Math.min(8, (effectiveWinRate - 60) * 0.5);
      baseDelta -= winGainPenalty;
    }
  } else {
    // 負けた場合、格上相手ならマイナスが軽減されるが、最低でも -2 は下がるようにする
    baseDelta = Math.min(-2, baseDelta + eloBonus);

    // ★ 追加: 高勝率プレイヤー(60%以上)のインフレ抑制ペナルティ
    if (effectiveWinRate > 60) {
      const winRatePenalty = Math.min(8, (effectiveWinRate - 60) * 0.5);
      baseDelta -= winRatePenalty;
    }
  }

  // ③ KDAボーナス (手動入力パラメータのキル・デス・アシストから実力を正しく評価)
  // 未入力(null)と0を区別し、未入力時はボーナス・デス0特例を適用しない(2026-12-27確定)
  const kdaScore = kdaScoreOrNull(kills, deaths, assists);

  // 同じロール・同じ結果（勝ち／負け）の基準KDAから加点（最大 +KDA_BONUS_MAX）。考え方は calculateKdaBonus の説明を参照
  const kdaBonus = kdaScore == null ? 0 : calculateKdaBonus(kdaScore, role, isWin);

  // ③-B ジャイアントキリング加点 (格上対面 MMR+200以上に勝利・高KDAを達成した際の快挙ボーナス)
  const giantKillingBonus = calculateGiantKillingBonus(mmrDiff, isWin, kdaScore, role);

  // ④ 対面回数補正 (案A: 完全撤廃)
  // 身内カスタムでの勝利の達成感・手応えを最大化するため、対面回数による減衰(0.9~0.7倍)は完全廃止(1.0倍固定)。
  const matchupDampener = 1.0;

  // ボーナスを合算
  let delta = (baseDelta + kdaBonus + giantKillingBonus) * matchupDampener;
  if (isPlacement) delta *= 1.5; // プレースメント中は変動を増幅(N5)
  delta = Math.round(delta);

  // ⑤ 上限・下限のセーフティ（プレースメント中は上限/下限を広げて早く動かす）
  if (isWin) {
    delta = Math.max(0, Math.min(isPlacement ? 70 : 50, delta));
  } else {
    // 敗北は必ず最低3ポイント減点する(M2)。以前は高KDA×格上相手だと加点で相殺され
    // delta が0になり「負けても下がらない」ことがあり、レートの上振れ(インフレ)要因だった。
    delta = Math.max(isPlacement ? -60 : -40, Math.min(-3, delta));
  }

  return delta;
}

/** 他4レーンへの波及率。記録・リビルド・MMR推移グラフの逆算で同じ値を使う（2026-10-16 定数化） */
export const CROSS_LANE_RIPPLE_RATIO = 0.25;
/**
 * 波及を受けるのは「そのレーンの試合数がこれ未満」のレーンだけ（2026-10-17 ユーザー判断、10試合）。
 * 実績のあるレーンまで、他レーンの勝敗で毎試合上下するのは根拠が弱いため。
 */
export const CROSS_LANE_RIPPLE_MAX_GAMES = 10;

export type LaneKey = 'TOP' | 'JG' | 'MID' | 'ADC' | 'SUP';

/** そのレーンが波及を受けるか（試合前の、そのレーンの試合数で判定） */
export const receivesRipple = (laneGamesBefore: number | null | undefined) =>
  (Number(laneGamesBefore) || 0) < CROSS_LANE_RIPPLE_MAX_GAMES;

/**
 * ⑤ レーン間MMRの連動 (Cross-Lane MMR Propagation)
 * 出たレーンは delta、他のレーンは「まだ実績の少ない（10試合未満の）レーン」だけ delta の25%を波及させ、
 * 慣れていないレーンも大まかな実力に寄せてオフロール時の初狩り事故を防ぐ。
 * laneGamesBefore はこの試合より前の各レーン試合数。省略時は全レーンに波及（旧挙動）。
 */
export function propagateCrossLaneMmr(
  currentRates: { TOP: number; JG: number; MID: number; ADC: number; SUP: number },
  playedRole: string,
  primaryDelta: number,
  laneGamesBefore?: Partial<Record<LaneKey, number>> | null
): { TOP: number; JG: number; MID: number; ADC: number; SUP: number } {
  const roles: LaneKey[] = ['TOP', 'JG', 'MID', 'ADC', 'SUP'];
  const newRates = { ...currentRates };
  const normRole = (playedRole || '').toUpperCase();
  const subDelta = Math.round(primaryDelta * CROSS_LANE_RIPPLE_RATIO);

  for (const r of roles) {
    if (r === normRole) {
      newRates[r] = Math.max(800, Math.min(3000, currentRates[r] + primaryDelta));
    } else if (!laneGamesBefore || receivesRipple(laneGamesBefore[r])) {
      newRates[r] = Math.max(800, Math.min(3000, currentRates[r] + subDelta));
    }
  }

  return newRates;
}

// M-03: MMR変動の内訳。「なぜ+18なのか」をUIで見せるための構造。
export interface MmrBreakdown {
  base: number;        // 勝敗ベース(+14/-22)
  elo: number;         // 格差補正(相手の強さ)
  wrAdjust: number;    // 高勝率補正(N6/M2)
  kda: number;         // KDAボーナス
  giantKilling?: number; // 格上撃破(+2〜+6)。旧レコードには無いため表示側は ?? 0(2026-12-27追加)
  dampener: number;    // 対面回数係数(0.7〜1.0)
  placement: boolean;  // プレースメント(×1.5)適用か
  final: number;       // クランプ後の最終変動
}

/** calculateNewMMR と同一ロジックで、最終値に加えて内訳も返す(M-03)。 */
export function calculateNewMMRDetailed(ctx: MmrCalcContext): { delta: number; breakdown: MmrBreakdown } {
  const { currentMmr, opponentMmr, kills, deaths, assists, role, matchupCount, isWin } = ctx as any;
  const placement = (ctx.numGames ?? 999) < 5;
  const base = ctx.isWin ? MMR_BASE_WIN : MMR_BASE_LOSS;
  const mmrDiff = ctx.opponentMmr - ctx.currentMmr;
  let elo = 0;
  if (mmrDiff > 0) elo = Math.min(15, mmrDiff / 15);
  else if (mmrDiff < 0) elo = Math.max(-10, mmrDiff / 20);
  let wrAdjust = 0;
  const numG = ctx.numGames ?? 0;
  const rawWr = ctx.totalWinRate ?? 50;
  const effectiveWinRate = numG > 0 && numG < 10
    ? calculateSmoothedWinRate(Math.round((rawWr / 100) * numG), numG)
    : rawWr;
  if (effectiveWinRate > 60) wrAdjust = -Math.min(8, (effectiveWinRate - 60) * 0.5);
  const kdaScore = kdaScoreOrNull(ctx.kills, ctx.deaths, ctx.assists);
  const kda = kdaScore == null ? 0 : calculateKdaBonus(kdaScore, ctx.role, ctx.isWin);
  const giantKilling = calculateGiantKillingBonus(mmrDiff, ctx.isWin, kdaScore, ctx.role);
  const dampener = 1.0;
  const delta = calculateNewMMR(ctx); // 最終値は本体ロジックで算出（挙動の一貫性を保証）
  return {
    delta,
    breakdown: {
      base, elo: Math.round(elo * 10) / 10, wrAdjust: Math.round(wrAdjust * 10) / 10,
      kda: Math.round(kda * 10) / 10, giantKilling, dampener, placement, final: delta,
    },
  };
}

export interface LaneMmrs { TOP: number; JG: number; MID: number; ADC: number; SUP: number }
export interface LaneGames { TOP?: number; JG?: number; MID?: number; ADC?: number; SUP?: number }

// 代表MMRの信頼度が総試合数に応じて増すしきい値。総試合数がこの値に達するまでは
// 「試合数で重み付けた値」と「5レーン単純平均」を按分してブレンドする(2026-08-08是正)。
// 以前は1試合でもあればその重み付け平均を100%採用しており、例えば TOP を1戦しただけの
// プレイヤーの代表MMRが「TOP1戦後の値そのもの」になり、未検証の他4レーンの初期推定が
// 完全に無視されてしまっていた。
const REPRESENTATIVE_MMR_CONFIDENCE_GAMES = 10;

/**
 * 代表MMR（ktm_players.mmr）を「実際にプレイしたレーンの試合数」で重み付け平均して算出する。
 * ライブ更新(match/record)とフルリビルド(performFullMmrRebuild)の両方から呼び、両経路で
 * 同じ値になるようにするための共通関数(N1)。試合数が全く無い場合は5レーン単純平均のみを使う。
 */
export function computeRepresentativeMmr(mmrs: LaneMmrs, games?: LaneGames | null): number {
  const lanes: (keyof LaneMmrs)[] = ['TOP', 'JG', 'MID', 'ADC', 'SUP'];
  let wSum = 0, gSum = 0;
  for (const l of lanes) {
    const g = (games && games[l]) || 0;
    wSum += mmrs[l] * g;
    gSum += g;
  }
  const flatAvg = (mmrs.TOP + mmrs.JG + mmrs.MID + mmrs.ADC + mmrs.SUP) / 5;
  if (gSum <= 0) return Math.round(flatAvg);

  const weightedAvg = wSum / gSum;
  const confidence = Math.min(1, gSum / REPRESENTATIVE_MMR_CONFIDENCE_GAMES);
  return Math.round(weightedAvg * confidence + flatAvg * (1 - confidence));
}

export function calculateKdaScore(
  kills: number | null | undefined,
  deaths: number | null | undefined,
  assists: number | null | undefined,
): number | null {
  const score = kdaScoreOrNull(kills, deaths, assists);
  return score == null ? null : Number(score.toFixed(2));
}

/**
 * 全試合を古い順に再生して、各選手のレーン別 MMR・試合数と、参加者行の delta/内訳を計算する（DB には書かない）。
 * 2026-10-16: performFullMmrRebuild から切り出し、整合性チェック（/api/mmr/check-integrity）も同じ計算を使う。
 * それまで整合性チェックは計算を別に持っており、リビルドに「全レーン波及・早期投了の緩和・エキシビション除外」を
 * 入れた後もそれが反映されず、リビルド直後でも全員「ズレあり」と表示され続けていた。
 */
export async function replayMmrHistory(supabase: SupabaseClient) {
  const { data: allPlayers, error: pError } = await supabase.from('ktm_players').select('*');
  if (pError || !allPlayers) throw pError;

  const playersMap = new Map();
  const playersByDiscord = new Map();
  for (const p of allPlayers) {
    // 初期値計算には「初回Rebuild時に凍結した希望レーン(initial_prefs)」と「参加当時の最高ランク(initial_highest_rank)」を使う。
    // 無ければ現在の希望・ランクを使い、後段でinitial_prefs / initial_highest_rank として保存する（以後は固定）。
    // これにより希望レーンを変えたりソロQで昇格しても、Rebuildで過去の出発点が変わらない。
    const prefs = p.initial_prefs || p.role_preferences || { primary: 'ALL', secondary: '-' };
    const initialRank = p.metadata?.initial_highest_rank || p.highest_rank || 'UNRANKED';
    const memObj = {
      id: p.id, name: p.name, discord_id: p.discord_id || null, highest_rank: p.highest_rank, role_preferences: prefs,
      // 初回のみ initial_prefs / initial_highest_rank を保存するためのフラグ（既に凍結済みなら保存しない）
      needsInitialPrefs: !p.initial_prefs && !!p.role_preferences,
      needsInitialRank: !p.metadata?.initial_highest_rank,
      frozenPrefs: prefs,
      frozenRank: initialRank,
      existingMetadata: p.metadata || {},
      mmr_top: calculateInitialMmr(initialRank, 'TOP', prefs),
      mmr_jg: calculateInitialMmr(initialRank, 'JG', prefs),
      mmr_mid: calculateInitialMmr(initialRank, 'MID', prefs),
      mmr_adc: calculateInitialMmr(initialRank, 'ADC', prefs),
      mmr_sup: calculateInitialMmr(initialRank, 'SUP', prefs),
      totalGames: 0, totalWins: 0, laneGames: { TOP: 0, JG: 0, MID: 0, ADC: 0, SUP: 0 }
    };
    playersMap.set(p.name, memObj);
    if (p.discord_id) playersByDiscord.set(p.discord_id, memObj);
  }
  // 参加者行を discord_id 優先で解決（無ければ名前フォールバック）。改名しても累積が同じ選手に集約される。
  const resolveMember = (part: any) => (part && part.discord_id && playersByDiscord.get(part.discord_id)) || playersMap.get(part.player_name);
  // マッチ内スナップショット/対戦履歴のキー（discord_idがあればそれ、無ければ名前）
  const keyOf = (part: any) => part.discord_id || part.player_name;

  // 2026-10-16: 試合記録（/api/match/record）と同じ計算にそろえるため、試合時間とエキシビション判定も読む。
  // それまでリビルドは「全レーン波及(25%)」「早期投了の緩和」「エキシビション除外」を行っておらず、
  // リビルドすると記録時に付いた分が消えて値が変わる状態だった。
  let { data: allMatches, error: mError } = await fetchAllRows((from, to) =>
    supabase
      .from('ktm_matches')
      .select('id, winning_team, game_duration, riot_match_id, match_type')
      .order('created_at', { ascending: true })
      .order('id', { ascending: true })
      .range(from, to)
  );
  // DB に match_type カラムが未配備の場合のフォールバック
  if (mError && ((mError as any).code === '42703' || String((mError as any).message).includes('match_type'))) {
    const fallback = await fetchAllRows((from, to) =>
      supabase
        .from('ktm_matches')
        .select('id, winning_team, game_duration, riot_match_id')
        .order('created_at', { ascending: true })
        .order('id', { ascending: true })
        .range(from, to)
    );
    allMatches = fallback.data ? fallback.data.map((m: any) => ({ ...m, match_type: null })) : null;
    mError = fallback.error;
  }
  if (mError || !allMatches) throw mError;

  // すべての参加者データを一括ロードして match_id ごとにマッピング (N+1問題の解消)
  // 1000件超に備えページネーションで全件取得（欠落するとMMR再計算が不正確になる）
  const { data: allParticipants, error: pErr } = await fetchAllRows((from, to) =>
    supabase.from('ktm_match_participants').select('*').range(from, to)
  );
  if (pErr) throw pErr;

  const participantsByMatch = new Map<string, any[]>();
  if (allParticipants) {
    for (const part of allParticipants) {
      const list = participantsByMatch.get(part.match_id) || [];
      list.push(part);
      participantsByMatch.set(part.match_id, list);
    }
  }

  const participantUpdates: any[] = [];
  const matchupHistoryMap = new Map<string, number>(); // "PlayerA<=>PlayerB:ROLE" -> count

  for (const match of allMatches) {
    const participants = participantsByMatch.get(match.id) || [];
    if (!participants || participants.length === 0) continue;
    // エキシビション（お祭り・イベントマッチ）は記録時と同じく MMR も試合数も動かさない
    if (isEventMatch(match)) continue;
    const durationSec = Number(match.game_duration) || 0;
    const blueTeam = participants.filter((p: any) => p.team === 'BLUE');
    const redTeam = participants.filter((p: any) => p.team === 'RED');

    // 1. このマッチ開始時点での各プレイヤーのMMRや試合数の状態をスナップショットとして保存
    const snapshotMap = new Map<string, any>();
    for (const p of participants) {
      const memPlayer = resolveMember(p);
      if (!memPlayer) continue;
      snapshotMap.set(keyOf(p), {
        mmr_top: memPlayer.mmr_top,
        mmr_jg: memPlayer.mmr_jg,
        mmr_mid: memPlayer.mmr_mid,
        mmr_adc: memPlayer.mmr_adc,
        mmr_sup: memPlayer.mmr_sup,
        totalGames: memPlayer.totalGames,
        totalWins: memPlayer.totalWins,
        laneGames: { ...memPlayer.laneGames }
      });
    }

    const matchDeltas: {
      playerName: string;
      discordId: string | null;
      pkey: string;
      role: string;
      delta: number;
      kdaScore: number | null;
      isWin: boolean;
    }[] = [];

    for (const p of participants) {
      const memPlayer = resolveMember(p);
      const playerSnapshot = snapshotMap.get(keyOf(p));
      if (!memPlayer || !playerSnapshot) continue;

      const role = p.role.toUpperCase();
      const mmrKey = `mmr_${role.toLowerCase()}`;

      const opponentList = p.team === 'BLUE' ? redTeam : blueTeam;
      const opponent = opponentList.find((op: any) => op.role.toUpperCase() === role);
      let opponentMmr = 1200;
      if (opponent) {
        const oppSnapshot = snapshotMap.get(keyOf(opponent));
        if (oppSnapshot) {
          opponentMmr = oppSnapshot[mmrKey] || 1200;
        }
      } else {
        opponentMmr = opponentList.reduce((acc: number, op: any) => {
          const mopSnapshot = snapshotMap.get(keyOf(op));
          return acc + (mopSnapshot ? (mopSnapshot[`mmr_${op.role.toLowerCase()}`] || 1200) : 1200);
        }, 0) / (opponentList.length || 1);
      }

      // 対面相手との対面回数のシミュレーション
      let matchupCount = 0;
      let matchupKey = "";
      if (opponent) {
        matchupKey = [keyOf(p), keyOf(opponent)].sort().join("<=>") + ":" + role;
        matchupCount = matchupHistoryMap.get(matchupKey) || 0;
      }

      const isWin = p.team === match.winning_team;

      // calculateNewMMR が実際に使う項目のみ渡す（未使用スタッツの無駄計算を廃止 M1）
      const ctx: MmrCalcContext = {
        currentMmr: playerSnapshot[mmrKey] || 1200, opponentMmr, isWin,
        kills: p.kills ?? null, deaths: p.deaths ?? null, assists: p.assists ?? null,
        matchupCount,
        totalWinRate: playerSnapshot.totalGames > 0 ? (playerSnapshot.totalWins / playerSnapshot.totalGames) * 100 : 50,
        numGames: playerSnapshot.laneGames[role] || 0, // プレースメント判定用(N5)
        role,
      };

      // M-03: 内訳も一緒に算出し、過去試合にも遡って保存する
      const detailed = calculateNewMMRDetailed(ctx);
      let delta = detailed.delta;
      const breakdown: any = detailed.breakdown;
      // 早期投了（18分未満）の敗北は記録時と同じく減少を半減する。試合時間が記録されている試合のみ
      // （記録時は未入力を30分扱いにしており、ここでも未入力なら緩和しない）
      if (!isWin && durationSec > 0 && durationSec / 60 < 18) {
        const originalDelta = delta;
        delta = calculateSurrenderMmrMitigation(delta, durationSec / 60);
        breakdown.isSurrenderMitigated = true;
        breakdown.originalDelta = originalDelta;
        breakdown.finalDelta = delta;
        breakdown.note = `早期投了(${Math.round(durationSec / 60)}分)による敗北ペナルティ半減緩和`;
      }
      const kdaScore = calculateKdaScore(p.kills ?? null, p.deaths ?? null, p.assists ?? null);

      matchDeltas.push({
        playerName: p.player_name,
        discordId: p.discord_id || null,
        pkey: keyOf(p),
        role,
        delta,
        kdaScore,
        isWin
      });

      // participants のアップデート配列に追加
      participantUpdates.push({ 
        id: p.id, 
        match_id: p.match_id,
        player_name: p.player_name,
        role: p.role,
        team: p.team,
        champion_name: p.champion_name,
        kda_score: kdaScore,
        mmr_delta: delta,
        mmr_breakdown: breakdown // M-03: リビルドでも内訳を保存
      });
    }

    // 2. 全員の計算が終わってから MMR 累積値、試合数を一括更新し、対戦数も記録する
    for (const d of matchDeltas) {
      const memPlayer = resolveMember({ discord_id: d.discordId, player_name: d.playerName });
      if (!memPlayer) continue;

      // 記録時と同じく、出たレーンに delta、他レーンは「この試合前で10試合未満」のレーンだけ 25% を波及させる
      // （laneGames はこの下で加算するので、ここではまだこの試合を含まない＝試合前の数）
      const propagated = propagateCrossLaneMmr(
        { TOP: memPlayer.mmr_top, JG: memPlayer.mmr_jg, MID: memPlayer.mmr_mid, ADC: memPlayer.mmr_adc, SUP: memPlayer.mmr_sup },
        d.role,
        d.delta,
        memPlayer.laneGames
      );
      memPlayer.mmr_top = propagated.TOP;
      memPlayer.mmr_jg = propagated.JG;
      memPlayer.mmr_mid = propagated.MID;
      memPlayer.mmr_adc = propagated.ADC;
      memPlayer.mmr_sup = propagated.SUP;
      memPlayer.totalGames += 1;
      if (d.isWin) memPlayer.totalWins += 1;
      if (memPlayer.laneGames[d.role] !== undefined) memPlayer.laneGames[d.role] += 1;

      // 対面相手との対戦履歴カウントを更新
      const opponent = participants.find((op: any) => keyOf(op) !== d.pkey && op.role.toUpperCase() === d.role);
      if (opponent) {
        const matchupKey = [d.pkey, keyOf(opponent)].sort().join("<=>") + ":" + d.role;
        const currentCount = matchupHistoryMap.get(matchupKey) || 0;
        matchupHistoryMap.set(matchupKey, currentCount + 1);
      }
    }
  }

  return { playersMap, participantUpdates, matchCount: allMatches.length };
}

export async function performFullMmrRebuild(supabase: SupabaseClient) {
  const { playersMap, participantUpdates, matchCount } = await replayMmrHistory(supabase);

  // 参加者テーブルのKDA等一括更新 (タイムアウトを回避するためupsertを用いたバルク更新に変更)
  if (participantUpdates.length > 0) {
    const chunkSize = 100; // 100件ずつまとめてupsertを実行
    for (let i = 0; i < participantUpdates.length; i += chunkSize) {
      const chunk = participantUpdates.slice(i, i + chunkSize);
      
      const { error: updateError } = await supabase
        .from('ktm_match_participants')
        .upsert(chunk.map(pu => ({
          id: pu.id,
          match_id: pu.match_id,
          player_name: pu.player_name,
          role: pu.role,
          team: pu.team,
          champion_name: pu.champion_name,
          kda_score: pu.kda_score,
          mmr_delta: pu.mmr_delta,
          // ⚠️ 2026-09-23 修正: 上の matchDeltas では breakdown を計算しているのに、
          // ここで書き戻す列に含めていなかった。そのため mmr_delta だけが更新され、
          // mmr_breakdown は /api/match/record が最初に書いた古い値のまま残り続け、
          // リビルドを回すたびに両者の食い違いが広がっていた（実測133件・最大16ポイント差）。
          mmr_breakdown: pu.mmr_breakdown
        })));

      if (updateError) {
        throw new Error(`Failed to upsert participants at chunk ${i}: ${updateError.message}`);
      }
    }
  }

  // プレイヤーテーブルのMMR一括更新 (件数が少ないため、Identity制意エラーを避けるべく個別 update で並列処理)
  const playerUpdates = Array.from(playersMap.values()).map(p => {
    // 代表MMRは共通関数で「実際にプレイしたレーンの試合数」で重み付け(M4/N1)。
    // レーン別試合数(games_*)も永続化し、ライブ更新側と同じ計算ができるようにする。
    const avgMmr = computeRepresentativeMmr(
      { TOP: p.mmr_top, JG: p.mmr_jg, MID: p.mmr_mid, ADC: p.mmr_adc, SUP: p.mmr_sup },
      { TOP: p.laneGames.TOP, JG: p.laneGames.JG, MID: p.laneGames.MID, ADC: p.laneGames.ADC, SUP: p.laneGames.SUP }
    );
    return {
      id: p.id,
      mmr_top: p.mmr_top,
      mmr_jg: p.mmr_jg,
      mmr_mid: p.mmr_mid,
      mmr_adc: p.mmr_adc,
      mmr_sup: p.mmr_sup,
      games_top: p.laneGames.TOP,
      games_jg: p.laneGames.JG,
      games_mid: p.laneGames.MID,
      games_adc: p.laneGames.ADC,
      games_sup: p.laneGames.SUP,
      mmr: avgMmr,
      // 初回のみ、初期値計算に使った希望レーン・最高ランクを凍結保存（以後のRebuildで固定される）
      initial_prefs: p.needsInitialPrefs ? p.frozenPrefs : undefined,
      metadata: p.needsInitialRank
        ? { ...p.existingMetadata, initial_highest_rank: p.frozenRank }
        : undefined,
    };
  });

  if (playerUpdates.length > 0) {
    const updatePromises = playerUpdates.map(pu => {
      const updateData: any = {
        mmr_top: pu.mmr_top,
        mmr_jg: pu.mmr_jg,
        mmr_mid: pu.mmr_mid,
        mmr_adc: pu.mmr_adc,
        mmr_sup: pu.mmr_sup,
        games_top: pu.games_top,
        games_jg: pu.games_jg,
        games_mid: pu.games_mid,
        games_adc: pu.games_adc,
        games_sup: pu.games_sup,
        mmr: pu.mmr
      };
      if (pu.initial_prefs) updateData.initial_prefs = pu.initial_prefs;
      if (pu.metadata) updateData.metadata = pu.metadata;
      return supabase
        .from('ktm_players')
        .update(updateData)
        .eq('id', pu.id);
    });
    const results = await Promise.all(updatePromises);
    const firstError = results.find(r => r.error);
    if (firstError) {
      throw new Error(`Failed to update players: ${firstError.error?.message || 'Unknown error'}`);
    }
  }

  return { success: true, message: `Rebuild completed for ${playersMap.size} players over ${matchCount} matches.` };
}

/**
 * Blueチームの予測勝率を計算する（Eloロジスティック + Blueサイド勝率+1.5%補正）
 */
export function calculateBlueWinProbability(blueAvg: number, redAvg: number): number {
  // Eloロジスティック: 400点差で約10倍
  const baseProb = 1 / (1 + Math.pow(10, (redAvg - blueAvg) / 400));
  // ④ Blueサイド勝率補正 (+1.5%のマップ構造的優位性)
  const correctedProb = baseProb + 0.015;
  return Number(Math.min(0.99, Math.max(0.01, correctedProb)).toFixed(4));
}
