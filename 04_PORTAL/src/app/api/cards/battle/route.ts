import { NextResponse } from 'next/server';
import { supabaseAdmin as supabase } from '../../../../lib/supabaseAdmin';
import {
  findOrCreatePlayer,
  getPlayerCoins,
  updatePlayerCoinsAndInventory,
} from '../../../../lib/playerCoins';
import {
  loadPlayerCardCatalog,
  requireCardsAccess,
} from '../../../../lib/tradingCardsServer';
import {
  DAILY_BATTLE_LIMIT,
  DECK_ROLES,
  buildCpuOpponentTeam,
  evaluateDeckMember,
  simulateDreamTeamBattle,
  type BattleDifficulty,
  type DeckSlotsMap,
} from '../../../../lib/tradingCardsBattle';

export const dynamic = 'force-dynamic';

function getTodayJstDate(): string {
  const jst = new Date(Date.now() + 9 * 60 * 60 * 1000);
  return jst.toISOString().slice(0, 10);
}

export async function POST(req: Request) {
  try {
    const guard = await requireCardsAccess();
    if (!guard.ok) return guard.response;
    const { session } = guard;
    if (!supabase) return NextResponse.json({ ok: false, error: 'DB接続が利用できません。' }, { status: 500 });

    const body = await req.json().catch(() => ({}));
    const difficulty: BattleDifficulty =
      body?.difficulty === 'easy' || body?.difficulty === 'boss' ? body.difficulty : 'normal';

    const { data: deckRow, error: dErr } = await supabase
      .from('ktm_user_decks')
      .select('slots, daily_battles_date, daily_battles_count, total_wins, total_losses')
      .eq('owner_discord_id', session.discordId)
      .maybeSingle();

    if (dErr) return NextResponse.json({ ok: false, error: dErr.message }, { status: 500 });
    const slots = (deckRow?.slots || {}) as DeckSlotsMap;

    const missingRoles = DECK_ROLES.filter((r) => !slots[r]);
    if (missingRoles.length > 0) {
      return NextResponse.json(
        { ok: false, error: `5レーンすべてにカードを配置して保存してください（未配置: ${missingRoles.join(', ')}）` },
        { status: 400 }
      );
    }

    const todayJst = getTodayJstDate();
    const usedToday = deckRow?.daily_battles_date === todayJst ? Number(deckRow.daily_battles_count || 0) : 0;
    if (usedToday >= DAILY_BATTLE_LIMIT) {
      return NextResponse.json(
        { ok: false, error: `本日のオートバトル上限（1日${DAILY_BATTLE_LIMIT}戦）に達しました。明日また挑戦してください！` },
        { status: 400 }
      );
    }

    const catalog = await loadPlayerCardCatalog();
    const catalogMap = new Map(catalog.map((c) => [c.playerId, c]));

    const myTeam = DECK_ROLES.map((role) => {
      const slot = slots[role]!;
      return evaluateDeckMember(role, slot, catalogMap.get(slot.playerId) || null);
    });
    const enemyTeam = buildCpuOpponentTeam(difficulty, catalog);
    const result = simulateDreamTeamBattle(myTeam, enemyTeam, difficulty);

    const nextWins = Number(deckRow?.total_wins || 0) + (result.winner === 'MY' ? 1 : 0);
    const nextLosses = Number(deckRow?.total_losses || 0) + (result.winner === 'ENEMY' ? 1 : 0);

    await supabase
      .from('ktm_user_decks')
      .update({
        daily_battles_date: todayJst,
        daily_battles_count: usedToday + 1,
        total_wins: nextWins,
        total_losses: nextLosses,
        updated_at: new Date().toISOString(),
      })
      .eq('owner_discord_id', session.discordId);

    const player = await findOrCreatePlayer({
      discordId: session.discordId,
      name: session.displayName || session.username,
      autoCreate: true,
    });
    let newBalance: number | null = null;
    if (player && result.rewardCoins > 0) {
      const currentCoins = getPlayerCoins(player);
      const coinRes = await updatePlayerCoinsAndInventory({
        player,
        newCoins: currentCoins + result.rewardCoins,
        reason: 'card_battle',
        reasonMetadata: {
          difficulty,
          winner: result.winner,
          score: `${result.myScore}-${result.enemyScore}`,
          rewardCoins: result.rewardCoins,
        },
      });
      if (coinRes.success) newBalance = coinRes.coins;
    }

    return NextResponse.json({
      ok: true,
      difficulty,
      myTeam,
      enemyTeam,
      result,
      dailyBattlesUsed: usedToday + 1,
      dailyBattlesLimit: DAILY_BATTLE_LIMIT,
      totalWins: nextWins,
      totalLosses: nextLosses,
      newBalance,
    });
  } catch (err: any) {
    console.error('[POST /api/cards/battle] error:', err);
    return NextResponse.json({ ok: false, error: err?.message || 'オートバトルの実行に失敗しました。' }, { status: 500 });
  }
}
