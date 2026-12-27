import { addMemberRole, removeMemberRole, PLAYSTYLE_ROLE_NAMES } from '../../utils/discordRoles.js';
import { CONFIG } from '../../config.js';
import { patchInteractionResponse } from '../../utils/api.js';
import { fetchSupabase } from '../../utils/supabase.js';
import { handleStatsCommand } from '../commands.js';
import { getPlaystyleEmbed, getPlaystyleComponents } from '../../ui/embeds.js';
import {
  RECRUIT_PRESETS,
  buildRecruitSelectPanelPayload,
  buildRecruitTimePickerPayload,
  buildRecruitDetailModal,
  resolveRecruitTimeCode,
  resolveRecruitRankCode,
  postAdhocRecruitmentCard,
  getDiscordAvatarUrl,
} from '../../utils/recruitEntryPanel.js';
import { notifyAdminError } from '../../utils/alert.js';

/** 募集カードを投稿し、結果を元のパネル（Ephemeral）へ反映する。旧プリセット時刻ボタンとセレクト方式で共通 */
function respondCreateRecruitment(interaction, env, ctx, { userId, appId, token }, { mode, maxCount, rankCondition, memo, selectedTime, actionLabel }) {
  const ownerName = interaction.member?.nick || interaction.member?.user?.global_name || interaction.member?.user?.username || '不明';
  const ownerAvatarUrl = getDiscordAvatarUrl(interaction.member || interaction.user);

  ctx.waitUntil((async () => {
    const result = await postAdhocRecruitmentCard(env, {
      userId,
      ownerName,
      ownerAvatarUrl,
      mode,
      time: selectedTime,
      maxCount,
      rankCondition,
      memo,
    });

    if (!result.ok) {
      await patchInteractionResponse(appId, token, {
        content: `❌ **募集の投稿に失敗しました**（${result.detail}）\n※募集は作成されていません。時間をおいてもう一度お試しください。`,
        embeds: [],
        components: [],
      }).catch(() => {});
      await notifyAdminError(env, new Error(`募集カードの投稿に失敗: ${result.detail}`), {
        action: actionLabel,
        userId,
      });
      return;
    }

    const rankText = rankCondition ? ` / ${rankCondition}` : '';
    await patchInteractionResponse(appId, token, {
      content: `✅ **募集を <#${CONFIG.RECRUIT_CHANNEL_ID}> に投下しました！**\n${mode} / ${selectedTime} / 最大${maxCount}名${rankText}`,
      embeds: [],
      components: [],
    }).catch(() => {});
  })());

  return Response.json({
    type: 7,
    data: {
      content: '⌛ 募集を投稿しています...',
      embeds: [],
      components: [],
    },
  });
}

