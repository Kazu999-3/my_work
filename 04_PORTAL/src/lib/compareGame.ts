/**
 * お題ルーレット式 3ラウンド同卓ディーラー戦（12/24仕様書 Phase 1）純粋ロジック
 * - クライアント／サーバー両方で安全に import 可能（DBクライアント非依存）
 * - 6つのポジティブ項目・オリジナル12キャラ・無料レンタル3種
 * - 調子ボーナス・同値ディーラー勝ち・途中判断（安全撤退 / 2-0ストレート宣言）・精算額計算
 */

/** Phase 1 味見用の管理者限定フラグ（全体公開時は false に変更するだけ） */
export const COMPARE_ADMIN_ONLY = true;

export type CompareTableMode = 'standard' | 'specialist';
export type CompareTableStatus =
  | 'waiting'
  | 'round1'
  | 'decision'
  | 'round2'
  | 'round3'
  | 'finished'
  | 'cancelled';

export type CompareTopicKey =
  | 'vision'
  | 'synergy'
  | 'objective'
  | 'tower'
  | 'farm'
  | 'firepower';

export type CompareMidDecision = 'continue' | 'retreat' | 'straight';
export type CompareEntryOutcome = 'playing' | 'win' | 'lose' | 'retreat' | 'cancelled';

export interface CompareCardStats {
  vision: number;
  synergy: number;
  objective: number;
  tower: number;
  farm: number;
  firepower: number;
}

export interface CompareCardSpec {
  id: string;
  name: string;
  archetype: string;
  isRental: boolean;
  stats: CompareCardStats;
  skewScore: number;
}

export interface CompareMoodRoll {
  label: '通常' | '好調' | '絶好調';
  bonus: 0 | 8 | 18;
}

export const COMPARE_TOPICS: ReadonlyArray<{ key: CompareTopicKey; label: string }> = [
  { key: 'vision', label: '視界' },
  { key: 'synergy', label: '連携' },
  { key: 'objective', label: 'オブジェクト' },
  { key: 'tower', label: 'タワー' },
  { key: 'farm', label: 'ファーム' },
  { key: 'firepower', label: '火力' },
];

export const COMPARE_TOPIC_LABELS: Record<CompareTopicKey, string> = {
  vision: '視界',
  synergy: '連携',
  objective: 'オブジェクト',
  tower: 'タワー',
  farm: 'ファーム',
  firepower: '火力',
};

/** 卓モード別ルール（2026-12-29 本番実測確定パラメータ） */
export const COMPARE_MODE_CONFIG: Record<
  CompareTableMode,
  {
    label: string;
    description: string;
    minBet: number;
    maxBet: number;
    maxSkew: number | null;
    maxSingleStat: number | null;
  }
> = {
  standard: {
    label: '標準卓',
    description: '偏り度25以下・最大値85以下目安。無料レンタルでも安全に遊べます。',
    minBet: 50,
    maxBet: 300,
    maxSkew: 25,
    maxSingleStat: 85,
  },
  specialist: {
    label: '特化卓',
    description: '偏り度上限なし。ディーラーも特化構成で挑むハイリスク卓です。',
    minBet: 200,
    maxBet: 1000,
    maxSkew: null,
    maxSingleStat: null,
  },
};

/** フェーズ締切（秒） */
export const COMPARE_TIMERS_SEC = {
  waitingJoin: 60,
  roundSubmit: 30,
  midDecision: 15,
} as const;

/** 偏り度（各項目が65を上回る分の合計）を算出 */
export function calcSkewScore(stats: CompareCardStats): number {
  const vals = [
    stats.vision,
    stats.synergy,
    stats.objective,
    stats.tower,
    stats.farm,
    stats.firepower,
  ];
  return vals.reduce((acc, v) => acc + Math.max(0, v - 65), 0);
}

