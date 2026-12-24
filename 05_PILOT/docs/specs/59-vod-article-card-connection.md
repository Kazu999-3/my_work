# SPEC 59: VOD解析→記事生成→Knowledge Card接続のバグ修正

- 日付: 2026-12-24
- 状態: 実装済み・未コミット（2026-12-24。単体テストとモック実行で検証済み。
  実生成・実DB取り込みでの確認は未実施。本SPECが正。`PILOT_DESIGN.md` は本作業では触らない）
- 前提: SPEC 57（facts→knowledge_cards変換・永続化）。本SPECはその接続部
  （記事生成が書く `analysis_meta` と、取り込みが読む項目）の不整合修正のみ。

## 1. 目的

VOD解析で生成した記事の facts が Knowledge Card へ1件も取り込まれていない
（`knowledge_cards` 0件）状態を解消し、新規生成記事からカードが作られるようにする。
あわせて、取り込みが0件でも「成功」に見える状態を、ログ上で分かる形にする。

## 2. 現状（調査済み原因）

1. `scripts/article_pipeline.py` の `generate_article()` は抽出結果
   （extraction）に `role` / `champion` を持っているのに、
   `analysis_meta` へどちらも書いていない。
2. `scripts/ingest_knowledge_cards.py` の `convert_fact()` は
   `analysis_meta.role` を必須とし、無ければ全 fact を「role不明」でスキップする。
   → 1と組み合わさり、全件スキップ＝カード0件になる。
3. ingest の記事取得 select が `id,source_url,analysis_meta` のみで、
   記事側 `champion` 列を取得していない。fact に `subject_champion` が無い
   （一般論）場合のフォールバック先が無い。
4. `condition` は抽出側では null 可（「無ければ null」）だが、取り込み側では
   必須。この不整合自体は品質ゲートとして維持するが、スキップ理由が
   `claim/condition/action_trigger欠落` と一括りで、どれが原因か数えられない。
5. 日次ワークフローは `continue-on-error` のため、変換0件でも成功扱いになり、
   0件に気づけない。

## 3. やること

1. **記事生成側**（`scripts/article_pipeline.py`）:
   `analysis_meta` に `role`（`extraction.get("role")`）と
   `champion`（記事の最終 `champion`。列に保存される値と一致させる）を追加する。
   抽出で取れなかった場合は null / `Unknown` のまま残し、推測で埋めない。
2. **取り込み側**（`scripts/ingest_knowledge_cards.py`）:
   - 記事取得 select に `champion` 列を追加する。
   - subject の決定順: fact の `subject_champion` →
     `analysis_meta.champion` → 記事 `champion` 列。
     ただしフォールバックは**単一チャンピオン記事のみ**
     （カンマ区切りの複数・`Unknown`・`is_multi_champion=true` では使わない。
     複数チャンプ記事の一般論 fact を特定チャンプに誤帰属させないため）。
   - スキップ理由を標準出力に内訳集計で表示する（理由ごとの件数）。
     対象 fact があるのに変換成功0件の場合は、警告として分かる行を出す。
   - `claim` / `condition` / `action_trigger` の欠落を理由として区別して数える。
3. **condition 欠落の扱い**: 捏造しない。欠落 fact は従来どおりスキップし、
   「condition欠落」として区別して数える（抽出側の null 可は変えない）。
4. **単体テスト**（`scripts/tests/` 新規）: `convert_fact` について
   roleあり（変換成功）/ roleなし（role不明スキップ）/
   championフォールバック（単一は成功・複数は使わない）/
   condition欠落（区別された理由でスキップ）を検証する。
   チャンピオン正規化はモックし、外部APIを叩かない。

## 4. やらないこと

- ワークフローファイルの変更（権限なしのため触らない。§6参照）。
- `PILOT_DESIGN.md` の変更。
- 既存記事の `analysis_meta` への role/champion 遡及補完（§6未決）。
- condition の補完・生成（捏造禁止）。抽出プロンプトの変更もしない。
- role が取れない記事の推定（チャンピオンからロールを決め打ちしない）。
- DBスキーマ変更、カードのスコア・表示側（TS）の変更。
- コミット・プッシュ（本作業の範囲外。検証後に別途判断）。

## 5. 完了条件

- [x] 新規生成記事の `analysis_meta` に `role` / `champion` が入る
      （抽出・記事化をモックした `generate_article` 実行で確認済み。
      実生成での確認は外部API実行を伴うため本作業では行わず、次回生成時に確認する）。
- [x] `convert_fact` 単体テスト（roleあり/なし、championフォールバック、
      condition欠落）が python 実行で全件パスする（10件）。
- [x] ingest 実行時の標準出力に、スキップ理由の内訳と、
      変換0件時の警告行が出る（DB取得をモックした実行で確認済み。
      実DB実行は本作業では行わない）。
- [x] 変更ファイル一覧と検証結果を報告する。

## 6. 未決事項

