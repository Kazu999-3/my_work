import { NextResponse } from 'next/server';
import { supabaseAdmin as supabase } from '../../../../lib/supabaseAdmin';
import {
  findOrCreatePlayer,
  getPlayerCoins,
  updatePlayerCoinsAndInventory,
} from '../../../../lib/playerCoins';
import {
  CARD_FUSION_COST,
  CARD_FUSION_REQUIRED_COUNT,
  NEXT_RARITY,
  resolveFusionResult,
  type CardRarity,
} from '../../../../lib/tradingCards';
import {
  grantUserCards,
  loadPlayerCardCatalog,
  loadUserCards,
  requireCardsAccess,
} from '../../../../lib/tradingCardsServer';

export const dynamic = 'force-dynamic';

const FUSABLE_RARITIES: CardRarity[] = ['N', 'R', 'SR', 'SSR'];

export async function POST(req: Request) {
  try {
    const guard = await requireCardsAccess();
    if (!guard.ok) return guard.response;
    const { session } = guard;

    const body = await req.json().catch(() => ({}));
    const sourceRarity = String(body?.rarity || '') as CardRarity;
    if (!FUSABLE_RARITIES.includes(sourceRarity) || !NEXT_RARITY[sourceRarity]) {
      return NextResponse.json(
        { ok: false, error: '合成できるレアリティは N / R / SR / SSR のみです。' },
        { status: 400 }
      );
    }

    if (!supabase) {
      return NextResponse.json({ ok: false, error: 'DB接続が利用できません。' }, { status: 500 });
    }

    const player = await findOrCreatePlayer({
      discordId: session.discordId,
      name: session.displayName || session.username,
      autoCreate: true,
    });
    if (!player) {
      return NextResponse.json({ ok: false, error: 'プレイヤー情報の取得に失敗しました。' }, { status: 500 });
    }

    const currentCoins = getPlayerCoins(player);
    if (currentCoins < CARD_FUSION_COST) {
      return NextResponse.json(
        { ok: false, error: `コインが不足しています（所持: ${currentCoins} / 必要: ${CARD_FUSION_COST}コイン）` },
        { status: 400 }
      );
    }

    // 対象レアリティの所持カードを抽出（余剰・非Foilを優先消費）
    const owned = await loadUserCards(session.discordId);
    const candidates = owned
      .filter((c) => c.rarity === sourceRarity && c.quantity > 0)
      .sort((a, b) => {
        // 1. 非Foil優先、2. 所持枚数が多い（被り）優先
        if (a.is_foil !== b.is_foil) return a.is_foil ? 1 : -1;
        return b.quantity - a.quantity;
      });

    const totalAvail = candidates.reduce((sum, c) => sum + c.quantity, 0);
    if (totalAvail < CARD_FUSION_REQUIRED_COUNT) {
      return NextResponse.json(
        { ok: false, error: `${sourceRarity}カードが${CARD_FUSION_REQUIRED_COUNT}枚必要です（現在 ${totalAvail}枚）` },
        { status: 400 }
      );
    }

    const catalog = await loadPlayerCardCatalog();
    if (catalog.length === 0) {
      return NextResponse.json({ ok: false, error: '選手カタログが取得できませんでした。' }, { status: 400 });
    }

    // 消費する3枚を決定
    let remaining = CARD_FUSION_REQUIRED_COUNT;
    let hasFoilMaterial = false;
    const decrements: Array<{ id: number; nextQty: number }> = [];
    for (const row of candidates) {
      if (remaining <= 0) break;
      const take = Math.min(row.quantity, remaining);
      if (take > 0 && row.id) {
        if (row.is_foil) hasFoilMaterial = true;
        decrements.push({ id: row.id, nextQty: row.quantity - take });
        remaining -= take;
      }
    }

    const resultCard = resolveFusionResult(
      sourceRarity,
      catalog.map((c) => ({ playerId: c.playerId, playerName: c.playerName })),
      hasFoilMaterial
    );
    if (!resultCard) {
      return NextResponse.json({ ok: false, error: '合成結果の生成に失敗しました。' }, { status: 500 });
    }

    // コイン消費
    const coinRes = await updatePlayerCoinsAndInventory({
      player,
      newCoins: currentCoins - CARD_FUSION_COST,
      reason: 'card_fusion',
      reasonMetadata: {
        cost: CARD_FUSION_COST,
        from: sourceRarity,
        to: `${resultCard.playerName}(${resultCard.rarity}${resultCard.isFoil ? '+Foil' : ''})`,
      },
    });
    if (!coinRes.success) {
      return NextResponse.json(
        { ok: false, error: coinRes.error || 'コインの更新に失敗しました。' },
        { status: 409 }
      );
    }

    // 素材カードを減算し、上位カードを付与
    const nowIso = new Date().toISOString();
    for (const dec of decrements) {
      await supabase
        .from('ktm_user_cards')
        .update({ quantity: dec.nextQty, updated_at: nowIso })
        .eq('id', dec.id)
        .eq('owner_discord_id', session.discordId);
    }
    await grantUserCards(session.discordId, [resultCard]);

    const userCards = await loadUserCards(session.discordId);
    const catalogMap = new Map(catalog.map((c) => [c.playerId, c]));

    return NextResponse.json({
      ok: true,
      newBalance: coinRes.coins,
      result: {
        ...resultCard,
        stats: catalogMap.get(resultCard.playerId) || null,
      },
      userCards,
    });
  } catch (err: any) {
    console.error('[POST /api/cards/fuse] error:', err);
    return NextResponse.json(
      { ok: false, error: err?.message || '錬金フュージョンに失敗しました。' },
      { status: 500 }
    );
  }
}
