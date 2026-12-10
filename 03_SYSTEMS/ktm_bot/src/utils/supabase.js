/** 
 * Supabase への軽量なRESTアクセスユーティリティ (Cloudflare Workers用)
 */

export async function fetchSupabase(env, table, query = "", method = "GET", body = null, customHeaders = {}) {
  const url = `${env.SUPABASE_URL}/rest/v1/${table}${query ? '?' + query : ''}`;
  const supabaseKey = env?.SUPABASE_SERVICE_ROLE_KEY || env?.SUPABASE_KEY;
  const headers = {
    "apikey": supabaseKey,
    "Authorization": `Bearer ${supabaseKey}`,
    "Content-Type": "application/json",
    "Prefer": "return=representation",
    ...customHeaders
  };

  const options = { method, headers, signal: AbortSignal.timeout(10_000) };
  if (body) options.body = JSON.stringify(body);

  const res = await fetch(url, options);
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Supabase Error (${method} ${table}): ${res.status} ${errText}`);
  }
  
  if (method !== "DELETE") {
    return await res.json();
  }
  return null;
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
