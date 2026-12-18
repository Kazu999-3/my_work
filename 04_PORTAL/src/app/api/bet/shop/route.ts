import { NextResponse } from 'next/server';
import { supabaseAdmin as supabase } from '../../../../lib/supabaseAdmin';
import { SHOP_ITEMS, isShopItemAvailable } from '../../../../lib/shopItems';
import { findOrCreatePlayer, getPlayerCoins, getPlayerInventory, updatePlayerCoinsAndInventory } from '../../../../lib/playerCoins';

export const dynamic = 'force-dynamic';

// 商品一覧は lib/shopItems.ts（カジノ画面と共通。2026-10-07）

// ユーザーの所持インベントリ取得
export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const discordId = searchParams.get('discordId');
    const name = searchParams.get('name');

    if (!discordId && !name) {
      return NextResponse.json({ inventory: [] });
    }

    const player = await findOrCreatePlayer({
      discordId,
      name,
      autoCreate: false,
    });

    const inventory = player ? getPlayerInventory(player) : [];

    return NextResponse.json({
      success: true,
      inventory
    });
  } catch (error: any) {
    console.error('Shop API GET error:', error);
    return NextResponse.json({ inventory: [] });
  }
}

// アイテム購入
export async function POST(req: Request) {
  try {
    const body = await req.json();
    const { discordId, playerName, itemId, quantity = 1 } = body;
    const parsedQty = Math.max(1, Math.min(100, Math.floor(Number(quantity) || 1)));

    const item = SHOP_ITEMS[itemId];
    if (!item) {
      return NextResponse.json({ error: '無効なアイテムIDです。' }, { status: 400 });
    }
    const now = new Date();
    if (!isShopItemAvailable(item, now)) {
      return NextResponse.json({ error: `「${item.name}」の期間限定販売は終了しました。` }, { status: 400 });
    }
    // スクラッチくじは購入と同時に引く専用の API（/api/bet/scratch）で扱う。ここで買うと持ち物に入るだけで使い道が無い
    if (item.id === 'scratch_card') {
      return NextResponse.json({ error: 'スクラッチくじはカジノ画面の「スクラッチ」から購入してください。' }, { status: 400 });
    }

    if (!discordId && !playerName) {
      return NextResponse.json({ error: 'Discordログインが必要です。' }, { status: 401 });
    }

    // 他者のコインを勝手に使わないよう本人・管理者検証
    const { verifyUserOrAdmin } = await import('../../../../lib/authGuard');
    const authCheck = await verifyUserOrAdmin(discordId || playerName);
    if (!authCheck.ok) {
      return NextResponse.json({ error: authCheck.error }, { status: 403 });
    }

    // プレイヤーの特定（未登録なら初期化）
    const player = await findOrCreatePlayer({
      discordId,
      name: playerName,
      autoCreate: true,
    });

    if (!player) {
      return NextResponse.json({ error: 'プレイヤー情報の取得に失敗しました。' }, { status: 404 });
    }

    // 最大所持数の上限チェック（激闘チケット最大3枚、期間限定装飾は有効期限内1個など）
    if (item.maxHold) {
      const currentInventory = getPlayerInventory(player);
      const currentHoldCount = currentInventory.filter((it: any) => {
        if (it.id !== item.id) return false;
        if (item.durationDays && it.expiresAt) {
          const exp = new Date(it.expiresAt).getTime();
          if (!Number.isNaN(exp) && exp <= now.getTime()) return false;
        }
        return true;
      }).length;
      if (currentHoldCount + parsedQty > item.maxHold) {
        const remainCanBuy = Math.max(0, item.maxHold - currentHoldCount);
        if (remainCanBuy === 0) {
          return NextResponse.json({
            error: `「${item.name}」は最大${item.maxHold}枚までしか所持できません（現在 ${currentHoldCount}枚 所持中）。`
          }, { status: 400 });
        } else {
          return NextResponse.json({
            error: `「${item.name}」は最大${item.maxHold}枚までしか所持できません（現在 ${currentHoldCount}枚 所持中 / あと${remainCanBuy}枚のみ購入可能）。`
          }, { status: 400 });
        }
      }
    }

    const totalPrice = item.price * parsedQty;
    const currentCoins = getPlayerCoins(player);
    if (currentCoins < totalPrice) {
      return NextResponse.json({ 
        error: `所持コインが不足しています（現在: ${currentCoins}コイン / 必要: ${totalPrice}コイン [${item.price}コイン × ${parsedQty}口]）。` 
      }, { status: 400 });
    }

    const newCoins = currentCoins - totalPrice;
    const expiresAt = item.durationDays
      ? new Date(now.getTime() + item.durationDays * 86400000).toISOString()
      : undefined;
    const addedItems = Array.from({ length: parsedQty }).map(() => ({
      id: item.id,
      name: item.name,
      icon: item.icon,
      boughtAt: now.toISOString(),
      ...(expiresAt ? { expiresAt } : {}),
      ...(item.category ? { category: item.category } : {}),
      ...(item.cosmeticType ? { cosmeticType: item.cosmeticType } : {}),
    }));
    // 持ち物は DB 上で末尾に追加する（以前は丸ごと上書きで、同時に2回買うとチケットが1枚分消えていた。2026-10-19）
    const updateRes = await updatePlayerCoinsAndInventory({
      player,
      newCoins,
      appendInventory: addedItems,
      reason: 'shop_purchase',
      reasonMetadata: { itemId: item.id, itemName: item.name, price: item.price },
    });

    if (!updateRes.success) {
      return NextResponse.json({ error: '購入処理（コイン控除）に失敗しました。' }, { status: 500 });
    }

    // Discordへの特権発動アナウンス（指定チャンネル: 1545806575770276061 / #ショップ通知 へ送信）
    const { sendShopNotification } = await import('../../../../lib/discordNotify');
    const isBulk = parsedQty > 1;
    const titleText = isBulk
      ? `🛒【まとめ買い】${player.name} さんが ${parsedQty} 口まとめ買い！`
      : `🛒【特権アイテム購入】${player.name} さんが購入！`;
    const descText = isBulk
      ? `**${item.icon} ${item.name}** × **${parsedQty}口** をまとめ買いしました！\n${item.desc}\n\n🪙 **総額:** ${totalPrice.toLocaleString()}コイン (${item.price}コイン × ${parsedQty}口 / 残高: ${newCoins.toLocaleString()}pt)`
      : `**${item.name}** を購入しました！\n${item.desc}\n\n🪙 **購入価格:** ${item.price}コイン (残高: ${newCoins.toLocaleString()}pt)`;

    await sendShopNotification({
      embeds: [{
        title: titleText,
        description: descText,
        color: isBulk ? 0x8b5cf6 : 0xf59e0b,
        footer: { text: 'KTM Sovereign Shop' },
        timestamp: new Date().toISOString()
      }]
    });

    const successMsg = item.category === 'cosmetic'
      ? `🎉 **【購入完了】** 「${item.name}」を購入しました！（残り: ${newCoins.toLocaleString()}コイン）\n✨ カジノ・プロフィール画面に期間限定（${item.durationDays || 30}日間）で反映されました！`
      : isBulk
        ? `🎉 **【まとめ買い完了】** 「${item.name}」を **${parsedQty}口** まとめ買いしました！（合計: ${totalPrice.toLocaleString()}コイン / 残り: ${newCoins.toLocaleString()}コイン）`
        : `🎉 **【購入完了】** 「${item.name}」を購入しました！（残り: ${newCoins.toLocaleString()}コイン）\n※次回のカスタム開始時に進行役へ発動をお伝えください！`;

    return NextResponse.json({
      success: true,
      item,
      quantity: parsedQty,
      totalPrice,
      remainingCoins: updateRes.coins,
      inventory: updateRes.inventory,
      message: successMsg
    });
  } catch (error: any) {
    console.error('Shop API error:', error);
    const { reportApiError } = await import('../../../../lib/apiHandler');
    reportApiError({ route: '/api/bet/shop', error });
    return NextResponse.json({ error: '内部エラーが発生しました。' }, { status: 500 });
  }
}
