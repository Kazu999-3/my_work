# SPEC 60: Knowledge Card Phase 3a-3（試合前30秒チェック本接続・辞典表示時集約）

- 日付: 2026-12-24
- 状態: 実装済み（2026-12-24、本書先行。未コミット・未プッシュ、型チェックと
  `PILOT_DESIGN.md` / `PILOT_SCREENS.md` 統合は親が実施。
  `knowledgeCard.test.ts` 8件通過、ingest 算出値 0.525 / 0.45 を TS と一致確認）
- 前提: SPEC 57 Phase 3a-2（`knowledge_cards` 永続化・取り込み・GET/評価POST API）実装済み。
- 統合メモ: `docs/PILOT_DESIGN.md` / `docs/PILOT_SCREENS.md` への反映は親が統合する（本作業では触らない）。

## 1. 目的と決定済み方針

Phase 3a-3 の残件である「試合前30秒チェック」と「チャンピオン辞典」の本番データ接続を完了させる。

決定済み（親判断、2026-12-24）:

1. 試合前30秒チェックの設置先は設計書通り `/coach` blueprint（`MatchupBlueprintCard`）のみ。
   `/pregame` へは追加しない。
2. 辞典の重複集約は **表示時集約（B1）**。DB スキーマ・保存データは変更しない。
   集約ジョブによる `archived` 化（SPEC 57 §5 案）は本フェーズでは行わない。
3. 類似判定の時刻条件は **同一動画内のみ** に適用する（§4.2）。
   別動画同士はタイムスタンプが比較不能なため時刻差で弾かず、主張の類似だけで集約する。

## 2. 現状の問題（調査済み）

| # | 問題 | 影響 |
|---|---|---|
| 1 | `MatchupBlueprintCard` は描画時に `loadKnowledgeCardsFromStorage()` を直接読むだけで API 未接続。評価ボタン（`onFeedback`）も未配線 | 本番DBのカードが試合前チェックに出ない。localStorage が空の端末では常に0件 |
| 2 | `BibleTab` は無集約リスト表示。`queryBibleCards` の `demoted` は描画されず、API が `status='active'` 固定のため到達不能 | 同一主張の重複が並ぶ。降格カード（uncertain 開始含む）が辞典で見えず、評価で昇格させる導線がない |
| 3 | `fetchKnowledgeCardsCached(championId)` は部分集合（そのチャンピオン分）で localStorage 全体を上書きする | チャンピオン絞り込み取得のたびに他チャンピオンのキャッシュが消える |
| 4 | `scripts/ingest_knowledge_cards.py` の初期 `effectiveScore` が固定値（通常0.6 / uncertain0.3）で、TS `computeEffectiveScore` の算出値と不一致 | 新規カードの初期順位付けが評価適用後のスコア体系とずれる |

## 3. 試合前30秒チェック本接続（`MatchupBlueprintCard`）

他画面（試合後 `PostGameTab` / ミッション `MissionCard` / 辞典 `BibleTab`）と同型にする。

- state `allKnowledgeCards` を持ち、`myChamp` 変更時に
  1. `loadKnowledgeCardsFromStorage()` で即時表示（キャッシュ分）、
  2. `fetchKnowledgeCardsCached(myChamp)` の結果で置換する。
- チャンピオン高速切替時の競合防止に effect のキャンセルフラグを使う
  （古いチャンピオンの取得結果で上書きしない）。
- 評価ハンドラは他画面と同一: `applyKnowledgeCardFeedback` で楽観更新 →
  `saveKnowledgeCardsToStorage` → `postKnowledgeCardFeedback`。
  `KnowledgeCardStrip` に `onFeedback` を渡し、刺さった/既知/ズレたボタンを表示する。
- 選定は従来通り `queryPreGameCards`（active・自チャンピオン一致・対面一致優先・3軸各1件・最大3件）。
  0件時は非表示（出さない勇気）。
- 未使用 import（`Zap` / `Eye` / `Compass` / `Clock` 等）を整理する。

## 4. 辞典の表示時集約

### 4.1 純粋関数 `aggregateBibleCards(cards)`（`src/lib/knowledgeCard.ts`）

入力カード配列を変更せず、集約グループ配列を返す。

