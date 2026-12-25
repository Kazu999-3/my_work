import { sendDiscordMessage } from './api.js';
import { CONFIG } from '../config.js';

// ============================================================
// Botエラーアラートの集約（2026-12-24 決定事項10）
//
// - 同一キー（context＋エラーメッセージ正規化）につき30分クールダウンし、
//   抑制した件数は次回通知のEmbedに併記する。
// - 通知済み（またはクールダウンで抑制済み）のエラーオブジェクトには印を付け、
//   内側で通知して throw したものを外側（index.js 等）で再通知しない。
//   呼び出し側43箇所は原則そのままで、この印だけで二重通知を止める。
// - 自己診断（context が selftest 系）はクールダウン・印付けの対象外
//   （診断は毎回実際に届くことを確認するのが目的のため）。
//
// ⚠️ 状態はインメモリMapのみ。Cloudflare Workers の isolate は揮発するため、
// コールドスタートや別 isolate への振り分けでクールダウン状態は消える。
// つまり「30分に1回まで」は同一 isolate 内での目安であり、厳密な保証ではない
// （厳密にやるなら DB が要るが、アラート経路に DB 依存を持ち込むと
//   DB障害時にアラート自体が死ぬため、ここは揮発を許容する）。
// ============================================================

export const ADMIN_ALERT_COOLDOWN_MS = 30 * 60 * 1000;
const ADMIN_ALERT_MAX_KEYS = 200;
const NOTIFIED_MARK = Symbol('ktmAdminAlertNotified');

/** key -> { lastSentAt: number, suppressed: number, pending: boolean } */
const alertCooldownState = new Map();

/**
 * エラーメッセージ・context値を集約キー用に正規化する。
 * ID・件数・ステータスコード等の可変部分を潰し、同じ障害が
 * 「数字が違うだけ」で別キーになって連投されるのを防ぐ。
 */
export function normalizeAlertText(value) {
  return String(value ?? '')
    .toLowerCase()
    .replace(/https?:\/\/\S+/g, '<url>')
    .replace(/<@[!&]?\d+>/g, '<@id>')
    .replace(/[0-9a-f]{8}-[0-9a-f-]{27,}/g, '<uuid>')
    .replace(/\b[0-9a-f]{16,}\b/g, '<hex>')
    .replace(/\d+/g, '#')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 300);
}

/**
 * 集約キーを作る。context は発生箇所を表す安定した項目
 * （action / command / customId / cron / source / workflow）だけを使い、
 * userId・msgId 等の「誰が・どのカードで」は含めない
 * （含めると同じ障害でもユーザーごとに別キーになり集約できない）。
 */
export function buildAdminAlertKey(context, errMsg) {
  const ctx = context || {};
  const contextPart = [ctx.action, ctx.command, ctx.customId, ctx.cron, ctx.source, ctx.workflow]
    .filter((v) => v !== undefined && v !== null && v !== '')
    .map((v) => normalizeAlertText(v))
    .join('|');
  return `${contextPart}::${normalizeAlertText(errMsg)}`;
}

function isSelftestContext(context) {
  const ctx = context || {};
  return [ctx.action, ctx.command, ctx.customId, ctx.source]
    .some((v) => typeof v === 'string' && v.toLowerCase().includes('selftest'));
}

function markAsNotified(error) {
  if (!error || (typeof error !== 'object' && typeof error !== 'function')) return;
  try {
    Object.defineProperty(error, NOTIFIED_MARK, {
      value: true,
      configurable: true,
      enumerable: false,
      writable: true,
    });
  } catch {
    try { error[NOTIFIED_MARK] = true; } catch { /* frozen等は諦める（クールダウン側で止まる） */ }
  }
}

function isMarkedAsNotified(error) {
  return Boolean(error && (typeof error === 'object' || typeof error === 'function') && error[NOTIFIED_MARK]);
}

function pruneCooldownState(now) {
  if (alertCooldownState.size < ADMIN_ALERT_MAX_KEYS) return;
  // まずクールダウン切れを落とし、それでも上限なら古い順に落とす
  for (const [key, entry] of alertCooldownState) {
    if (!entry.pending && now - entry.lastSentAt >= ADMIN_ALERT_COOLDOWN_MS) {
      alertCooldownState.delete(key);
    }
  }
  while (alertCooldownState.size >= ADMIN_ALERT_MAX_KEYS) {
    const oldestKey = alertCooldownState.keys().next().value;
    if (oldestKey === undefined) break;
    alertCooldownState.delete(oldestKey);
  }
}

