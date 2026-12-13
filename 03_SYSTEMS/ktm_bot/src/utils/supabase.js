/** 
 * Supabase への軽量なRESTアクセスユーティリティ (Cloudflare Workers用)
 */

const RETRYABLE_STATUS_CODES = new Set([500, 502, 503, 504, 520, 521, 522, 523, 524]);

function defaultSleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function fetchSupabase(
  env,
  table,
  query = "",
  method = "GET",
  body = null,
  customHeaders = {},
  runtimeOptions = {}
) {
  const {
    fetchImpl = fetch,
    sleepImpl = defaultSleep,
    maxRetries = 3,
    baseDelayMs = 500,
    timeoutMs = 10_000,
  } = runtimeOptions;

  const normalizedMethod = String(method || "GET").toUpperCase();
  const canRetry = normalizedMethod === "GET" || normalizedMethod === "HEAD";
  const url = `${env.SUPABASE_URL}/rest/v1/${table}${query ? '?' + query : ''}`;
  const supabaseKey = env?.SUPABASE_SERVICE_ROLE_KEY || env?.SUPABASE_KEY;
  const headers = {
    "apikey": supabaseKey,
    "Authorization": `Bearer ${supabaseKey}`,
    "Content-Type": "application/json",
    "Prefer": "return=representation",
    ...customHeaders
  };

  const attempts = canRetry ? maxRetries + 1 : 1;
  let lastError = null;

  for (let attempt = 0; attempt < attempts; attempt++) {
    const options = { method: normalizedMethod, headers, signal: AbortSignal.timeout(timeoutMs) };
    if (body) options.body = JSON.stringify(body);

    try {
      const res = await fetchImpl(url, options);
      if (!res.ok) {
        if (canRetry && RETRYABLE_STATUS_CODES.has(res.status) && attempt < attempts - 1) {
          try {
            await res.body?.cancel();
          } catch {}
        } else {
          const errText = await res.text();
          throw new Error(`Supabase Error (${normalizedMethod} ${table}): ${res.status} ${errText}`);
        }
      } else {
        if (normalizedMethod !== "DELETE") {
          return await res.json();
        }
        return null;
      }
    } catch (err) {
      // TimeoutError やネットワーク瞬断は GET/HEAD のみリトライ。HTTP 4xx 等の明示的エラーは再スローする
      const isHttpError = err instanceof Error && err.message.startsWith('Supabase Error (');
      if (!canRetry || isHttpError || attempt >= attempts - 1) {
        throw err;
      }
      lastError = err;
    }

    const jitter = Math.floor(Math.random() * 150);
    await sleepImpl(baseDelayMs * Math.pow(2, attempt) + jitter);
  }

  throw lastError;
}

/**
 * PostgREST の暗黙 1,000 件上限を超えないよう Range ヘッダで全件ページング取得する
 */
export async function fetchSupabaseAll(env, table, query = "", { pageSize = 1000, maxPages = 10 } = {}) {
  const all = [];
  for (let page = 0; page < maxPages; page++) {
    const from = page * pageSize;
    const to = from + pageSize - 1;
    const rows = await fetchSupabase(env, table, query, "GET", null, {
      Range: `${from}-${to}`,
      "Range-Unit": "items",
    });
    if (!Array.isArray(rows) || rows.length === 0) break;
    all.push(...rows);
    if (rows.length < pageSize) break;
  }
  return all;
}

export async function getPlayersByNames(env, names) {
  if (!names || names.length === 0) return [];
  // PostgREST で in 句を使って取得
  const namesStr = names.map(n => `"${encodeURIComponent(n)}"`).join(',');
  const query = `name=in.(${namesStr})`;
  return await fetchSupabase(env, 'ktm_players', query);
}
