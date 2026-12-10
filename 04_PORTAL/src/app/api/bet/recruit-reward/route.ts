import { NextResponse } from 'next/server';
import { supabaseAdmin as supabase } from '../../../../lib/supabaseAdmin';
import { findOrCreatePlayer, getPlayerCoins, updatePlayerCoinsAndInventory } from '../../../../lib/playerCoins';
import { verifyBotSecretStrict } from '../../../../lib/botAuth';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  // コインを発行しautoCreateで新規アカウントも作るため、ktm_bot以外からの呼び出しを拒否する
  // (無認証で誰でもコインと1000コイン付きアカウントを量産できた、2026-09-29発覚)
  const botAuth = verifyBotSecretStrict(req);
  if (!botAuth.ok) {
    return NextResponse.json({ error: botAuth.error }, { status: 401 });
  }
  try {
    const body = await req.json();
    const { recruitmentMessageId, mode, ownerDiscordId, ownerName, joinedDiscordIds, joinedNames } = body;

    // 冪等チェック: 同一募集カード（recruitmentMessageId）への満員ボーナス二重付与をDBレベルで防止
    if (recruitmentMessageId) {
      const { data: existingLedger } = await supabase
        .from('ktm_coin_ledger')
        .select('id')
        .eq('reason', 'match_settle')
        .contains('metadata', { recruitmentMessageId: String(recruitmentMessageId) })
        .limit(1);
      if (existingLedger && existingLedger.length > 0) {
        return NextResponse.json({
          success: true,
          alreadyRewarded: true,
          message: 'この募集の成立ボーナスは既に付与済みです。',
        });
      }
    }

    const isCustom = (mode === 'カスタム' || mode === '定期カスタム');
    const ownerReward = isCustom ? 200 : 100;
    const participantReward = isCustom ? 100 : 50;

    // 1. 募集主のコイン加算
    if (ownerDiscordId || ownerName) {
      const owner = await findOrCreatePlayer({
        discordId: ownerDiscordId,
        name: ownerName,
        autoCreate: true,
      });

      if (owner) {
        const cur = getPlayerCoins(owner);
        await updatePlayerCoinsAndInventory({
          player: owner,
          newCoins: cur + ownerReward,
          reason: 'match_settle',
          reasonMetadata: { kind: 'recruit_owner', ...(recruitmentMessageId ? { recruitmentMessageId: String(recruitmentMessageId) } : {}) },
        });
      }
    }

    // 2. 参加者のコイン加算
    const namesList: string[] = Array.isArray(joinedNames) ? joinedNames : [];
    const discordIdsList: string[] = Array.isArray(joinedDiscordIds) ? joinedDiscordIds : [];
    const maxLen = Math.max(namesList.length, discordIdsList.length);

    for (let i = 0; i < maxLen; i++) {
      const pName = namesList[i];
      const pDiscord = discordIdsList[i];

      // 募集主と同一人物の場合は二重付与防止
      if (pName && ownerName && pName.toLowerCase() === ownerName.toLowerCase()) continue;
      if (pDiscord && ownerDiscordId && pDiscord === ownerDiscordId) continue;

      const pPlayer = await findOrCreatePlayer({
        discordId: pDiscord,
        name: pName,
        autoCreate: true,
      });

      if (pPlayer) {
        const cur = getPlayerCoins(pPlayer);
        await updatePlayerCoinsAndInventory({
          player: pPlayer,
          newCoins: cur + participantReward,
          reason: 'match_settle',
          reasonMetadata: { kind: 'recruit_participant', ...(recruitmentMessageId ? { recruitmentMessageId: String(recruitmentMessageId) } : {}) },
        });
      }
    }

    return NextResponse.json({
      success: true,
      mode,
      ownerReward,
      participantReward,
      message: `🎉 【${mode} 募集成立】募集主に +${ownerReward}コイン、参加者に +${participantReward}コイン が付与されました！`
    });
  } catch (error: any) {
    console.error('Recruit Reward API error:', error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
