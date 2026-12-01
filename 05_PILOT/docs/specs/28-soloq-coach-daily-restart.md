# Pilot 指示文28：自動振り返りの定期生成を日次1回で再開する

## 目的
2026-11-02 に Vercel 保護のため停止された試合後自動振り返りの定期生成を、負荷の小さい「日次1回」方式で再開し、振り返りが自動で貯まり続ける状態に戻す。

## ユーザー決定（2026-12-02）
- 定期生成を再開する。方式は **日次1回**（毎時には戻さない）

## 現状（2026-12-02、Muse の調査で確認）
- 生成エンドポイントは Portal 側 `GET /api/cron/soloq-coach`（my-work-8jbd.vercel.app）。認証は `Authorization: Bearer <redacted>未分析の試合（直近10試合のうち `ktm_settings.soloq_last_analyzed_match` より新しいもの）を分析し、`coach_analyses` に保存＋ポータル通知を送る
- 定期呼び出しだった Supabase pg_cron の `poll-soloq-coach` は、2026-11-02 の停止時に migration 124 で解除済み。GitHub Actions の `soloq-coach-poll.yml` は手動実行（workflow_dispatch）専用として残っている
- 最新の自動分析は 2026-10-19。以後の試合は未分析のまま（健康診断 2026-12-01 実測：最新分析 42.8日前）
- 類似の既存パターン：`soloq-history-sync.yml` が毎日 05:40 JST に GitHub Actions からエンドポイントを叩いている（シークレット `VERCEL_CRON_SECRET` を使用し、HTTPステータスと本文を検査して 200 以外は失敗扱いにする実装）

## やること
- [ ] GitHub Actions ワークフローを新設する（`soloq-history-sync.yml` と同じ流儀：`VERCEL_CRON_SECRET` を使用、レスポンスの HTTP ステータスと本文を検査し、200 以外は明示的に失敗させる）
- [ ] スケジュールは **毎日 05:10 JST に1回**、`GET https://my-work-8jbd.vercel.app/api/cron/soloq-coach` を叩く。手動実行（workflow_dispatch）も可能にする
- [ ] 分析は複数試合ぶん走り得るため、curl とジョブのタイムアウトは長めに取る（目安：10分）
- [ ] 初回実行の結果を DAILY_LOG に報告する：分析された試合数、所要時間、Vercel 側の上限（maxDuration 300秒）で打ち切られなかったか
- [ ] 既存の `soloq-coach-poll.yml` は勝手に消さない。統合・廃止が適切と考える場合は、その旨を報告して判断を仰ぐ

## やらないこと
- Supabase pg_cron の再設定（今回は GitHub Actions 方式で統一する）
- エンドポイント本体（`/api/cron/soloq-coach`、`coachPostGame`）の変更
- 毎時実行への回帰
- 10試合より古い未分析試合の遡及バックフィル（エンドポイントの仕様上、対象は直近10試合の範囲）

## 完了条件
- 新ワークフローの手動実行が1回成功し、`coach_analyses` に 2026-10-19 より新しい分析が増えていること
- 翌朝の定期実行（05:10 JST）も成功すること（健康診断の「ソロQ振り返り：最新分析」が新しい日付に更新されること）
- ユーザーの指示・合意があったかのような記述を DAILY_LOG にしないこと（根拠は本指示文とユーザー決定）