// サモナー名登録・レーン・戦績、募集/ハブ/プレイスタイル（ロール選択）
// 2026-10-07: handlers/components.js（1,486行）のボタン処理から分割。処理は分割前と同じ（元の判定順のまま）。
/** 該当するボタンなら応答を返し、該当しなければ undefined（次の処理へ）を返す */
export async function handlePortalBasicsButtons(interaction, env, ctx, { customId, userId, appId, token, botToken }) {
  if (customId === 'portal_ign') {
    return Response.json({
      type: 9,
      data: {
        title: "📝 サモナー名 (Riot ID) 登録",
        custom_id: "portal_ign_modal",
        components: [
          {
            type: 1,
            components: [
              {
                type: 4,
                custom_id: "ign",
                label: "LoL サモナー名 (Name#Tag)",
                style: 1,
                placeholder: "例: Faker#KR1 / りくや#JP1",
                required: true,
                max_length: 50
              }
            ]
          }
        ]
      }
    });
  }

  if (customId === 'portal_lane') {
    return Response.json({
      type: 9,
      data: {
        title: "📍 希望レーン・NGレーンの設定",
        custom_id: "portal_lane_modal",
        components: [
          { type: 1, components: [{ type: 4, custom_id: "main", label: "メインレーン", style: 1, placeholder: "TOP / JG / MID / ADC / SUP / ALL", required: true }] },
          { type: 1, components: [{ type: 4, custom_id: "sub", label: "サブレーン (2番目に得意)", style: 1, placeholder: "TOP / JG / MID / ADC / SUP", required: false }] },
          { type: 1, components: [{ type: 4, custom_id: "weight", label: "希望レーンの強さ (1:絶対このレーン 2:できれば 3:どこでもOK)", style: 1, placeholder: "1, 2, 3（未入力は2）", required: false }] },
          { type: 1, components: [{ type: 4, custom_id: "ng1", label: "NGレーン1 (行きたくないレーン)", style: 1, placeholder: "TOP / JG / MID / ADC / SUP", required: false }] },
          { type: 1, components: [{ type: 4, custom_id: "ng2", label: "NGレーン2", style: 1, placeholder: "TOP / JG / MID / ADC / SUP", required: false }] }
        ]
      }
    });
  }

  if (customId === 'portal_stats') {
    return handleStatsCommand(interaction, env, ctx);
  }

  // ⚠️ 2026-09-29: portal_roulette ボタンのハンドラを削除した（/roulette 機能ごと削除・ユーザー判断）。
  // handlers/roulette.js も削除済み。このcustom_idを持つ古いメッセージが残っていた場合は
  // 下のフォールスルーで「不明な操作です」が返る（無言で落ちない）。

  if (customId === 'portal_recruit') {
    return Response.json({
      type: 4,
      data: buildRecruitSelectPanelPayload(),
    });
  }

  // セレクト方式の募集作成パネル: 選択のたびに状態を custom_id へ埋め込んで再描画する
  if (
    customId.startsWith('recruit_sel_mode:') ||
    customId.startsWith('recruit_sel_time:') ||
    customId.startsWith('recruit_sel_rank:')
  ) {
    const [kind, a, b] = customId.split(':');
    const value = interaction.data.values?.[0];
    const state =
      kind === 'recruit_sel_mode'
        ? { modeKey: value, timeCode: a, rankCode: b }
        : kind === 'recruit_sel_time'
          ? { modeKey: a, timeCode: value, rankCode: b }
          : { modeKey: a, timeCode: b, rankCode: value };
    const { flags, ...panel } = buildRecruitSelectPanelPayload(state);
    return Response.json({ type: 7, data: panel });
  }

  if (customId.startsWith('recruit_sel_detail:')) {
    const [, modeKey, timeCode, rankCode] = customId.split(':');
    const preset = RECRUIT_PRESETS[modeKey];
    if (!preset) {
      return Response.json({ type: 4, data: { content: '⚠️ 不明な募集モードです。', flags: 64 } });
    }
    return Response.json({
      type: 9,
      data: buildRecruitDetailModal({
        mode: preset.mode,
        time: resolveRecruitTimeCode(timeCode),
        maxCount: preset.maxCount,
        rankCondition: resolveRecruitRankCode(rankCode),
      }),
    });
  }

  if (customId.startsWith('recruit_sel_create:')) {
    const [, modeKey, timeCode, rankCode] = customId.split(':');
    const preset = RECRUIT_PRESETS[modeKey];
    if (!preset) {
      return Response.json({ type: 4, data: { content: '⚠️ 不明な募集モードです。', flags: 64 } });
    }
    return respondCreateRecruitment(interaction, env, ctx, { userId, appId, token }, {
      mode: preset.mode,
      maxCount: preset.maxCount,
      rankCondition: resolveRecruitRankCode(rankCode),
      memo: '',
      selectedTime: resolveRecruitTimeCode(timeCode),
      actionLabel: customId,
    });
  }

  if (customId.startsWith('recruit_preset:')) {
    const presetKey = customId.split(':')[1];
    if (presetKey === 'detail') {
      return Response.json({
        type: 9,
        data: buildRecruitDetailModal(),
      });
    }

    const preset = RECRUIT_PRESETS[presetKey];
    if (!preset) {
      return Response.json({ type: 4, data: { content: '⚠️ 不明な募集プリセットです。', flags: 64 } });
    }

    return Response.json({
      type: 4,
      data: buildRecruitTimePickerPayload(presetKey),
    });
  }

  if (customId.startsWith('recruit_time:')) {
    const [, presetKey, timeCode] = customId.split(':');
    const preset = RECRUIT_PRESETS[presetKey];
    if (!preset) {
      return Response.json({ type: 4, data: { content: '⚠️ 不明な募集プリセットです。', flags: 64 } });
    }

    if (timeCode === 'custom') {
      return Response.json({
        type: 9,
        data: buildRecruitDetailModal(preset),
      });
    }

    return respondCreateRecruitment(interaction, env, ctx, { userId, appId, token }, {
      mode: preset.mode,
      maxCount: preset.maxCount,
      rankCondition: preset.rankCondition,
      memo: preset.memo,
      selectedTime: resolveRecruitTimeCode(timeCode),
      actionLabel: `recruit_time:${presetKey}:${timeCode}`,
    });
  }

  // 👑 全機能ポータルパネルの表示（エフェメラル）
  // 2026-10-20: 'portal_hub'（ハブパネル）は開くボタンが無く誰も見られなかったため削除。パネル内のボタンの処理（portal_register 等）は残す


  // 🎯 プレイスタイル設定パネルの表示（エフェメラル）
  if (customId === 'portal_playstyle') {
    return Response.json({
      type: 4,
      data: {
        embeds: [getPlaystyleEmbed()],
        components: getPlaystyleComponents(),
        flags: 64 // 押した本人のみに表示
      }
    });
  }

  // 🎯 プレイスタイル・志向性ロールのトグル付与/解除
  if (customId.startsWith('playstyle_role:')) {
    const roleKey = customId.split(':')[1];
    const guildId = interaction.guild_id;
    if (!guildId) {
      return Response.json({ type: 4, data: { content: "⚠️ サーバーIDが取得できませんでした。", flags: 64 } });
    }

    const roleLabel = PLAYSTYLE_ROLE_NAMES[roleKey] || roleKey;

    ctx.waitUntil((async () => {
      try {
        // DB (ktm_settings) から playstyle_roles を取得
        const settings = await fetchSupabase(env, 'ktm_settings', 'key=eq.discord_role_sync');
        const config = settings?.[0]?.value;
        const roleId = config?.playstyle_roles?.[roleKey];

        if (!roleId) {
          await patchInteractionResponse(appId, token, {
            content: `⚠️ ロール『${roleLabel}』のIDがまだ設定されていません。\nポータルの管理画面（🎭 ロール連携）から作成・同期を実行してください。`
          });
          return;
        }

        const userRoles = interaction.member?.roles || [];
        const hasRole = userRoles.includes(roleId);

        if (hasRole) {
          // 解除 (DELETE)
          await removeMemberRole(guildId, userId, roleId, botToken);
          await patchInteractionResponse(appId, token, {
            content: `🗑️ **『${roleLabel}』を解除しました。**\nいつでもボタンから再度付与できます。`
          });
        } else {
          // 付与 (PUT)
          await addMemberRole(guildId, userId, roleId, botToken);
          await patchInteractionResponse(appId, token, {
            content: `✅ **『${roleLabel}』を付与しました！**\n名簿やプロフィールに反映されます。`
          });
        }
      } catch (err) {
        console.error("[playstyle_role] Error:", err);
        try {
          await patchInteractionResponse(appId, token, {
            content: `❌ **ロール操作エラー**: ${err.message}\nBotのロール権限の順位を確認してください。`
          });
        } catch (_) {}
      }
    })());

    return Response.json({
      type: 5,
      data: { flags: 64 }
    });
  }


  return undefined;
}
