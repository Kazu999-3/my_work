-- 古い計測サンプル・参照ログ・変更履歴の定期パージ（2026-12-03、健康診断のDB容量82%警告対応）
--
-- 2026-12-03 実測で DB容量が 410MB / 500MB (82%、前日比 +1.3MB) に達していた。
-- 主な要因は以下の蓄積テーブルが自動削除されずに増え続けていたこと:
--   1. champion_build_samples (142,839行): 集計RPC champion_build_summary は直近30日のみ参照
--   2. knowledge_usage_log    ( 36,108行): 参照ログが全期間残存
--   3. rank_benchmark_samples ( 15,412行): 古いパッチのランク計測サンプルが全期間残存
--   4. knowledge_revisions    (  8,123行・135MB): 90日超・最新5件残しでは対象あたり5件以下が多く0件削除
--
-- 現役の辞典(champion_facts)・対面メモ(matchup_sentinel)・記事(personal_knowledge)・試合履歴(soloq_match_history)
-- には一切触れず、古い計測サンプルと超過分の履歴だけを安全に週次削除する。

CREATE OR REPLACE FUNCTION public.purge_old_analytics_and_revisions(
  p_sample_days integer DEFAULT 60,
  p_usage_days integer DEFAULT 90,
  p_rev_old_days integer DEFAULT 90,
  p_rev_mid_days integer DEFAULT 30
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_build_deleted integer := 0;
  v_rank_deleted integer := 0;
  v_usage_deleted integer := 0;
  v_rev_deleted integer := 0;
  v_safe_sample_days integer := GREATEST(p_sample_days, 35);
  v_safe_usage_days integer := GREATEST(p_usage_days, 30);
  v_safe_rev_old_days integer := GREATEST(p_rev_old_days, 30);
  v_safe_rev_mid_days integer := GREATEST(p_rev_mid_days, 14);
BEGIN
  -- 1. ビルド計測サンプル（集計は直近30日。余裕を持って60日超を削除）
  DELETE FROM public.champion_build_samples
   WHERE game_start < now() - make_interval(days => v_safe_sample_days);
  GET DIAGNOSTICS v_build_deleted = ROW_COUNT;

  -- 2. 目標ランク計測サンプル（60日超を削除）
  DELETE FROM public.rank_benchmark_samples
   WHERE game_start < now() - make_interval(days => v_safe_sample_days);
  GET DIAGNOSTICS v_rank_deleted = ROW_COUNT;

  -- 3. ナレッジ参照ログ（90日超を削除）
  DELETE FROM public.knowledge_usage_log
   WHERE created_at < now() - make_interval(days => v_safe_usage_days);
  GET DIAGNOSTICS v_usage_deleted = ROW_COUNT;

  -- 4. 変更履歴（90日超は最新1件残し、30日超は最新3件残し）
  WITH ranked AS (
    SELECT id,
           row_number() OVER (PARTITION BY target_type, target_key, field ORDER BY created_at DESC) AS rn
      FROM public.knowledge_revisions
  )
  DELETE FROM public.knowledge_revisions k
   USING ranked
   WHERE k.id = ranked.id
     AND (
       (ranked.rn > 1 AND k.created_at < now() - make_interval(days => v_safe_rev_old_days))
       OR (ranked.rn > 3 AND k.created_at < now() - make_interval(days => v_safe_rev_mid_days))
     );
  GET DIAGNOSTICS v_rev_deleted = ROW_COUNT;

  RETURN jsonb_build_object(
    'champion_build_samples', v_build_deleted,
    'rank_benchmark_samples', v_rank_deleted,
    'knowledge_usage_log', v_usage_deleted,
    'knowledge_revisions', v_rev_deleted
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.purge_old_analytics_and_revisions(integer, integer, integer, integer)
  FROM PUBLIC, anon, authenticated;

-- 毎週日曜 17:15 UTC（月曜 2:15 JST）。purge-old-edge-tasks(17:00)の後、DBバックアップ(18:00)の前に実行
SELECT cron.unschedule('purge-old-analytics-and-revisions')
 WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'purge-old-analytics-and-revisions');
SELECT cron.schedule(
  'purge-old-analytics-and-revisions',
  '15 17 * * 0',
  $$SELECT public.purge_old_analytics_and_revisions(60, 90, 90, 30)$$
);

-- 初回分を即時パージ
SELECT public.purge_old_analytics_and_revisions(60, 90, 90, 30);
