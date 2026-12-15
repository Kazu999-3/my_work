-- 147_recruitment_interests.sql
-- 定期カスタム募集の「👀 気になる」ボタン用テーブルと通知済みフラグの追加
-- 目的: 参加確定者（recruitment_participants）と完全に分離し、
--       開催判定・人数カウントへ一切影響させずに気になる意思表示と1回限りの通知を管理する。

-- 1. 気になる意思表示テーブルの新設
CREATE TABLE IF NOT EXISTS public.recruitment_interests (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    recruitment_id UUID NOT NULL REFERENCES public.recruitments(id) ON DELETE CASCADE,
    discord_id TEXT NOT NULL,
    user_name TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
    CONSTRAINT uq_recruitment_interest_user UNIQUE (recruitment_id, discord_id)
);

CREATE INDEX IF NOT EXISTS idx_recruitment_interests_recruitment
    ON public.recruitment_interests (recruitment_id);

-- 2. RLS（Row Level Security）ポリシーの配備（recruitment_participants と同一方針）
ALTER TABLE public.recruitment_interests ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_policies
        WHERE tablename = 'recruitment_interests'
        AND policyname = 'recruitment_interests_select_public'
    ) THEN
        CREATE POLICY "recruitment_interests_select_public"
            ON public.recruitment_interests FOR SELECT
            USING (true);
    END IF;
END $$;

REVOKE INSERT, UPDATE, DELETE ON public.recruitment_interests FROM anon, authenticated;

-- 3. 1回限りの「あと2名以下」メンション通知済みフラグ
ALTER TABLE public.recruitments
    ADD COLUMN IF NOT EXISTS interested_notified_at TIMESTAMP WITH TIME ZONE;
