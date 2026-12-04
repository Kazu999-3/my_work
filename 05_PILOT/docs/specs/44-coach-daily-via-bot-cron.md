# Pilot 指示文44： SoloQ Coach Daily の定期実行を KTM Bot の Cron に相乗りさせる

## 目的

試合後の自動振り返り生成（`/api/cron/soloq-coach`）の定期実行を、発火しない GitHub Actions の schedule から、実績のある KTM Bot の Cloudflare Cron（5分間隔の intro_watch）に相乗りさせる。新規の Cron Trigger は追加しない。

## 現状の問題（2026-12-04、GitHub API と公式ドキュメントで確認済み）

- `soloq-coach-daily.yml` の schedule が **2026-12-03（05:10 JST設定）・2026-12-04（05:23 JST設定、指示文43）の両日とも発火しなかった**。実行履歴は 2026-12-02 の手動 workflow_dispatch 1件のみ。時刻を変えても直らなかったため、GitHub 側スケジューラの取りこぼしと判断する。
- Cloudflare Workers Free プランの Cron Trigger 上限は **アカウント全体で5本**（公式 Limits ページ）。KTM Bot の wrangler.toml は既に5本を使い切っている（①水曜12:00 募集開始 ②金曜19:00 リマインド ③土日17:00 リマインド ④土日20:00 開催判定 ⑤`*/5` intro_watch）。**新しいトリガーは追加できない。**

## やること

- [ ] Bot `03_SYSTEMS/ktm_bot/src/handlers/scheduled.js` の intro_watch 実行パスに、時刻判定の分岐（job名 `coach_daily`）を追加する。
  - JST の現在時刻が **05:20〜05:29** の回にだけ coach_daily を試みる。
  - 二重実行防止： `bot_cron_runs` に job='coach_daily' の当日（JST日付）レコードが既にあればスキップする。試行は成功・失敗とも `bot_cron_runs` に記録する（HTTPステータスも）。
  - 呼び出し： `GET https://my-work-8jbd.vercel.app/api/cron/soloq-coach` に `Authorization: Bearer <PORTAL_CRON_SECRET>` を付けて fetch し、応答の完了を待つ。エンドポイント側の処理予算は240秒。タイムアウトや失敗の場合は失敗として記録する（エンドポイントはキュー別マーカー方式なので、翌朝の再試行で続きから再開できる）。
  - coach_daily の失敗で intro_watch 本来の処理を止めない。例外は握って記録し、既存の管理者アラート経路に回す。
- [ ] Worker シークレット `PORTAL_CRON_SECRET` を新設する。値は Portal の `CRON_SECRET`（GitHub Actions の `VERCEL_CRON_SECRET` と同じ値）。**設定はユーザーが `wrangler secret put` で行う。エージェントは値を見ない・コードや DAILY_LOG に書かない。** 設定が済むまでは呼び出しが 401 になるため、実装と設定をセットで完了条件とする。設定方法が不明な場合は勝手に進めず報告する。
- [ ] Bot の構文チェック／dry-run を通してから push する（従来ルール）。
- [ ] 翌朝の動作確認： `bot_cron_runs` の coach_daily レコードと、本番パイロットに新しい自動レビューが生成されていることを確認し、結果を DAILY_LOG に記録する。
- [ ] Bot 経由の発火が確認できたら、`.github/workflows/soloq-coach-daily.yml` から `schedule:` トリガーを外す（`workflow_dispatch` は残し、手動実行は可能にしておく）。

## やらないこと

- wrangler.toml の crons への新規トリガー追加（Free 5本上限）。
- エンドポイント `/api/cron/soloq-coach` の中身・認証方式の変更。
- intro_watch の判定基準（未処理の自己紹介の条件）の変更。
- 週間レポート cron の復活。

## 完了条件

- [ ] scheduled.js に coach_daily 分岐が入り、構文チェック／dry-run 通過。
- [ ] `PORTAL_CRON_SECRET` が設定され、呼び出しが 401 にならない。
- [ ] 翌朝05:20台に `bot_cron_runs` へ coach_daily の記録が残り、本番に新しい自動レビューが生成されている。
- [ ] GH workflow の schedule が外れ、手動 dispatch は残っている。

## 未決事項（エージェントが勝手に決めない）

- シークレット値の設定担当と手順（ユーザー操作を想定。値そのものは誰の目にも触れる場所に書かない）。
- 実行枠は 05:20〜05:29 の暫定（05:23 狙いの近似。`*/5` の刻み上、実際に発火するのは 05:20 か 05:25 の回になる。どちらで発火したかを記録に残すこと）。
