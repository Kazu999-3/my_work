import { CONFIG, getPortalUrl } from '../config.js';
import { patchInteractionResponse, sendDiscordMessage } from '../utils/api.js';
import { createMessageContent, createRecruitButtons, createRecruitEmbed } from '../ui/embeds.js';
import { getPlayersByNames, fetchSupabase } from '../utils/supabase.js';
import { parseMessageData, parseStartTime, parseSmartRecruitInput } from '../utils/helpers.js';
import { createRecruitment } from '../utils/recruitPermission.js';
import { getTierEmoji, getPlayerActiveMark } from '../utils/ktmRank.js';
import { recordParticipant, fetchPlayerRowsMap, getRecruitmentByMessageId } from '../utils/recruitmentLedger.js';
import { getDiscordAvatarUrl, refreshRecruitEntryPanel } from '../utils/recruitEntryPanel.js';
import { fetchGuildEmojiMap } from '../utils/guildEmojis.js';

export function handleRecruitDirect(interaction, env, ctx) {
  const options = interaction.data.options || [];
  const getOpt = (name) => options.find(o => o.name === name)?.value;

  // フリー入力テキスト (text / query / input / memo など) または個別オプションを統合解釈
  const rawText = getOpt('text') || getOpt('query') || getOpt('input') || getOpt('memo') || '';
  const explicit = {
    mode: getOpt('mode'),
    time: getOpt('time'),
    max: getOpt('max'),
    memo: getOpt('memo')
  };

  const parsed = parseSmartRecruitInput(rawText, explicit);
  const mode = parsed.mode;
  const time = parsed.time;
  const max = parsed.max;
  const memo = parsed.memo;
  const userId = interaction.member.user.id;

  const initialJoined = [userId];
  const names = {};
  names[userId] = interaction.member?.nick || interaction.member?.user?.global_name || interaction.member?.user?.username || "不明";

  const resolvedUsers = interaction.data.resolved?.users || {};
  for (let i = 1; i <= 5; i++) {
    const pId = getOpt(`player${i}`);
    if (pId && !initialJoined.includes(pId)) {
      initialJoined.push(pId);
      const user = resolvedUsers[pId];
      if (user) {
        names[pId] = user.global_name || user.username || "Unknown";
      }
    }
  }

  const metadata = {
    mode, time, maxCount: max, memo,
    // createdAt: 投稿時刻を固定保存
    owner: userId,
    ownerAvatarUrl: getDiscordAvatarUrl(interaction.member || interaction.user) || undefined,
    createdAt: new Date().toISOString(), joined: initialJoined, spectating: [],
    roles: { Top: null, Jg: null, Mid: null, Adc: null, Sup: null }, names: names,
    badges: {},
    igns: {}
  };

  // 応答後にバックグラウンドで @original メッセージIDを取得し、recruitments に記録して
  // 開始リマインド(D1)の対象にする。/recruit でもモーダル同様に追跡できるようにする。
  if (env && ctx) {
    const appId = interaction.application_id;
    const token = interaction.token;
    const channelId = interaction.channel_id;
    const startAt = parseStartTime(time);
    ctx.waitUntil((async () => {
      try {
        let messageId = null;
        // 投稿直後は @original が未反映のことがあるので軽くリトライ
        for (let i = 0; i < 4 && !messageId; i++) {
          await new Promise((r) => setTimeout(r, 700));
          const res = await fetch(`https://discord.com/api/v10/webhooks/${appId}/${token}/messages/@original`, {
            signal: AbortSignal.timeout(8_000),
          });
          if (res.ok) { const m = await res.json(); messageId = m.id; }
        }
        if (messageId) {
          const created = await createRecruitment(env, { messageId, channelId, ownerDiscordId: userId, mode, maxCount: max, startAt });
          const recruitmentId = (Array.isArray(created) ? created[0]?.id : created?.id)
            || (await getRecruitmentByMessageId(env, messageId).catch(() => null))?.id;

          // 募集主・初期参加者のプレイヤー情報を取得し、DB台帳(recruitment_participants)へ初期登録する。
          // これを入れないと、他メンバーが参加ボタンを押した瞬間にDB再描画で募集主が消える。
          let pMap = new Map();
          try {
            pMap = await fetchPlayerRowsMap(env, initialJoined);
          } catch (pErr) {
            console.warn('Initial player rows fetch error:', pErr);
          }

          if (recruitmentId) {
            for (const id of initialJoined) {
              try {
                await recordParticipant(env, {
                  recruitmentId,
                  discordId: id,
                  userName: names[id] || null,
                  playerRow: pMap.get(String(id)) || null,
                  style: 'full',
                  dayKey: 'all',
                  lobby: 'all',
                  primaryLane: null,
                });
              } catch (recErr) {
                console.error(`Initial participant record error (discordId=${id}):`, recErr);
              }
            }
          }

          // 募集主・初期参加者のアクティブマークを取得して即時反映
          // ※直後に他メンバーが参加している可能性があるため、PATCH前に最新メッセージを再取得してマージする
          try {
            const latestRes = await fetch(`https://discord.com/api/v10/channels/${channelId}/messages/${messageId}`, {
              headers: { 'Authorization': `Bot ${env.DISCORD_TOKEN}` },
              signal: AbortSignal.timeout(8_000),
            });
            let mergedMeta = metadata;
            if (latestRes.ok) {
              const latestMsg = await latestRes.json();
              const latestParsed = parseMessageData(latestMsg);
              if (latestParsed && Array.isArray(latestParsed.joined)) {
                mergedMeta = {
                  ...metadata,
                  ...latestParsed,
                  joined: Array.from(new Set([...metadata.joined, ...latestParsed.joined])),
                  names: { ...metadata.names, ...(latestParsed.names || {}) },
                  badges: { ...(latestParsed.badges || {}), ...metadata.badges },
                };
              }
            }
            for (const id of initialJoined) {
              const pRow = pMap.get(String(id));
              mergedMeta.badges[id] = getPlayerActiveMark(pRow);
              if (pRow?.ign) {
                mergedMeta.igns = mergedMeta.igns || {};
                mergedMeta.igns[id] = String(pRow.ign).trim();
              }
            }
            const emojiMap = await fetchGuildEmojiMap(env);
            await fetch(`https://discord.com/api/v10/channels/${channelId}/messages/${messageId}`, {
              method: 'PATCH',
              headers: { 'Authorization': `Bot ${env.DISCORD_TOKEN}`, 'Content-Type': 'application/json' },
              body: JSON.stringify({
                embeds: [createRecruitEmbed(mergedMeta, undefined, emojiMap)],
              }),
              signal: AbortSignal.timeout(8_000),
            });
          } catch (bErr) {
            console.warn('Initial badges patch error:', bErr);
          }
          // 入口パネルの募集中リストへ今回分を反映（BOT_DESIGN 決定17）
          await refreshRecruitEntryPanel(env).catch(() => {});
        }
      } catch (e) {
        console.error("recruit(slash) の recruitments 記録に失敗:", e);
      }
    })());
  }

  return Response.json({
    type: 4,
    data: {
      content: createMessageContent(metadata),
      embeds: [createRecruitEmbed(metadata)],
      components: createRecruitButtons(metadata, getPortalUrl(env)),
      // Interaction応答は未指定だとロールメンションが鳴らないため明示（@everyone誤爆封じ兼用。2026-12-24）
      allowed_mentions: { roles: [CONFIG.NOTIFICATION_ROLE_ID] }
    }
  });
}




