export type WeeklySortKey = 'mmr_delta_desc' | 'games_desc';

export interface WeeklyPlayerInput {
  discord_id?: string | null;
  name: string;
  mmr?: number | null;
  role_preferences?: { primary?: string | null; secondary?: string | null } | null;
  is_active?: boolean | null;
}

export interface WeeklyMatchInput {
  id: string | number;
  created_at: string;
  winning_team?: string | null;
  match_type?: string | null;
}

export interface WeeklyParticipantInput {
  match_id: string | number;
  player_name: string;
  player_discord_id?: string | null;
  team?: string | null;
  mmr_delta?: number | null;
}

export interface WeeklyMemberStat {
  name: string;
  discordId: string | null;
  currentMmr: number | null;
  startMmr: number | null;
  mmrDelta: number | null;
  mainLane: string | null;
  games: number;
  wins: number | null;
  losses: number | null;
  winRate: number | null;
  hasData: boolean;
  isActive: boolean;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const VALID_LANES = new Set(['TOP', 'JG', 'MID', 'ADC', 'SUP', 'ALL']);

export function normalizeMainLane(raw: string | null | undefined): string | null {
  const upper = String(raw || '').trim().toUpperCase();
  if (!upper) return null;
  if (upper === 'JUNGLE') return 'JG';
  if (upper === 'BOT' || upper === 'BOTTOM') return 'ADC';
  if (upper === 'SUPPORT') return 'SUP';
  return VALID_LANES.has(upper) ? upper : null;
}

export function buildWeeklyMemberStats(params: {
  players: WeeklyPlayerInput[];
  matches: WeeklyMatchInput[];
  participants: WeeklyParticipantInput[];
  nowMs?: number;
  days?: number;
}): WeeklyMemberStat[] {
  const { players, matches, participants, nowMs = Date.now(), days = 7 } = params;
  const cutoffMs = nowMs - days * DAY_MS;

  const recentMatchMap = new Map<string, WeeklyMatchInput>();
  for (const m of matches) {
    const t = new Date(m.created_at).getTime();
    if (!Number.isFinite(t) || t < cutoffMs) continue;
    if (m.winning_team === 'DRAW') continue;
    const matchType = String(m.match_type || 'NORMAL').trim().toUpperCase();
    if (matchType !== 'NORMAL') continue;
    recentMatchMap.set(String(m.id), m);
  }

  type Agg = { games: number; wins: number; losses: number; mmrDeltaSum: number; hasMmrDelta: boolean };
  const aggByDiscordId = new Map<string, Agg>();
  const aggByNameLower = new Map<string, Agg>();

  const addToAgg = (map: Map<string, Agg>, key: string, p: WeeklyParticipantInput, match: WeeklyMatchInput) => {
    let agg = map.get(key);
    if (!agg) {
      agg = { games: 0, wins: 0, losses: 0, mmrDeltaSum: 0, hasMmrDelta: false };
      map.set(key, agg);
    }

    agg.games += 1;

    const team = String(p.team || '').toUpperCase();
    const winner = String(match.winning_team || '').toUpperCase();
    if ((team === 'BLUE' || team === 'RED') && (winner === 'BLUE' || winner === 'RED')) {
      if (team === winner) {
        agg.wins += 1;
      } else {
        agg.losses += 1;
      }
    }

    if (typeof p.mmr_delta === 'number' && Number.isFinite(p.mmr_delta)) {
      agg.mmrDeltaSum += p.mmr_delta;
      agg.hasMmrDelta = true;
    }
  };

  for (const p of participants) {
    const match = recentMatchMap.get(String(p.match_id));
    if (!match) continue;

    const discordId = String(p.player_discord_id || '').trim();
    if (discordId) {
      addToAgg(aggByDiscordId, discordId, p, match);
      continue;
    }

    const nameLower = String(p.player_name || '').trim().toLowerCase();
    if (nameLower) {
      addToAgg(aggByNameLower, nameLower, p, match);
    }
  }

  return players
    .map((pl) => {
      const isActive = pl.is_active !== false;
      const discordId = String(pl.discord_id || '').trim();
      const nameLower = String(pl.name || '').trim().toLowerCase();
      const byId = discordId ? aggByDiscordId.get(discordId) : undefined;
      const byName = nameLower ? aggByNameLower.get(nameLower) : undefined;

      const agg: Agg | undefined =
        byId && byName
          ? {
              games: byId.games + byName.games,
              wins: byId.wins + byName.wins,
              losses: byId.losses + byName.losses,
              mmrDeltaSum: byId.mmrDeltaSum + byName.mmrDeltaSum,
              hasMmrDelta: byId.hasMmrDelta || byName.hasMmrDelta,
            }
          : byId || byName;

      const currentMmr = typeof pl.mmr === 'number' && Number.isFinite(pl.mmr) ? pl.mmr : null;
      const mainLane = normalizeMainLane(pl.role_preferences?.primary);

      if (!agg || agg.games === 0) {
        return {
          name: pl.name,
          discordId: pl.discord_id ?? null,
          currentMmr,
          startMmr: null,
          mmrDelta: null,
          mainLane,
          games: 0,
          wins: null,
          losses: null,
          winRate: null,
          hasData: false,
          isActive,
        };
      }

      const decidedGames = agg.wins + agg.losses;
      const winRate = decidedGames > 0 ? Math.round((agg.wins / decidedGames) * 100) : null;
      const mmrDelta = agg.hasMmrDelta ? agg.mmrDeltaSum : null;
      const startMmr = currentMmr !== null && mmrDelta !== null ? currentMmr - mmrDelta : null;

      return {
        name: pl.name,
        discordId: pl.discord_id ?? null,
        currentMmr,
        startMmr,
        mmrDelta,
        mainLane,
        games: agg.games,
        wins: agg.wins,
        losses: agg.losses,
        winRate,
        hasData: true,
        isActive,
      };
    });
}

export function sortWeeklyMemberStats(
  rows: WeeklyMemberStat[],
  sortBy: WeeklySortKey
): WeeklyMemberStat[] {
  const copy = [...rows];
  copy.sort((a, b) => {
    if (sortBy === 'mmr_delta_desc') {
      const aHas = a.mmrDelta !== null;
      const bHas = b.mmrDelta !== null;
      if (aHas !== bHas) return aHas ? -1 : 1;
      if (a.mmrDelta !== null && b.mmrDelta !== null && a.mmrDelta !== b.mmrDelta) {
        return b.mmrDelta - a.mmrDelta;
      }
      if (a.games !== b.games) return b.games - a.games;
      return a.name.localeCompare(b.name, 'ja');
    }

    // games_desc
    if (a.games !== b.games) return b.games - a.games;
    const aDelta = a.mmrDelta ?? -Infinity;
    const bDelta = b.mmrDelta ?? -Infinity;
    if (aDelta !== bDelta) return bDelta - aDelta;
    return a.name.localeCompare(b.name, 'ja');
  });
  return copy;
}