1. ~~**既存記事への遡及**~~ **解消済み（2026-12-25 本人決定）**: 既存記事の
   再解析はせず、**新規記事から Knowledge Card を積む**方針で確定。
   既存記事は `analysis_meta` に role が無く「role不明」でスキップされ続けるが、
   それを許容する。推定での一括補完はしない。詳細は §7.4。
2. **ワークフローの可視化要望**: 日次ワークフローの `continue-on-error` により
   変換0件でも成功扱いになる。0件時（またはスキップ率が高い時）に
   ステップを失敗表示にする／通知する等の可視化が望ましいが、
   本作業ではワークフローファイルを変更できないため、要望として記録のみ。
   対応する場合は権限のある側で、警告行の検出か終了コードの見直しを検討する。
3. condition 欠落 fact の割合が実データでどれくらいかは未測定。
   内訳表示が入った後の実測を見て、抽出プロンプト側の改善要否を判断する。

## 7. 既存記事への遡及の判定（2026-12-24 調査・追記）

§6-1 の未決について、既存記事データ（`personal_knowledge` の列と
`analysis_meta`）から role / champion を補完できるかをコード調査で判定した。
実DBの件数は未実測（下記スクリプトの dry-run で数える）。

### 7.1 調査結果

| 項目 | 残っている場所 | 判定 |
|---|---|---|
| champion | 記事 `champion` 列（タイトル照合で確定した最終値。`youtube_worker.determine_champions`） | **補完可能**。`analysis_meta.champion` が欠落・`Unknown` のとき列の値を写すのは推測ではない。既に有効値がある場合は上書きせず、列と食い違えば衝突として報告のみ |
| is_multi_champion | champion のカンマ区切り / タグ「複数チャンピオン」 | **補完可能**（欠落時のみ導出） |
| role | 専用列なし。`genre` は LoL攻略/ビルド/マクロ/その他でロール情報なし | 下記参照 |
| role（タグ） | `tags` は記事化LLMの自由タグ（最大5つ）。「ジャングル」「JG」等が完全一致で1種類だけ入っている場合がある | **候補提示のみ**。明示ラベルではあるが構造化抽出ではなく、主題ロールでなく話題を指す可能性を排除できない。既定では適用せず、dry-run 出力を本人が見て `--include-tag-role` 明示時のみ適用 |
| role（facts の category） | `analysis_meta.facts[].category` に `jungle` 等 | **補完不可**。カテゴリ分布からの推定であり、§4「推定での一括補完はしない」に反する。候補ヒントとして件数表示のみ |
| role（タイトル・本文） | キーワード出現 | **補完不可**（同上。ヒント表示のみ） |
| role（champion から） | チャンピオンの主ロール | **補完不可**（§4 で固定済み） |

補足: 対象は「承認済み・facts あり・role 欠落（または UNKNOWN）」の記事のみ。
映像解析記事（`prompt_version=video-v1`）と参考資料同期記事
（`sync_reference_to_knowledge.py`、タグに JG を含む）は facts を持たないため
対象外で、role を入れてもカードは作られない。

### 7.2 結論と進め方

1. champion / is_multi_champion は機械的に補完できる。ただし role が無い限り
   ingest は「role不明」でスキップし続けるため、これだけでは既存 facts は救えない。
2. role の一括救済は、タグ完全一致の部分集合を除き、既存データからはできない。
   残りは (a) 再解析（`reanalyze_article.py`。外部API課金＋新規版は pending で
   再承認が必要）、(b) 新規生成分から積む、のどちらか。
   → **2026-12-25 本人決定: (b) 新規分から積む**（§7.4）。
3. ~~まず `scripts/backfill_article_role_champion.py` を dry-run で実測してから
   (a)/(b) とタグ候補の採否を決める~~ → 実測を待たず (b) で確定したため不要。
   補完スクリプトは将来必要になった場合の手段として残す。

### 7.3 補完スクリプト

`scripts/backfill_article_role_champion.py`:

- 既定 dry-run。書き込みは `--apply` 明示時のみ。タグ由来 role の適用は
  `--apply --include-tag-role` の両方必須。
- 対象記事ごとに補完案（項目・値・根拠）と未解決理由を表示し、最後に集計を出す。
- 書き込みは `analysis_meta` のマージのみ（既存キーは保持）。
  補完した項目には由来を `role_source` / `champion_source` として残す。
- 単体テスト: `scripts/tests/test_backfill_article_role_champion.py`
  （外部API・DBを叩かない純粋関数のみ）。

### 7.4 本人決定（2026-12-25）

本人が「新規分からいく」と決定した。既存記事の再解析（外部API課金＋再承認）は
行わず、修正後（`analysis_meta.role/champion` 保存済み）の新規記事から
Knowledge Card を積む。既存記事が「role不明」でスキップされ続けることは許容する。
§6-1 の未決はこれで解消済み。補完スクリプト
（`scripts/backfill_article_role_champion.py`）は実行せず、手段として残す。
