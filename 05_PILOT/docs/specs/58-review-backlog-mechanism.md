# SPEC 58: 記事承認滞留（約580件）解消の仕組み

- 日付: 2026-12-24
- 状態: 仕組み実装済み（dryRun 既定）。既存データへの承認・却下・アーカイブ実行は未実施（本人の確認後に画面から実行する）
- 対象: `05_PILOT/src/app/api/knowledge/review/route.ts`（GET / POST）、
  `05_PILOT/src/app/admin/review/page.tsx` ほか `_review/` 部品、
  `05_PILOT/src/lib/autoApproveFilter.ts`、`05_PILOT/src/lib/reviewBacklogPolicy.ts`（新規）
- 親設計書 `PILOT_DESIGN.md` への統合は親担当（本書では触らない）

## 1. 目的

承認待ち（pending）が約580件滞留している。1件ずつ手作業で処理する前に、
「安全に一括処理できるもの」「古くて価値の落ちたもの」「人が見るべきもの」を
機械的に振り分けられる仕組みを用意し、滞留を段階的に解消できるようにする。

原則:

- **dryRun 既定**: 一括系アクションは明示的に `dryRun: false` を送らない限り実行されない。
  画面は必ず dryRun の件数・内訳を表示してから、本人の確認を経て実行する。
- **行を消さない**: アーカイブは物理 DELETE ではなく `review_status='rejected'` ＋タグ付け。
  復元アクションで pending に戻せる。
- **根拠数値で判定**: 文字数・事実件数・経過日数・パッチ鮮度・triage など、
  既存の決定的判定（`articleDensity` / `patchFreshness`）の数値だけで振り分ける。
  感想ベースの自動判定はしない。
- **一覧（GET）と一括処理の対象を一致させる**: 画面に見えていない記事を
  裏で承認・アーカイブしない。

## 2. 現状（2026-12-24 調査）

- 自動承認（オートパス）は手動ボタンのみで、対象は「チャンプ確定」記事だけ。
  定期実行や自動実行はない。
- dryRun レスポンスには `skippedReasons`（除外理由の内訳）と `multiCandidates`
  （複数チャンプの自動分解候補）が入っているが、画面に表示されておらず、
  「なぜ対象が少ないのか」「複数チャンプが何件あるのか」が見えなかった。
- 却下（reject）は物理 DELETE で、戻せない。
- `auto_pass` は GET 一覧と除外条件が食い違っていた:
  - 再解析進行中（edge_tasks の pending/running）の記事を除外していない
  - 再解析版がある元記事（GET では一覧から隠れる）を除外していない
  - 削除・旧版・分解済みタグ（`SUPERSEDED_TAGS`）の除外は判定関数内のみで、
    理由の粒度が粗かった
- `evaluateAutoApproveEligibility` は密度判定の `triage`（approve/check/skip）を見ておらず、
  triage=skip（途中切れ・事実不足・旧形式の薄い記事）でも文字数と密度さえ通れば
  自動承認され得た。
- GET では本文・タイトルから検出したチャンプ（`detectedChampionsJa`）で
  「チャンプ確定」に分類される記事でも、`champion` 欄が Unknown 等だと
  `auto_pass` では除外されていた（画面の分類とオートパスの対象が不一致）。
- 並び替えに「まず見るべき順」がなく、登録順・事実数順など単一軸のみだった。

## 3. やること

### 3.1 オートパス dryRun の可視化（画面）

- `handleAutoPass` は dryRun 結果を画面のパネルに表示する:
  対象件数、パス別内訳（§3.2）、除外理由の内訳（日本語ラベル付き）、
  複数チャンプ自動分解候補（最大5件のタイトル）、サンプル記事。
- 実行はパネル内の実行ボタン → 確認ダイアログの二段構え。
  対象0件でも内訳を表示し、「なぜ0件か」が分かるようにする。

### 3.2 自動承認判定の見直し（`autoApproveFilter.ts`）

- `triage === 'skip'` を除外条件に追加（理由: `triage_skip`）。
- 第二パスを追加: 第一パス（800字以上）に届かなくても、
  **400字以上かつ事実件数（factCount）8件以上**なら対象にする。
  事実8件以上は既存 triage でも approve 判定の根拠になっている数値で、
  短くても中身が濃い記事を拾う。判定結果に `pass: 1 | 2` を付け、
  dryRun / 実行レスポンスにパス別件数（`passBreakdown`）を出す。
  画面の「800字固定」表示はパス別の説明に変える。
- `champion` 欄が無効（空・Unknown 等）でも、呼び出し側が本文検出で
  ちょうど1体に特定できたチャンプ（`resolvedChampion`）を渡せば対象にする（§3.3）。
  複数チャンプが欄に入っている場合の除外は従来どおり。

### 3.3 auto_pass の除外条件を GET と一致させる（route.ts）

- 除外（理由付きで `skippedReasons` に集計）:
  - `SUPERSEDED_TAGS`（`__DELETED__` / `__SUPERSEDED__` / `__DECOMPOSED__`）付き
  - 再解析版（pending の `reanalysis_of`）がある元記事（理由: `has_reanalysis_draft`）
  - 再解析進行中（edge_tasks `article_reanalyze` の pending/running。
    GET と同じく、タイムアウト等の再試行可能エラーで failed のものも進行中扱い。
    ただし auto_pass / auto_archive の dryRun では GET のような自動復旧の書き込みはしない）
    （理由: `reanalysis_in_progress`）
