export type PilotMainRole = 'JG' | 'TOP' | 'MID' | 'ADC' | 'SUP';

export interface PilotProfile {
  riotId: string;
  subRiotIds: string[];
  mainRole: PilotMainRole;
  poolMode: 'favorites' | 'default';
  adminMenuVisible: boolean;
  onboardedAt: string | null;
}

const VALID_ROLES = new Set<PilotMainRole>(['JG', 'TOP', 'MID', 'ADC', 'SUP']);

export const DEFAULT_PILOT_PROFILE: PilotProfile = {
  riotId: '',
  subRiotIds: [],
  mainRole: 'JG',
  poolMode: 'default',
  adminMenuVisible: false,
  onboardedAt: null,
};

export function normalizeRiotIdString(raw: unknown): string {
  const trimmed = String(raw || '').trim();
  const hashIdx = trimmed.indexOf('#');
  if (hashIdx <= 0 || hashIdx === trimmed.length - 1) return '';
  const name = trimmed.slice(0, hashIdx).trim();
  const tag = trimmed.slice(hashIdx + 1).trim();
  return name && tag ? `${name}#${tag}` : '';
}

export function normalizePilotMainRole(raw: unknown): PilotMainRole {
  const up = String(raw || '').trim().toUpperCase();
  if (up === 'JUNGLE' || up === 'JG') return 'JG';
  if (up === 'MIDDLE' || up === 'MID') return 'MID';
  if (up === 'BOTTOM' || up === 'BOT' || up === 'ADC') return 'ADC';
  if (up === 'UTILITY' || up === 'SUPPORT' || up === 'SUP') return 'SUP';
  if (up === 'TOP') return 'TOP';
  return VALID_ROLES.has(up as PilotMainRole) ? (up as PilotMainRole) : 'JG';
}

/**
 * DB またはリクエスト由来の生データを安全な PilotProfile へ正規化する。
 */
export function normalizePilotProfile(raw: unknown): PilotProfile {
  const src = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const riotId = normalizeRiotIdString(src.riotId);

  const subSet = new Set<string>();
  const subRiotIds: string[] = [];
  if (Array.isArray(src.subRiotIds)) {
    for (const item of src.subRiotIds) {
      const norm = normalizeRiotIdString(item);
      if (!norm) continue;
      if (riotId && norm.toLowerCase() === riotId.toLowerCase()) continue;
      const key = norm.toLowerCase();
      if (subSet.has(key)) continue;
      subSet.add(key);
      subRiotIds.push(norm);
    }
  }

  const mainRole = normalizePilotMainRole(src.mainRole);
  const poolMode = src.poolMode === 'favorites' ? 'favorites' : 'default';
  const adminMenuVisible = Boolean(src.adminMenuVisible);
  const onboardedAt =
    typeof src.onboardedAt === 'string' && src.onboardedAt.trim()
      ? src.onboardedAt.trim()
      : null;

  return {
    riotId,
    subRiotIds,
    mainRole,
    poolMode,
    adminMenuVisible,
    onboardedAt,
  };
}
