import { NextResponse } from 'next/server';
import { verifyAdminSession } from '../../../../lib/adminAuth';
import { supabaseAdmin as supabase } from '../../../../lib/supabaseAdmin';
import { fetchAllRows } from '../../../../lib/fetchAll';
import {
  buildWeeklyMemberStats,
  type WeeklyMatchInput,
  type WeeklyParticipantInput,
  type WeeklyPlayerInput,
} from '../../../../lib/weeklyMemberStats';

export const dynamic = 'force-dynamic';

const DAY_MS = 24 * 60 * 60 * 1000;
const ALLOWED_DAYS = new Set([7, 14, 30, 90]);

export async function GET(req: Request) {
  const auth = await verifyAdminSession(req);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error || 'Unauthorized' }, { status: 401 });
  }

  try {
    const { searchParams } = new URL(req.url);
    const rawDays = Number(searchParams.get('days'));
    const days = ALLOWED_DAYS.has(rawDays) ? rawDays : 7;

    const nowMs = Date.now();
    const sinceIso = new Date(nowMs - days * DAY_MS).toISOString();

    const [playersRes, matchesRes] = await Promise.all([
      supabase
        .from('ktm_players')
        .select('discord_id, name, mmr, role_preferences, is_active'),
      supabase
        .from('ktm_matches')
        .select('id, created_at, winning_team, match_type')
        .gte('created_at', sinceIso)
        .order('created_at', { ascending: false }),
    ]);

    if (playersRes.error) throw playersRes.error;
    if (matchesRes.error) throw matchesRes.error;

    const players = (playersRes.data || []) as WeeklyPlayerInput[];
    const matches = (matchesRes.data || []) as WeeklyMatchInput[];
    const matchIds = matches.map((m) => m.id);

    let participants: WeeklyParticipantInput[] = [];
    if (matchIds.length > 0) {
      const participantsRes = await fetchAllRows<WeeklyParticipantInput>((from, to) =>
        supabase
          .from('ktm_match_participants')
          .select('match_id, player_name, team, mmr_delta')
          .in('match_id', matchIds)
          .order('id')
          .range(from, to)
      );
      if (participantsRes.error) throw participantsRes.error;
      participants = participantsRes.data || [];
    }

    const stats = buildWeeklyMemberStats({
      players,
      matches,
      participants,
      nowMs,
      days,
    });

    return NextResponse.json({
      periodDays: days,
      generatedAt: new Date(nowMs).toISOString(),
      totalMembers: stats.length,
      activeMembers: stats.filter((s) => s.hasData).length,
      members: stats,
    });
  } catch (err: unknown) {
    const message =
      err instanceof Error
        ? err.message
        : typeof err === 'object' &&
            err !== null &&
            'message' in err &&
            typeof (err as { message?: unknown }).message === 'string'
          ? (err as { message: string }).message
          : String(err || 'Unknown error');
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
