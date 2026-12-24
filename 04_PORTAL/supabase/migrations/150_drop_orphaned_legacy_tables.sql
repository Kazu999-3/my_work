-- 150_drop_orphaned_legacy_tables.sql
-- 孤立テーブルの整理（2026-12-24、コード参照ゼロ・本番確認済み）
--
-- 対象:
--   - collab_tasks: API/UI削除済み（edge_tasks / TODO.mdへ移行）
--   - ab_test_variations: 旧収益化実験スキーマ（廃止済み）
--   - youtube_tasks: 旧統合スキーマ残骸（現行はyoutube_queue）
--   - article_ideas: 本番4行のみ（2026-07以前の古いデータ）、外部キー参照なし
--
-- CASCADEは付けず、依存があれば安全に停止させる。

DROP TABLE IF EXISTS public.collab_tasks;
DROP TABLE IF EXISTS public.ab_test_variations;
DROP TABLE IF EXISTS public.youtube_tasks;
DROP TABLE IF EXISTS public.article_ideas;
