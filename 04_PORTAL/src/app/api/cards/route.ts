import { NextResponse } from 'next/server';
import {
  loadPlayerCardCatalog,
  loadUserCards,
  requireCardsAccess,
} from '../../../lib/tradingCardsServer';
import {
  CARD_FUSION_COST,
  CARD_FUSION_REQUIRED_COUNT,
  CARD_PACK_COST,
  CARD_PACK_SIZE,
  CARDS_ADMIN_ONLY,
} from '../../../lib/tradingCards';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const guard = await requireCardsAccess();
    if (!guard.ok) return guard.response;

    const [catalog, userCards] = await Promise.all([
      loadPlayerCardCatalog(),
      loadUserCards(guard.session.discordId),
    ]);

    const ownedPlayerIds = new Set(userCards.map((c) => Number(c.player_id)));
    const totalOwnedQuantity = userCards.reduce((sum, c) => sum + (c.quantity || 0), 0);

    return NextResponse.json({
      ok: true,
      adminOnlyPreview: CARDS_ADMIN_ONLY,
      config: {
        packCost: CARD_PACK_COST,
        packSize: CARD_PACK_SIZE,
        fusionCost: CARD_FUSION_COST,
        fusionRequiredCount: CARD_FUSION_REQUIRED_COUNT,
      },
      summary: {
        totalCatalogPlayers: catalog.length,
        ownedUniquePlayers: ownedPlayerIds.size,
        totalOwnedQuantity,
      },
      catalog,
      userCards,
    });
  } catch (err: any) {
    console.error('[GET /api/cards] error:', err);
    return NextResponse.json(
      { ok: false, error: err?.message || 'トレカデータの取得に失敗しました。' },
      { status: 500 }
    );
  }
}
