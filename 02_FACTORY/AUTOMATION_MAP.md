# 🗺️ Sovereign OS バックグラウンド自動化マップ (AUTOMATION_MAP)

本ファイルは、Sovereign OS で稼働している全スクリプト・デーモン・Cron ジョブの「実行契機・対象・停止手順」を一覧化した可視化マップです。
「知らないところで勝手に動く」「止まっているのに気づかない」というブラックボックス化を恒久的に防ぎます。

> **2026-12-28 全面改訂**: 2026-09-30版から実態が大きく変化していたため、実ファイル（`.github/workflows/*.yml` 全27本、`04_PORTAL/vercel.json`、`05_PILOT/vercel.json`、`03_SYSTEMS/ktm_bot/wrangler.toml`、`scripts/sovereign_supervisor.py`）から機械抽出して再作成しました。
> 主な変更点：① `04_PORTAL/vercel.json` の Cron が空（`[]`）化、② `ktm_bot/wrangler.toml` が 5分統合トリガー（`*/5 * * * *`）1本へ集約、③ GitHub Actions が全27本（定期16本＋Push/手動11本）へ拡張・整理。

**この表を再検証するコマンド（PowerShell）**:
```powershell
Get-ChildItem .github\workflows\*.yml | Sort-Object Name | ForEach-Object { $l = Get-Content $_ -Encoding UTF8; "$($_.Name) | $($l | Select-String '^\s*-\s*cron:')" }
Get-Content 04_PORTAL\vercel.json; Get-Content 05_PILOT\vercel.json; Get-Content 03_SYSTEMS\ktm_bot\wrangler.toml
```

---

## 📊 1. GitHub Actions（全27本）

時刻は JST 表記。GitHub Actions の `cron:` は UTC 記述（JST = UTC + 9時間）。

### A. 定期実行あり（16本）

| ワークフロー | 頻度 (JST) | cron式 (UTC) | 主な役割 |
|---|---|---|---|
| **Edge Cloud Worker**<br>(`edge-cloud-worker.yml`) | 毎時 00分 | `0 * * * *` | `edge_tasks` に積まれたクラウド処理タスクを消化 |
| **KTM Cloud Worker**<br>(`ktm-cloud-worker.yml`) | 3時間おき (`:07`)<br>1日3回 03:30 / 11:30 / 19:30 | `7 */3 * * *`<br>`30 18,2,10 * * *` | 承認済み記事の辞典統合（`dict-sync`）および古いチャンプ動画発掘（`prospect`） |
| **YouTube Channel Monitor**<br>(`youtube-monitor.yml`) | 1日3回 08:00 / 14:00 / 20:00 | `0 23,5,11 * * *` | 登録チャンネルの新着を Atom RSS で巡回し `youtube_queue` へ起票 |
| **Riot Patch Watchdog**<br>(`patch-watchdog.yml`) | 1日2回 07:20 / 15:20 | `20 6,22 * * *` | DataDragon 最新パッチ検知・差分抽出・Discord速報 |
| **Tactics DB → Git Sync**<br>(`tactics-db-sync.yml`) | 毎日 03:30 | `30 18 * * *` | 戦術DBから Git 側バイブルへの同期 |
| **Rank Benchmark Update**<br>(`rank-benchmark-update.yml`) | 毎日 04:30 | `30 19 * * *` | 目標ランク基準ベンチマークデータの更新 |
| **SoloQ Coach Daily**<br>(`soloq-coach-daily.yml`) | 毎日 05:23 | `23 20 * * *` | 前日夜のソロQランク戦をまとめて振り返り生成 |
| **SoloQ History Sync**<br>(`soloq-history-sync.yml`) | 毎日 05:40 | `40 20 * * *` | 前日夜のソロQ履歴同期 |
| **Knowledge Auto-Approve Daily**<br>(`knowledge-auto-approve.yml`) | 毎日 06:17 | `17 21 * * *` | 条件を満たす知見記事の日次自動承認 |
| **Sovereign Sentinel**<br>(`sentinel.yml`) | 毎日 12:00（＋push） | `0 3 * * *` | 秘密鍵・APIキー漏洩検知および基幹構成チェック |
| **YouTube Champion Scout Weekly**<br>(`youtube-scout-weekly.yml`) | 毎週火・金 05:17 | `17 20 * * 1,4` | 記事不足チャンピオンの解説動画を週2回自動スカウト |
| **Knowledge Weekly Optimize**<br>(`knowledge-weekly-optimize.yml`) | 毎週日 04:17 | `17 19 * * 6` | ナレッジ最適化＋`champions_detail_map.json` 等の週次コンパイル同期 |
| **Database Backup**<br>(`db-backup.yml`) | 毎週月 03:00 | `0 18 * * 0` | Supabase `pg_dump` 週次論理バックアップ（Egress抑制） |
| **Champion Dictionary Bulk Update**<br>(`champ-dict-update.yml`) | 毎週月 03:00 | `0 18 * * 0` | チャンピオン辞典の一括更新 |
| **Champion Lane Role Update**<br>(`lane-role-update.yml`) | 毎週水 03:00 | `0 18 * * 2` | チャンピオンのレーン適性データ更新 |
| **Riot Jungle Timing Update**<br>(`riot-jungle-timing-update.yml`) | 毎週金 03:00 | `0 18 * * 4` | ジャングル周回タイミング実測データ更新 |

