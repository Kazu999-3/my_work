import { NextResponse } from 'next/server';
import { supabaseAdmin as supabase } from '../../../../lib/supabaseAdmin';
import { findOrCreatePlayer, getPlayerCoins, updatePlayerCoinsAndInventory } from '../../../../lib/playerCoins';

export const dynamic = 'force-dynamic';

// 投げ銭 (Tip) 送信
export async function POST(req: Request) {
  try {
    const body = await req.json();
    const { fromDiscordId, fromName, toDiscordId, toName, amount, message } = body;

    const rawNum = Number(amount);
    const cleanAmount = Math.floor(rawNum);
    if (!Number.isFinite(rawNum) || !Number.isSafeInteger(cleanAmount) || cleanAmount <= 0) {
      return NextResponse.json({ error: '1コイン以上の有効な金額（整数）を指定してください。' }, { status: 400 });
    }

    if (!fromDiscordId && !fromName) {
      return NextResponse.json({ error: '送信者情報が不足しています。' }, { status: 400 });
    }

    if (!toDiscordId && !toName) {
      return NextResponse.json({ error: '送信相手情報が不足しています。' }, { status: 400 });
    }

    // 他者のコインを勝手に送金しないよう本人・管理者検証。
    // Discord の /tip（Bot 経由）は Cookie を持たないため、/api/bet と同じく Bot の合言葉で受け付け、
    // Discord が署名した送り主の ID（fromDiscordId）を正とする。2026-10-19: 以前は Bot 経由を受け付けておらず、/tip は毎回失敗していた
    const { verifyBotSecretStrict } = await import('../../../../lib/botAuth');
    const isBot = verifyBotSecretStrict(req).ok;
    if (isBot && !fromDiscordId) {
      return NextResponse.json({ error: '送信者の Discord ID が必要です。' }, { status: 400 });
    }
    if (!isBot) {
      const { verifyUserOrAdmin } = await import('../../../../lib/authGuard');
      const authCheck = await verifyUserOrAdmin(fromDiscordId || fromName);
      if (!authCheck.ok) {
        return NextResponse.json({ error: authCheck.error }, { status: 403 });
      }
    }

    // 送信者の確認・取得
    const sender = await findOrCreatePlayer({
      discordId: fromDiscordId,
      name: fromName,
      autoCreate: true,
    });

    if (!sender) {
      return NextResponse.json({ error: '送信者プレイヤーの取得に失敗しました。' }, { status: 404 });
    }

    const senderCoins = getPlayerCoins(sender);
    if (senderCoins < cleanAmount) {
      return NextResponse.json({ error: `所持コインが不足しています（現在: ${senderCoins}コイン）。` }, { status: 400 });
    }

    // 受信者の確認・取得
    // ★ autoCreate: false — 誤字入力等で実在しない相手へ送金し、
    //   幽霊アカウントが自動生成されてしまうのを防ぐ（既存プレイヤーのみ送金可）。
    const receiver = await findOrCreatePlayer({
      discordId: toDiscordId,
      name: toName,
      autoCreate: false,
    });

    if (!receiver) {
      return NextResponse.json({ error: '送信相手が見つかりません。名前やIDの入力ミスがないか確認してください。' }, { status: 404 });
    }

    // 自分自身への送金を防止
    if (sender.id === receiver.id || sender.name.toLowerCase() === receiver.name.toLowerCase()) {
      return NextResponse.json({ error: '自分自身にチップを送金することはできません。' }, { status: 400 });
    }

    // コイン移動
    const newSenderCoins = senderCoins - cleanAmount;
    const newReceiverCoins = getPlayerCoins(receiver) + cleanAmount;

    const sendRes = await updatePlayerCoinsAndInventory({
      player: sender,
      newCoins: newSenderCoins,
      reason: 'tip_send',
      reasonMetadata: { to: receiver.name },
    });
    // 送る側から引けなかった時は、受け取る側にも渡さない（コインが湧かないように。2026-10-19）
    if (!sendRes.success) {
      return NextResponse.json({ error: sendRes.error || 'コインの更新に失敗しました。' }, { status: 409 });
    }

    const recvRes = await updatePlayerCoinsAndInventory({
      player: receiver,
      newCoins: newReceiverCoins,
      reason: 'tip_receive',
      reasonMetadata: { from: sender.name },
    });
    if (!recvRes.success) {
      console.error('[tip POST] receiver update failed, rolling back sender coins:', recvRes.error);
      await updatePlayerCoinsAndInventory({
        player: { ...sender, coins: newSenderCoins },
        newCoins: senderCoins,
        reason: 'tip_rollback',
        reasonMetadata: { to: receiver.name, error: recvRes.error },
      }).catch((rbErr) => console.error('[tip POST] rollback failed:', rbErr));
      return NextResponse.json({ error: '受取先への反映に失敗したため、送金元へコインを返金しました。' }, { status: 500 });
    }

    // Discord の埋め込みは説明文が4,096文字までで、超えると通知だけ失敗する（送金は成立）ため短く切る（2026-10-19）
    const tipMessage = (typeof message === 'string' ? message.trim().slice(0, 200) : '') || 'ナイスプレイ！';

    // 📣 Discord (#ショップ通知 / 1545806575770276061) へチップ贈呈アナウンス送信
    try {
      const { sendShopNotification } = await import('../../../../lib/discordNotify');
      await sendShopNotification({
        embeds: [{
          title: `💖【チップ贈呈】${sender.name} ➔ ${receiver.name}`,
          description: `**${sender.name}** さんが **${receiver.name}** さんに **${cleanAmount.toLocaleString()} コイン** のチップを贈りました！✨\n\n💬 **メッセージ:**\n「${tipMessage}」`,
          color: 0xec4899,
          footer: { text: 'KTM Sovereign Tip System' },
          timestamp: new Date().toISOString()
        }]
      });
    } catch (dErr) {
      console.warn('[tip POST] Discord notification warning:', dErr);
    }

    return NextResponse.json({
      success: true,
      from: sender.name,
      to: receiver.name,
      amount: cleanAmount,
      message: tipMessage,
      remainingSenderCoins: newSenderCoins,
      announcement: `🎉 **【チップ送金】** **${sender.name}** さんが **${receiver.name}** さんに **${cleanAmount}コイン** を贈りました！\n💬 「${tipMessage}」`
    });
  } catch (error: any) {
    console.error('Tip API error:', error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
