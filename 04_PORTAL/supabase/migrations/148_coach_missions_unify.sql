-- 改善目標5系統（coach_missions / 次戦ルール / next_focus / 傾向分析結論 / 効果測定）を
-- coach_missions 台帳へ一本化するための拡張マイグレーション。
-- ※ 本番DBへの適用は別途実施（このファイル作成のみ）。

ALTER TABLE public.coach_missions
  ADD COLUMN IF NOT EXISTS source_type text NOT NULL DEFAULT 'auto_benchmark'
    CHECK (source_type IN ('auto_benchmark', 'next_rule', 'next_focus', 'trend_analysis')),
  ADD COLUMN IF NOT EXISTS evidence_summary text,
  ADD COLUMN IF NOT EXISTS evidence_ref text,
  ADD COLUMN IF NOT EXISTS action_rule text,
  ADD COLUMN IF NOT EXISTS effect_delta numeric,
  ADD COLUMN IF NOT EXISTS effect_measured_at timestamptz;

COMMENT ON COLUMN public.coach_missions.source_type IS 'ミッション根拠の種別（auto_benchmark / next_rule / next_focus / trend_analysis）';
COMMENT ON COLUMN public.coach_missions.evidence_summary IS '次戦ルール・next_focus・傾向分析結論などの根拠要約';
COMMENT ON COLUMN public.coach_missions.evidence_ref IS '根拠元データの参照キー（例: reflection_<matchId>, next_rule:<id>）';
COMMENT ON COLUMN public.coach_missions.action_rule IS '試合中に意識する具体的な行動ルール';
COMMENT ON COLUMN public.coach_missions.effect_delta IS '達成判定時の改善幅（正の値が改善。lowerIsBetter は baseline - actual、それ以外は actual - baseline）';
COMMENT ON COLUMN public.coach_missions.effect_measured_at IS '効果測定を記録した日時';