### B. Push トリガー（3本）

| ワークフロー | 契機 | 主な役割 |
|---|---|---|
| **CI** (`ci.yml`) | push / PR | `04_PORTAL` / `05_PILOT` / `ktm_bot` の型チェック・ビルド・テスト・`check:shared` |
| **KTM Bot Deploy** (`ktm-bot-deploy.yml`) | push (`ktm_bot/**`) / 手動 | Cloudflare Workers へ自動デプロイ |
| **Supabase Migrations** (`migrate.yml`) | push / 手動 | Supabase マイグレーション適用 |

### C. 手動実行 (`workflow_dispatch`) のみ（8本）

| ワークフロー | 役割・備考 |
|---|---|
| `absorber.yml` | 字幕なしエラー動画の Whisper 救済 |
| `health-report.yml` | 本番ヘルスレポート（手動点検用） |
| `smoke-test.yml` | 本番スモークテスト（手動点検用） |
| `soloq-coach-poll.yml` | ソロQコーチ手動ポーリング（定期は `soloq-coach-daily.yml` へ移行済み） |
| `onboarding-intro-watcher.yml` | 新メンバー自己紹介監視の緊急手動実行（定期は Cloudflare Worker 5分Cron へ統合済み） |
| `ktm-bot-cron-backup.yml` | Bot定期処理の手動バックアップ発火 |
| `portal-weekly-crons.yml` | 旧 Vercel Cron オフロードの手動実行用 |
| `ktm-bot-sync-oneoff.yml` | ⚠️ 一回限り用ワンオフ同期の残骸（削除候補） |

---

## ☁️ 2. Vercel Cron（`04_PORTAL` / `05_PILOT`）

- **`04_PORTAL/vercel.json`**: `regions: ["hnd1"]`, `crons: []`（**Vercel Cron は全停止済み**。GitHub Actions / Cloudflare Worker へ移行完了）
- **`05_PILOT/vercel.json`**: `regions: ["hnd1"]`（Cron設定なし）

---

## 🤖 3. Cloudflare Workers Cron（`03_SYSTEMS/ktm_bot/wrangler.toml`）

> **2026-12-24 確定構成**: Cloudflare Workers Free プランの Cron 5本上限を回避するため、週末定期カスタム4枠および自己紹介監視・各種定刻ジョブを **5分間隔トリガー 1本** の相乗りディスパッチャ（`src/handlers/scheduled.js`）へ完全統合済み（残り4枠は空き）。

| cron式 | 頻度 | 役割 |
|---|---|---|
| `*/5 * * * *` | 5分おき | `intro_watch` ＋ 週末定期カスタム4枠（水12:00 / 金19:00 / 土日17:00 / 土日20:00）＋ 各種定刻相乗りジョブ（`bot_cron_runs` で当日冪等制御） |

---

## 💻 4. ローカル常駐プロセス（PC起動時のみ稼働）

統合スーパバイザー（[`scripts/sovereign_supervisor.py`](file:///d:/my_work/scripts/sovereign_supervisor.py)）が以下の常駐サービスを死活監視・自動再起動します（2026-12-28 より `logs/supervisor.log` は 5MB 上限・最大2世代で自動ローテーション）。

| サービス | 実体 | 主な役割 |
|---|---|---|
| **Edge Worker** | `03_SYSTEMS/v2_CORE/edge_worker_daemon.py` | ローカルGPU/Whisper を使った YouTube 動画解析・再解析ワーカー |
| **Match Watcher** | `scripts/ktm_match_watcher.mjs` | LoLカスタム試合リザルト自動記録ワーカー |
| **HUD Overlay** | `03_SYSTEMS/v2_CORE/_LOL/overlay/run_overlay.py`（v3移行候補：`run_webview_hud.py`） | ゲーム内支援透過HUD（ステルス待機モード） |

---

## 🔍 トラブルシューティング ＆ 緊急停止

1. **YouTube キューの異常積載を止めたい時**:
   - `python scripts/clean_youtube_queue.py --dry-run` で確認 → `--close-unwanted` で一括クローズ。
2. **GitHub Actions の定期実行を止めたい時**:
   - GitHub リポジトリ ➔ `Actions` タブ ➔ 対象ワークフロー ➔ `...` ➔ `Disable workflow`。
3. **ローカル常駐プロセスを止めたい時**:
   - `stop_supervisor.bat` を実行、または PowerShell で `Get-Process python*, node` を確認して停止。
