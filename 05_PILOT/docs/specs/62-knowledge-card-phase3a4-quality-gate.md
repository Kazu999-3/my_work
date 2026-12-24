# SPEC 62: Knowledge Card Phase 3a-4（品質ゲート自動化・オーバーレイ軽量取得）

- 日付: 2026-12-24
- 状態: 実装済み（2026-12-24、本書先行。未コミット・未プッシュ。
  型チェックと `PILOT_DESIGN.md` 統合は親が実施。実DBへの適用は未実施＝dry-run確認後）
- 前提: SPEC 57（3a-2 永続化・評価ログ）、SPEC 59（VOD接続修正）、
  SPEC 60（3a-3 試合前接続・辞典集約・初期スコア整合）。
- 統合メモ: `docs/PILOT_DESIGN.md` への反映は親が統合する（本作業では触らない）。

## 1. 目的

設計書の 3a-4 定義「評価ログ30〜50件蓄積後の品質ゲート閾値逆流自動化、および
オーバーレイ向け軽量エンドポイント/キャッシュ仕様確定」を、評価ログがまだ
蓄積していない現時点でも安全に回せる形で実装する。

要点は「閾値を今すぐ自動で動かす」ことではない。数値根拠のない閾値変更はしない。
代わりに、(a) 評価のたびに働く昇格・降格ゲートを最小サンプル付きで固定し、
(b) 評価ログとカード内カウントのずれを自動で検出・是正できるバッチを用意し、
(c) 蓄積件数が30件に届いたかを毎回数値で報告して、閾値見直しの開始条件を
判定可能にする。

## 2. 現状の問題（調査済み）

| # | 問題 | 影響 |
|---|---|---|
| 1 | `applyKnowledgeCardFeedback` の status 決定が「降格条件でなければ active」 | uncertain で demoted 開始したカードが、miss 1回・known 1回でも active へ昇格してしまう。降格カードの昇格に根拠が要らない |
| 2 | 評価POSTはログinsert→metrics更新の2段で、後段失敗時にログとカウントがずれる。是正手段がない | effectiveScore・降格判定が実評価と食い違ったまま固定化する |
| 3 | 評価ログ総数・カード分布を数える手段がない | 「30〜50件蓄積後に閾値調整」（SPEC 57 §6）の開始条件を判定できない |
| 4 | オーバーレイは localStorage のみ参照 | 本番DBのカードが、他画面を開いていない端末のオーバーレイに出ない |

## 3. 品質ゲート（純粋関数、`src/lib/knowledgeCard.ts`）

計算はTS側 lib に寄せる（SPEC 57 §4）。Python 側に同等ロジックを複製しない。

### 3.1 閾値定数 `KNOWLEDGE_CARD_QUALITY_GATE`

| 定数 | 値 | 意味 |
|---|---|---|
| `demoteMinMissCount` | 3 | 降格に必要な最小 miss 数（既存 `shouldDemoteKnowledgeCard` と同値） |
| `demoteMaxHelpfulRate` | 0.2 | helpful/(helpful+miss) がこれ未満で降格（既存と同値） |
| `promoteMinHelpfulCount` | 2 | demoted→active 昇格に必要な最小 helpful 数 |
| `promoteMinEffectiveScore` | 0.5 | 昇格に必要な最小 effectiveScore |
| `archiveCandidateMinMissCount` | 5 | アーカイブ候補（報告のみ）の最小 miss 数 |
| `feedbackLogReadyCount` | 30 | 閾値逆流調整の開始条件（評価ログ総数。SPEC 57 §6 の下限） |

昇格条件の根拠: uncertain 開始カード（confidence 0.3）は helpful 2回で
effectiveScore 0.533 となり 0.5 を超える。helpful 1回では 0.500 ちょうどだが、
最小サンプル2件を別途要求し、1回の偶然で昇格させない。
これらは初期値であり、評価ログ30件到達後に分布を見て調整する（§6）。

### 3.2 `evaluateKnowledgeCardQualityGate(card, logCounts?)`

入力カードを変更せず、次状態と理由コードを返す。

```ts
export interface KnowledgeCardFeedbackCounts {
  helpfulCount: number; missCount: number; knownCount: number;
}
export interface KnowledgeCardQualityGateResult {
  nextStatus: KnowledgeCardStatus;
  nextMetrics: KnowledgeCardMetrics;   // effectiveScore 再計算済み
  reasons: string[];                   // 'demote_miss_rate' 等の理由コード
  countsReconciled: boolean;           // ログ基準でカウントを是正したか
  archiveCandidate: boolean;           // 報告のみ。status は変えない
  changed: boolean;                    // status か metrics が現状と違うか
}
```

判定順:

1. `archived` は不変（理由 `archived_immutable`）。カウント是正もしない。
2. カウント決定: `logCounts` が渡され、かつログ総数が1件以上ならログを正とする
   （評価POSTはログinsert後にmetrics更新するため、ずれは原則ログ側が多い）。
   ログ0件なのに metrics にカウントがある場合は、ログ欠落か手動投入か判別できない
   ため是正せず metrics を維持し、理由 `counts_drift_unexplained` を付ける。
3. 降格: `missCount >= 3` かつ `helpful/(helpful+miss) < 0.2` → `demoted`
   （理由 `demote_miss_rate`）。active / demoted どちらからでも適用。
4. 昇格: 現在 `demoted` で降格条件に当たらず、`helpfulCount >= 2` かつ
   `helpfulCount > missCount` かつ `effectiveScore >= 0.5` → `active`
   （理由 `promote_helpful_evidence`）。条件を満たさなければ demoted のまま
   （理由 `stay_demoted_insufficient_evidence`）。
   miss / known だけでは決して昇格しない（問題1の修正）。
