import { verifySignature } from './utils/security.js';
import { CONFIG } from './config.js';
import { handleLaneCommand, handleRecruitDirect, handleSetIgn, handleStatsCommand, handleWelcomeCommand } from './handlers/commands.js';
import { handleButtonInteraction } from './handlers/components.js';
import { handleModalSubmit } from './handlers/modals.js';
import { handleScheduledEvent } from './handlers/scheduled.js';
import { syncPeriodicCardContents } from './handlers/jobs/periodicCards.js';
import { refreshRecruitEntryPanel } from './utils/recruitEntryPanel.js';
import { reopenAdhocRecruitment } from './handlers/jobs/maintenance.js';
import { notifyAdminError } from './utils/alert.js';
import { checkPendingIntros } from './handlers/jobs/introWatcher.js';


// シークレット命名統一（指示文45）: 新名優先で正規化（DISCORD_TOKEN は次回更新までフォールバック維持）
function normalizeEnv(env) {
  if (!env) return env;
  return {
    ...env,
    DISCORD_TOKEN: env.DISCORD_BOT_TOKEN || env.DISCORD_TOKEN,
    SUPABASE_KEY: env.SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_KEY,
  };
}

// 定数時間でのシークレット比較（タイミング攻撃防止）
function timingSafeEqualStr(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const enc = new TextEncoder();
  const ab = enc.encode(a);
  const bb = enc.encode(b);
  if (ab.length !== bb.length) return false;
  let diff = 0;
  for (let i = 0; i < ab.length; i++) diff |= ab[i] ^ bb[i];
  return diff === 0;
}

// ヘッダー（x-bot-trigger-key / Authorization Bearer）優先、後方互換で ?key= も許容
function extractTriggerSecret(request, url) {
  const fromHeader = request.headers.get('x-bot-trigger-key');
  if (fromHeader) return fromHeader;
  const auth = request.headers.get('authorization');
  if (auth && auth.toLowerCase().startsWith('bearer ')) return auth.slice(7).trim();
  return url.searchParams.get('key');
}

