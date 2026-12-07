# Bot 指示文44：GitHub スケジューラ依存の定期ジョブを Bot 相乗り（workflow_dispatch）に移す

- 起案：2026-12-07（Muse）。同日、対象をヘルスレポートのみから Portal 定期ジョブ4件（週末メガ宝くじ含む）へ拡張（ユーザー指示）
- 対象：`03_SYSTEMS/ktm_bot/src/handlers/scheduled.js`（＋テスト）、`04_PORTAL/src/lib/lotteryEngine.ts`（二重抽選ガード）、`.github/workflows/health-report.yml` と `.github/workflows/portal-weekly-crons.yml`（schedule 削除は検証後の別ステップ）
- 前例：Pilot 指示文44（coach_daily 相乗り）、Bot 指示文38（intro_watch）、Bot 指示文43（pilot_digest_dm 相乗り）

## 目的

GitHub Actions のスケジューラで起動している定期ジョブ5件の起動を、Bot の Cloudflare Cron（`*/5` intro_watch への相乗り）から GitHub API の `workflow_dispatch` で行う形に移す。手動実行はスケジューラ遅延の対象外なので、定刻どおりに走るようになる。

対象ジョブ：

| job名（bot_cron_runs） | 起動先ワークフロー | inputs | 実行枠（JST） |
|---|---|---|---|
| `health_report_dispatch` | `health-report.yml` | なし | 毎日 06:25〜06:34 |
| `portal_onboarding_dispatch` | `portal-weekly-crons.yml` | `job=onboarding-daily` | 毎日 20:00〜20:09 |
| `portal_lottery_dispatch` | `portal-weekly-crons.yml` | `job=lottery` | 日曜 22:00〜22:09 |
| `portal_sync_matches_dispatch` | `portal-weekly-crons.yml` | `job=sync-matches` | 月曜 09:00〜09:09 |
| `portal_freshness_dispatch` | `portal-weekly-crons.yml` | `job=freshness-check` | 火曜 00:00〜00:09 |

定期カスタム関連（募集カード・リマインド・20:00判定）は Bot の Cloudflare Cron で動いており遅延の対象外のため、この指示文の対象に含めない。

## 現状の問題（実測、2026-12-07 確認）

- GitHub スケジューラの遅延が常態化している。
  - Daily Health Report（定刻 06:30 JST）：12/4 19:46、12/5 11:59、12/6 11:37 に実行（5〜13時間遅れ）。レポート自体は成功しているが朝に届かない。
  - Portal Scheduled Crons（workflow id 418729030）：日曜 20:00（オンボーディング）と 22:00（週末メガ宝くじ抽選）の枠が、12/7（月）未明 03:56 と 05:59 にずれ込んで実行された形跡（6〜8時間遅れ）。当選連絡が深夜〜早朝に届く状態。
  - SoloQ Coach Daily でも同じ遅延（5〜14時間）があり、そちらは Pilot 指示文44 で Bot 相乗りに移行済み。
- Cloudflare Workers Free の Cron Triggers はアカウント全体で5本が上限で、Bot はすでに5本使用中。新しいトリガーは追加できないため、既存の `*/5` に相乗りする（coach_daily / pilot_digest_dm と同じ方式）。
- **週末メガ宝くじには二重実行ガードがない**（`executeLotteryDraw`、2026-12-07 コード確認）。抽選時にチケットを消費する方式のため、遅延した GitHub スケジュールが Bot 経由の抽選の後に発火すると、2回目の抽選が走る。参加者0人なら「購入者がいなかったため全額キャリーオーバー」という誤った発表が投稿され、その間に買われたチケットがあれば意図しない抽選で消費される。移行手順とガードの両方で防ぐ（下記）。

## やること

### 1. Bot に dispatch ジョブ5件を追加（scheduled.js）

coach_daily（`runCoachDailyJob`）と同じ型で実装する。5件で共通化できる部分（dispatch 送信・記録・重複防止）はヘルパーに寄せ、ジョブ定義（job名・枠判定・ワークフロー・inputs）は表形式で持つこと。

- [ ] `*/5` の intro_watch 経路に相乗りし、上表の枠の回だけ各ジョブを実行する。枠外は即スキップ。曜日判定は JST 基準（`getJstClock` の拡張可。Cloudflare の曜日番号規約とは別物なので、JST へずらした Date の `getUTCDay` 等で判定し、テストで固定すること）。
- [ ] 二重実行防止：`bot_cron_runs` に当日（JST 00:00 以降）の同 job レコードが既にあればスキップする（週次ジョブも当日判定で足りる）。
- [ ] 実行内容は GitHub API への dispatch 1回のみ：
  - `POST https://api.github.com/repos/Kazu999-3/my_work/actions/workflows/<ワークフローファイル名>/dispatches`
  - body：`{"ref":"master"}`、inputs があるジョブは `{"ref":"master","inputs":{"job":"<値>"}}`
  - ヘッダー：`Authorization: Bearer ${env.GITHUB_ACTIONS_TOKEN}`、`Accept: application/vnd.github+json`、`User-Agent`（GitHub API は必須。例：`ktm-os-worker`）
  - 成功は HTTP 204。タイムアウトは30秒程度でよい（dispatch は即時応答で、ジョブ本体の完了は待たない）。
