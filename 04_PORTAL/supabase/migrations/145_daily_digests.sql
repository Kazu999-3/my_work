-- ============================================================
-- 145: 前日解析ダイジェスト保存テーブル (daily_digests)
--
-- Pilot SPEC 50: 05_PILOT/docs/specs/50-daily-digest-output.md
-- 前日分の personal_knowledge を Gemini で要点化・重複統合・精査した
-- ダイジェスト JSON を日付単位で永続化する。
-- 初回リクエスト（共有シークレット付き）時に生成して保存し、以後は保存済みを返す。
-- Supabase Free の容量に配慮し、保存はテキスト（JSONB）のみとする。
-- ============================================================

CREATE TABLE IF NOT EXISTS public.daily_digests (
  date TEXT PRIMARY KEY CHECK (date ~ '^\d{4}-\d{2}-\d{2}$'),
  payload JSONB NOT NULL,
  generated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.daily_digests IS
  'Pilot SPEC 50: 前日分の解析ダイジェスト JSON キャッシュ（1日1レコード・テキストのみ）';

-- RLS 有効化（読み書きは 05_PILOT の service_role API 経由のみに限定）
ALTER TABLE public.daily_digests ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.daily_digests FROM anon, authenticated;
GRANT ALL ON TABLE public.daily_digests TO service_role;
