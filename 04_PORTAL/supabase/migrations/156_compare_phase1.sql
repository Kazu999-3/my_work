-- 156_compare_phase1.sql
-- コイン消費システム（12/24仕様書）Phase 1 最小プロトタイプ:
-- お題ルーレット式 3ラウンド同卓ディーラー戦
-- 4テーブル + 冪等決済レシート + FOR UPDATE 行ロック付きコイン決済RPC
-- 全テーブル RLS 有効化・anon/authenticated 全権限剥奪（サーバー専用）

-- 1. 基準・ゴースト用スコア（標準卓/特化卓のディーラー基準スナップショット）
CREATE TABLE IF NOT EXISTS public.compare_stat_snapshots (
  id BIGSERIAL PRIMARY KEY,
  table_mode TEXT NOT NULL CHECK (table_mode IN ('standard', 'specialist')),
  label TEXT NOT NULL,
  stats JSONB NOT NULL,
  skew_score INTEGER NOT NULL DEFAULT 0 CHECK (skew_score >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. 卓の公開状態・お題・締切・結果サマリー
CREATE TABLE IF NOT EXISTS public.compare_tables (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  table_mode TEXT NOT NULL CHECK (table_mode IN ('standard', 'specialist')),
  status TEXT NOT NULL CHECK (status IN ('waiting', 'round1', 'decision', 'round2', 'round3', 'finished', 'cancelled')),
  host_discord_id TEXT NOT NULL,
  host_name TEXT NOT NULL,
  max_players INTEGER NOT NULL DEFAULT 4 CHECK (max_players BETWEEN 1 AND 4),
  topics JSONB NOT NULL DEFAULT '[]'::jsonb,
  current_round INTEGER NOT NULL DEFAULT 0 CHECK (current_round BETWEEN 0 AND 3),
  join_deadline_at TIMESTAMPTZ NOT NULL,
  phase_deadline_at TIMESTAMPTZ,
  rounds_summary JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  finished_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_compare_tables_status_created
  ON public.compare_tables (status, created_at DESC);

-- 3. ディーラー伏せ札の隔離用（決着後に削除）
CREATE TABLE IF NOT EXISTS public.compare_table_secrets (
  table_id UUID PRIMARY KEY REFERENCES public.compare_tables(id) ON DELETE CASCADE,
  dealer_cards JSONB NOT NULL,
  round_bonuses JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. 各参加者のベット・手札・提出・途中判断・結果
CREATE TABLE IF NOT EXISTS public.compare_table_entries (
  id BIGSERIAL PRIMARY KEY,
  table_id UUID NOT NULL REFERENCES public.compare_tables(id) ON DELETE CASCADE,
  discord_id TEXT NOT NULL,
  player_id INTEGER NOT NULL,
  player_name TEXT NOT NULL,
  bet_amount INTEGER NOT NULL CHECK (bet_amount > 0),
  extra_bet_amount INTEGER NOT NULL DEFAULT 0 CHECK (extra_bet_amount >= 0),
  hand_cards JSONB NOT NULL DEFAULT '[]'::jsonb,
  submissions JSONB NOT NULL DEFAULT '{}'::jsonb,
  mid_decision TEXT CHECK (mid_decision IN ('continue', 'retreat', 'straight')),
  wins INTEGER NOT NULL DEFAULT 0 CHECK (wins >= 0),
  losses INTEGER NOT NULL DEFAULT 0 CHECK (losses >= 0),
  outcome TEXT NOT NULL DEFAULT 'playing' CHECK (outcome IN ('playing', 'win', 'lose', 'retreat', 'cancelled')),
  payout_coins INTEGER NOT NULL DEFAULT 0 CHECK (payout_coins >= 0),
  settled_at TIMESTAMPTZ,
  joined_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (table_id, discord_id)
);

CREATE INDEX IF NOT EXISTS idx_compare_entries_table
  ON public.compare_table_entries (table_id, joined_at ASC);

-- 5. 二重決済防止用の冪等レシート台帳
CREATE TABLE IF NOT EXISTS public.compare_coin_receipts (
  idempotency_key TEXT PRIMARY KEY,
  player_id INTEGER NOT NULL,
  delta INTEGER NOT NULL,
  balance_after INTEGER NOT NULL,
  reason TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- RLS 有効化 ＆ anon/authenticated からの直接アクセスを完全遮断
ALTER TABLE public.compare_stat_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.compare_tables ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.compare_table_secrets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.compare_table_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.compare_coin_receipts ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.compare_stat_snapshots FROM anon, authenticated;
REVOKE ALL ON TABLE public.compare_tables FROM anon, authenticated;
REVOKE ALL ON TABLE public.compare_table_secrets FROM anon, authenticated;
REVOKE ALL ON TABLE public.compare_table_entries FROM anon, authenticated;
REVOKE ALL ON TABLE public.compare_coin_receipts FROM anon, authenticated;

-- 6. FOR UPDATE 行ロック付き 冪等コイン決済 RPC
CREATE OR REPLACE FUNCTION public.compare_adjust_coins_idempotent(
  p_player_id INTEGER,
  p_idempotency_key TEXT,
  p_delta INTEGER,
  p_reason TEXT,
  p_metadata JSONB DEFAULT '{}'::jsonb
)
RETURNS TABLE (
  ok BOOLEAN,
  already_processed BOOLEAN,
  new_balance INTEGER,
  error_message TEXT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_existing public.compare_coin_receipts%ROWTYPE;
  v_player RECORD;
  v_current_coins INTEGER;
  v_next_coins INTEGER;
  v_next_prefs JSONB;
BEGIN
  IF p_idempotency_key IS NULL OR length(trim(p_idempotency_key)) = 0 THEN
    RETURN QUERY SELECT FALSE, FALSE, 0, 'idempotency_key is required';
    RETURN;
  END IF;

  -- 既に処理済みなら冪等に同じ結果を返す（二重決済防止）
  SELECT * INTO v_existing
  FROM public.compare_coin_receipts
  WHERE idempotency_key = p_idempotency_key;

  IF FOUND THEN
    RETURN QUERY SELECT TRUE, TRUE, v_existing.balance_after, NULL::TEXT;
    RETURN;
  END IF;

  -- プレイヤー行を排他ロック
  SELECT id, name, discord_id, coins, role_preferences
  INTO v_player
  FROM public.ktm_players
  WHERE id = p_player_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN QUERY SELECT FALSE, FALSE, 0, 'player_not_found';
    RETURN;
  END IF;

  v_current_coins := COALESCE(v_player.coins, 0);
  v_next_coins := v_current_coins + p_delta;

  IF v_next_coins < 0 THEN
    RETURN QUERY SELECT FALSE, FALSE, v_current_coins, 'insufficient_coins';
    RETURN;
  END IF;

  -- レシートを先に挿入（同時実行でも PK 衝突で二重決済を物理遮断）
  BEGIN
    INSERT INTO public.compare_coin_receipts (
      idempotency_key, player_id, delta, balance_after, reason
    ) VALUES (
      p_idempotency_key, p_player_id, p_delta, v_next_coins, p_reason
    );
  EXCEPTION WHEN unique_violation THEN
    SELECT * INTO v_existing
    FROM public.compare_coin_receipts
    WHERE idempotency_key = p_idempotency_key;
    RETURN QUERY SELECT TRUE, TRUE, COALESCE(v_existing.balance_after, v_current_coins), NULL::TEXT;
    RETURN;
  END;

  v_next_prefs := COALESCE(v_player.role_preferences, '{}'::jsonb) || jsonb_build_object('coins', v_next_coins);

  UPDATE public.ktm_players
  SET coins = v_next_coins,
      role_preferences = v_next_prefs
  WHERE id = p_player_id;

  IF p_delta <> 0 THEN
    INSERT INTO public.coin_transactions (
      player_id, player_name, discord_id, delta, balance_after, reason, metadata
    ) VALUES (
      v_player.id,
      COALESCE(v_player.name, 'unknown'),
      v_player.discord_id,
      p_delta,
      v_next_coins,
      p_reason,
      p_metadata
    );
  END IF;

  RETURN QUERY SELECT TRUE, FALSE, v_next_coins, NULL::TEXT;
END;
$$;

REVOKE ALL ON FUNCTION public.compare_adjust_coins_idempotent(INTEGER, TEXT, INTEGER, TEXT, JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.compare_adjust_coins_idempotent(INTEGER, TEXT, INTEGER, TEXT, JSONB) TO service_role;
