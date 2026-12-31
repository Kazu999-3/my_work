/**
 * ロール識別子・レーン表記の単一正規化モジュール（SSoT）
 *
 * Riot API (`JUNGLE`, `MIDDLE`, `BOTTOM`, `UTILITY`)、
 * UI表示 (`JG`, `MID`, `ADC`, `SUP`)、
 * HUD/集計 (`JUNGLE`, `MID`, `BOT`, `SUP`) の表記ゆれを吸収する。
 */

export type RiotRole = 'TOP' | 'JUNGLE' | 'MIDDLE' | 'BOTTOM' | 'UTILITY';
export type DisplayRole = 'TOP' | 'JG' | 'MID' | 'ADC' | 'SUP';
export type HudLaneKey = 'TOP' | 'JUNGLE' | 'MID' | 'BOT' | 'SUP';

const RIOT_ROLE_MAP: Record<string, RiotRole> = {
  TOP: 'TOP',
  JUNGLE: 'JUNGLE',
  JG: 'JUNGLE',
  JUG: 'JUNGLE',
  MIDDLE: 'MIDDLE',
  MID: 'MIDDLE',
  BOTTOM: 'BOTTOM',
  BOT: 'BOTTOM',
  ADC: 'BOTTOM',
  CARRY: 'BOTTOM',
  UTILITY: 'UTILITY',
  SUPPORT: 'UTILITY',
  SUP: 'UTILITY',
};

const DISPLAY_ROLE_MAP: Record<RiotRole, DisplayRole> = {
  TOP: 'TOP',
  JUNGLE: 'JG',
  MIDDLE: 'MID',
  BOTTOM: 'ADC',
  UTILITY: 'SUP',
};

const HUD_LANE_MAP: Record<RiotRole, HudLaneKey> = {
  TOP: 'TOP',
  JUNGLE: 'JUNGLE',
  MIDDLE: 'MID',
  BOTTOM: 'BOT',
  UTILITY: 'SUP',
};

/** 任意のロール文字列を Riot API 形式へ正規化する（不明時は null） */
export function normalizeToRiotRole(raw?: string | null): RiotRole | null {
  if (!raw) return null;
  const key = String(raw).trim().toUpperCase();
  return RIOT_ROLE_MAP[key] ?? null;
}

/** 任意のロール文字列を UI 表示形式（TOP/JG/MID/ADC/SUP）へ正規化する */
export function normalizeToDisplayRole(raw?: string | null): DisplayRole | null {
  const riot = normalizeToRiotRole(raw);
  return riot ? DISPLAY_ROLE_MAP[riot] : null;
}

/** 任意のロール文字列を HUD スコアボード形式（TOP/JUNGLE/MID/BOT/SUP）へ正規化する */
export function normalizeToHudLane(raw?: string | null): HudLaneKey | null {
  const riot = normalizeToRiotRole(raw);
  return riot ? HUD_LANE_MAP[riot] : null;
}

/** ジャングルロールかどうかを安全に判定する */
export function isJungleRole(raw?: string | null): boolean {
  return normalizeToRiotRole(raw) === 'JUNGLE';
}
