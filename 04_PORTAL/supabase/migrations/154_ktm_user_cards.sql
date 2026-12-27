-- 154_ktm_user_cards.sql
-- KTMデジタルトレカ Phase 1 (MVP): ユーザー所持カード台帳
-- RLS有効化・anon/authenticated全権限剥奪（04_PORTAL サーバー側 service_role 専用）

CREATE TABLE IF NOT EXISTS public.ktm_user_cards (
  id BIGSERIAL PRIMARY KEY,
  owner_discord_id TEXT NOT NULL,
  player_id BIGINT NOT NULL,
  player_name TEXT NOT NULL,
  rarity TEXT NOT NULL CHECK (rarity IN ('N', 'R', 'SR', 'SSR', 'UR')),
  is_foil BOOLEAN NOT NULL DEFAULT FALSE,
  quantity INTEGER NOT NULL DEFAULT 1 CHECK (quantity >= 0),
  obtained_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT ktm_user_cards_unique_owner_card UNIQUE (owner_discord_id, player_id, rarity, is_foil)
);

CREATE INDEX IF NOT EXISTS idx_ktm_user_cards_owner
  ON public.ktm_user_cards (owner_discord_id);

ALTER TABLE public.ktm_user_cards ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.ktm_user_cards FROM anon, authenticated;
REVOKE ALL ON SEQUENCE public.ktm_user_cards_id_seq FROM anon, authenticated;
