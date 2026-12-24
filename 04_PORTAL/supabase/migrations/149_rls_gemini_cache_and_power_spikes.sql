-- 149_rls_gemini_cache_and_power_spikes.sql
-- gemini_response_cache / champion_power_spikes の RLS 有効化 ＆ anon/authenticated 権限剥奪（2026-12-24）
--
-- 背景:
--   両テーブルはサーバー側（service_role: supabaseAdmin / 05_PILOT サーバー等）からのみ
--   参照・更新する内部テーブルであり、公開キー（anon）や authenticated ロールに
--   読み書き権限を残す必要がない。
--   RLS 有効化（ポリシーなし＝service_role のみ通過）＋ anon/authenticated への REVOKE ALL を行い、
--   テーブルが存在しない環境でもマイグレーションが失敗しないよう DO ブロックで存在確認を行う。

DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY['gemini_response_cache', 'champion_power_spikes']
  LOOP
    IF EXISTS (
      SELECT 1
        FROM pg_tables
       WHERE schemaname = 'public'
         AND tablename = tbl
    ) THEN
      EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tbl);
      EXECUTE format('REVOKE ALL ON TABLE public.%I FROM anon, authenticated', tbl);
    END IF;
  END LOOP;
END $$;
