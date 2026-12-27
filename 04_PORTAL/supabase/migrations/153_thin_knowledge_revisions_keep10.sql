-- 変更履歴(knowledge_revisions)の間引き: 対象ごとに最新10件だけ残す（2026-12-27、SPEC 74追補・本人承認）
--
-- 2026-12-27 健康診断で DB 387MB/500MB(77%)・上限まで約22日、うち knowledge_revisions が79MB。
-- 復元に使うのは直近の変更前テキストであり、対象ごとに最新10件あれば足りるため、
-- それより古い履歴を削除する。対象の単位は既存の週次パージ(migration 144)と同じ
-- (target_type, target_key, field)。
-- あわせて週次パージ関数に同じ上限(最新10件)を追加し、再び膨らまないようにする。
-- 物理容量は DELETE 直後には縮まず、空き領域は autovacuum 後に再利用される。

DO $$
DECLARE
  v_before_count bigint;
  v_targets bigint;
  v_delete_count bigint;
  v_delete_text_bytes bigint;
  v_before_size bigint;
  v_after_count bigint;
  v_after_size bigint;
BEGIN
  SELECT count(*) INTO v_before_count FROM public.knowledge_revisions;
  SELECT count(*) INTO v_targets
    FROM (SELECT DISTINCT target_type, target_key, field FROM public.knowledge_revisions) t;
  v_before_size := pg_total_relation_size('public.knowledge_revisions');

  WITH ranked AS (
    SELECT id,
           row_number() OVER (
             PARTITION BY target_type, target_key, field
             ORDER BY created_at DESC, id DESC
           ) AS rn
      FROM public.knowledge_revisions
  )
  SELECT count(*),
         COALESCE(sum(octet_length(COALESCE(k.before_text, ''))
                    + octet_length(COALESCE(k.after_text, ''))), 0)
    INTO v_delete_count, v_delete_text_bytes
    FROM public.knowledge_revisions k
    JOIN ranked ON ranked.id = k.id
   WHERE ranked.rn > 10;

  RAISE NOTICE 'knowledge_revisions 間引き前: 件数=% 対象数=% テーブル容量=% bytes / 削除見込み: 件数=% テキスト容量=% bytes',
    v_before_count, v_targets, v_before_size, v_delete_count, v_delete_text_bytes;

  WITH ranked AS (
    SELECT id,
           row_number() OVER (
             PARTITION BY target_type, target_key, field
             ORDER BY created_at DESC, id DESC
           ) AS rn
      FROM public.knowledge_revisions
  )
  DELETE FROM public.knowledge_revisions k
   USING ranked
   WHERE k.id = ranked.id
     AND ranked.rn > 10;

  SELECT count(*) INTO v_after_count FROM public.knowledge_revisions;
  v_after_size := pg_total_relation_size('public.knowledge_revisions');

  RAISE NOTICE 'knowledge_revisions 間引き後: 件数=% テーブル容量=% bytes（物理容量は autovacuum 後に再利用）',
    v_after_count, v_after_size;
END $$;

-- 週次パージ(migration 144)に「対象ごとに最新10件を超える分は経過日数によらず削除」を追加。
-- 既存の条件（90日超は最新1件残し、30日超は最新3件残し）と他テーブルの削除は維持する。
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

  -- 4. 変更履歴（対象ごとに最新10件を超える分は常に削除。90日超は最新1件残し、30日超は最新3件残し）
  WITH ranked AS (
    SELECT id,
           row_number() OVER (
             PARTITION BY target_type, target_key, field
             ORDER BY created_at DESC, id DESC
           ) AS rn
      FROM public.knowledge_revisions
  )
  DELETE FROM public.knowledge_revisions k
   USING ranked
   WHERE k.id = ranked.id
     AND (
       ranked.rn > 10
       OR (ranked.rn > 1 AND k.created_at < now() - make_interval(days => v_safe_rev_old_days))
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