/**
 * KTM Botの例外や非同期処理の失敗を管理者に通知するヘルパー
 * @param {object} env - Cloudflare Workers 環境オブジェクト
 * @param {Error|string} error - 発生したエラー
 * @param {object} [context] - エラー発生時のコンテキスト情報 (command, userId, customId など)
 * @returns {Promise<{delivered: boolean, via: string, suppressed?: boolean, reason?: string, suppressedCount?: number}>}
 *   クールダウン／通知済み印で送らなかった場合は delivered:false, via:'suppressed'。
 */
export async function notifyAdminError(env, error, context = {}) {
  context = context || {};
  const errMsg = error?.message || String(error);
  const errStack = error?.stack ? error.stack.slice(0, 1000) : 'No stack trace';
  const timestamp = new Date().toISOString();
  const selftest = isSelftestContext(context);

  // 内側で通知済みの同一エラーオブジェクトは、外側で再通知しない
  if (!selftest && isMarkedAsNotified(error)) {
    console.error('[ADMIN_ALERT] 通知済みエラーのため再通知を抑制:', errMsg.slice(0, 200));
    return { delivered: false, via: 'suppressed', suppressed: true, reason: 'already_notified' };
  }

  // 同一キーの30分クールダウン（送信中 pending も含め、同時多発で連投しない）
  let cooldownEntry = null;
  let suppressedToReport = 0;
  if (!selftest) {
    const now = Date.now();
    const key = buildAdminAlertKey(context, errMsg);
    cooldownEntry = alertCooldownState.get(key) || null;
    if (cooldownEntry && (cooldownEntry.pending || now - cooldownEntry.lastSentAt < ADMIN_ALERT_COOLDOWN_MS)) {
      cooldownEntry.suppressed += 1;
      // 外側の再通知でクールダウンをすり抜けないよう、このオブジェクトにも印を付ける
      markAsNotified(error);
      console.error(
        `[ADMIN_ALERT] クールダウン中のため抑制（同一キー ${cooldownEntry.suppressed}件目）:`,
        errMsg.slice(0, 200),
      );
      return {
        delivered: false,
        via: 'suppressed',
        suppressed: true,
        reason: 'cooldown',
        suppressedCount: cooldownEntry.suppressed,
      };
    }
    if (!cooldownEntry) {
      pruneCooldownState(now);
      cooldownEntry = { lastSentAt: 0, suppressed: 0, pending: false };
      alertCooldownState.set(key, cooldownEntry);
    }
    // 送信前に枠を押さえる（await中に来た同一キーは上の分岐で抑制される）
    cooldownEntry.pending = true;
    suppressedToReport = cooldownEntry.suppressed;
  }

  // 構造化ログを出力
  console.error('[ADMIN_ALERT]', JSON.stringify({
    timestamp,
    error: errMsg,
    stack: errStack,
    context
  }));

  // Discord Embed の作成
  const fields = [
    { name: '⏰ 発生時刻', value: `<t:${Math.floor(Date.now() / 1000)}:F>`, inline: true },
    { name: '🏷️ エラー概要', value: `\`\`\`${errMsg.slice(0, 250)}\`\`\``, inline: false },
  ];

  if (context.command) {
    fields.push({ name: '⌨️ コマンド', value: `\`/${context.command}\``, inline: true });
  }
  if (context.customId) {
    fields.push({ name: '🔘 ボタン/モーダルID', value: `\`${context.customId}\``, inline: true });
  }
  if (context.userId) {
    fields.push({ name: '👤 実行ユーザー', value: `<@${context.userId}> (\`${context.userId}\`)`, inline: true });
  }
  if (context.action) {
    fields.push({ name: '🧭 発生箇所', value: `\`${context.action}\``, inline: true });
  }
  // 鍵の「名前」だけを出す（値は絶対に出さない）。401 の原因特定用（指示文47）
  if (context.secretSource) {
    fields.push({ name: '🔑 使用した鍵', value: `\`${context.secretSource}\``, inline: true });
  }
  if (Number(context.streakDays) > 1) {
    fields.push({
      name: '📅 継続日数',
      value: `同一エラーが ${context.streakDays} 日連続しています（継続中は7日ごとに再通知）`,
      inline: false,
    });
  }
  if (suppressedToReport > 0) {
    fields.push({
      name: '🔕 抑制件数',
      value: `前回通知後30分のクールダウン中に、同一エラーを ${suppressedToReport} 件抑制しました`,
      inline: false,
    });
  }

  fields.push({
    name: '📜 スタックトレース',
    value: `\`\`\`text\n${errStack.slice(0, 600)}\n\`\`\``,
    inline: false
  });

  const embed = {
    title: '🚨 【KTM Bot】システム例外アラート',
    color: 0xed4245, // 赤色
    fields,
    footer: { text: `KTM Bot SRE Watcher | env: ${env?.ENVIRONMENT || 'production'}` },
    timestamp
  };

  const result = await deliverAdminAlert(env, embed);

  if (cooldownEntry) {
    cooldownEntry.pending = false;
    if (result.delivered) {
      // 届いたときだけクールダウン開始＋抑制件数リセット。
      // 届かなかった場合は次回（外側の再通知含む）で再試行できるよう印も付けない。
      cooldownEntry.lastSentAt = Date.now();
      cooldownEntry.suppressed = 0;
      markAsNotified(error);
    }
  }

  return suppressedToReport > 0 ? { ...result, suppressedCount: suppressedToReport } : result;
}

