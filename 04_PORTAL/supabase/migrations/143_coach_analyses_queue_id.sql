-- ============================================================
-- coach_analyses にキューID (queue_id) を追加（Pilot 指示文29）
--
-- 自動振り返りの対象にフレックス (440) を追加するにあたり、
-- 1) Pilot の履歴画面で Solo/Duo (420) と Flex (440) を区別表示する
-- 2) ソロQの傾向集計 (/api/cron/soloq-trends, /api/coach/reviews mode=trends) に
--    フレックスの試合が混ざらないよう DB クエリ側で厳密に分離する
--
-- 既存行はすべてソロQ (420) 由来のため DEFAULT 420 を設定する。
-- ============================================================

ALTER TABLE coach_analyses
  ADD COLUMN IF NOT EXISTS queue_id INT NOT NULL DEFAULT 420;

CREATE INDEX IF NOT EXISTS idx_coach_analyses_puuid_queue_created
  ON coach_analyses (puuid, queue_id, created_at DESC);
