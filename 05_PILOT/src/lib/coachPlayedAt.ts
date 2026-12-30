import type { SupabaseClient } from '@supabase/supabase-js';
import { fetchMatchDetails } from './riot';

export type CoachMatchDetails = Awaited<ReturnType<typeof fetchMatchDetails>>;

export interface ResolveCoachPlayedAtOptions {
  supabase: SupabaseClient;
  matchIds: readonly string[];
  apiKey: string;
  maxFallbackFetches?: number;
  chunkSize?: number;
  fetchDetails?: (matchId: string, apiKey: string) => Promise<CoachMatchDetails | null>;
}

export interface ResolvedCoachPlayedAt {
  playedAtByMatchId: Map<string, string>;
  soloHistoryMatchIds: Set<string>;
  resolvedQueueByMatchId: Map<string, number>;
  matchDetailsByMatchId: Map<string, CoachMatchDetails>;
}

const DEFAULT_MAX_FALLBACK_FETCHES = 15;
const DEFAULT_FETCH_CHUNK_SIZE = 5;

function toValidIsoTimestamp(raw: unknown): string | null {
  if (raw === null || raw === undefined || raw === '') return null;
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || raw <= 0) return null;
    const dt = new Date(raw);
    return Number.isNaN(dt.getTime()) ? null : dt.toISOString();
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    const dt = /^\d+$/.test(trimmed) ? new Date(Number(trimmed)) : new Date(trimmed);
    return Number.isNaN(dt.getTime()) ? null : dt.toISOString();
  }
  const dt = new Date(raw as string | number | Date);
  return Number.isNaN(dt.getTime()) ? null : dt.toISOString();
}

/**
 * SPEC 82: 試合日時（playedAt）およびキュー種別・試合詳細の共通解決ヘルパー。
 * 1) soloq_match_history.game_start_timestamp を優先参照
 * 2) 不足分は Riot API (fetchMatchDetails) で最大15件まで・5件ずつ並列補完
 * 3) 個別の補完失敗は握って続行し、取得できた試合のみ反映する
 */
export async function resolveCoachPlayedAt(
  options: ResolveCoachPlayedAtOptions,
): Promise<ResolvedCoachPlayedAt> {
  const {
    supabase,
    matchIds,
    apiKey,
    maxFallbackFetches = DEFAULT_MAX_FALLBACK_FETCHES,
    chunkSize = DEFAULT_FETCH_CHUNK_SIZE,
    fetchDetails = fetchMatchDetails,
  } = options;

  const playedAtByMatchId = new Map<string, string>();
  const soloHistoryMatchIds = new Set<string>();
  const resolvedQueueByMatchId = new Map<string, number>();
  const matchDetailsByMatchId = new Map<string, CoachMatchDetails>();

  const uniqueMatchIds: string[] = [];
  const seenIds = new Set<string>();
  for (const rawId of matchIds) {
    const id = String(rawId || '').trim();
    if (!id || seenIds.has(id)) continue;
    seenIds.add(id);
    uniqueMatchIds.push(id);
  }

  if (uniqueMatchIds.length === 0) {
    return {
      playedAtByMatchId,
      soloHistoryMatchIds,
      resolvedQueueByMatchId,
      matchDetailsByMatchId,
    };
  }

  try {
    const { data: histRows, error: histErr } = await supabase
      .from('soloq_match_history')
      .select('match_id, game_start_timestamp')
      .in('match_id', uniqueMatchIds);
    if (histErr) {
      console.warn('[coachPlayedAt] soloq_match_history fetch error:', histErr.message);
    }
    for (const h of histRows || []) {
      if (!h?.match_id) continue;
      const mid = String(h.match_id);
      soloHistoryMatchIds.add(mid);
      const iso = toValidIsoTimestamp(h.game_start_timestamp);
      if (iso) {
        playedAtByMatchId.set(mid, iso);
      }
    }
  } catch (e) {
    console.warn('[coachPlayedAt] soloq_match_history unexpected error:', e);
  }

  const safeMax = Math.max(0, Math.floor(maxFallbackFetches));
  const safeChunkSize = Math.max(1, Math.floor(chunkSize));
  const missingTimeIds = uniqueMatchIds
    .filter((id) => !playedAtByMatchId.has(id))
    .slice(0, safeMax);

  if (missingTimeIds.length > 0 && (apiKey || options.fetchDetails)) {
    for (let i = 0; i < missingTimeIds.length; i += safeChunkSize) {
      const chunk = missingTimeIds.slice(i, i + safeChunkSize);
      const fetched = await Promise.all(
        chunk.map((id) =>
          Promise.resolve()
            .then(() => fetchDetails(id, apiKey))
            .catch(() => null),
        ),
      );
      for (const d of fetched) {
        if (!d?.matchId) continue;
        const mid = String(d.matchId);
        matchDetailsByMatchId.set(mid, d);
        const iso = toValidIsoTimestamp(d.gameStartTimestamp);
        if (iso) {
          playedAtByMatchId.set(mid, iso);
        }
        if (typeof d.queueId === 'number') {
          resolvedQueueByMatchId.set(mid, d.queueId);
        }
      }
    }
  }

  return {
    playedAtByMatchId,
    soloHistoryMatchIds,
    resolvedQueueByMatchId,
    matchDetailsByMatchId,
  };
}
