/**
 * Pilot 指示文38: HUD (/overlay) 敵JGトラッキング支援（手動CDタイマー＋目撃ログ）の純粋ロジック。
 *
 * - Riot Live Client API からは敵プレイヤーのスキルCDを取得できないため、
 *   プレイヤーが目視確認してワンタップで開始する「手動タイマー（目安）」として計算する。
 * - フラッシュ(300秒)・スマイト(90秒チャージ目安)・ウルト(DataDragon基本値・敵レベル参照)。
 * - 目撃ログ（トップ側／ボット側／川）は試合中の gameTimeSec のみメモリ保持し、DB保存しない。
 */

export const FLASH_BASE_CD_SEC = 300;
export const SMITE_BASE_CD_SEC = 90;
export const ALMOST_UP_THRESHOLD_SEC = 10;

export type EnemyJgTimerKey = 'flash' | 'ult' | 'smite';
export type SightingZone = 'TOP' | 'BOT' | 'RIVER';

export interface SightingEntry {
  zone: SightingZone;
  gameTimeSec: number;
}

export interface CooldownStatus {
  startedAtGameSec: number | null;
  baseCdSec: number | null;
  remainingSec: number;
  isRunning: boolean;
  isAlmostUp: boolean;
  isReady: boolean;
}

export interface OverlayPlayerLike {
  championName: string;
  team: string;
  position: string;
  level?: number;
}

export const SIGHTING_ZONE_LABEL: Record<SightingZone, string> = {
  TOP: 'トップ側',
  BOT: 'ボット側',
  RIVER: '川',
};

/**
 * 敵JGプレイヤーを allPlayers から特定する。
 * 自プレイヤーのチームと異なるチームで position === 'JUNGLE' のプレイヤーを返す。
 */
export function findEnemyJungler(
  allPlayers: OverlayPlayerLike[] | undefined,
  myChampionName: string | undefined,
  fallbackEnemyChampName?: string | null,
): { championName: string; level: number } | null {
  if (!Array.isArray(allPlayers) || allPlayers.length === 0) {
    return fallbackEnemyChampName ? { championName: fallbackEnemyChampName, level: 6 } : null;
  }

  const me = myChampionName
    ? allPlayers.find((p) => p.championName.toLowerCase() === myChampionName.toLowerCase())
    : undefined;
  const myTeam = me?.team;

  const enemyJg = allPlayers.find(
    (p) =>
      (myTeam ? p.team !== myTeam : true) &&
      (p.position || '').toUpperCase() === 'JUNGLE' &&
      (!myChampionName || p.championName.toLowerCase() !== myChampionName.toLowerCase()),
  );

  if (enemyJg) {
    return {
      championName: enemyJg.championName,
      level: typeof enemyJg.level === 'number' && enemyJg.level > 0 ? enemyJg.level : 6,
    };
  }

  if (fallbackEnemyChampName) {
    const byName = allPlayers.find(
      (p) => p.championName.toLowerCase() === fallbackEnemyChampName.toLowerCase(),
    );
    return {
      championName: byName?.championName || fallbackEnemyChampName,
      level: typeof byName?.level === 'number' && byName.level > 0 ? byName.level : 6,
    };
  }

  return null;
}

/**
 * DataDragon の spells[3].cooldown 配列（例: [120, 100, 80]）から、
 * 敵JGの現在レベルに応じたアルティメット基本CD（秒）を返す。
 * Lv1〜10 → ランク1 (index 0)、Lv11〜15 → ランク2 (index 1)、Lv16〜 → ランク3 (index 2)。
 */
export function resolveUltBaseCooldownSec(
  ultCooldowns: number[] | null | undefined,
  enemyLevel: number,
): number | null {
  if (!Array.isArray(ultCooldowns) || ultCooldowns.length === 0) return null;
  const valid = ultCooldowns.filter((v) => typeof v === 'number' && Number.isFinite(v) && v > 0);
  if (valid.length === 0) return null;

  const rankIndex = enemyLevel >= 16 ? 2 : enemyLevel >= 11 ? 1 : 0;
  const clampedIdx = Math.min(rankIndex, valid.length - 1);
  return Math.round(valid[clampedIdx]);
}

/**
 * 開始時のゲーム内秒数・基本CD・現在のゲーム内秒数から残りCD状態を算出する。
 */
export function computeCooldownStatus(
  startedAtGameSec: number | null,
  baseCdSec: number | null,
  currentGameSec: number,
): CooldownStatus {
  if (startedAtGameSec === null || baseCdSec === null || baseCdSec <= 0) {
    return {
      startedAtGameSec,
      baseCdSec,
      remainingSec: 0,
      isRunning: false,
      isAlmostUp: false,
      isReady: true,
    };
  }

  const elapsed = Math.max(0, currentGameSec - startedAtGameSec);
  const remainingSec = Math.max(0, Math.ceil(baseCdSec - elapsed));
  const isRunning = remainingSec > 0;
  const isAlmostUp = isRunning && remainingSec <= ALMOST_UP_THRESHOLD_SEC;

  return {
    startedAtGameSec,
    baseCdSec,
    remainingSec,
    isRunning,
    isAlmostUp,
    isReady: !isRunning,
  };
}

/**
 * 秒数を M:SS 形式にフォーマットする。
 */
export function formatGameClock(sec: number): string {
  const safe = Math.max(0, Math.floor(sec));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

/**
 * 直近の目撃からの経過時間テキストを返す。
 */
export function formatElapsedSinceSighting(sightingGameSec: number, currentGameSec: number): string {
  const diff = Math.max(0, Math.floor(currentGameSec - sightingGameSec));
  if (diff < 60) return `${diff}秒前`;
  const m = Math.floor(diff / 60);
  const s = diff % 60;
  return `${m}分${s}秒前`;
}
