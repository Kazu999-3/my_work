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

export const PRESET_RIOT_ACCOUNTS = [
  { id: 'Kazurin#4036', shortLabel: 'Kazurin', label: 'Kazurin#4036 (ランク＋ノーマル)' },
  { id: 'Kazu#4036', shortLabel: 'Kazu', label: 'Kazu#4036 (ノーマル)' },
] as const;

export const RIOT_ID_CHANGED_EVENT = 'pilot-riot-id-changed';
export const COACH_RIOT_ID_STORAGE_KEY = 'coach_riot_id';

/**
 * 現在の Riot ID から、1クリックで切り替える次のプリセットアカウントを返す。
 * Kazurin#4036 なら Kazu#4036、それ以外（Kazu#4036 / 未設定 / 別ID）なら Kazurin#4036 を返す。
 */
export function getNextPresetRiotId(currentId: string | null | undefined) {
  const normalized = String(currentId || '').trim().toLowerCase();
  if (normalized === PRESET_RIOT_ACCOUNTS[0].id.toLowerCase()) {
    return PRESET_RIOT_ACCOUNTS[1];
  }
  return PRESET_RIOT_ACCOUNTS[0];
}

export function togglePresetRiotId(currentId: string | null | undefined): string {
  return getNextPresetRiotId(currentId).id;
}

/**
 * Riot ID の変更を localStorage と同一タブ内の全画面（カスタムイベント）へ即時通知する。
 */
export function broadcastRiotIdChange(nextId: string): void {
  if (typeof window === 'undefined') return;
  const value = String(nextId || '').trim();
  try {
    if (value) window.localStorage.setItem(COACH_RIOT_ID_STORAGE_KEY, value);
    else window.localStorage.removeItem(COACH_RIOT_ID_STORAGE_KEY);
  } catch {}
  window.dispatchEvent(new CustomEvent(RIOT_ID_CHANGED_EVENT, { detail: { riotId: value } }));
}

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