export default {
  async fetch(request, rawEnv, ctx) {
    const env = normalizeEnv(rawEnv);
    const url = new URL(request.url);
    const DISCORD_TOKEN = env.DISCORD_TOKEN;
    
    // チャンネル上の既存募集メッセージの本文を最新化するワンショットエンドポイント
    if (url.pathname === '/sync-periodic-content') {
      const expectedSecret = env.BOT_TRIGGER_KEY;
      const providedSecret = extractTriggerSecret(request, url);
      if (!expectedSecret || !timingSafeEqualStr(providedSecret, expectedSecret)) {
        return new Response('Unauthorized', { status: 401 });
      }
      try {
        const results = await syncPeriodicCardContents({ ...env, DISCORD_TOKEN });
        return new Response(JSON.stringify({ ok: true, results }, null, 2), {
          headers: { 'Content-Type': 'application/json' },
        });
      } catch (e) {
        return new Response(JSON.stringify({ ok: false, error: e.message }), {
          status: 500,
          headers: { 'Content-Type': 'application/json' },
        });
      }
    }

    // 初中級チャットへ日程仮押さえアンケートを投稿するワンショットエンドポイント
    if (url.pathname === '/post-lowband-poll') {
      const expectedSecret = env.BOT_TRIGGER_KEY;
      const providedSecret = extractTriggerSecret(request, url);
      if (!expectedSecret || !timingSafeEqualStr(providedSecret, expectedSecret)) {
        return new Response('Unauthorized', { status: 401 });
      }
      try {
        const { postLowbandPoll } = await import('./handlers/lowbandPoll.js');
        const channelId = url.searchParams.get('channel_id') || env.LOWBAND_CHAT_CHANNEL_ID || CONFIG.LOWBAND_CHAT_CHANNEL_ID;
        const dates = url.searchParams.get('dates') || '';
        const targetCount = Number(url.searchParams.get('target')) || undefined;
        const result = await postLowbandPoll({ ...env, DISCORD_TOKEN }, { channelId, dates, targetCount });
        return new Response(JSON.stringify(result, null, 2), {
          status: result.ok ? 200 : 400,
          headers: { 'Content-Type': 'application/json' },
        });
      } catch (e) {
        return new Response(JSON.stringify({ ok: false, error: e.message }), {
          status: 500,
          headers: { 'Content-Type': 'application/json' },
        });
      }
    }

    // 誤って自動クローズされた都度募集カードを復元するワンショットエンドポイント
    if (url.pathname === '/reopen-adhoc-recruit') {
      const expectedSecret = env.BOT_TRIGGER_KEY;
      const providedSecret = extractTriggerSecret(request, url);
      if (!expectedSecret || !timingSafeEqualStr(providedSecret, expectedSecret)) {
        return new Response('Unauthorized', { status: 401 });
      }
      try {
        const messageId = url.searchParams.get('message_id') || null;
        const result = await reopenAdhocRecruitment({ ...env, DISCORD_TOKEN }, { messageId });
        return new Response(JSON.stringify(result, null, 2), {
          status: result.ok ? 200 : 404,
          headers: { 'Content-Type': 'application/json' },
        });
      } catch (e) {
        return new Response(JSON.stringify({ ok: false, error: e.message }), {
          status: 500,
          headers: { 'Content-Type': 'application/json' },
        });
      }
    }

    // #募集 チャンネル末尾の入口パネルを初回投稿・最新化するワンショットエンドポイント
    if (url.pathname === '/sync-recruit-entry-panel') {
      const expectedSecret = env.BOT_TRIGGER_KEY;
      const providedSecret = extractTriggerSecret(request, url);
      if (!expectedSecret || !timingSafeEqualStr(providedSecret, expectedSecret)) {
        return new Response('Unauthorized', { status: 401 });
      }
      try {
        const result = await refreshRecruitEntryPanel({ ...env, DISCORD_TOKEN });
        return new Response(JSON.stringify(result, null, 2), {
          status: result.ok ? 200 : 500,
          headers: { 'Content-Type': 'application/json' },
        });
      } catch (e) {
        return new Response(JSON.stringify({ ok: false, error: e.message }), {
          status: 500,
          headers: { 'Content-Type': 'application/json' },
        });
      }
    }

    // 初中級チャットへ日程仮押さえアンケートを投稿するワンショットエンドポイント
    if (url.pathname === '/post-lowband-poll') {
      const expectedSecret = env.BOT_TRIGGER_KEY;
      const providedSecret = extractTriggerSecret(request, url);
      if (!expectedSecret || !timingSafeEqualStr(providedSecret, expectedSecret)) {
        return new Response('Unauthorized', { status: 401 });
      }
      try {
        const { postLowbandPoll } = await import('./handlers/lowbandPoll.js');
        const channelId = url.searchParams.get('channel_id') || env.LOWBAND_CHAT_CHANNEL_ID || CONFIG.LOWBAND_CHAT_CHANNEL_ID;
        const dates = url.searchParams.get('dates') || '';
        const targetCount = Number(url.searchParams.get('target')) || undefined;
        const result = await postLowbandPoll({ ...env, DISCORD_TOKEN }, { channelId, dates, targetCount });
        return new Response(JSON.stringify(result, null, 2), {
          status: result.ok ? 200 : 400,
          headers: { 'Content-Type': 'application/json' },
        });
      } catch (e) {
        return new Response(JSON.stringify({ ok: false, error: e.message }), {
          status: 500,
          headers: { 'Content-Type': 'application/json' },
        });
      }
    }

    // 誤って自動クローズされた都度募集カードを復元するワンショットエンドポイント
    if (url.pathname === '/reopen-adhoc-recruit') {
      const expectedSecret = env.BOT_TRIGGER_KEY;
      const providedSecret = extractTriggerSecret(request, url);
      if (!expectedSecret || !timingSafeEqualStr(providedSecret, expectedSecret)) {
        return new Response('Unauthorized', { status: 401 });
      }
      try {
        const messageId = url.searchParams.get('message_id') || null;
        const result = await reopenAdhocRecruitment({ ...env, DISCORD_TOKEN }, { messageId });
        return new Response(JSON.stringify(result, null, 2), {
          status: result.ok ? 200 : 404,
          headers: { 'Content-Type': 'application/json' },
        });
      } catch (e) {
        return new Response(JSON.stringify({ ok: false, error: e.message }), {
          status: 500,
          headers: { 'Content-Type': 'application/json' },
        });
      }
    }

    // Bot の説明文（About Me）を Discord API (PATCH /applications/@me) で更新するワンショットエンドポイント
    if (url.pathname === '/sync-bot-description') {
      const expectedSecret = env.BOT_TRIGGER_KEY;
      const providedSecret = extractTriggerSecret(request, url);
      if (!expectedSecret || !timingSafeEqualStr(providedSecret, expectedSecret)) {
        return new Response('Unauthorized', { status: 401 });
      }
      const description = (
        url.searchParams.get('description')
        || 'KTM LoL部の公式Bot。週末定期・都度募集・MMR戦績・ランキング・コイン/カジノ。コマンド: /welcome /ign /lane /recruit /stats /ranking /coins /casino /tip'
      ).trim();
      try {
        const res = await fetch('https://discord.com/api/v10/applications/@me', {
          method: 'PATCH',
          headers: {
            Authorization: `Bot ${DISCORD_TOKEN}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ description }),
        });
        const bodyText = await res.text();
        return new Response(JSON.stringify({ ok: res.ok, status: res.status, description, detail: bodyText.slice(0, 300) }, null, 2), {
          status: res.ok ? 200 : 502,
          headers: { 'Content-Type': 'application/json' },
        });
      } catch (e) {
        return new Response(JSON.stringify({ ok: false, error: e.message }), {
          status: 500,
          headers: { 'Content-Type': 'application/json' },
        });
      }
    }

    // 初中級チャットへ日程仮押さえアンケートを投稿するワンショットエンドポイント
    if (url.pathname === '/post-lowband-poll') {
      const expectedSecret = env.BOT_TRIGGER_KEY;
      const providedSecret = extractTriggerSecret(request, url);
      if (!expectedSecret || !timingSafeEqualStr(providedSecret, expectedSecret)) {
        return new Response('Unauthorized', { status: 401 });
      }
      try {
        const { postLowbandPoll } = await import('./handlers/lowbandPoll.js');
        const channelId = url.searchParams.get('channel_id') || env.LOWBAND_CHAT_CHANNEL_ID || CONFIG.LOWBAND_CHAT_CHANNEL_ID;
        const dates = url.searchParams.get('dates') || '';
        const targetCount = Number(url.searchParams.get('target')) || undefined;
        const result = await postLowbandPoll({ ...env, DISCORD_TOKEN }, { channelId, dates, targetCount });
        return new Response(JSON.stringify(result, null, 2), {
          status: result.ok ? 200 : 400,
          headers: { 'Content-Type': 'application/json' },
        });
      } catch (e) {
        return new Response(JSON.stringify({ ok: false, error: e.message }), {
          status: 500,
          headers: { 'Content-Type': 'application/json' },
        });
      }
    }

    // 誤って自動クローズされた都度募集カードを復元するワンショットエンドポイント
    if (url.pathname === '/reopen-adhoc-recruit') {
      const expectedSecret = env.BOT_TRIGGER_KEY;
      const providedSecret = extractTriggerSecret(request, url);
      if (!expectedSecret || !timingSafeEqualStr(providedSecret, expectedSecret)) {
        return new Response('Unauthorized', { status: 401 });
      }
      try {
        const messageId = url.searchParams.get('message_id') || null;
        const result = await reopenAdhocRecruitment({ ...env, DISCORD_TOKEN }, { messageId });
        return new Response(JSON.stringify(result, null, 2), {
          status: result.ok ? 200 : 404,
          headers: { 'Content-Type': 'application/json' },
        });
      } catch (e) {
        return new Response(JSON.stringify({ ok: false, error: e.message }), {
          status: 500,
          headers: { 'Content-Type': 'application/json' },
        });
      }
    }

    // 2026-10-20: GAS（スプレッドシート）用の /announce-match・/post-report を削除（スプレッドシートは使っていない。ユーザー確認）

    // 超軽量自己紹介プリチェック（手動確認用・未処理がある時のみVercelを起動）
    if (url.pathname === '/check-intro-pending' && request.method === 'GET') {
      const authKey = extractTriggerSecret(request, url);
      const expectedKey = env.BOT_TRIGGER_KEY;
      if (!expectedKey || !timingSafeEqualStr(authKey, expectedKey)) {
        return new Response(JSON.stringify({ ok: false, error: 'Unauthorized' }), {
          status: 401,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      const result = await checkPendingIntros({ ...env, DISCORD_TOKEN });
      if (!result.ok) {
        return new Response(JSON.stringify({ ok: false, error: result.error }), {
          status: result.status || 502,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      return new Response(JSON.stringify({
        ok: true,
        pendingCount: result.pendingCount,
        checked: result.checked,
        pendingAuthors: result.pendingAuthors,
      }), {
        headers: { 'Content-Type': 'application/json' },
      });
    }

    // 手動で Scheduled Event をキックする管理者用エンドポイント
    if (url.pathname === '/trigger-scheduled' && request.method === 'GET') {
      const authKey = extractTriggerSecret(request, url);
      const expectedKey = env.BOT_TRIGGER_KEY;
      if (!expectedKey) {
        console.error("BOT_TRIGGER_KEY is not configured; rejecting request.");
        return new Response('Unauthorized', { status: 401 });
      }

      if (!timingSafeEqualStr(authKey, expectedKey)) {
        console.error('Unauthorized trigger attempt');
        return new Response('Unauthorized', { status: 401 });
      }

      const mode = url.searchParams.get('mode') || "";
      // どこから呼ばれたか（定期実行の記録に残す）。pg_cron の保険は source=pg_cron を付けて呼ぶ
      const source = (url.searchParams.get('source') || 'manual').slice(0, 20);

      // ── アラート経路の自己診断 (2026-09-29追加) ──────────────────────────
      // エラー通知は「壊れていても誰も気づけない」のが最大の弱点。
      // エラー管理チャンネルが消えている / Botに投稿権限が無い / チャンネルIDが古い、
      // のいずれでも通知は静かに失敗し、それを知らせる手段が無い（通知が壊れているので）。
      // このモードは実際に1通送り、**HTTPレスポンスで配送結果を返す**。
      // Discordに届かなかった場合でも、curlの応答を見れば壊れていることが分かる。
      //   例) curl "$WORKER_URL/trigger-scheduled?key=$KEY&mode=selftest_alert"
      if (mode === 'selftest_alert') {
        const result = await notifyAdminError(
          { ...env, DISCORD_TOKEN },
          new Error('これはアラート経路の自己診断メッセージです（実際の障害ではありません）'),
          { action: 'selftest_alert' }
        );
        const ok = !!result?.delivered;
        const body = [
          ok ? '✅ アラート経路は生きています。' : '❌ アラートが配送できませんでした。',
          `via=${result?.via ?? 'unknown'}`,
          result?.channelId ? `channelId=${result.channelId}` : null,
          result?.status ? `httpStatus=${result.status}` : null,
          result?.error ? `error=${result.error}` : null,
          '',
          ok
            ? 'Discordのエラー管理チャンネルに診断メッセージが届いているか確認してください。'
            : 'チャンネルの存在・BotのSend Messages権限・CONFIG.ERROR_LOG_CHANNEL_ID の値を確認してください。'
        ].filter(Boolean).join('\n');
        return new Response(body, { status: ok ? 200 : 500 });
      }

      try {
        await handleScheduledEvent({ cron: "manual", mode, source }, { ...env, DISCORD_TOKEN }, ctx);
        return new Response(`Scheduled event triggered successfully (mode: ${mode})`, { status: 200 });
      } catch (e) {
        console.error("Manual trigger error:", e);
        return new Response(`Manual trigger error: ${e.message}`, { status: 500 });
      }
    }

    if (request.method !== 'POST') return new Response('Method Not Allowed', { status: 405 });
    const signature = request.headers.get('x-signature-ed25519');
    const timestamp = request.headers.get('x-signature-timestamp');
    const body = await request.text();

    const DISCORD_PUBLIC_KEY = env.DISCORD_PUBLIC_KEY || "76e0b420148ce039566dd37ee6dd9f23840d701e1d95920d8b001c6779378915";
    const isVerified = await verifySignature(body, signature, timestamp, DISCORD_PUBLIC_KEY);
    if (!isVerified) return new Response('Invalid signature', { status: 401 });

    // ★ 2026-10-07: catch 側の管理者通知でも参照するため try の外で宣言する。以前は try の中の const で、
    // catch から参照すると ReferenceError になり（内側の catch に吸収され）、エラー通知が一度も送られていなかった。
    let interaction = null;
    try {
      interaction = JSON.parse(body);
      
      // Ping
      if (interaction.type === 1) {
        return new Response(JSON.stringify({ type: 1 }), { headers: { 'Content-Type': 'application/json' } });
      }

      // Application Command
      if (interaction.type === 2) {
        const name = interaction.data.name;
        const context = { ...env, DISCORD_TOKEN }; // トークンを注入
        // ⚠️ コマンド構成（9コマンドが現行、エイリアスは廃止済み）：
        //   現行9件: /ign, /recruit, /stats, /lane, /ranking, /coins, /casino, /tip, /welcome
        //
        // 【過去の整理経緯】
        //   ・1機能に複数名称を登録していたエイリアス群を廃止し主名称に統一:
        //       /bet        → /coins    （/bet は「賭ける」と誤解されるのに残高表示だった）
        //       /rich       → /casino
        //       /send-coins → /tip
        //       /award      → /ranking
        //   ・不要となったコマンド（/roulette, /memo, /patch 等）は削除済み。
        //   ・/welcome（ウェルカムパネル表示）は現役コマンドとして稼働中。
        //
        // 🚨 コードを消しただけでは Discord 側の登録は消えない（＝押しても無反応の
        //   幽霊コマンドになる）。`03_SYSTEMS/TOOLS/unregister_discord_commands.mjs` で
        //   登録解除まで行うこと。
        if (name === 'ign') return await handleSetIgn(interaction, context, ctx);
        if (name === 'recruit') return handleRecruitDirect(interaction, context, ctx);
        if (name === 'stats') return handleStatsCommand(interaction, context, ctx);
        if (name === 'lane') return handleLaneCommand(interaction, context, ctx);
        if (name === 'ranking') {
          const { handleRankingCommand } = await import('./handlers/ranking.js');
          return await handleRankingCommand(interaction, context, ctx);
        }
        if (name === 'coins') {
          const { handleCoinsCommand } = await import('./handlers/bet.js');
          return await handleCoinsCommand(interaction, context, ctx);
        }
        if (name === 'casino') {
          const { handleCasinoCommand } = await import('./handlers/bet.js');
          return await handleCasinoCommand(interaction, context, ctx);
        }
        if (name === 'tip') {
          const { handleTipCommand } = await import('./handlers/bet.js');
          return await handleTipCommand(interaction, context, ctx);
        }
        if (name === 'welcome') {
          return await handleWelcomeCommand(interaction, context, ctx);
        }
      }

      // Message Component (Buttons/Select Menus)
      if (interaction.type === 3) {
        const customId = interaction.data?.custom_id || '';
        if (customId.startsWith('bet_team:')) {
          const { handleBetButton } = await import('./handlers/bet.js');
          return handleBetButton(interaction, { ...env, DISCORD_TOKEN }, ctx);
        }
        return await handleButtonInteraction(interaction, { ...env, DISCORD_TOKEN }, ctx);
      }

      // Modal Submit
      if (interaction.type === 5) {
        const customId = interaction.data?.custom_id || '';
        if (customId.startsWith('bet_modal:')) {
          const { handleBetModalSubmit } = await import('./handlers/bet.js');
          return await handleBetModalSubmit(interaction, { ...env, DISCORD_TOKEN }, ctx);
        }
        return await handleModalSubmit(interaction, { ...env, DISCORD_TOKEN }, ctx);
      }

    } catch (err) {
      console.error("Interaction Error:", err);
      // 管理者へアラート通知
      try {
        const interactionData = interaction?.data;
        const context = {
          command: interactionData?.name,
          customId: interactionData?.custom_id,
          userId: interaction?.member?.user?.id || interaction?.user?.id
        };
        ctx?.waitUntil?.(notifyAdminError(env, err, context));
      } catch (alertErr) {
        console.error("Alert dispatch failed:", alertErr);
      }

      const errBody = JSON.stringify({ 
        type: 4, 
        data: { content: `⚠️ **システムエラーが発生しました**: ${err.message}\n管理者に自動通知されました。時間をおいてもう一度お試しください。`, flags: 64 } 
      });
      return new Response(errBody, { headers: { 'Content-Type': 'application/json' } });
    }

    return new Response(JSON.stringify({
      type: 4,
      data: { content: "⚠️ 不明なコマンドです。パネルを開き直してもう一度お試しください。", flags: 64 }
    }), { headers: { 'Content-Type': 'application/json' } });
  },

  async scheduled(event, rawEnv, ctx) {
    const env = normalizeEnv(rawEnv);
    ctx.waitUntil((async () => {
      try {
        await handleScheduledEvent(event, env, ctx);
      } catch (err) {
        console.error("Scheduled Event Error:", err);
        await notifyAdminError(env, err, { action: 'scheduled', cron: event?.cron });
      }
    })());
  }
};

