-- SPEC 57: Knowledge Card Phase 3a-2 永続化
-- facts→カード変換結果を保存する。アクセスは service_role のみ（RLS有効・ポリシーなし）。
CREATE TABLE IF NOT EXISTS public.knowledge_cards (
  id text PRIMARY KEY,
  category text NOT NULL,
  champion_id text NOT NULL,
  enemy_champion_id text,
  role text NOT NULL,
  situation_tag text NOT NULL,
  target_entities jsonb NOT NULL DEFAULT '[]'::jsonb,
  time_phase text NOT NULL DEFAULT 'all',
  rule_summary text NOT NULL,
  condition text NOT NULL,
  exception text,
  action_trigger text NOT NULL,
  source jsonb NOT NULL,
  metrics jsonb NOT NULL,
  status text NOT NULL DEFAULT 'active',
  knowledge_id bigint,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS knowledge_cards_champion_idx
  ON public.knowledge_cards (champion_id, situation_tag, status);

CREATE TABLE IF NOT EXISTS public.knowledge_card_feedback (
  id bigserial PRIMARY KEY,
  card_id text NOT NULL REFERENCES public.knowledge_cards(id) ON DELETE CASCADE,
  match_id text,
  feedback_type text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS knowledge_card_feedback_card_idx
  ON public.knowledge_card_feedback (card_id, created_at);

ALTER TABLE public.knowledge_cards ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.knowledge_card_feedback ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.knowledge_cards FROM anon, authenticated;
REVOKE ALL ON TABLE public.knowledge_card_feedback FROM anon, authenticated;
