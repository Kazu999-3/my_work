-- 155_ktm_cards_phase2_3.sql
-- KTMデジタルトレカ Phase 2 & 3: ドリームチーム編成 (ktm_user_decks) & ファンタジーKTM (ktm_fantasy_entries)
-- RLS有効化・anon/authenticated全権限剥奪（04_PORTAL サーバー側 service_role 専用）

CREATE TABLE IF NOT EXISTS public.ktm_user_decks (
  owner_discord_id TEXT PRIMARY KEY,
  deck_name TEXT NOT NULL DEFAULT 'マイドリームチーム',
  slots JSONB NOT NULL DEFAULT '{}'::jsonb,
  daily_battles_date TEXT,
  daily_battles_count INTEGER NOT NULL DEFAULT 0 CHECK (daily_battles_count >= 0),
  total_wins INTEGER NOT NULL DEFAULT 0 CHECK (total_wins >= 0),
  total_losses INTEGER NOT NULL DEFAULT 0 CHECK (total_losses >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.ktm_fantasy_entries (
  owner_discord_id TEXT PRIMARY KEY,
  picked_players JSONB NOT NULL DEFAULT '[]'::jsonb,
  last_settled_match_id UUID,
  total_earned_coins INTEGER NOT NULL DEFAULT 0 CHECK (total_earned_coins >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.ktm_user_decks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ktm_fantasy_entries ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.ktm_user_decks FROM anon, authenticated;
REVOKE ALL ON TABLE public.ktm_fantasy_entries FROM anon, authenticated;
