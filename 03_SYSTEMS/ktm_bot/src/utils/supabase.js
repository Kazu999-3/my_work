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

export async function getPlayersByNames(env, names) {
  if (!names || names.length === 0) return [];
  // PostgREST で in 句を使って取得
  const namesStr = names.map(n => `"${encodeURIComponent(n)}"`).join(',');
  const query = `name=in.(${namesStr})`;
  return await fetchSupabase(env, 'ktm_players', query);
}