- [ ] 結果を `bot_cron_runs` に記録する。成功・失敗とも HTTP ステータスと `secretConfigured`（トークンが設定されていたか）を残す（coach_daily の記録方式に合わせる）。
- [ ] 失敗（非204・例外・トークン未設定）はすべて捕捉して記録し、管理者アラート（`notifyAdminError`）へ回す。intro_watch / coach_daily / pilot_digest_dm 本体を止めない。
- [ ] 手動トリガー `/trigger-scheduled?mode=<job名>` を5件分追加する（coach_daily と同じ型。枠判定を無視して1回実行。記録は handleScheduledEvent 側の既存方式に合わせる）。
- [ ] `scheduledJobName` に5件の mode 対応を追加する。

### 2. 週末メガ宝くじの二重抽選ガード（04_PORTAL/src/lib/lotteryEngine.ts）

- [ ] `executeLotteryDraw` の冒頭で、前回抽選から6日未満なら抽選せず早期リターンする（成功扱い、message にその旨。発表投稿・チケット消費はしない）。
- [ ] 前回抽選日時の保存先は既存の仕組みに合わせる（ジャックポット金庫のレコード等。新しいテーブルを作る場合は migration を含め、理由を DAILY_LOG に書く）。
- [ ] 抽選が途中で失敗した場合の復旧手段（ガードに引っかかって再抽選できない事態）をどうするか、実装時に確認して DAILY_LOG に明記する（例：保存した日時を手動で戻す）。

### 3. テスト

既存の dry-run / テスト方式に合わせて追加する。

- [ ] 枠判定5件（曜日・時刻の内側・外側。特に日曜22:00、火曜00:00 の日付境界）
- [ ] 当日レコードがある場合の重複スキップ
- [ ] 204 応答時の成功記録（inputs 付き・なし両方）
- [ ] 401 等の失敗時の記録と管理者アラート
- [ ] トークン未設定時の扱い（記録＋アラート、本体を止めない）
- [ ] 宝くじガード（6日未満で早期リターンし、発表・消費が起きないこと）

### 4. ユーザーの手作業（エージェントは値を見ない・書かない）

実装完了後、ユーザーが次を行う。手順は DAILY_LOG か完了報告に明記すること。

1. GitHub で fine-grained PAT を作成する：対象リポジトリは `Kazu999-3/my_work` のみ、権限は Actions: Read and write（Metadata: Read は自動付与）。有効期限は未決事項を参照。
2. Cloudflare Worker「ktm-os-worker」にシークレット `GITHUB_ACTIONS_TOKEN` として設定する（ダッシュボードの Variables and Secrets、または `wrangler secret put GITHUB_ACTIONS_TOKEN`）。種別は必ず **Secret**（Variable にしない）。

### 5. 検証と移行手順（順序厳守）

1. シークレット設定後、手動トリガーで `health_report_dispatch` / `portal_onboarding_dispatch` / `portal_sync_matches_dispatch` / `portal_freshness_dispatch` の4件を検証する（いつ実行しても安全なジョブのみ）。GitHub Actions に event=workflow_dispatch の実行が現れて成功すること。
   - **`portal_lottery_dispatch` の手動トリガーは本物の抽選が走るため、週の途中で検証に使わない。** 検証は最初の日曜22:00の自動 dispatch で行う。
2. 翌日、毎日ジョブ（health / onboarding）の自動 dispatch が定刻付近に発火し、`bot_cron_runs` に success が記録されることを確認する。
3. 上記を確認できたら、`health-report.yml` と `portal-weekly-crons.yml` の両方の `schedule:` を削除する（1コミットで可。`workflow_dispatch` は残す）。
   - **この削除は、Bot 経由の最初の日曜22:00抽選より前に行うこと。** 遅延した GitHub スケジュールとの二重抽選を避けるため（ガードは二重の安全策）。
   - 移行期間中（削除まで）は遅延した GitHub スケジュールも発火し、ヘルスレポートやオンボーディングが1日2回走ることがある。これは許容する（どちらも再実行で壊れない）。
4. 最初の日曜22:00、Bot 経由で抽選が dispatch され、当選発表が定刻付近に投稿されること、`bot_cron_runs` に success が記録されることを確認する。

## やらないこと

- レポート・抽選・各ジョブの内容そのものの変更（宝くじガードの追加を除く）
- 上記5件以外のワークフロー（db-backup、soloq-history-sync 等）の移行
- トークンの値をコード・ログ・ドキュメント・コミットメッセージに書くこと
- 検証手順の順序を変えること（特に、schedule 削除を検証前に行うこと、宝くじの手動トリガーを検証に使うこと）

## 完了条件

- [ ] 上記1〜3の実装とテストが通り、CI（bot-syntax 含む）が green
- [ ] ユーザーのシークレット設定後、手動トリガー検証（検証手順1、4件）が成功
- [ ] 毎日ジョブの自動 dispatch（検証手順2）を確認
- [ ] 両ワークフローの `schedule:` 削除（検証手順3、日曜22:00より前）
- [ ] 最初の日曜22:00抽選の定刻実行（検証手順4）を確認
- [ ] DAILY_LOG に記録（ユーザーの合意・指示があったこととして書かない。未検証の項目は [要検証] と明記する）

## 未決事項（エージェントが勝手に決めない）

- PAT の有効期限：推奨は1年（fine-grained PAT の上限）。期限切れ時は dispatch が 401 になり管理者アラートで気づけるが、更新手順をどこに残すか（DAILY_LOG か運用メモか）はユーザー確認。
- シークレット名 `GITHUB_ACTIONS_TOKEN` でよいか（既存の命名と衝突しないことは確認済み）。
- 宝くじガードの復旧手段（上記2の3点目）の具体策。