```ts
export interface KnowledgeCardEvidence {
  cardId: string;
  videoId: string;
  timestampSec: number;
  timestampLabel: string; // "MM:SS"
}

export interface AggregatedKnowledgeCard {
  representative: KnowledgeCard;      // 代表カード（表示・評価対象）
  members: KnowledgeCard[];           // 代表を含む全メンバー
  evidence: KnowledgeCardEvidence[];  // 全メンバーの根拠（videoId + MM:SS）
}
```

- `archived` は集約対象外。`active` と `demoted` は混ぜない（status が違うカードは別グループ）。
- 代表はグループ内で `metrics.effectiveScore` 最高のカード。
  同点時は `helpfulCount - missCount` 降順 → `source.timestampSec` 昇順 → `id` 昇順で決定的に選ぶ。
- 根拠一覧は全メンバーの `timestampLabel` + `videoId`（＋ `timestampSec` / `cardId`）。
  並びは `videoId` 昇順 → `timestampSec` 昇順 → `cardId` 昇順。
- グループの並びは代表 `effectiveScore` 降順（同点は代表 `id` 昇順）。

### 4.2 類似判定（同一グループに入る条件）

前提条件（すべて満たす）:

- `championId` 同一 かつ `situationTag` 同一 かつ `status` 同一（archived 除外）。
- 時刻条件: **同一動画内のみ**。両カードの `source.videoId` が非空かつ同一の場合に限り
  `|timestampSec 差| <= 120秒` を要求する。別動画・videoId 欠落時は時刻条件を適用しない。
  （120秒は既存の境界重複判定 `article_pipeline.py:_is_duplicate_fact` / vodPhase2 準拠）

類似条件（いずれか1つ。比較対象テキストは `ruleSummary`＝claim）:

1. 正規化後テキストが完全一致（非空）。正規化は小文字化＋空白・句読点・記号除去
   （`article_pipeline.py:_norm_compare_text` と同じ文字クラス）。
2. 短い方が12文字以上で長い方に包含される。
3. claim の文字 bigram Jaccard 類似度 `>= 0.45`。
4. `actionTrigger` の文字 bigram Jaccard 類似度 `>= 0.55`（既存境界重複判定と同閾値）。

bigram は正規化後テキストの隣接2文字集合。長さ2未満は単一要素集合（空は空集合、類似度0）。

### 4.3 クラスタリング方式（推移的連鎖の防止）

- 候補を代表選定順（effectiveScore 降順ほか §4.1 のタイブレーク）で走査し、
  既存グループの **代表カードとのみ** 類似判定する。最初に一致したグループへ入れる。
- メンバー同士の類似では広げない。A≈B、B≈C でも A≉C なら C は別グループになり、
  類似の連鎖で無関係な主張が1グループに吸い込まれることを防ぐ。
- 代表は走査順により自動的にグループ内最高スコアになる。

### 4.4 辞典 UI（`BibleTab`）

- 取得はチャンピオン絞り込み＋ `active,demoted` 指定:
  `fetchKnowledgeCardsCached(selectedDetail.id, { statuses: ['active', 'demoted'] })`。
  localStorage 即時表示 → API 結果で置換、キャンセルフラグ付き（§3 と同型）。
- `queryBibleCards` で active / demoted に分け、それぞれ `aggregateBibleCards` した結果を描画する。
  表示カードは代表カード。タイトルに集約後件数（元カード数と異なる場合は元件数も）を示す。
- `demoted` は `<details>` で折りたたみ表示（件数付きサマリー）。評価ボタンも付け、
  helpful 評価で active へ昇格できる導線にする（`applyKnowledgeCardFeedback` の既存挙動）。
- 評価は代表カードに対してのみ適用される（メンバー個別の metrics は変わらない）。
  これは表示時集約（B1）の帰結として許容する。評価後にスコア・status が変われば再集約される。

### 4.5 根拠一覧表示（`KnowledgeCardStrip`）

- 任意 prop `evidenceByCardId?: Record<string, KnowledgeCardEvidence[]>` を追加。
  既存呼び出し（試合後・ミッション・試合前）は無変更で従来表示。
- 根拠が2件以上のカードには「根拠 n件: `videoId MM:SS`、…」を1行で表示する。
  videoId が空の根拠は `MM:SS` のみ表示する（捏造しない）。1件以下は従来の時刻表示のみ。

