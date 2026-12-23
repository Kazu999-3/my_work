import {
  ONBOARDING_BUTTON_CUSTOM_ID,
  ONBOARDING_MODAL_CUSTOM_ID,
  buildOnboardingEntryComponents,
  buildOnboardingModalPayload,
  parseOnboardingModalSubmission,
} from '../services/onboardingModal.js';
import { fetchPortalAPI, patchInteractionResponse, sendDiscordMessage } from '../utils/api.js';
import { getAdminDiscordIds } from '../utils/recruitPermission.js';

const ADMINISTRATOR_PERMISSION = 0x8n;

function isAdminMember(interaction, env) {
  const userId = interaction.member?.user?.id || interaction.user?.id;
  if (userId && getAdminDiscordIds(env).includes(userId)) {
    return true;
  }
  const permsRaw = interaction.member?.permissions;
  if (permsRaw) {
    try {
      return (BigInt(permsRaw) & ADMINISTRATOR_PERMISSION) === ADMINISTRATOR_PERMISSION;
    } catch {
      return false;
    }
  }
  return false;
}

function getModalFieldValue(interaction, customId) {
  const rows = interaction.data?.components || [];
  for (const row of rows) {
    const comp = row?.components?.find((c) => c.custom_id === customId);
    if (comp) return comp.value || '';
  }
  return '';
}

/**
 * 管理者用 /setup-onboarding コマンド:
 * 実行チャンネルに案内文＋参加登録ボタンを投稿する
 */
export async function handleSetupOnboardingCommand(interaction, env) {
  if (!isAdminMember(interaction, env)) {
    return Response.json({
      type: 4,
      data: {
        content: '⚠️ このコマンドは管理者のみ実行できます。',
        flags: 64,
      },
    });
  }

  const channelId = interaction.channel_id;
  const content = [
    '🎮 **KTM LoL部 参加登録**',
    '下のボタンから **Riot ID（例: Player#JP1）** と **希望レーン** を登録してください。',
    '※ 従来の自己紹介チャンネルへの手打ち投稿も引き続き利用できます。',
  ].join('\n');

  const res = await sendDiscordMessage(env.DISCORD_TOKEN, channelId, {
    content,
    components: buildOnboardingEntryComponents(),
  });

  if (!res?.ok) {
    return Response.json({
      type: 4,
      data: {
        content: '❌ 案内パネルの投稿に失敗しました。Botのチャンネル投稿権限を確認してください。',
        flags: 64,
      },
    });
  }

  return Response.json({
    type: 4,
    data: {
      content: `✅ <#${channelId}> に参加登録パネルを投稿しました。`,
      flags: 64,
    },
  });
}

/**
 * 参加登録ボタン押下: Modal を開く
 */
export function handleOnboardingButton(interaction) {
  if (interaction.data?.custom_id !== ONBOARDING_BUTTON_CUSTOM_ID) {
    return undefined;
  }
  return Response.json(buildOnboardingModalPayload());
}

/**
 * 参加登録 Modal 送信: 入力検証して既存の参加登録API (/api/player/update-puuid) に保存する
 */
export async function handleOnboardingModalSubmit(interaction, env, ctx, deps = {}) {
  if (interaction.data?.custom_id !== ONBOARDING_MODAL_CUSTOM_ID) {
    return undefined;
  }

  const parsed = parseOnboardingModalSubmission({
    riot_id: getModalFieldValue(interaction, 'riot_id'),
    main_lane: getModalFieldValue(interaction, 'main_lane'),
  });

  if (!parsed.ok) {
    return Response.json({
      type: 4,
      data: {
        content: `⚠️ **入力内容を確認してください**\n${parsed.error}`,
        flags: 64,
      },
    });
  }

  const userId = interaction.member?.user?.id || interaction.user?.id;
  const discordName =
    interaction.member?.nick ||
    interaction.member?.user?.global_name ||
    interaction.member?.user?.username ||
    'Unknown';
  const appId = interaction.application_id;
  const token = interaction.token;

  const callPortalApi = deps.fetchPortalAPI || fetchPortalAPI;
  const patchResponse = deps.patchInteractionResponse || patchInteractionResponse;

  const saveTask = (async () => {
    try {
      const data = await callPortalApi(env, '/api/player/update-puuid', {
        discordId: userId,
        discordName,
        ign: parsed.riotId,
        main: parsed.mainLane,
      });

      if (data?.status === 'SUCCESS') {
        const rankMsg = data.rankTier ? ` (現在のランク: **${data.rankTier}** を同期)` : '';
        await patchResponse(appId, token, {
          content: `🎉 **参加登録が完了しました！**\n\n👤 **Riot ID**: \`${parsed.riotId}\`${rankMsg}\n📍 **希望レーン**: \`${parsed.mainLane}\`\n\nそのままカスタム対戦や募集に参加できます 🎮`,
        });
      } else {
        await patchResponse(appId, token, {
          content: `⚠️ 登録中にエラーが発生しました: ${data?.message || '不明なエラー'}`,
        });
      }
    } catch (err) {
      console.error('Onboarding Modal Submit Error:', err);
      await patchResponse(appId, token, {
        content: `❌ 登録中にエラーが発生しました: ${err?.message || String(err)}`,
      });
    }
  })();

  if (ctx?.waitUntil) {
    ctx.waitUntil(saveTask);
  } else {
    await saveTask;
  }

  return Response.json({ type: 5, data: { flags: 64 } });
}