/**
 * 解消・回復などの「良い知らせ」を管理者チャンネルへ送る（指示文47）。
 * 継続抑制で静かになった障害が直ったことを知らせるためのもので、
 * クールダウンや印付けは行わない（呼び出し側が1回だけ送る前提）。
 */
export async function notifyAdminNotice(env, title, message, context = {}) {
  const timestamp = new Date().toISOString();
  const fields = [
    { name: '⏰ 時刻', value: `<t:${Math.floor(Date.now() / 1000)}:F>`, inline: true },
  ];
  if (context.action) {
    fields.push({ name: '🧭 対象', value: `\`${context.action}\``, inline: true });
  }
  if (Number(context.streakDays) > 0) {
    fields.push({
      name: '📅 継続していた日数',
      value: `${context.streakDays} 日`,
      inline: true,
    });
  }
  const embed = {
    title: `✅ 【KTM Bot】${title}`,
    description: String(message || '').slice(0, 2000),
    color: 0x2ecc71, // 緑色
    fields,
    footer: { text: `KTM Bot SRE Watcher | env: ${env?.ENVIRONMENT || 'production'}` },
    timestamp,
  };
  console.log('[ADMIN_NOTICE]', JSON.stringify({ timestamp, title, message, context }));
  return deliverAdminAlert(env, embed);
}

// ⚠️ 2026-09-29: 配送結果を返すようにした。
// 以前は成功/失敗を一切返さず、送信に失敗しても console.error だけが残っていた。
// エラー管理チャンネルが消えていた・Botに投稿権限が無かった場合、**アラート経路自体が
// 壊れていることに誰も気づけない**（アラートを頼りにしている以上、ここが最後の砦になる）。
// 呼び出し元は戻り値を無視してもよいが、自己診断（/trigger-scheduled?mode=selftest_alert）
// はこの結果を使って「実際に届いたか」を報告する。
async function deliverAdminAlert(env, embed) {
  try {
    // 1. Webhook が設定されている場合は優先して送信
    if (env?.ADMIN_WEBHOOK_URL) {
      const res = await fetch(env.ADMIN_WEBHOOK_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ embeds: [embed] }),
        signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok) {
        console.error(`[ADMIN_ALERT] Webhook送信に失敗: HTTP ${res.status}`);
      }
      return { delivered: res.ok, via: 'webhook', status: res.status };
    }

    // 2. 指定のエラー管理用チャンネルへ直接送信
    const channelId = env?.ADMIN_LOG_CHANNEL_ID || CONFIG.ERROR_LOG_CHANNEL_ID || "1550118540038774865";
    const token = env?.DISCORD_TOKEN;
    if (!channelId || !token) {
      const reason = !token ? 'DISCORD_TOKEN が未設定' : 'チャンネルIDが解決できない';
      console.error(`[ADMIN_ALERT] 送信先が無いため通知できません: ${reason}`);
      return { delivered: false, via: 'none', error: reason };
    }

    const res = await sendDiscordMessage(`channels/${channelId}/messages`, token, 'POST', {
      embeds: [embed]
    });
    if (!res.ok) {
      // sendDiscordMessage 側でも console.error するが、ここで「アラートが届いていない」ことを
      // 明示的に記録する（チャンネル削除・権限不足・IDの誤りがこの経路で表面化する）
      console.error(`[ADMIN_ALERT] チャンネル ${channelId} への通知に失敗: HTTP ${res.status}`);
    }
    return { delivered: res.ok, via: 'channel', channelId, status: res.status };
  } catch (notifyErr) {
    // アラート送信自体の失敗で本体をクラッシュさせない
    console.error('Failed to dispatch admin alert:', notifyErr);
    return { delivered: false, via: 'exception', error: notifyErr?.message || String(notifyErr) };
  }
}
