-- 157_drop_unused_cards_and_compare_tables.sql
-- 2026-12-29 本人承認により、撤去済みの旧KTMデジタルトレカ(3テーブル)および
-- お題ルーレット試作 /compare(5テーブル + RPC) を本番DBから完全削除

DROP FUNCTION IF EXISTS public.compare_adjust_coins_idempotent(INTEGER, TEXT, INTEGER, TEXT, JSONB);

DROP TABLE IF EXISTS public.compare_table_secrets CASCADE;
DROP TABLE IF EXISTS public.compare_table_entries CASCADE;
DROP TABLE IF EXISTS public.compare_tables CASCADE;
DROP TABLE IF EXISTS public.compare_stat_snapshots CASCADE;
DROP TABLE IF EXISTS public.compare_coin_receipts CASCADE;

DROP TABLE IF EXISTS public.ktm_user_cards CASCADE;
DROP TABLE IF EXISTS public.ktm_user_decks CASCADE;
DROP TABLE IF EXISTS public.ktm_fantasy_entries CASCADE;