export function handleStatsCommand(interaction, env, ctx) {
  const discordId = interaction.member.user.id;
  const appId = interaction.application_id;
  const token = interaction.token;

  const discordName = interaction.member.user.global_name || interaction.member.user.username;
  ctx.waitUntil((async () => {
    try {
      const { fetchPortalAPI } = await import('../utils/api.js');
      const data = await fetchPortalAPI(env, "/api/player/stats", { discordId, discordName });
      if (data.status === "NOT_FOUND") {
         // ⚠️ 2026-09-29 是正: 案内していたボタン名が実在しなかった
         //   「📝 サモナー名登録」→ 実際のラベルは「📝 サモナー名変更」
         //   「📍 レーン設定」   → 実際は「📍 レーン設定変更」
         // さらに手順が非効率だった: 緑の「🎮 サモナー名 ＆ 希望レーン登録」は
         // **Riot IDと希望レーンを1回で両方登録できる**のに、別々の手順として案内していた。
         // パネル側の推奨フロー（🔰 はじめての方はこの2つだけ）と表現を揃える。
         await patchInteractionResponse(appId, token, {
           content:
             "⚠️ あなたの戦績がまだ登録されていません。\n\n" +
             "👉 **次の手順で表示されるようになります**\n" +
             "1. <#1485646578621616209> にテンプレを貼って自己紹介する（Riot ID・ランク・希望レーンが自動で登録されます）\n" +
             "　（コマンドで登録するなら `/ign` と `/lane`）\n" +
             "2. カスタムに1回参加して対戦する\n\n" +
             "※ 登録内容を後から変えたい場合は `/ign` `/lane`、または案内メッセージ（`/welcome`）の「👤 マイページ」から行えます。"
         });
         return;
      }
      const s = data.stats;
      const recentIcons = s.recent.map(m => m.win ? "🟦" : "🟥").reverse().join("");
      const embed = {
        title: `📊 戦績板: ${data.player}`,
        fields: [
          { name: "🏆 総合", value: `${s.total.g}戦 ${s.total.w}勝 勝率${s.total.g > 0 ? (s.total.w/s.total.g*100).toFixed(1) : "0.0"}%`, inline: true },
          { name: "🕒 直近5試合", value: recentIcons || "データなし", inline: true },
          { name: "🏮 優先枠補正ポイント", value: `**${data.pity || 0}** pts`, inline: true },
          { name: "📍 ポジション別 (MMR)", value: Object.entries(s.roles).map(([r, rs]) => {
              // ⚠️ 2026-09-29 是正: 以前は `data.mmrs[r] || 1200` で、**MMRが取得できない
              // ロールに 1200 という架空の数値を表示**していた（バーの長さもその値で描いていた）。
              // 初期MMRはポータルの calculateInitialMmr() が「最高ランク × ロール」から算出する
              // 値で、1200 固定ではない。つまり誰にとっても正しくない数字を出していた。
              // （同じ問題が ranking.js では `|| 1000` になっており、既定値すら食い違っていた）
              // 値が無いときは無いと書く。
              const raw = data.mmrs?.[r];
              const mmr = typeof raw === 'number' ? raw : null;
              if (mmr === null) {
                return `\`${String(r).padEnd(3)}\` ${'⬛'.repeat(8)} **未登録** (${rs.g}戦)`;
              }
              // D-05改: █░はDiscordで潰れて見にくいため、色付き絵文字ブロック8マスに変更。
              // 色はティア帯を表現（⬜シルバー以下 / 🟨ゴールド / 🟦プラチナ / 🟩エメラルド以上）
              const filled = Math.max(1, Math.min(8, Math.round((mmr - 1000) / 125)));
              const fill = getTierEmoji(mmr);
              const bar = fill.repeat(filled) + '⬛'.repeat(8 - filled);
              return `\`${String(r).padEnd(3)}\` ${bar} **${mmr}** (${rs.g}戦 ${rs.g > 0 ? (rs.w/rs.g*100).toFixed(0) : 0}%)`;
            }).join("\n"), inline: false }
        ],
        color: 0x3498db
      };
      
      if (data.rivalry && (data.rivalry.nemesis || data.rivalry.prey)) {
        let rivalryText = "";
        if (data.rivalry.nemesis) rivalryText += `💀 よくキルされる相手: **${data.rivalry.nemesis.name}** (${data.rivalry.nemesis.count}回)\n`;
        if (data.rivalry.prey) rivalryText += `🔥 よくキルする相手: **${data.rivalry.prey.name}** (${data.rivalry.prey.count}回)`;
        embed.fields.push({ name: "⚔️ 宿命のライバル", value: rivalryText || "データなし", inline: false });
      }

      // OP.GG リンクの生成 (Riot ID が登録されている場合)
      const components = [];
      if (data.lolIgn && data.lolIgn.includes("#")) {
        const [name, tag] = data.lolIgn.split("#");
        const opggUrl = `https://www.op.gg/summoners/jp/${encodeURIComponent(name)}-${encodeURIComponent(tag)}`;
        components.push({
          type: 1,
          components: [{ type: 2, label: "🌐 OP.GG で詳細を見る", style: 5, url: opggUrl }]
        });
      }

      await sendDiscordMessage(`channels/${CONFIG.STATS_CHANNEL_ID}/messages`, env.DISCORD_TOKEN, "POST", { embeds: [embed] });
      await patchInteractionResponse(appId, token, { content: `✅ <#${CONFIG.STATS_CHANNEL_ID}> に発表しました！`, components });
    } catch (e) { 
      console.error(e); 
      try {
        await patchInteractionResponse(appId, token, { content: `⚠️ エラーが発生しました: ${e.message}` });
      } catch (innerErr) {
        // do nothing
      }
    }
  })());
  return Response.json({ type: 5, data: { flags: 64 } });
}


