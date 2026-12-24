-- Migration 152: 未マッチ催促の間隔制限（BOT_DESIGN.md 決定事項10）
-- 同一人への未マッチ催促（NUDGE_UNMATCHED）を7日以内に再送しないため、
-- 最終催促日時をプロフィールに保持する。送信成功後にAPI側で更新する。
ALTER TABLE mentorship_profiles
    ADD COLUMN IF NOT EXISTS last_unmatched_nudge_at TIMESTAMPTZ;

COMMENT ON COLUMN mentorship_profiles.last_unmatched_nudge_at
    IS '未マッチ催促の最終送信日時。7日以内の再送はAPI側でスキップする（決定事項10）';
