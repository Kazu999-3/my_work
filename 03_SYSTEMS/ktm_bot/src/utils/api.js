import { CONFIG, getPortalUrl } from '../config.js';

/**
 * リトライ付き fetch。Discord API の一時的な失敗(429/5xx/ネットワーク)で
 * 定期通知がまるごとスキップされるのを防ぐ。429は Retry-After を尊重する。
 */
export async function fetchWithRetry(url, options = {}, retries = 3, baseDelayMs = 600) {
  let lastRes = null;
  for (let attempt = 0; attempt < retries; attempt++) {
    try {
      const reqOptions = options.signal
        ? options
        : { ...options, signal: AbortSignal.timeout(10_000) };
      const res = await fetch(url, reqOptions);
      if (res.status === 429 || res.status >= 500) {
        lastRes = res;
        const ra = Number(res.headers.get('retry-after'));
        // Retry-After が異常に長い場合でも Worker ハングを防ぐため上限 5 秒にキャップ
        const wait = ra > 0 ? Math.min(ra * 1000, 5000) : baseDelayMs * (attempt + 1);
        if (attempt < retries - 1) { await new Promise(r => setTimeout(r, wait)); continue; }
        return res; // 最終試行はそのまま返す（呼び出し側で判定）
      }
      return res; // 成功 or 4xx(リトライ不要)
    } catch (e) {
      // 呼び出し側の signal が abort 済みなら、同じ signal での再試行は即 abort して無意味（指示文47）
      if (options.signal?.aborted) throw e;
      // ネットワーク例外・タイムアウト → 少し待って再試行
      if (attempt < retries - 1) { await new Promise(r => setTimeout(r, baseDelayMs * (attempt + 1))); continue; }
      throw e;
    }
  }
  return lastRes;
}

/** Discord へのメッセージ送信・更新 (Webhook / PATCH) */
export async function sendDiscordMessage(endpoint, token, method, bodyJSON) {
  const url = `https://discord.com/api/v10/${endpoint}`;
  const headers = {
    "Authorization": `Bot ${token}`,
    "Content-Type": "application/json"
  };
  // 以前はリトライが無く、参加ボタン連打等でDiscordのレート制限(429)にかかった瞬間に
  // 募集カードの更新が静かに失敗していた(2026-08-13、KTM運営Bot監査#21で発覚)。
  // scheduled.js側の通知送信と同じfetchWithRetryに揃える。
  const res = await fetchWithRetry(url, { method, headers, body: JSON.stringify(bodyJSON) });
  if (!res.ok) {
    const clone = res.clone();
    const errorText = await clone.text();
    console.error(`Discord API Error (${endpoint}): ${res.status} ${errorText}`);
  }
  return res;
}

/** Interaction元メッセージへのPATCH更新 (Deferred用) */
export async function patchInteractionResponse(appId, token, bodyJSON) {
  const url = `https://discord.com/api/v10/webhooks/${appId}/${token}/messages/@original`;
  const res = await fetch(url, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(bodyJSON),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) {
    const errorText = await res.text();
    console.error("Discord PATCH Error:", errorText);
    throw new Error(`Discord PATCH Error: ${errorText}`);
  }
  return res;
}

/** Interaction時のWebhook経由での追加メッセージ送信 */
export async function sendInteractionFollowup(appId, token, bodyJSON) {
  const url = `https://discord.com/api/v10/webhooks/${appId}/${token}`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(bodyJSON),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) {
    const errorText = await res.text();
    console.error("Discord Followup Error:", errorText);
    throw new Error(`Discord Followup Error: ${errorText}`);
  }
  return res;
}

// ⚠️ 2026-09-29: ここにあった fetchGAS()（Google Apps Script へのレガシー通信ラップ）を削除した。
// commands.js / components.js / modals.js / helpers.js の4ファイルが import していたが、
// **どこからも実際には呼ばれていなかった**（定義とimportだけが残る死んだコード）。
// CONFIG.GAS_URL は疎通自体は生きている（2026-09-29に HTTP 200 を実測）が、参照はこれで0件になる。
// Bot からポータルへ通信する正規の経路は下記の fetchPortalAPI()。
// なお env.INTERNAL_GAS_SECRET は名前にGASが入っているだけの別物（/trigger-scheduled の鍵）で、
// これとは無関係に現役なので混同しないこと。

/** Webポータル (Next.js) API への通信ラップ */
export async function fetchPortalAPI(env, endpointPath, payload, method = "POST", timeoutMs = 15_000) {
  const baseUrl = getPortalUrl(env);
  const url = `${baseUrl}${endpointPath}`;

  const headers = { "Content-Type": "application/json" };
  // env.PORTAL_BOT_SECRET と ポータル側 PORTAL_BOT_SECRET が両方設定されて初めて有効になる
  // （どちらかが未設定の間はポータル側がfail-openなので付けても付けなくても動く）
  if (env && env.PORTAL_BOT_SECRET) {
    headers["X-Bot-Secret"] = env.PORTAL_BOT_SECRET;
  }

  const options = { method, headers, signal: AbortSignal.timeout(timeoutMs) };
  
  if (payload && (method === "POST" || method === "PUT" || method === "PATCH")) {
    options.body = JSON.stringify(payload);
  }

  const res = await fetch(url, options);
  if (!res.ok) {
    const errorText = await res.text();
    throw new Error(`Portal API Error (${res.status}): ${errorText}`);
  }
  return await res.json();
}

/** Discord ユーザーへ個別 DM を送信する（DM 拒否時はエラーを返さず false を返す） */
export async function sendDirectMessage(token, userId, payloadOrContent) {
  if (!token || !userId || !payloadOrContent) return false;
  const body = typeof payloadOrContent === 'string'
    ? { content: payloadOrContent }
    : payloadOrContent;
  if (!body?.content) return false;
  const dmRes = await sendDiscordMessage('users/@me/channels', token, 'POST', {
    recipient_id: String(userId),
  });
  if (!dmRes.ok) return false;
  const dmChannel = await dmRes.json().catch(() => null);
  if (!dmChannel?.id) return false;
  const msgRes = await sendDiscordMessage(`channels/${dmChannel.id}/messages`, token, 'POST', body);
  return Boolean(msgRes?.ok);
}