5. 現在 `active` で降格条件に当たらなければ active 維持。
   スコア低下だけでは降格しない（小サンプルでの振動防止）。
6. アーカイブ候補: `missCount >= 5` かつ `helpfulCount === 0` のとき
   `archiveCandidate=true`。自動で `archived` にはしない
   （重複集約による archived 化は SPEC 57 §5 の別ジョブ案。ここでは報告のみ）。

### 3.3 `applyKnowledgeCardFeedback` の変更

カウント加算後、status 決定を §3.2 のゲートに委ねる（ログは渡さない）。
既存の降格挙動（miss 3件以上・helpful率20%未満で demoted）は不変。
変わるのは demoted カードへの評価時で、昇格に helpful 2件以上の根拠が要る。

### 3.4 `summarizeKnowledgeCardQuality(cards, logs)`

バッチ報告用の集計純粋関数。返すもの:

- カード総数、status 別件数
- 評価ログ総数、種別件数、`feedbackLogReady`（総数 >= 30 か）
- カードごとのゲート判定結果のうち `changed` なもの（是正・昇格・降格の内訳）
- `counts_drift_unexplained` 件数、アーカイブ候補件数

## 4. バッチ `05_PILOT/scripts/knowledge_card_quality_gate.ts`

- 既定 dry-run。書き込みは `--apply` 明示時のみ。
- `knowledge_cards` 全件（archived 含む）と `knowledge_card_feedback` 全件を
  ページング取得し、§3.4 の集計と変更案（カードID・現status→次status・
  カウント差分・理由コード）を標準出力へ出す。
- `--apply` 時は変更のあるカードだけ `metrics` / `status` / `updated_at` を更新する。
  本文系フィールドには触らない（ingest の原則と対称）。
- 環境変数: `NEXT_PUBLIC_SUPABASE_URL`（または `SUPABASE_URL`）と
  `SUPABASE_SERVICE_ROLE_KEY` が必須。anon キーへのフォールバックはしない
  （RLSで読めず、0件を「問題なし」と誤認するため。未設定時は手順を出して終了）。
- `.env.local` があれば読む（既存スクリプトの慣行）。
- 日次ワークフローへの相乗りは本作業では行わない（ワークフロー変更権限なし。
  週次程度の手動実行か、相乗り可否は親・本人が判断）。

## 5. オーバーレイ軽量取得

### 5.1 API `GET /api/knowledge-cards?view=overlay&championId=X&limit=N`

- `view=overlay` のときだけ軽量形を返す。従来形（`view` なし）は無変更。
- 対象は `status='active'` のみ。`championId` 指定時はそのチャンピオンのみ。
- 取得列は `id, champion_id, role, situation_tag, action_trigger, metrics, status`
  に絞り、応答は
  `{ cards: [{ id, championId, role, situationTag, actionTrigger, effectiveScore }] }`。
- 並びは `effectiveScore` 降順（同点は `id` 昇順で決定的）。
  `limit` は既定20・1〜100にクランプ。不正値（数値でない）は 400。
- `status` パラメータとの併用は不可（overlay は active 固定）。併用時は 400。

### 5.2 オーバーレイ画面の配線

- 自チャンピオン確定時、まず localStorage から即時選定（従来通り）、
  続けて `view=overlay&limit=1` を取得し、返ればその `actionTrigger` で置換する。
  取得失敗・0件時は localStorage 選定を維持する（キャッシュが古い可能性は
  SPEC 60 §6 の既知制限と同じ扱い）。
- チャンピオン高速切替時の競合防止にキャンセルフラグを使う（SPEC 60 §3 と同型）。
- `buildOverlayMissionLine` の `pinnedCard` 型は
  `Pick<KnowledgeCard, 'actionTrigger'> | null` に緩める（使うのは actionTrigger のみ）。

## 6. 閾値逆流調整の進め方（自動化の範囲外を明記）

- 評価ログ30件未満の間、閾値定数は変更しない。バッチ報告の
  `feedbackLogReady=false` がその根拠表示になる。
- 30件到達後は、バッチ報告（status分布・昇格/降格件数・スコア分布の元データ）を
  見て人が閾値を調整する。閾値そのものをデータから自動で書き換える仕組みは
  作らない（根拠の薄い自動調整で品質ゲートが暴れるのを防ぐ）。

## 7. テスト・検証

- `src/lib/__tests__/knowledgeCard.test.ts` に追加:
  demoted は miss/known では昇格しない、helpful 2件で昇格する、
  降格条件は従来通り、archived 不変、ログ基準のカウント是正、
  ログ0件・metrics有りの drift は是正しない、アーカイブ候補は報告のみ、
  集計（30件到達判定・変更内訳）。
- 実行: `cd 05_PILOT && npx tsx --test src/lib/__tests__/knowledgeCard.test.ts`
- 型チェックは親がまとめて実施する（本作業では行わない）。
- 実DBへの `--apply` は行わない。dry-run 出力を本人が確認してから実行する。

## 8. 非対象・残件

- DBスキーマ変更、重複集約ジョブによる自動 `archived` 化（SPEC 57 §5）。
- 閾値定数の自動書き換え、日次ワークフローへの相乗り。
- ピン留め前後の再発率計測（recurrenceBefore/After は従来通り未計測）。
- `PILOT_DESIGN.md` の更新（親が統合）。