/** 無料レンタルカード（新規・未所持者向け・3種 / 強化不可 / シリアルなし） */
export const RENTAL_CARDS: ReadonlyArray<CompareCardSpec> = [
  {
    id: 'rental_balance',
    name: '均衡の導き手（レンタル）',
    archetype: 'バランス',
    isRental: true,
    stats: { vision: 65, synergy: 65, objective: 65, tower: 65, farm: 65, firepower: 65 },
    skewScore: 0,
  },
  {
    id: 'rental_vanguard',
    name: '前衛の哨戒兵（レンタル）',
    archetype: '視界・連携',
    isRental: true,
    stats: { vision: 70, synergy: 70, objective: 65, tower: 60, farm: 60, firepower: 65 },
    skewScore: 10,
  },
  {
    id: 'rental_siege',
    name: '後衛の破城兵（レンタル）',
    archetype: 'タワー・農業',
    isRental: true,
    stats: { vision: 60, synergy: 60, objective: 65, tower: 70, farm: 70, firepower: 65 },
    skewScore: 10,
  },
];

/** オリジナル12キャラカード（基礎合計390点・平均65点） */
export const BASE_CHARACTER_CARDS: ReadonlyArray<CompareCardSpec> = [
  {
    id: 'char_01',
    name: '均衡の導き手',
    archetype: 'バランス',
    isRental: false,
    stats: { vision: 65, synergy: 65, objective: 65, tower: 65, farm: 65, firepower: 65 },
    skewScore: 0,
  },
  {
    id: 'char_02',
    name: '万象の調停者',
    archetype: 'バランス',
    isRental: false,
    stats: { vision: 64, synergy: 68, objective: 68, tower: 62, farm: 64, firepower: 64 },
    skewScore: 6,
  },
  {
    id: 'char_03',
    name: '哨戒の灯守',
    archetype: '視界・連携',
    isRental: false,
    stats: { vision: 76, synergy: 72, objective: 66, tower: 56, farm: 58, firepower: 62 },
    skewScore: 19,
  },
  {
    id: 'char_04',
    name: '星脈の繋ぎ手',
    archetype: '視界・連携',
    isRental: false,
    stats: { vision: 70, synergy: 76, objective: 66, tower: 58, farm: 56, firepower: 64 },
    skewScore: 17,
  },
  {
    id: 'char_05',
    name: '深淵の狩人',
    archetype: 'オブジェ系',
    isRental: false,
    stats: { vision: 66, synergy: 70, objective: 76, tower: 58, farm: 58, firepower: 62 },
    skewScore: 17,
  },
  {
    id: 'char_06',
    name: '核脈の番人',
    archetype: 'オブジェ系',
    isRental: false,
    stats: { vision: 64, synergy: 66, objective: 78, tower: 64, farm: 62, firepower: 56 },
    skewScore: 14,
  },
  {
    id: 'char_07',
    name: '攻城の鉄槌',
    archetype: 'タワー・農業',
    isRental: false,
    stats: { vision: 54, synergy: 58, objective: 66, tower: 78, farm: 70, firepower: 64 },
    skewScore: 19,
  },
  {
    id: 'char_08',
    name: '孤高の開拓者',
    archetype: 'タワー・農業',
    isRental: false,
    stats: { vision: 56, synergy: 54, objective: 62, tower: 72, farm: 78, firepower: 68 },
    skewScore: 23,
  },
  {
    id: 'char_09',
    name: '灰燼の砲手',
    archetype: '火力・農業',
    isRental: false,
    stats: { vision: 56, synergy: 60, objective: 62, tower: 66, farm: 70, firepower: 76 },
    skewScore: 17,
  },
  {
    id: 'char_10',
    name: '閃光の裁定者',
    archetype: '火力・農業',
    isRental: false,
    stats: { vision: 58, synergy: 64, objective: 60, tower: 58, farm: 72, firepower: 78 },
    skewScore: 20,
  },
  {
    id: 'char_11',
    name: '暁の斥候',
    archetype: '複合・異色',
    isRental: false,
    stats: { vision: 74, synergy: 62, objective: 60, tower: 58, farm: 62, firepower: 74 },
    skewScore: 18,
  },
  {
    id: 'char_12',
    name: '蒼穹の機工師',
    archetype: '複合・異色',
    isRental: false,
    stats: { vision: 62, synergy: 58, objective: 72, tower: 74, farm: 64, firepower: 60 },
    skewScore: 16,
  },
];

/** 6種のお題から重複なしで3ラウンド分を抽選 */
export function drawThreeTopics(rng: () => number = Math.random): CompareTopicKey[] {
  const pool: CompareTopicKey[] = COMPARE_TOPICS.map((t) => t.key);
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, 3);
}