export function handleLaneCommand(interaction, env, ctx) {
  const options = interaction.data.options || [];
  if (options.length > 0) {
    const getOpt = (name) => options.find(o => o.name === name)?.value;
    let main = getOpt('main'), sub = getOpt('sub') || "", ng1 = getOpt('ng1') || "", ng2 = getOpt('ng2') || "";
    if (main === 'ALL') {
      sub = '-';
    }
    const weight = getOpt('weight'); 
    const allowHigher = getOpt('allow_higher');
    const userId = interaction.member.user.id;
    const appId = interaction.application_id;
    const token = interaction.token;

    const discordName = interaction.member.user.global_name || interaction.member.user.username;
    ctx.waitUntil((async () => {
      try {
        // ktm_players はRLSでanon直書き不可。サーバーAPI(サービスロール)経由で更新する。
        const { fetchPortalAPI } = await import('../utils/api.js');
        await fetchPortalAPI(env, '/api/player/update-lane', {
          discordId: userId, discordName, main, sub, ng1, ng2, weight, allowHigher,
        });
        await patchInteractionResponse(appId, token, { content: `✅ **引数からレーン設定を完了しました**\nメイン:${main} / サブ:${sub} / 希望レーンの強さ:${({ 1: '絶対このレーン', 2: 'できれば', 3: 'どこでもOK' })[weight] || weight || "未指定"} / 格上との対面:${allowHigher === undefined ? "未指定" : (String(allowHigher) === 'true' ? '⚔️挑戦したい' : '🛡️守ってほしい')}` });
      } catch (err) { 
        console.error("Lane Update Error:", err); 
        await patchInteractionResponse(appId, token, { content: `❌ **エラーが発生しました:** ${err.message}` }).catch(e => console.error("Error reporting failed:", e));
      }
    })());
    return Response.json({ type: 5 });
  }

  return Response.json({
    type: 9,
    data: {
      title: "📍 希望レーン・NGレーンの設定",
      custom_id: "portal_lane_modal",
      components: [
        { type: 1, components: [{ type: 4, custom_id: "main", label: "メインレーン", style: 1, placeholder: "TOP/JG/MID/ADC/SUP/ALL", required: true }] },
        { type: 1, components: [{ type: 4, custom_id: "sub", label: "サブレーン", style: 1, required: false }] },
        { type: 1, components: [{ type: 4, custom_id: "weight", label: "希望レーンの強さ (1:絶対このレーン 2:できれば 3:どこでもOK)", style: 1, placeholder: "1, 2, 3（未入力は2）", required: false }] },
        { type: 1, components: [{ type: 4, custom_id: "ng1", label: "NGレーン1", style: 1, required: false }] },
        { type: 1, components: [{ type: 4, custom_id: "ng2", label: "NGレーン2", style: 1, required: false }] }
      ]
    }
  });
}