## 5. API: `GET /api/knowledge-cards` の status パラメータ

- `?championId=JarvanIV&status=active,demoted` 形式。`status` 省略時は従来通り `active` のみ。
- 許可値は `active` / `demoted` のみ（辞典用途に限定し、`archived` は公開しない）。
  重複は除去。許可外の値・空要素を含む場合は `400 { cards: [], error: ... }`。
- クエリは `.eq('status', ...)` から `.in('status', statuses)` へ変更。
  並び（`updated_at` 降順）・上限500件・チャンピオン絞り込みは従来通り。

## 6. キャッシュのマージ方式（`fetchKnowledgeCardsCached`）

シグネチャ: `fetchKnowledgeCardsCached(championId?, options?: { statuses?: KnowledgeCardStatus[] })`
（`statuses` 既定 `['active']`。既存呼び出しは無変更で互換）。

取得成功時は「取得範囲だけを置換するスコープ付きマージ」で localStorage を更新し、
マージ後の全体を返す。純粋関数 `mergeKnowledgeCardCache(cached, fetched, scope)` に切り出す。

- スコープ = （championId 指定時はそのチャンピオン）×（要求 statuses）。
- キャッシュのうちスコープ内で取得結果に無いカードは除去する
  （サーバー側で降格・削除されたカードが古い status のまま残らない）。
- スコープ外（他チャンピオン、要求外 status）は保持する。取得カードは id で上書き。
- 例: `fetchKnowledgeCardsCached('JarvanIV')` は JarvanIV の active だけを置換し、
  他チャンピオンと JarvanIV の demoted キャッシュを消さない（問題3の修正）。
- 取得失敗・非OK時は従来通りキャッシュへフォールバック。
- 取得結果0件時はキャッシュを保持して返す（Supabase未設定時に API が `200 {cards: []}` を返すため、
  空応答でキャッシュを消さない既存ガードを維持）。このため「対象チャンピオンのカードが
  本当に0件になった」場合は古いキャッシュが残る既知の制限がある。

## 7. ingest 初期 effectiveScore の整合

`scripts/ingest_knowledge_cards.py` に TS `computeEffectiveScore` と同じ計算を実装し、
新規カードの初期 `effectiveScore` を算出値にする（固定値 0.6/0.3 を廃止）。

- `feedbackScore = clamp((helpful + 0.3*known - 1.5*miss + 2) / (helpful + known + miss + 4), 0, 1)`
- `normalizedImprovement`: 再発率がどちらか欠落なら 0.5。
- `effectiveScore = round(clamp(0.25*confidence + 0.5*feedbackScore + 0.25*normalizedImprovement, 0, 1), 4)`
- 初期値（カウント0・再発率なし）: confidence 0.6 → **0.525**、uncertain 0.3 → **0.45**。
- 既存カードの metrics / status は不変の原則を維持する（本文系のみ PATCH）。
  したがって既存行の初期固定値は遡って直らない。新規取り込み分から整合する。

## 8. テスト・検証

- `src/lib/__tests__/knowledgeCard.test.ts` に `aggregateBibleCards` のテストを追加:
  類似集約と代表選定・根拠一覧、別動画は時刻差無関係に集約、同一動画で120秒超は分離、
  champion/situationTag/status 不一致は分離、archived 除外、推移的連鎖の防止、入力不変。
- キャッシュマージ（スコープ外保持・スコープ内除去）のテストも追加する。
- テスト実行: `cd 05_PILOT && npx tsx --test src/lib/__tests__/knowledgeCard.test.ts`。
- 型チェックは親がまとめて実施する（本作業では行わない）。
- Python 側は `compute_effective_score` の算出値（0.525 / 0.45）を単体で確認する。

## 9. 非対象・残件

- `/pregame` への30秒チェック追加（決定により行わない）。
- DB 集約ジョブ・`archived` 化・既存行 effectiveScore の一括補正。
- 品質ゲート閾値の逆流調整（3a-4、評価ログ蓄積後）。
- オーバーレイの取得経路変更（localStorage のまま。軽量エンドポイントは 3a-4）。
- `PILOT_DESIGN.md` / `PILOT_SCREENS.md` の更新（親が統合）。