/** ディーラー用の3枚手札を生成（特化卓は高偏り度キャラを優先） */
export function buildDealerHand(
  mode: CompareTableMode,
  rng: () => number = Math.random
): CompareCardSpec[] {
  const candidates =
    mode === 'specialist'
      ? BASE_CHARACTER_CARDS.filter((c) => c.skewScore >= 17)
      : [...BASE_CHARACTER_CARDS];

  const pool = [...candidates];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, 3);
}

/** プラス方向のみの調子ボーナス抽選（通常 +0: 50% / 好調 +8: 35% / 絶好調 +18: 15%） */
export function rollMoodBonus(rng: () => number = Math.random): CompareMoodRoll {
  const r = rng();
  if (r < 0.5) return { label: '通常', bonus: 0 };
  if (r < 0.85) return { label: '好調', bonus: 8 };
  return { label: '絶好調', bonus: 18 };
}

/**
 * 1ラウンド分の勝敗を判定する純粋関数。
 * 同値は仕様どおりディーラー勝ち。
 */
export function resolveSingleRound(params: {
  topic: CompareTopicKey;
  playerCard: CompareCardSpec;
  dealerCard: CompareCardSpec;
  playerMood: CompareMoodRoll;
  dealerMood: CompareMoodRoll;
}): {
  playerBase: number;
  playerTotal: number;
  dealerBase: number;
  dealerTotal: number;
  playerWon: boolean;
} {
  const playerBase = params.playerCard.stats[params.topic];
  const dealerBase = params.dealerCard.stats[params.topic];
  const playerTotal = playerBase + params.playerMood.bonus;
  const dealerTotal = dealerBase + params.dealerMood.bonus;
  return {
    playerBase,
    playerTotal,
    dealerBase,
    dealerTotal,
    playerWon: playerTotal > dealerTotal,
  };
}

/** 安全撤退（0勝1敗時）の回収額（賭け金の30%切り捨て） */
export function calcRetreatRefund(betAmount: number): number {
  return Math.max(0, Math.floor(betAmount * 0.3));
}

/** 2-0ストレート宣言（1勝0敗時）の追加賭け金（賭け金の50%切り捨て） */
export function calcStraightExtraBet(betAmount: number): number {
  return Math.max(1, Math.floor(betAmount * 0.5));
}

/**
 * 試合決着時の最終払戻額を算出する純粋関数。
 * - retreat: 安全撤退（bet * 0.3）
 * - win（2勝以上）:
 *   - 2-0ストレート宣言かつ2勝0敗で決着: bet * 2 + extraBet * 2
 *   - それ以外の2勝（2勝1敗含む）: bet * 2（ストレート宣言失敗時の追加賭け金は没収）
 * - lose（0〜1勝）: 0
 */
export function calcFinalPayout(params: {
  outcome: CompareEntryOutcome;
  betAmount: number;
  extraBetAmount: number;
  midDecision: CompareMidDecision | null;
  wins: number;
  losses: number;
}): number {
  const { outcome, betAmount, extraBetAmount, midDecision, wins, losses } = params;
  if (outcome === 'retreat') {
    return calcRetreatRefund(betAmount);
  }
  if (outcome === 'cancelled') {
    return betAmount + extraBetAmount;
  }
  if (outcome !== 'win' || wins < 2) {
    return 0;
  }
  const basePayout = betAmount * 2;
  if (midDecision === 'straight' && losses === 0 && extraBetAmount > 0) {
    return basePayout + extraBetAmount * 2;
  }
  return basePayout;
}

/** ベット額が卓モードの上下限に収まっているか検証 */
export function validateBetAmount(
  mode: CompareTableMode,
  betAmount: number
): { ok: true } | { ok: false; error: string } {
  const cfg = COMPARE_MODE_CONFIG[mode];
  if (!Number.isInteger(betAmount)) {
    return { ok: false, error: 'ベット額は整数で指定してください。' };
  }
  if (betAmount < cfg.minBet || betAmount > cfg.maxBet) {
    return {
      ok: false,
      error: `${cfg.label}のベット額は ${cfg.minBet}〜${cfg.maxBet} コインです。`,
    };
  }
  return { ok: true };
}