export async function handleSetIgn(interaction, env, ctx) {
  const options = interaction.data?.options || [];
  const ign = options.find(o => o.name === 'name' || o.name === 'サモナー名')?.value;
  const userId = interaction.member?.user?.id || interaction.user?.id;
  const appId = interaction.application_id;
  const token = interaction.token;

  if (!ign) {
    const errorBody = JSON.stringify({ type: 4, data: { content: "⚠️ サモナー名を入力してください。（例: `Name#JP1`）", flags: 64 } });
    return new Response(errorBody, { headers: { 'Content-Type': 'application/json' } });
  }

  const discordName = (interaction.member?.user || interaction.user).global_name || (interaction.member?.user || interaction.user).username;
  ctx.waitUntil((async () => {
    try {
      const { fetchPortalAPI } = await import('../utils/api.js');
      // Next.js ポータル API経由で IGN と PUUID を登録する（未登録でも自動作成）
      const data = await fetchPortalAPI(env, '/api/player/update-puuid', {
        discordId: userId,
        discordName: discordName,
        ign: ign
      });
      if (data.status === "SUCCESS") {
        const rankMsg = data.rankTier ? ` (現在のランク: **${data.rankTier}** を同期)` : '';
        await patchInteractionResponse(appId, token, { 
          content: `✅ LoL IGN を **${ign}** に設定し、Riot API との紐付けを完了しました！${rankMsg}\n👉 続いて `/lane` で希望レーンを設定すると、チーム分けで希望が通りやすくなります。` 
        });
      } else {
        await patchInteractionResponse(appId, token, { content: `⚠️ 登録中にエラーが発生しました: ${data.message}` });
      }
    } catch (err) {
      console.error("SetIGN Error:", err);
      await patchInteractionResponse(appId, token, { content: `❌ 登録中にエラーが発生しました: ${err.message}` });
    }
  })());
  
  const successBody = JSON.stringify({ 
    type: 4, 
    data: { content: "⌛ Riot API と通信して IGN を登録しています。少々お待ちください...", flags: 64 } 
  });
  return new Response(successBody, { headers: { 'Content-Type': 'application/json' } });
}

