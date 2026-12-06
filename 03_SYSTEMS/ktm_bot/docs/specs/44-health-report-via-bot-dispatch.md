# Bot 指示文44：Daily Health Report の起動を Bot 相乗り（workflow_dispatch）に移す

- 起案：2026-12-07（Muse）
- 対象：`03_SYSTEMS/ktm_bot/src/handlers/scheduled.js`（＋テスト）、`.github/workflows/health-report.yml`（schedule 削除は検証後の別ステップ）
- 前例：Pilot 指示文44（coach_daily 相乗り）、Bot 指示文38（intro_watch）、Bot 指示文43（pilot_digest_dm 相乗り）

## 目的

Daily Health Report（定刻 06:30 JST）の起動を GitHub Actions のスケジューラから切り離し、Bot の Cloudflare Cron（`*/5` intro_watch への相乗り）から GitHub API の `workflow_dispatch` で起動する。手動実行はスケジューラ遅延の対象外なので、定刻どおりに走るようになる。

## 現状の問題（実測、2026-12-07 確認）

- GitHub スケジューラの遅延が常態化している。Daily Health Report（workflow id 374620575、cron `30 21 * * *` UTC = 06:30 JST）の直近実行：
  - #66：2026-12-04 06:07 JST（ほぼ定刻）
  - #67：2026-12-04 19:46 JST
  - #68：2026-12-05 11:59 JST（約5時間半遅れ）
  - #69：2026-12-06 11:37 JST（約5時間遅れ）
- SoloQ Coach Daily でも同じ遅延（5〜14時間）が起きており、そちらは Pilot 指示文44 で Bot 相乗りに移行済み。
- レポート自体は毎回成功している。問題は「朝に届かない」ことだけ。
- Cloudflare Workers Free の Cron Triggers はアカウント全体で5本が上限で、Bot はすでに5本使用中。新しいトリガーは追加できないため、既存の `*/5` に相乗りする（coach_daily / pilot_digest_dm と同じ方式）。

## やること

### 1. Bot に health_report_dispatch ジョブを追加（scheduled.js）

coach_daily（`runCoachDailyJob`）と同じ型で実装する。

- [ ] `*/5` の intro_watch 経路に相乗りし、JST 06:25〜06:34 の枠（`isHealthReportWindow`）の回だけ実行する。枠外は即スキップ。
- [ ] 二重実行防止：`bot_cron_runs` に当日（JST 00:00 以降）の `health_report_dispatch` レコードが既にあればスキップする。
- [ ] 実行内容は GitHub API への dispatch 1回のみ：
  - `POST https://api.github.com/repos/Kazu999-3/my_work/actions/workflows/health-report.yml/dispatches`
  - body：`{"ref":"master"}`（inputs は付けない＝dry_run / vacuum とも既定の false）
  - ヘッダー：`Authorization: Bearer ${env.GITHUB_ACTIONS_TOKEN}`、`Accept: application/vnd.github+json`、`User-Agent`（GitHub API は必須。例：`ktm-os-worker`）
  - 成功は HTTP 204。タイムアウトは30秒程度でよい（dispatch は即時応答で、レポート本体の完了は待たない）。
- [ ] 結果を `bot_cron_runs`（job 名 `health_report_dispatch`）に記録する。成功・失敗とも HTTP ステータスと `secretConfigured`（トークンが設定されていたか）を残す（coach_daily の記録方式に合わせる）。
- [ ] 失敗（非204・例外・トークン未設定）はすべて捕捉して記録し、管理者アラート（`notifyAdminError`）へ回す。intro_watch / coach_daily / pilot_digest_dm 本体を止めない。
- [ ] 手動トリガー `/trigger-scheduled?mode=health_report_dispatch` を追加する（coach_daily と同じ型。枠判定を無視して1回実行。記録は handleScheduledEvent 側の既存方式に合わせる）。
- [ ] `scheduledJobName` に mode `health_report_dispatch` の対応を追加する。

### 2. テスト

既存の dry-run / テスト方式に合わせて追加する。

- [ ] 枠判定（06:25〜06:34 の内側・外側）
- [ ] 当日レコードがある場合の重複スキップ
- [ ] 204 応答時の成功記録
- [ ] 401 等の失敗時の記録と管理者アラート
- [ ] トークン未設定時の扱い（記録＋アラート、本体を止めない）

### 3. ユーザーの手作業（エージェントは値を見ない・書かない）

実装完了後、ユーザーが次を行う。手順は DAILY_LOG か完了報告に明記すること。

1. GitHub で fine-grained PAT を作成する：対象リポジトリは `Kazu999-3/my_work` のみ、権限は Actions: Read and write（Metadata: Read は自動付与）。有効期限は未決事項を参照。
2. Cloudflare Worker「ktm-os-worker」にシークレット `GITHUB_ACTIONS_TOKEN` として設定する（ダッシュボードの Variables and Secrets、または `wrangler secret put GITHUB_ACTIONS_TOKEN`）。種別は必ず **Secret**（Variable にしない）。

### 4. 検証手順

1. シークレット設定後、手動トリガー（`mode=health_report_dispatch`）で dispatch が通り、GitHub Actions に event=workflow_dispatch の実行が現れて成功すること。その日のレポートが Discord #エラーログ に届くこと。
2. 翌朝 06:30 頃、Bot 経由で自動 dispatch され、実行開始が定刻付近であること。`bot_cron_runs` に success が記録されていること。
3. 上記2点を確認できたら、`.github/workflows/health-report.yml` の `schedule:` を削除する（別コミット可。`workflow_dispatch` は残す）。
   - 移行期間中（検証完了まで）は遅延した GitHub スケジュールも発火し、レポートが1日2回届くことがある。これは許容する（変更履歴の間引きは冪等で、二重実行しても壊れない）。

## やらないこと

- レポートの内容・`scripts/production_health_report.py` の変更
- 他のワークフロー（db-backup、soloq-history-sync 等）の移行
- トークンの値をコード・ログ・ドキュメント・コミットメッセージに書くこと
- 検証前に `health-report.yml` の `schedule:` を削除すること

## 完了条件

- [ ] 上記1・2の実装とテストが通り、CI（bot-syntax 含む）が green
- [ ] ユーザーのシークレット設定後、手動トリガー検証（検証手順1）が成功
- [ ] 翌朝の自動 dispatch（検証手順2）を確認
- [ ] `health-report.yml` の `schedule:` 削除（検証手順3）
- [ ] DAILY_LOG に記録（ユーザーの合意・指示があったこととして書かない。未検証の項目は [要検証] と明記する）

## 未決事項（エージェントが勝手に決めない）

- PAT の有効期限：推奨は1年（fine-grained PAT の上限）。期限切れ時は dispatch が 401 になり管理者アラートで気づけるが、更新手順をどこに残すか（DAILY_LOG か運用メモか）はユーザー確認。
- シークレット名 `GITHUB_ACTIONS_TOKEN` でよいか（既存の命名と衝突しないことは確認済み）。
