import { NextResponse } from 'next/server';
import { supabaseAdmin as supabase } from '../../../../lib/supabaseAdmin';
import { loadUserCards, requireCardsAccess } from '../../../../lib/tradingCardsServer';
import {
  DAILY_BATTLE_LIMIT,
  DECK_ROLES,
  type DeckSlotsMap,
} from '../../../../lib/tradingCardsBattle';

export const dynamic = 'force-dynamic';

function getTodayJstDate(): string {
  const jst = new Date(Date.now() + 9 * 60 * 60 * 1000);
  return jst.toISOString().slice(0, 10);
}

export async function GET() {
  try {
    const guard = await requireCardsAccess();
    if (!guard.ok) return guard.response;
    if (!supabase) return NextResponse.json({ ok: false, error: 'DB接続が利用できません。' }, { status: 500 });

    const { data, error } = await supabase
      .from('ktm_user_decks')
      .select('owner_discord_id, deck_name, slots, daily_battles_date, daily_battles_count, total_wins, total_losses, updated_at')
      .eq('owner_discord_id', guard.session.discordId)
      .maybeSingle();

    if (error) {
      return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
    }

    const todayJst = getTodayJstDate();
    const usedToday = data?.daily_battles_date === todayJst ? Number(data.daily_battles_count || 0) : 0;

    return NextResponse.json({
      ok: true,
      deck: {
        deckName: data?.deck_name || 'マイドリームチーム',
        slots: (data?.slots || {}) as DeckSlotsMap,
        dailyBattlesUsed: usedToday,
        dailyBattlesLimit: DAILY_BATTLE_LIMIT,
        totalWins: Number(data?.total_wins || 0),
        totalLosses: Number(data?.total_losses || 0),
      },
    });
  } catch (err: any) {
    console.error('[GET /api/cards/deck] error:', err);
    return NextResponse.json({ ok: false, error: err?.message || 'デッキ取得に失敗しました。' }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const guard = await requireCardsAccess();
    if (!guard.ok) return guard.response;
    if (!supabase) return NextResponse.json({ ok: false, error: 'DB接続が利用できません。' }, { status: 500 });

    const body = await req.json().catch(() => ({}));
    const slots = (body?.slots || {}) as DeckSlotsMap;
    const deckName = String(body?.deckName || 'マイドリームチーム').trim().slice(0, 30) || 'マイドリームチーム';

    // 所持カード一覧と照合（未所持カードの不正登録・同一選手重複を防止）
    const owned = await loadUserCards(guard.session.discordId);
    const ownedSet = new Set(
      owned.filter((c) => c.quantity > 0).map((c) => `${c.player_id}:${c.rarity}:${c.is_foil ? 1 : 0}`)
    );

    const validatedSlots: DeckSlotsMap = {};
    const usedPlayerIds = new Set<number>();
    for (const role of DECK_ROLES) {
      const s = slots[role];
      if (!s) continue;
      const key = `${s.playerId}:${s.rarity}:${s.isFoil ? 1 : 0}`;
      if (!ownedSet.has(key)) {
        return NextResponse.json(
          { ok: false, error: `${role}に指定されたカード（${s.playerName}）を所持していません。` },
          { status: 400 }
        );
      }
      if (usedPlayerIds.has(Number(s.playerId))) {
        return NextResponse.json(
          { ok: false, error: `同じ選手（${s.playerName}）を複数レーンに配置することはできません。` },
          { status: 400 }
        );
      }
      usedPlayerIds.add(Number(s.playerId));
      validatedSlots[role] = {
        playerId: Number(s.playerId),
        playerName: String(s.playerName),
        rarity: s.rarity,
        isFoil: Boolean(s.isFoil),
      };
    }

    const { error } = await supabase
      .from('ktm_user_decks')
      .upsert(
        {
          owner_discord_id: guard.session.discordId,
          deck_name: deckName,
          slots: validatedSlots,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'owner_discord_id' }
      );

    if (error) {
      return NextResponse.json({ ok: false, error: `デッキ保存に失敗しました: ${error.message}` }, { status: 500 });
    }

    return NextResponse.json({ ok: true, deckName, slots: validatedSlots });
  } catch (err: any) {
    console.error('[POST /api/cards/deck] error:', err);
    return NextResponse.json({ ok: false, error: err?.message || 'デッキ保存に失敗しました。' }, { status: 500 });
  }
}