// ⚠️ 2026-09-29: handleWelcomePanel（/welcome, /welcome-panel）を削除した。
// `getWelcomeEmbed()` が `getPortalEmbed()` をそのまま返す実装で、**/portal と表示内容が
// 完全に同一**だった。同じものに2つの入口があるとメンバーが使い分けを考えてしまうため、
// /portal に一本化した（ユーザー判断）。


export async function handleRolesCommand(interaction, env, ctx) {
  const { getPlaystyleEmbed, getPlaystyleComponents } = await import('../ui/embeds.js');
  return Response.json({
    type: 4,
    data: {
      embeds: [getPlaystyleEmbed()],
      components: getPlaystyleComponents()
    }
  });
}

export async function handleWelcomeCommand(interaction, env, ctx) {
  const { getWelcomeEmbed, getWelcomeComponents } = await import('../ui/embeds.js');
  const portalUrl = getPortalUrl(env);
  return Response.json({
    type: 4,
    data: {
      embeds: [getWelcomeEmbed(portalUrl)],
      components: getWelcomeComponents(portalUrl)
    }
  });
}



// ⚠️ 2026-09-29: handleMemoCommand（/memo）を削除した（ユーザー判断で不要と確定）。
// ナレッジベースへメモ/URLを登録する機能だったが、使用実績が確認できなかった。
// あわせて、この関数が唯一の呼び出し元だった **ポータルの管理API
// `/api/admin/knowledge/add` への無認証POST** も無くなった（認証を付けずに叩いていた）。
