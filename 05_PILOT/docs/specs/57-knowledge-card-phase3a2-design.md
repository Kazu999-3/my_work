# SPEC 57: Knowledge Card Phase 3a-2 前提設計（facts→カード変換・永続化）

- 日付: 2026-12-24
- 状態: 実装済み（2026-12-24。マイグレーション151はプッシュで自動適用、未プッシュ時点では未適用）
- 前提: Phase 3a-1（`src/lib/knowledgeCard.ts` 型・スコア・localStorage・4画面＋オーバーレイ配線）完了。
  Python一本化により `scripts/article_pipeline.py` の facts に `situation_tag`（固定10語彙）/
  `action_trigger`（1行）が入る（コミット 5d04768、実データ生成確認はPC側待ち＝タスク5）。

## 1. 目的

記事生成の副産物である facts を Knowledge Card へ変換し、Supabase に永続化して、
試合後・ミッション・試合前・辞典・オーバーレイの5接続先へ同一スキーマで供給する。
TS側 vodPipeline は使わない（Python一本化決定、2026-12-24）。

## 2. 変換仕様（fact → KnowledgeCard）

入力: `personal_knowledge.analysis_meta.facts[]` の各要素
（`category / situation_tag / action_trigger / subject_champion / enemy_champion /
claim / condition / reason / numbers / ts / uncertain`）。

| KnowledgeCard | 変換元 | 備考 |
|---|---|---|
| id | `kc_<knowledge_id>_<fact_index>` の決定的ID | 再取り込みで同一IDになり冪等 |
| category | fact.category | build/matchup/decision_reason のみ。外れたら取り込まない |
| championId | fact.subject_champion を DataDragon IDへ正規化 | 正規化できない場合は取り込まない（推測しない） |
| enemyChampionId | fact.enemy_champion（空なら null） | 同上 |
| role | 記事側メタ（対象ロール） | 取れない場合は取り込まない |
| situationTag | fact.situation_tag | 固定10語彙外は取り込まない |
| targetEntities | fact.numbers 等から抽出できる範囲 | 空配列可 |
| timePhase | fact.ts（秒）から early(<14m)/mid(14-25m)/late(25m+) | ts欠落は 'all' |
| ruleSummary | fact.claim（1行化） | |
| condition | fact.condition | |
| exception | fact.reason 中の例外表現があれば | なければ null（捏造しない） |
| actionTrigger | fact.action_trigger | 欠落・逃げ言葉混入は取り込まない |
| source | videoId / ts / timestampLabel / 原文・翻訳引用 | 引用は記事側にある範囲のみ |
| metrics.confidenceScore | fact.uncertain=true なら 0.3、通常 0.6 を初期値案 | 実測で調整（3a-4） |
| metrics 各カウント | 0 初期化、effectiveScore は computeEffectiveScore で算出 | |
| status | 'active' | uncertain は 'demoted' 開始も選択肢（要判断） |

取り込み条件（品質ゲート初期案）:
- claim / condition / action_trigger が空でない
- situation_tag が固定10語彙内、championId 正規化成功
- 記事が承認済み（personal_knowledge の承認状態）であること

## 3. 保存先（Supabase テーブル案）

```sql
-- 案: 151_knowledge_cards.sql（番号は適用時点の次番）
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
  knowledge_id bigint,          -- personal_knowledge への参照（FKは張らない案: 記事削除と独立させる）
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS knowledge_cards_champion_idx
  ON public.knowledge_cards (champion_id, situation_tag, status);

CREATE TABLE IF NOT EXISTS public.knowledge_card_feedback (
  id bigserial PRIMARY KEY,
  card_id text NOT NULL REFERENCES public.knowledge_cards(id) ON DELETE CASCADE,
  match_id text,
  feedback_type text NOT NULL,  -- helpful / miss / known
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.knowledge_cards ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.knowledge_card_feedback ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.knowledge_cards FROM anon, authenticated;
REVOKE ALL ON TABLE public.knowledge_card_feedback FROM anon, authenticated;
-- アクセスは service_role（supabaseAdmin）のみ。RLSポリシーは作らない（既存32テーブルの方式に一致）。
```

## 4. 取り込み経路

1. Python側（article_pipeline 完了後）: 承認済み記事の facts を変換し upsert（決定的IDで冪等）。
   既存カードの metrics（評価カウント）は上書きしない（insert-only / 競合時は本文系のみ更新）。
2. Pilot側 API: `GET /api/knowledge-cards?championId=...`（service_role 経由）で取得し、
   既存の純粋関数（queryPostGameCards 等）へ渡す。localStorage はキャッシュとして残すか廃止するか要判断。
3. 評価: `POST /api/knowledge-cards/feedback` でログ追加＋metrics 更新
   （applyKnowledgeCardFeedback と同じ計算をサーバー側でも使う。ロジック二重化を避けるため
   計算はTS側 lib に寄せ、Pythonは取り込みのみ）。

## 5. 重複集約

- 同一 championId × situationTag × claim類似（境界重複判定と同じ基準: 時刻差120秒以内＋類似度）
  のカードは、effectiveScore 高い方を残し他方を 'archived' にする集約ジョブを週次で回す案。
- 辞典（3a-3）では集約時に根拠 MM:SS を追記する。

## 6. 評価ログとの接続

- 1クリック評価（helpful/miss/known）は knowledge_card_feedback に蓄積。
- 30〜50件蓄積後、品質ゲート閾値（confidence初期値・降格条件）を逆流調整（3a-4）。
- ピン留め前後の再発率（recurrenceBefore/After）はミッション連動（3a-2後半）で計測。

## 7. 未決事項（2026-12-24 決定済み）

1. uncertain fact の初期 status: demoted（評価で昇格可能）
2. localStorage キャッシュ: 残す（DB取得失敗時のフォールバック）
3. role が取れない記事: 取り込まない（汎用ロールは新設しない）
4. 取り込み実行タイミング: 日次バッチ（knowledge-auto-approve.yml に相乗り）
5. 実データ生成確認は合格済みのため変換条件は設計書通り

実装メモ:
- Python側カテゴリ9種→TS側3種は決定的マッピング（build→build、matchup→matchup、他→decision_reason）
- 取り込み: scripts/ingest_knowledge_cards.py（既存カードの metrics/status は不変）
- API: GET /api/knowledge-cards、POST /api/knowledge-cards/feedback
