import { NextResponse } from 'next/server';
import { supabaseAdmin as supabase } from '../../../../lib/supabaseAdmin';
import {
  findOrCreatePlayer,
  getPlayerCoins,
  updatePlayerCoinsAndInventory,
} from '../../../../lib/playerCoins';
import { loadUserCards, requireCardsAccess } from '../../../../lib/tradingCardsServer';
import {
  FANTASY_MAX_PICKS,
  evaluateFantasySettlement,
  type FantasyMatchParticipantRow,
} from '../../../../lib/tradingCardsBattle';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const guard = await requireCardsAccess();
    if (!guard.ok) return guard.response;
    if (!supabase) return NextResponse.json({ ok: false, error: 'DB接続が利用できません。' }, { status: 500 });

    const [{ data: entry }, { data: latestMatches }] = await Promise.all([
      supabase
        .from('ktm_fantasy_entries')
        .select('picked_players, last_settled_match_id, total_earned_coins, updated_at')
        .eq('owner_discord_id', guard.session.discordId)
        .maybeSingle(),
      supabase
        .from('ktm_matches')
        .select('id, created_at, winner, match_type')
        .order('created_at', { ascending: false })
        .limit(1),
    ]);

    const latestMatch = latestMatches?.[0] || null;
    const pickedPlayers: string[] = Array.isArray(entry?.picked_players) ? entry.picked_players : [];
    const canSettle =
      Boolean(latestMatch?.id) &&
      pickedPlayers.length > 0 &&
      entry?.last_settled_match_id !== latestMatch?.id;

    return NextResponse.json({
      ok: true,
      entry: {
        pickedPlayers,
        lastSettledMatchId: entry?.last_settled_match_id || null,
        totalEarnedCoins: Number(entry?.total_earned_coins || 0),
      },
      latestMatch: latestMatch
        ? {
            id: latestMatch.id,
            createdAt: latestMatch.created_at,
            winner: latestMatch.winner,
          }
        : null,
      canSettle,
    });
  } catch (err: any) {
    console.error('[GET /api/cards/fantasy] error:', err);
    return NextResponse.json({ ok: false, error: err?.message || 'ファンタジー情報の取得に失敗しました。' }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const guard = await requireCardsAccess();
    if (!guard.ok) return guard.response;
    const { session } = guard;
    if (!supabase) return NextResponse.json({ ok: false, error: 'DB接続が利用できません。' }, { status: 500 });

    const body = await req.json().catch(() => ({}));
    const action = String(body?.action || 'save');

    if (action === 'save') {
      const rawPicks = Array.isArray(body?.pickedPlayers) ? body.pickedPlayers : [];
      const uniquePicks: string[] = Array.from(
        new Set<string>(rawPicks.map((n: unknown) => String(n || '').trim()).filter(Boolean))
      );
      if (uniquePicks.length === 0 || uniquePicks.length > FANTASY_MAX_PICKS) {
        return NextResponse.json(
          { ok: false, error: `イチオシ選手は1〜${FANTASY_MAX_PICKS}名で選んでください。` },
          { status: 400 }
        );
      }

      // 所持している選手カードのみエントリー許可
      const owned = await loadUserCards(session.discordId);
      const ownedNames = new Set(owned.filter((c) => c.quantity > 0).map((c) => c.player_name.trim().toLowerCase()));
      for (const name of uniquePicks) {
        if (!ownedNames.has(name.toLowerCase())) {
          return NextResponse.json(
            { ok: false, error: `「${name}」のカードを所持していないためエントリーできません。` },
            { status: 400 }
          );
        }
      }

      const { error } = await supabase
        .from('ktm_fantasy_entries')
        .upsert(
          {
            owner_discord_id: session.discordId,
            picked_players: uniquePicks,
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'owner_discord_id' }
        );

      if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
      return NextResponse.json({ ok: true, pickedPlayers: uniquePicks });
    }

    if (action === 'settle') {
      const [{ data: entry }, { data: latestMatches }] = await Promise.all([
        supabase
          .from('ktm_fantasy_entries')
          .select('picked_players, last_settled_match_id, total_earned_coins')
          .eq('owner_discord_id', session.discordId)
          .maybeSingle(),
        supabase
          .from('ktm_matches')
          .select('id, created_at')
          .order('created_at', { ascending: false })
          .limit(1),
      ]);

      const latestMatch = latestMatches?.[0];
      if (!latestMatch?.id) {
        return NextResponse.json({ ok: false, error: '精算対象のカスタム試合がまだありません。' }, { status: 400 });
      }
      const pickedPlayers: string[] = Array.isArray(entry?.picked_players) ? entry.picked_players : [];
      if (pickedPlayers.length === 0) {
        return NextResponse.json({ ok: false, error: '先にイチオシ選手（1〜3名）をエントリーしてください。' }, { status: 400 });
      }
      if (entry?.last_settled_match_id === latestMatch.id) {
        return NextResponse.json({ ok: false, error: '最新のカスタム試合はすでに精算済みです。' }, { status: 409 });
      }

      const { data: participants, error: pErr } = await supabase
        .from('ktm_match_participants')
        .select('player_name, mmr_delta, kills, deaths, assists, damage_dealt')
        .eq('match_id', latestMatch.id);

      if (pErr) return NextResponse.json({ ok: false, error: pErr.message }, { status: 500 });

      const settlement = evaluateFantasySettlement(
        pickedPlayers,
        (participants || []) as FantasyMatchParticipantRow[]
      );

      const nextEarned = Number(entry?.total_earned_coins || 0) + settlement.totalCoins;
      await supabase
        .from('ktm_fantasy_entries')
        .update({
          last_settled_match_id: latestMatch.id,
          total_earned_coins: nextEarned,
          updated_at: new Date().toISOString(),
        })
        .eq('owner_discord_id', session.discordId);

      let newBalance: number | null = null;
      if (settlement.totalCoins > 0) {
        const player = await findOrCreatePlayer({
          discordId: session.discordId,
          name: session.displayName || session.username,
          autoCreate: true,
        });
        if (player) {
          const currentCoins = getPlayerCoins(player);
          const coinRes = await updatePlayerCoinsAndInventory({
            player,
            newCoins: currentCoins + settlement.totalCoins,
            reason: 'card_fantasy',
            reasonMetadata: {
              matchId: latestMatch.id,
              pickedPlayers,
              earnedCoins: settlement.totalCoins,
            },
          });
          if (coinRes.success) newBalance = coinRes.coins;
        }
      }

      return NextResponse.json({
        ok: true,
        matchId: latestMatch.id,
        settlement,
        totalEarnedCoins: nextEarned,
        newBalance,
      });
    }

    return NextResponse.json({ ok: false, error: '不正なアクションです。' }, { status: 400 });
  } catch (err: any) {
    console.error('[POST /api/cards/fantasy] error:', err);
    return NextResponse.json({ ok: false, error: err?.message || 'ファンタジー処理に失敗しました。' }, { status: 500 });
  }
}
