import { NextResponse } from 'next/server';
import {
  findOrCreatePlayer,
  getPlayerCoins,
  updatePlayerCoinsAndInventory,
} from '../../../../lib/playerCoins';
import {
  CARD_PACK_COST,
  CARD_PACK_SIZE,
  drawCardPack,
} from '../../../../lib/tradingCards';
import {
  grantUserCards,
  loadPlayerCardCatalog,
  loadUserCards,
  requireCardsAccess,
} from '../../../../lib/tradingCardsServer';

export const dynamic = 'force-dynamic';

export async function POST() {
  try {
    const guard = await requireCardsAccess();
    if (!guard.ok) return guard.response;
    const { session } = guard;

    const player = await findOrCreatePlayer({
      discordId: session.discordId,
      name: session.displayName || session.username,
      autoCreate: true,
    });
    if (!player) {
      return NextResponse.json(
        { ok: false, error: 'プレイヤー情報の取得に失敗しました。' },
        { status: 500 }
      );
    }

    const currentCoins = getPlayerCoins(player);
    if (currentCoins < CARD_PACK_COST) {
      return NextResponse.json(
        { ok: false, error: `コインが不足しています（所持: ${currentCoins} / 必要: ${CARD_PACK_COST}コイン）` },
        { status: 400 }
      );
    }

    const catalog = await loadPlayerCardCatalog();
    if (catalog.length === 0) {
      return NextResponse.json(
        { ok: false, error: 'カード化対象の選手データがまだありません。' },
        { status: 400 }
      );
    }

    const drawn = drawCardPack(
      catalog.map((c) => ({ playerId: c.playerId, playerName: c.playerName })),
      CARD_PACK_SIZE
    );

    const coinRes = await updatePlayerCoinsAndInventory({
      player,
      newCoins: currentCoins - CARD_PACK_COST,
      reason: 'card_pack',
      reasonMetadata: {
        cost: CARD_PACK_COST,
        cards: drawn.map((c) => `${c.playerName}(${c.rarity}${c.isFoil ? '+Foil' : ''})`),
      },
    });
    if (!coinRes.success) {
      return NextResponse.json(
        { ok: false, error: coinRes.error || 'コインの更新に失敗しました。' },
        { status: 409 }
      );
    }

    try {
      await grantUserCards(session.discordId, drawn);
    } catch (grantErr: any) {
      // カード付与失敗時はコインをロールバック返金
      await updatePlayerCoinsAndInventory({
        player: { ...player, coins: coinRes.coins },
        newCoins: coinRes.coins + CARD_PACK_COST,
        reason: 'card_pack',
        reasonMetadata: { rollback: true, error: grantErr?.message },
      }).catch(() => {});
      throw grantErr;
    }

    const userCards = await loadUserCards(session.discordId);
    const catalogMap = new Map(catalog.map((c) => [c.playerId, c]));

    return NextResponse.json({
      ok: true,
      newBalance: coinRes.coins,
      drawn: drawn.map((d) => ({
        ...d,
        stats: catalogMap.get(d.playerId) || null,
      })),
      userCards,
    });
  } catch (err: any) {
    console.error('[POST /api/cards/open-pack] error:', err);
    return NextResponse.json(
      { ok: false, error: err?.message || 'パック開封に失敗しました。' },
      { status: 500 }
    );
  }
}
