

// ポータル登録（portal_register）と師弟制度（弟子/師匠の申込・弟子の引き受け）
// 2026-10-07: handlers/components.js（1,486行）のボタン処理から分割。処理は分割前と同じ（元の判定順のまま）。
/** 該当するボタンなら応答を返し、該当しなければ undefined（次の処理へ）を返す */
export async function handleRegistrationMentorshipButtons(interaction, env, ctx, { customId, userId, appId, token, botToken }) {
  // 🎛️ ポータル・ウェルカム用共通ボタンハンドラー
  if (customId === 'portal_register') {
    return Response.json({
      type: 9,
      data: {
        title: "🎮 サモナー名 ＆ 希望レーン一括登録",
        custom_id: "portal_register_modal",
        components: [
          {
            type: 1,
            components: [
              {
                type: 4,
                custom_id: "ign",
                label: "LoL サモナー名 (Riot ID: 名前#Tag)",
                style: 1,
                placeholder: "例: りくや#JP1 / Faker#KR1",
                required: true,
                max_length: 50
              }
            ]
          },
          {
            type: 1,
            components: [
              {
                type: 4,
                custom_id: "main",
                label: "メインレーン",
                style: 1,
                placeholder: "TOP / JG / MID / ADC / SUP / ALL",
                required: true,
                max_length: 10
              }
            ]
          },
          {
            type: 1,
            components: [
              {
                type: 4,
                custom_id: "sub",
                label: "サブレーン (2番目に得意なレーン)",
                style: 1,
                placeholder: "TOP / JG / MID / ADC / SUP / なし",
                required: false,
                max_length: 10
              }
            ]
          },
          {
            type: 1,
            components: [
              {
                type: 4,
                custom_id: "weight",
                label: "希望レーンの強さ (1:絶対このレーン 2:できれば 3:どこでもOK)",
                style: 1,
                placeholder: "1, 2, または 3 (未入力は2)",
                required: false,
                max_length: 2
              }
            ]
          },
          {
            type: 1,
            components: [
              {
                type: 4,
                custom_id: "ng1",
                label: "NGレーン (行きたくないレーン)",
                style: 1,
                placeholder: "TOP / JG / MID / ADC / SUP (未入力可)",
                required: false,
                max_length: 10
              }
            ]
          }
        ]
      }
    });
  }

  // 🎒 教えて先輩：後輩登録モーダル
  if (customId === 'mentorship_apply_pupil') {
    return Response.json({
      type: 9,
      data: {
        title: "🎒 教えて先輩：相談希望 (後輩登録)",
        custom_id: "mentorship_pupil_modal",
        components: [
          {
            type: 1,
            components: [
              {
                type: 4,
                custom_id: "lanes",
                label: "希望レーン (1つ選択)",
                style: 1,
                placeholder: "TOP / JG / MID / BOT / SUP のいずれか1つ",
                required: true,
                max_length: 10
              }
            ]
          },
          {
            type: 1,
            components: [
              {
                type: 4,
                custom_id: "champions",
                label: "練習したいチャンピオン (カンマ区切り)",
                style: 1,
                placeholder: "例: ヤスオ, ヨネ, アーリ",
                required: false,
                max_length: 50
              }
            ]
          },
          {
            type: 1,
            components: [
              {
                type: 4,
                custom_id: "bio",
                label: "学びたいこと・悩み・ひとこと意気込み",
                style: 2,
                placeholder: "例: CSの取り方やウェーブ管理を安定させたいです！週末夜に通話できます。",
                required: true,
                max_length: 500
              }
            ]
          }
        ]
      }
    });
  }

  // 🎓 教えて先輩：先輩登録モーダル
  if (customId === 'mentorship_apply_mentor') {
    return Response.json({
      type: 9,
      data: {
        title: "🎓 教えて先輩：先輩登録 (サポーター)",
        custom_id: "mentorship_mentor_modal",
        components: [
          {
            type: 1,
            components: [
              {
                type: 4,
                custom_id: "lanes",
                label: "指導レーン (1つ選択)",
                style: 1,
                placeholder: "TOP / JG / MID / BOT / SUP のいずれか1つ",
                required: true,
                max_length: 10
              }
            ]
          },
          {
            type: 1,
            components: [
              {
                type: 4,
                custom_id: "champions",
                label: "得意チャンピオン (カンマ区切り)",
                style: 1,
                placeholder: "例: リー・シン, ジャルヴァンIV, ザック",
                required: false,
                max_length: 50
              }
            ]
          },
          {
            type: 1,
            components: [
              {
                type: 4,
                custom_id: "active_hours",
                label: "活動・指導可能時間帯",
                style: 1,
                placeholder: "例: 平日21:00〜24:00 / 週末",
                required: false,
                max_length: 50
              }
            ]
          },
          {
            type: 1,
            components: [
              {
                type: 4,
                custom_id: "bio",
                label: "指導方針・アドバイスできる内容",
                style: 2,
                placeholder: "例: リプレイ添削やレーン戦の立ち回りを優しく教えます。初心者歓迎です！",
                required: true,
                max_length: 500
              }
            ]
          }
        ]
      }
    });
  }

  // 🤝 師弟マッチング：弟子カードから師匠を引き受ける (未登録先輩でも即ペア成立)
  //
  // ⚠️ 2026-09-29: ボタン押下で即APIを呼ぶ「ワンポチ」だったが、**ひとことを一切送れなかった**。
  // サーバー側(CLAIM_MENTOR)は元から `message` を受け取る実装なのに画面から渡しておらず、
  // 結果として**立候補した師匠全員が同じ定型文の自己紹介**になり、弟子側は
  // 「どんな人が引き受けてくれたのか」が分からなかった（マッチングの要が機能していない）。
  // 弟子からの申請は最初からメッセージを書けたので非対称でもあった。
  // → 一度モーダルを挟んでひとことを受け取る（任意。空欄なら従来どおり成立する）。
  if (customId.startsWith('mentorship_claim_pupil:')) {
    const pupilProfileId = customId.split(':')[1];
    return Response.json({
      type: 9,
      data: {
        title: '🎓 指導を引き受ける',
        custom_id: `mentorship_claim_modal:${pupilProfileId}`,
        components: [
          {
            type: 1,
            components: [
              {
                type: 4,
                custom_id: 'message',
                label: 'お相手へのひとこと（任意）',
                style: 2,
                placeholder: '例: JGのルート設計を中心に見ます。週末の夜なら通話できます',
                required: false,
                max_length: 300
              }
            ]
          }
        ]
      }
    });
  }


  // 💌 シークレットお見合い便：話してみたい（承諾）/ 一括見送り / 単一見送り
  // 非同期API成功を確認してから元メッセージを更新・ボタン撤去する（Deferred化: type 6）。
  // 失敗時はボタンを撤去せず再試行可能に保ち、本人にのみEphemeral通知＋管理者アラートを送る。
  if (
    customId.startsWith('secret_match_accept:') ||
    customId.startsWith('secret_match_decline_all:') ||
    customId.startsWith('secret_match_decline:')
  ) {
    const isAccept = customId.startsWith('secret_match_accept:');
    const isDeclineAll = customId.startsWith('secret_match_decline_all:');
    const decision = isAccept ? 'ACCEPT' : isDeclineAll ? 'DECLINE_ALL' : 'DECLINE';
    const matchId = isDeclineAll ? undefined : customId.split(':')[1];

    ctx.waitUntil((async () => {
      const { fetchPortalAPI, patchInteractionResponse, sendInteractionFollowup } = await import('../../utils/api.js');
      try {
        const payload = {
          action: 'RESPOND_OFFER_BOT',
          decision,
          userDiscordId: userId,
          ...(matchId ? { matchId } : {}),
        };
        const res = await fetchPortalAPI(env, '/api/mentorship/matchmaker', payload);
        if (res?.ok === false) {
          throw new Error(res.error || '回答の記録に失敗しました');
        }

        let statusText;
        if (isAccept) {
          const threadLine = res?.threadUrl ? `\n💬 **[🎓 専用指導チャットはこちら](${res.threadUrl})**` : '';
          statusText = (res?.status === 'MATCHED' || res?.status === 'ALREADY_ACTIVE') && threadLine
            ? `🤝 **「話してみたい」を選択し、先輩・後輩ペアが成立しました！**${threadLine}`
            : '🤝 **「話してみたい」を選択しました！**\nお相手もOKされた場合、自動的に専用スレッドが作成されます✨\n（※相手が見送った場合や辞退された場合でも何も通知されませんのでご安心ください）';
        } else if (isDeclineAll) {
          statusText = '🍃 **見送りを記録しました（クローズ完了）**\n相手には一切通知されませんのでご安心ください。また次回良いタイミングがあればお届けします！';
        } else {
          statusText = '🍃 **見送りを記録しました（クローズ完了）**\n相手には一切通知されませんのでご安心ください。';
        }

        const oldEmbeds = interaction.message?.embeds || [];
        const updatedEmbeds = oldEmbeds.map((e) => ({
          ...e,
          fields: [
            ...(e.fields || []),
            {
              name: '📋 回答ステータス',
              value: statusText,
              inline: false,
            },
          ],
        }));

        await patchInteractionResponse(appId, token, {
          embeds: updatedEmbeds.length > 0 ? updatedEmbeds : undefined,
          components: [], // API成功確定後のみボタンを撤去してクローズ
        });
      } catch (err) {
        console.error(`[secret_match:${decision}] error:`, err);
        await sendInteractionFollowup(appId, token, {
          content: `❌ **回答の記録に失敗しました**: ${err?.message || '通信エラー'}\nボタンはそのまま残っていますので、時間をおいて再度お試しください。`,
          flags: 64,
        }).catch((followupErr) => console.error('[secret_match] followup failed:', followupErr));
        const { notifyAdminError } = await import('../../utils/alert.js');
        await notifyAdminError(env, err, { action: `secret_match(${decision})`, customId, userId });
      }
    })());

    return Response.json({ type: 6 }); // DEFERRED_UPDATE_MESSAGE（結果確定後に元メッセージを更新）
  }

  // 🎒 師弟中間チェックイン（成長カルテ撤廃ガード）
  if (customId.startsWith('mentorship_checkin_pupil_') || customId.startsWith('mentorship_checkin_mentor_')) {
    return Response.json({
      type: 4,
      data: {
        content: "ℹ️ 中間チェックイン（成長カルテ）機能は終了しました。引き続きスレッドでの交流をお楽しみください！",
        flags: 64 // Ephemeral
      }
    });
  }

  return undefined;
}
