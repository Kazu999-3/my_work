/**
 * 2027年シーズン対応：LoL環境定数・JG基準値・HUD行動トリガー閾値の単一正本（SSoT）
 *
 * パッチ改定（湧き時間・バフ時間・クリア基準の変更）時は、このファイル1箇所を
 * 更新するだけで Sovereign HUD・試合後JG分析・単体テストがすべて追従する。
 */

export const SEASON_CONSTANTS_VERSION = '2026-2027';

/** オブジェクト湧き・リスポーン・バフ持続時間（秒） */
export const OBJECTIVE_TIMERS = {
  DRAGON_FIRST_SPAWN_SEC: 300,
  DRAGON_RESPAWN_SEC: 300,
  ELDER_RESPAWN_SEC: 360,
  BARON_FIRST_SPAWN_SEC: 1200,
  BARON_RESPAWN_SEC: 360,
  BARON_BUFF_DURATION_SEC: 180,
  ELDER_BUFF_DURATION_SEC: 150,
  SOUL_DRAGON_COUNT: 4,
} as const;

/** JG 基準値・ベンチマーク定数 */
export const JG_BENCHMARKS = {
  /** 1周目フルクリア S判定上限（秒: 2:45） */
  FIRST_CLEAR_S_SEC: 165,
  /** 1周目フルクリア A判定上限（秒: 2:55） */
  FIRST_CLEAR_A_SEC: 175,
  /** 10分時点の目標CS（基準ライン） */
  TEN_MIN_CS_TARGET: 72,
  /** 1コア目安ゴールド */
  FIRST_CORE_ESTIMATE_GOLD: 3100,
} as const;

/** HUD 行動トリガー（リコールタイミング通知 ＆ オブジェクトギブ推奨ブレーキ）閾値 */
export const HUD_ACTION_THRESHOLDS = {
  /** オブジェクト前リコール通知の発火ウィンドウ下限（出現60秒前） */
  OBJ_RECALL_WINDOW_MIN_SEC: 60,
  /** オブジェクト前リコール通知の発火ウィンドウ上限（出現75秒前） */
  OBJ_RECALL_WINDOW_MAX_SEC: 75,
  /** オブジェクト前リコール通知の所持ゴールド基準 */
  OBJ_RECALL_MIN_GOLD: 700,
  /** 通常時（オブジェクト外）のリコール買い物ライン */
  NORMAL_RECALL_MIN_GOLD: 1200,
  /** オブジェクトギブ判断カードの表示開始ウィンドウ（出現60秒前〜湧き中） */
  OBJ_ADVISOR_ACTIVE_WINDOW_SEC: 60,
  /** ギブ条件①：序盤ドラゴン（1〜2本目）上限 */
  GIVE_EARLY_DRAGON_MAX_COUNT: 2,
  /** ギブ条件①：チーム総アイテムゴールド差の下限 */
  GIVE_TEAM_GOLD_DEFICIT: -2000,
  /** ギブ条件②：自分の未消費ゴールド警告基準 */
  GIVE_UNSPENT_GOLD: 1000,
  /** ギブ条件③：敵JGとのレベル差（相手がこれ以上高いと不利） */
  GIVE_ENEMY_JG_LEVEL_GAP: 1,
  /** ギブ条件③：Lv6先行スパイクの境界レベル */
  ULT_UNLOCK_LEVEL: 6,
  /** 同一イベントの音声/SE連打防止クールダウン（秒） */
  SOUND_COOLDOWN_SEC: 45,
} as const;

/** ピンクワード（コントロールワード）アイテムID */
export const CONTROL_WARD_ITEM_ID = 2055;
