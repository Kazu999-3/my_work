'use client';

import { useState, useEffect, useCallback } from 'react';
import {
  DEFAULT_PILOT_PROFILE,
  normalizePilotProfile,
  normalizeRiotIdString,
  type PilotProfile,
} from './pilotProfile';

const PROFILE_STORAGE_KEY = 'pilot_profile_v1';
const RIOT_ID_STORAGE_KEY = 'coach_riot_id';
const LEGACY_RIOT_KEYS = ['scout_own_riot_id', 'soloq_riot_id'];

function readLocalRiotId(): string {
  try {
    return (
      normalizeRiotIdString(localStorage.getItem(RIOT_ID_STORAGE_KEY)) ||
      LEGACY_RIOT_KEYS.map((k) => normalizeRiotIdString(localStorage.getItem(k))).find(Boolean) ||
      ''
    );
  } catch {
    return '';
  }
}

function writeLocalProfile(profile: PilotProfile) {
  try {
    localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(profile));
    if (profile.riotId) {
      localStorage.setItem(RIOT_ID_STORAGE_KEY, profile.riotId);
    }
  } catch {}
}

/**
 * 単一オーナーの個人プロファイル（Riot ID・メインロール・プール方針・オンボーディング状態）を
 * localStorage と DB (/api/pilot/settings) で双方向同期する共通フック。
 */
export function usePilotProfile(options?: { enabled?: boolean }) {
  const enabled = options?.enabled ?? true;
  const [profile, setProfile] = useState<PilotProfile>(DEFAULT_PILOT_PROFILE);
  const [hasRemoteProfile, setHasRemoteProfile] = useState<boolean | null>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    if (!enabled) return;
    let localProfile = DEFAULT_PILOT_PROFILE;
    try {
      const raw = localStorage.getItem(PROFILE_STORAGE_KEY);
      if (raw) {
        localProfile = normalizePilotProfile(JSON.parse(raw));
      }
      if (!localProfile.riotId) {
        const legacyId = readLocalRiotId();
        if (legacyId) {
          localProfile = { ...localProfile, riotId: legacyId };
        }
      }
      setProfile(localProfile);
    } catch {}

    let cancelled = false;
    fetch('/api/pilot/settings', {
      credentials: 'include',
      signal: AbortSignal.timeout(10_000),
    })
      .then((res) => res.json())
      .then((data) => {
        if (cancelled) return;
        if (data?.success && data.profile) {
          const remote = normalizePilotProfile(data.profile);
          // 端末側に保存された Riot ID があり、DB 側が空なら補完
          const merged: PilotProfile = remote.riotId
            ? remote
            : { ...remote, riotId: localProfile.riotId };
          setProfile(merged);
          writeLocalProfile(merged);
          setHasRemoteProfile(true);
        } else {
          setHasRemoteProfile(false);
        }
      })
      .catch(() => {
        if (!cancelled) setHasRemoteProfile(false);
      })
      .finally(() => {
        if (!cancelled) setLoaded(true);
      });

    return () => {
      cancelled = true;
    };
  }, [enabled]);

  const saveProfile = useCallback(async (patch: Partial<PilotProfile>): Promise<PilotProfile> => {
    let nextSnapshot = DEFAULT_PILOT_PROFILE;
    setProfile((prev) => {
      nextSnapshot = normalizePilotProfile({ ...prev, ...patch });
      writeLocalProfile(nextSnapshot);
      return nextSnapshot;
    });

    try {
      const res = await fetch('/api/pilot/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ key: 'pilot_profile', value: nextSnapshot }),
        signal: AbortSignal.timeout(10_000),
      });
      const json = await res.json().catch(() => null);
      if (res.ok && json?.success && json.profile) {
        const synced = normalizePilotProfile(json.profile);
        setProfile(synced);
        writeLocalProfile(synced);
        setHasRemoteProfile(true);
        return synced;
      }
    } catch (e) {
      console.warn('[usePilotProfile] DB同期エラー:', e);
    }
    return nextSnapshot;
  }, []);

  return {
    profile,
    loaded,
    hasRemoteProfile,
    saveProfile,
  };
}