- `champion` 欄が無効な記事は、タイトル＋要約に `detectChampionsFromText` をかけ、
  **ちょうど1体だけ検出でき、複数チャンプ判定でない**場合にそのチャンプで判定する。
  条件を満たして承認する際は `champion` 欄へ検出チャンプを書き戻す
  （dryRun では書き戻し予定件数 `championWriteBackCount` とサンプルの印で示す）。
  2体以上検出された記事は対象にせず、品質条件を満たせば複数チャンプ候補に数える。
- `dryRun` 既定化: `body.dryRun === false` のときだけ実行する（画面の実行は明示送信）。

### 3.4 自動アーカイブ（`auto_archive` / `restore_archive` 新設）

- 対象: **作成から90日超** かつ（**triage=skip** または **旧パッチ**）の pending 記事。
  除外条件は §3.3 と同じ（SUPERSEDED タグ・元記事・再解析進行中）に加え、
  分割知見（`is_atomic`）とアーカイブ済みタグ付きは対象外。
- 実行内容: 行は残し、`review_status='rejected'` ＋ `__AUTO_ARCHIVED__` タグ ＋
  理由タグ（`__ARCHIVE_REASON_TRIAGE_SKIP__` / `__ARCHIVE_REASON_OLD_PATCH__`、両方なら両方）。
  物理 DELETE はしない。
- dryRun 必須（既定 dryRun、実行は `dryRun: false` 明示）:
  レスポンスに総件数、理由別内訳（skipのみ／旧パッチのみ／両方）、
  除外理由の内訳、サンプル（タイトル・経過日数・理由）を返す。
- 復元（`restore_archive`）: `__AUTO_ARCHIVED__` 付きで rejected の行だけを
  pending に戻し、アーカイブ関連タグを外す。ID指定（単体・複数）。
- 画面: 「古い記事のアーカイブ確認（dryRun）」ボタン → 件数・内訳・サンプル表示 →
  確認ダイアログ後に実行。同じパネルに ID 指定の復元欄を置く。
- 判定の純粋関数は `src/lib/reviewBacklogPolicy.ts` に置き、テストで固定する。

### 3.5 優先度ソート（GET `sort=priority`）

- triage・鮮度・経過日数の合成スコア（`reviewBacklogPolicy.computeReviewPriority`）:
  - triage: approve=300 / check=150 / skip=0
  - 鮮度（patchFreshness）: fresh=100 / moderate=50 / stale=0
  - 経過日数: `min(経過日数, 40)`（同条件なら古いものを先に。上の2軸を逆転させない上限）
- 既定ソートは変えない（`created_asc` のまま）。画面の並び替え選択肢に
  「優先度順（承認候補・鮮度・古さ）」を追加するだけ。

## 4. やらないこと

- **既存データへの実行**: 本仕組みの実装時点では、承認・却下・アーカイブを
  実データに対して実行しない。実行は本人が画面で dryRun 内訳を確認してから。
- **複数チャンプ記事の自動分解パス**: 実装が重い（分解品質ゲート・統合先の検証が要る）ため
  今回は実装しない。dryRun で候補件数とタイトルを見えるようにするまで。
  未決として §6 に残す。
- 自動実行（cron 等）での無人承認・アーカイブ。手動ボタン＋確認のまま。
- reject（物理 DELETE）の仕様変更。既存の却下動作はそのまま残し、
  アーカイブは別経路として追加する。
- `PILOT_DESIGN.md` の更新（親が統合する）。

## 5. 完了条件

- [x] 本設計書が存在し、目的・現状・やること・やらないこと・完了条件・未決を含む
- [x] オートパス dryRun の除外内訳・複数チャンプ候補・パス別件数が画面に表示される
- [x] triage=skip が自動承認から除外され、400字以上＋事実8件以上の第二パスが効く
- [x] auto_pass が GET と同じ除外（SUPERSEDED・再解析進行中・元記事）を行い、
      champion 欄無効でも1体検出できれば書き戻し付きで対象になる
- [x] auto_archive / restore_archive が dryRun 既定で動作し、行を消さずに
      rejected＋タグ化／pending 復元できる。画面に dryRun ボタンと内訳表示がある
- [x] GET `sort=priority` が triage・鮮度・経過日数の合成順になり、既定は不変
- [x] 関連する純粋関数のテストを追加・実行し、通過している
- [ ] 本人が画面で dryRun 内訳を確認し、実行可否を判断する（実装範囲外・実行フェーズ）
- [ ] 型チェック・本番表示確認（親がまとめて実施）

## 6. 未決

1. **複数チャンプ自動分解パス**（今回見送り）: `decompose_auto` を一括で回す経路。
   分解知見の品質ゲート通過率と、失敗時に元記事をどう扱うか（pending に残す／
   アーカイブ候補にするか）を実データの dryRun 候補件数を見てから決める。
2. アーカイブ閾値（90日）の妥当性: dryRun の理由別内訳を見て、
   旧パッチのみで落ちる記事が多すぎる場合は日数か条件の見直しを検討する。
3. 第二パス（400字＋事実8件）の誤承認率: 実行後の最近の自動承認一覧で
   ロールバック件数を観測し、必要なら事実件数の閾値を上げる。
4. 一括走査の上限（pending 最大1000件）: 滞留が1000件を超えたら
   GET と同じページング取得へ拡張する。現状約580件のため今回は据え置き。
5. アーカイブ済み記事の一覧・一括復元画面: 今回は ID 指定復元のみ。
   件数が増えたら `__AUTO_ARCHIVED__` で絞れる一覧を検討する。
