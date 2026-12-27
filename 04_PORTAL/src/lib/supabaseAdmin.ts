import { createClient } from '@supabase/supabase-js';
import { fetchWithReadRetry } from './supabaseRetryFetch';

// ============================================================
// サーバー専用 Supabase クライアント（サービスロールキー使用）
//
// ktm_players 等に RLS を導入したため(migration 12)、サーバーのAPIルートが
// MMR・ランク等の「管理者専用カラム」を書き込むには RLS をバイパスできる
// サービスロールキーが必要。ブラウザ向けの lib/supabaseClient（anonキー）とは
// 用途を分ける。※ このファイルは絶対にクライアントコンポーネントから import しないこと
// （SERVICE_ROLE_KEY が漏れるため）。API Route / Server 専用。
// ============================================================
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
const serviceKey =
  process.env.SUPABASE_SERVICE_ROLE_KEY ||
  process.env.SUPABASE_KEY ||
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
  '';

const isServer = typeof window === 'undefined';

// 安全策: サービスロールキーが未設定のままだと anon キーにフォールバックし、
// ktm_players のRLS導入後に「原因不明で全書き込みが失敗」する事故になる。
// サーバー起動時のみ明確な警告を出す（クライアント側バンドルに間接混入した際の誤警告を防止）。
if (isServer && !process.env.SUPABASE_SERVICE_ROLE_KEY && !process.env.SUPABASE_KEY) {
  console.error(
    '[supabaseAdmin] ⚠️ SUPABASE_SERVICE_ROLE_KEY が未設定です。anonキーにフォールバックするため、' +
    'ktm_players のRLS適用後はサーバー側のMMR/ランク/名簿の書き込みがすべて失敗します。' +
    'Vercelの環境変数(Production)に SUPABASE_SERVICE_ROLE_KEY を設定してください。'
  );
}

export const supabaseAdmin = (isServer && supabaseUrl && serviceKey)
  ? createClient(supabaseUrl, serviceKey, {
      auth: { persistSession: false },
      global: {
        fetch: (url, options) => fetchWithReadRetry(url, { ...options, cache: 'no-store' }),
      },
    })
  : (null as any);
