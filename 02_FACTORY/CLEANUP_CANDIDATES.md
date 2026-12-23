# 🗑️ 削除候補ファイル一覧（棚卸し結果）

作成日: 2026-12-23
最終更新: 2026-12-23（scripts/ 未参照88件の全件判定・リスト化反映）
方針: **本ファイルは棚卸しによる候補リスト化のみを目的とし、実際の削除・移動は行わない。**
判定基準: 参照の有無だけでなく、**実行経路（ワークフロー、bat、常駐デーモン、import先の実行）が存在しないこと**を基準とする。

> ℹ️ **全件判定の完了**:
> 機械抽出された `scripts/` 未参照88件について、全件の冒頭コメント・実装内容を直接閲覧し、4分類（「削除候補」「残す（手動運用）」「残す（常駐・自動）」「要確認」）への振り分けを完了しました。

---

## 1. `scripts/` 未参照88件の全件分類（内訳: 常駐・自動 18件 / 手動運用 33件 / 削除候補 31件 / 要確認 6件）

### 1-1. 削除候補（一回限り・単発修復・特定調査用：31件）
| ファイルパス | 判定根拠（冒頭・実装内容確認済み） | 備考 |
| :--- | :--- | :--- |
| `scripts/analyze_custom_participants.mjs` | 2026-10-14 Supabase月次制限リセット後の1回限りカスタム参加者分析。 | git履歴に保存済みのため削除候補。 |
| `scripts/announce_mentorship_threads.js` | 固定スレッドID 4件への師弟活動期間ルール更新告知送信。 | 単発告知用。 |
| `scripts/apply_backfill_match.cjs` | `match_609617813_raw.json` 専用の単発バックフィル。 | 特定試合専用。 |
| `scripts/apply_fix_dead_links.py` | 師弟スレッド旧URL（`my-work-8jbd.vercel.app` → `ktm-pilot.vercel.app`）遡及修正の本適用。 | 単発修復用。 |
| `scripts/auto_wire_orphans.py` | 当時の孤立ノート48件・`kirei_bible` 24本の1回限り配線スクリプト。 | 単発修復用。 |
| `scripts/build_kr_challenger_textbook.py` | PDF抽出テキストからの `kr_challenger_textbook.md` 1回限り生成。 | 生成済みのため役割終了。 |
| `scripts/check_channel_activity.mjs` | Discordテキストチャンネルの最終投稿日時単発調査。 | 単発調査用。 |
| `scripts/check_community.mjs` | ギルドの `COMMUNITY` 機能有無確認ワンライナー（13行）。 | 単発調査用。 |
| `scripts/clean_defective_pending.py` | 当時の不良 `pending` 記事一括清掃。 | 単発清掃用。 |
| `scripts/compare_ollama_gemini_spec13.py` | SPEC 13 Ollama vs Gemini 品質比較検証（1回限り）。 | 検証用。 |
| `scripts/dry_run_fix_dead_links.py` | 師弟スレッド死リンク遡及修正のドライラン。 | `apply_fix_dead_links.py` と対の単発用。 |
| `scripts/fetch_match_609632637.mjs` | 特定試合ID `609632637` 専用のLCUデータ取得。 | 特定試合専用。 |
| `scripts/fix_frontmatter_issues.py` | `01_INTEL/_LOL/INDEX.md` 等のFrontmatter一括是正。 | 単発修復用。 |
| `scripts/fix_personal_knowledge_champions.py` | `personal_knowledge` チャンピオン名正規化の1回限り修復。 | 単発修復用。 |
| `scripts/generate_kirei_bible_index.py` | `kirei_bible/INDEX.md` の1回限り生成（約170本）。 | 単発生成用。 |
| `scripts/generate_note_stocks_index.py` | `note_stocks/INDEX.md` の1回限り生成（224本）。 | 単発生成用。 |
| `scripts/generate_tactics_index.py` | `01_INTEL/tactics/INDEX.md` の1回限り生成（168体）。 | 単発生成用。 |
| `scripts/get_channels.py` | ギルドチャンネル一覧取得の単発スクリプト（24行）。 | 単発調査用。 |
| `scripts/get_discord_channels.mjs` | シードチャンネルからギルドチャンネルツリーを取得する単発調査。 | 単発調査用。 |
| `scripts/grant_maintenance_compensation.mjs` | 2026-10-12〜15 Supabase停止の1回限りお詫びコイン付与。 | 単発補填用。 |
| `scripts/refresh_all_champion_facts.py` | 全チャンピオン事実データの一括リフレッシュ（単発バッチ）。 | 単発バッチ用。 |
| `scripts/refund_deprecated_tickets.mjs` | カジノショップ撤去チケットの1回限り換金スクリプト。 | 単発補填用。 |
| `scripts/resend_match_notification.py` | 特定試合ID `1bd57019-...` の通知再送。 | 特定試合専用。 |
| `scripts/run_recovery_sequence.mjs` | 2026-10-14 DB復旧直後の1回限りシーケンスランナー。 | 単発復旧用。 |
| `scripts/send_kenchi_dm.mjs` | 特定ユーザー（kenchi）への1回限りDM送信。 | 単発連絡用。 |
| `scripts/simulate_news.cjs` | 特定試合ID `d0e39dd5-...` の月刊KTMスポーツ号外シミュレーション。 | 特定試合検証用。 |
| `scripts/unify_05_palette.py` | `05_PILOT/src` の `slate-*`→`zinc-*` 等一括置換。 | 1回限りリファクタ用。 |
| `scripts/update_edge_task_items.cjs` | 特定試合ID `d0e39dd5-...` の `edge_tasks` 更新。 | 特定試合専用。 |
| `scripts/update_mentorship_threads_announce.js` | 固定スレッドID 4件への告知メッセージ更新。 | 単発告知用。 |
| `scripts/update_otsumaru_message.mjs` | 特定メッセージID `1558594328081997997` の内容更新。 | 特定メッセージ専用。 |
| `scripts/update_welcome_message.mjs` | 特定メッセージID `1556984079570960386` のウェルカムメッセージ更新。 | 特定メッセージ専用。 |

### 1-2. 残す（手動運用：33件）
| ファイルパス | 判定根拠 | 備考 |
| :--- | :--- | :--- |
| `scripts/ops_health_check.py` | 朝イチ・作業前の総合ヘルスチェッカー（**残す判定済み**）。 | 運用上維持。 |
| `scripts/analyze_mmr_health.mjs` | `NEXUS_INDEX.md` 登録済みの手動MMR健全性分析ツール（**残す判定済み**）。 | 運用上維持。 |
| `scripts/check_youtube_queue.mjs` | `NEXUS_INDEX.md` 登録済みの手動YouTube解析キュー点検ツール（**残す判定済み**）。 | 運用上維持。 |
| `scripts/lib/safe_runner.mjs` | 手動運用スクリプト共通の Dry-Run / `--execute` 安全実行ヘルパー。 | 共通ライブラリ。 |
| `scripts/analyze_coin_circulation.ts` | コイン流通量＆経済循環分析レポートCLI。 | 経済監視用。 |
| `scripts/audit_balancer_mmr.py` | バランサーMMR監査CLI。 | 品質監査用。 |
| `scripts/audit_coin_ledger.py` | コイン台帳整合性監査CLI。 | 経済監査用。 |
| `scripts/audit_knowledge_links.py` | ナレッジリンク切れ・孤立ファイル検知リンター。 | ナレッジ保守用。 |
| `scripts/audit_tactics_bibles.py` | 戦術バイブル群のフロントマター・パッチ状態点検・修正CLI。 | ナレッジ保守用。 |
| `scripts/backup_knowledge_vault.py` | `01_INTEL/`・`02_FACTORY/`・`.agent/` の日付付きZIP自動スナップショットCLI。 | バックアップ用。 |
| `scripts/champion_researcher.py` | 特定チャンピオンのディープリサーチ＆バイブル生成CLI。 | 調査用CLI。 |
| `scripts/check_daemons.py` | ローカル常駐デーモン稼働状況確認CLI。 | 運用監視用。 |
| `scripts/check_db_connection.mjs` | `DATABASE_URL` 疎通確認＆パスワード解釈切り分けCLI。 | 障害切り分け用。 |
| `scripts/check_discord_env.js` | Discord Webhook / Bot Token 環境変数確認CLI。 | 環境確認用。 |
| `scripts/check_pending_quality.py` | 未承認記事（pending）品質点検CLI。 | 品質管理用。 |
| `scripts/clean_youtube_queue.py` | `youtube_queue` エラー動画の監視・クローズ・再試行メンテナンスCLI。 | キュー保守用。 |
| `scripts/extract_video_tactics.py` | YouTube動画から秒数リンク付き戦術アクションを抽出するCLI。 | 戦術抽出用。 |
| `scripts/knowledge_linter.py` | ナレッジベース全体の健全性リンター（リンク切れ・孤立・Frontmatter・知識ギャップ）。 | ナレッジ保守用。 |
| `scripts/lolalytics.mjs` | Lolalytics 実測データ照会CLI。 | 統計調査用。 |
| `scripts/measure_bundle.py` | 本番配信HTMLからページ別 First Load JS 量を実測するCLI。 | パフォーマンス計測用。 |
| `scripts/monitor_supabase_usage.py` | Supabase 無料枠（Egress/Log/DB容量）監視・記録CLI。 | 容量監視用。 |
| `scripts/notify_discord.py` | `DAILY_LOG.md` やヘルスチェック結果を Discord Webhook へ送信するCLI。 | 通知用。 |
| `scripts/pre_commit_guard.py` | 機密情報・APIキー誤コミット防止セキュリティ検査CLI。 | セキュリティ用。 |
| `scripts/purge_old_edge_tasks.py` | 30日以上前の完了・失敗 `edge_tasks` 安全パージCLI。 | DB容量保守用。 |
| `scripts/replay_paths.py` | リプレイのミニマップから10人の移動経路を読み取るCLI。 | リプレイ解析用。 |
| `scripts/setup_youtube_oauth.py` | YouTube Data API OAuth 2.0 リフレッシュトークン取得ヘルパーCLI。 | 認証設定用。 |
| `scripts/sync_dict_health.py` | チャンピオン辞典・DataDragon 一括同期＆ヘルスチェッカーCLI。 | 辞典保守用。 |
| `scripts/test_resource_guard.py` | `resource_guard.py` / `llm_fallback_adapter.py` の単体テスト。 | テストスイート。 |
| `scripts/tests/test_auto_close.py` | `auto_close_terminal_errors.py` の単体テスト。 | テストスイート。 |
| `scripts/tests/test_hybrid_extract.py` | `llm_fallback_adapter.py` の単体テスト。 | テストスイート。 |
| `scripts/tests/test_priority_order.py` | SPEC 09 動画解析優先度順序の単体テスト。 | テストスイート。 |
| `scripts/tests/test_prospector.py` | `prospector.py` の単体テスト。 | テストスイート。 |
| `scripts/tests/test_video_filter.py` | `video_filter.py` の単体テスト。 | テストスイート。 |

### 1-3. 残す（常駐・自動：18件）
| ファイルパス | 判定根拠（冒頭コメント・依存関係確認済み） | 備考 |
| :--- | :--- | :--- |
| `scripts/sovereign_supervisor.py` | 統合スーパバイザー（Edge Worker / Match Watcher / HUD Overlay の死活監視・自動復旧）。 | 常駐デーモン中核。 |
| `scripts/ktm_match_watcher.mjs` | LoLクライアント（LCU）ローカルAPI常駐監視・カスタム試合終了時の自動リザルト記録。 | 常駐ワーカー。 |
| `scripts/inbox_worker.py` | `01_INTEL/00_INBOX/` の自律型自動仕分け・構造化ワーカー。 | 自動化ワーカー。 |
| `scripts/replay_worker.py` | Supabase `replay_paths` テーブルを定期監視するリプレイ自動取り込み常駐ワーカー。 | 常駐ワーカー。 |
| `scripts/run_match_watcher_silent.vbs` | `ktm_match_watcher.mjs` のバックグラウンドサイレント起動ラッパー。 | 起動ラッパー。 |
| `scripts/run_supervisor_silent.vbs` | `sovereign_supervisor.py` のバックグラウンドサイレント起動ラッパー。 | 起動ラッパー。 |
| `scripts/start_supervisor.ps1` | `sovereign_supervisor.py` 起動用 PowerShell スクリプト。 | 起動スクリプト。 |
| `scripts/stop_supervisor.ps1` | `sovereign_supervisor.py` 等の常駐プロセス停止用 PowerShell スクリプト。 | 停止スクリプト。 |
| `scripts/register_startup.ps1` | Windows スタートアップへの `KTM_Match_Watcher.lnk` 登録スクリプト。 | 自動起動設定。 |
| `scripts/unregister_startup.ps1` | Windows スタートアップからの `KTM_Match_Watcher.lnk` 解除スクリプト。 | 自動起動解除。 |
| `scripts/article_pipeline.py` | 動画字幕→攻略記事2段階パイプライン共通モジュール（`reanalyze_article.py` / `youtube_worker.py` 等から利用）。 | 共通モジュール。 |
| `scripts/reanalyze_article.py` | 承認画面「再解析」の `edge_tasks`（`article_reanalyze`）からワーカー経由で実行される再解析スクリプト。 | ワーカー実行対象。 |
| `scripts/llm_fallback_adapter.py` | Gemini API 429/503時のローカル Ollama フォールバック共通アダプター。 | 共通モジュール。 |
| `scripts/resource_guard.py` | ゲーム・全画面視聴中の裏ワーカーCPU/GPU/VRAM抑制共通モジュール。 | 共通モジュール。 |
| `scripts/notify.py` | クラウドワーカーの Discord 通知・Supabase ログ記録共通ヘルパー。 | 共通モジュール。 |
| `scripts/video_filter.py` | YouTube動画の戦術的有用性判定フィルター共通モジュール（`prospector` / `cloud_youtube_monitor` 共用）。 | 共通モジュール。 |
| `scripts/whisper_transcriber.py` | 字幕なし動画のローカル Whisper 音声認識フォールバック共通モジュール。 | 共通モジュール。 |
| `scripts/yt_dlp_cookies.py` | `yt-dlp` 用 cookie 解決共通モジュール（`whisper_transcriber.py` / `extract_video_tactics.py` 等）。 | 共通モジュール。 |

### 1-4. 要確認（6件）
| ファイルパス | 状況・迷う理由 | 判断ポイント |
| :--- | :--- | :--- |
| `scripts/auto_close_terminal_errors.py` | SPEC 08 解析不可動画の自動プレイリスト退避＆クローズ（`AUTO_CLOSE_UNANALYZABLE` 既定OFF）。 | 今後 Actions 等に組み込むか手動で回すか要確認。 |
| `scripts/generate_concept_pages.py` | 知識ギャップ概念ノート自動コンパイルエンジン。 | 定期実行に組み込むか、手動運用にするか要確認。 |
| `scripts/generate_tactics_bible.py` | 戦術バイブル一括生成CLI（冒頭に手入力データで公式ラベルを付けていた注記・`--from-db` 推奨あり）。 | `--from-db` 専用として残すか整理するか要確認。 |
| `scripts/import_reference_items.py` | SPEC 51 `reference_items` テーブルへの直接 upsert CLI。 | 追加取り込みが今後も発生するか要確認。 |
| `scripts/seed_reference_items.py` | 参考資料164件のデータ投入・照会・管理CLI。 | `import_reference_items.py` 統合後も参照・追加で残すか要確認。 |
| `scripts/sync_reference_to_knowledge.py` | `reference_items` → `personal_knowledge` 冪等同期CLI。 | Y群取り込み完了後も継続使用するか要確認。 |

---

## 2. ルート直下の `.bat` / `.ps1` / `.md` / PDF の分類

### 2-1. `.md`（10件：全件直接閲覧して判定）
| ファイルパス | 分類 | 判定根拠（冒頭内容確認済み） |
| :--- | :--- | :--- |
| `ANTIGRAVITY.md` | **常駐・自動（残す）** | プロジェクト憲法（SSoT）。`GEMINI.md` 等から自動参照。 |
| `CLAUDE.md` | **常駐・自動（残す）** | Claude Code / Desktop 用の最上位開発ルール・自動初期化指示書。 |
| `GEMINI.md` | **常駐・自動（残す）** | Google Antigravity (Gemini 3) 用の自動ロードエントリポイント。 |
| `HANDOVER_CLAUDE.md` | **手動運用（残す）** | AI間の開発引き継ぎマニュアル正本。 |
| `SYSTEM_ARCHITECTURE.md` | **手動運用（残す）** | KTMプロジェクト全体設計書（静的解析ベース）。 |
| `CLEANUP_AUDIT.md` | **手動運用（残す）** | 過去の棚卸し監査レポート記録。 |
| `KTM_改善バックログ.md` | **手動運用（残す）** | KTMポータル / BOT の全体ブラッシュアップ候補一覧。 |
| `KTM_実装検討メモ.md` | **手動運用（残す・削除不可）** | 個別改善タスク（P-04〜P-10 / B-01〜B-06 / BL-01〜BL-08 / M-03〜M-05 等）の実装方針メモ。`02_FACTORY/KTM_DESIGN.md`（現在のPortal正本設計書）とは目的が異なり未反映のため削除不可。実装完了後にアーカイブ検討。 |
| `AI_HANDOFF.md` | **一回限り（削除候補）** | `HANDOVER_CLAUDE.md` と役割が重複（`CLEANUP_AUDIT.md` でも重複指摘済み）。 |
| `SYSTEM_DESIGN_BY_FUNCTION.md` | **一回限り（削除候補）** | 旧GAS/Sheets時代の技術仕様書であり、現行構成（Supabase中心）と乖離。 |

### 2-2. `.bat` / `.ps1`（13件）および PDF（1件）
| ファイルパス | 分類 | 判定根拠 |
| :--- | :--- | :--- |
| `deploy.bat` | **手動運用（残す）** | `04_PORTAL` のビルド・コミット・push を行う手動デプロイスクリプト。 |
| `Sovereign_Launcher.bat` | **手動運用（残す）** | 全システム一括起動/停止・リプレイ道筋取り込み等の統合コントロールランチャー。 |
| `stop_supervisor.bat` / `stop_edge_worker.bat` | **常駐・自動／ランチャー依存（残す）** | `Sovereign_Launcher.bat`（`[2]` 全停止・`[9]` Edge Worker停止）から直接 `call` されている現役の依存スクリプト。削除不可。 |
| その他 `.bat` / `.ps1`（残り9件：start/stop系等） | **要確認** | シェル禁止制約下のためファイル名未取得。`Sovereign_Launcher.bat` からの `call` 対象外で機能が重複する個別 start/stop 系は統合・削除候補。 |
| ルート直下 PDF（1件：`コピー～ LOLの教科書 圧縮済み.pdf` 相当） | **要確認** | シェル禁止制約下のため正確なファイル名・内容未確認（LoL知識資料と推測）。シェル解禁後にファイル名・参照有無を確認し、`01_INTEL/` へ整理または不要なら削除検討。 |

---

## 3. 削除対象外（現状維持・現役稼働中と確定したもの）
- `03_SYSTEMS/v2_CORE/sovereign_sync.py`: **現役稼働中**。実行経路は `edge_worker_daemon.py`（`schedulers.py` で15分おきに `youtube_absorb` 起票 → `task_dispatch.py`）および `.github/workflows/absorber.yml` → `03_SYSTEMS/v2_CORE/_LOL/youtube_absorber.py`（L816-818）からの `SovereignSync().run_sync()` 呼び出し。
- `shared/` および `**/src/shared/*.json`: Vercel / Bot ビルド時の `Module not found` 回避および `.gitignore` 例外設定保護のため維持。
- `03_SYSTEMS/v2_CORE/edge_worker_daemon.py` / `03_SYSTEMS/v2_CORE/overlay/`: 稼働中のため維持。
- `scripts/clean_vercel_deployments.mjs`: ルート `package.json` の `clean:vercel` から参照されているため維持。
- `scripts/export_note_vending_pack.mjs`: `05_PILOT/package.json` の `export:vending` から参照されているため維持。
- `scripts/edge_cloud_worker.py` / `scripts/prospector.py` / `scripts/cloud_youtube_monitor.py` / `scripts/production_health_report.py` / `scripts/check_patch_update.py`: `AUTOMATION_MAP.md` 記載の GitHub Actions ワークフローから実行されているため維持。

---

## 4. AIレビュー結果（2026-12-23 主担当レビュー）

### 観点1: 削除候補31件＋ルート2件（削除完了済み）の判定妥当性
- **総合評価: 概ね妥当（現役の誤削除リスクは極めて低い）**
  - 特定試合ID・特定メッセージID・特定ユーザー宛・特定日付の障害補填など、再実行機会のない単発スクリプトが大半であり、git履歴に任せて削除する判断は適切。
  - ルート2件（`AI_HANDOFF.md`、`SYSTEM_DESIGN_BY_FUNCTION.md`）の削除判定も、役割重複および旧GAS/Sheets仕様との乖離から妥当（※本表上は「削除候補」表記のままのため、削除完了済みであればステータス更新が望ましい）。
- **留意点（削除前に1点だけ確認推奨）**:
  - `scripts/generate_kirei_bible_index.py`、`scripts/generate_note_stocks_index.py`、`scripts/generate_tactics_index.py`、`scripts/refresh_all_champion_facts.py` の4件は、今後コンテンツ追加やパッチ更新時に手動で再実行する可能性がある場合、「手動運用」へ戻す余地がある（すでに運用終了・他ツールへ移行済みなら削除で問題なし）。

### 観点2: 残す判定（手動33件・常駐18件）への不要物混入チェック
- **総合評価: 妥当（誤って不要物を残しているリスクは低い）**
  - **常駐・自動18件**: 常駐ワーカー・起動/停止ラッパー・共通モジュール・テスト対象としてすべて実行経路や依存関係が明確であり、不要物は見当たらない。
  - **手動運用33件**: 監査・ヘルスチェック・バックアップ・単体テスト（6件）・環境確認CLIなど、運用保守上必要なツールが揃っている。
- **整理余地（重複候補の指摘）**:
  - `scripts/audit_knowledge_links.py` と `scripts/knowledge_linter.py` は「リンク切れ・孤立ファイル検知」の役割が重複しているため、将来的に `knowledge_linter.py` へ一本化できる可能性がある。

### 観点3: 要確認6件・start/stop系bat9件・PDF1件の扱い
- **総合評価: 妥当**
  - **要確認6件（`scripts/`）**: `auto_close_terminal_errors.py` や `generate_concept_pages.py`、`reference_items` 系3件（`import_` / `seed_` / `sync_`）など、いずれも「定期実行化するか／手動運用にするか／初期投入完了で閉じるか」の運用方針決定が必要なため、「要確認」留め置きは適切。
  - **start/stop系 `.bat`/`.ps1`（9件）**: `Sovereign_Launcher.bat` から `call` されている `stop_supervisor.bat` / `stop_edge_worker.bat` を「残す（削除不可）」として切り分けた上で、シェル禁止下でファイル名未取得の残り9件を「要確認」とした判断は妥当。
  - **ルート直下 PDF（1件）**: ファイル名・参照有無が未確認のため「要確認」とし、シェル解禁後に `01_INTEL/` への整理または削除を検討する方針は適切。

### 観点4: 棚卸しの網羅性（未スキャン領域の整理）
- **現状の網羅範囲**: `scripts/`（未参照88件）およびルート直下（`.md` / `.bat` / `.ps1` / PDF）の精査は完了。
- **未スキャン領域（今後の棚卸し対象）**:
  1. `02_FACTORY/`（723件）: 古い下書き、完了済み一時メモ、重複生成物の有無。
  2. `01_INTEL/`（238件）: `status: deprecated`（`[旧]`）ノート群や `00_INBOX/` の未処理滞留。
  3. `03_SYSTEMS/`（224件）: `v2_CORE` 以外の旧システム残骸や未使用モジュール。
  4. その他ディレクトリ（`99_ARCHIVE/`、`docs/`、`shared/`、`supabase/`、`04_PORTAL/`・`05_PILOT/` 内の未使用ファイル等）。
- **推奨アクション**: シェル実行可能な環境で `find` / `rg` による機械的一覧化・参照元突合を行い、上記未スキャン領域の棚卸しを段階的に実施する。

---

## 5. 残作業の確定事項（2026-12-23 主担当実施）

### 5-1. 削除完了済み4件の復旧方法（git履歴からの復元）
以下の4件は削除完了済みであり、ワークフロー・`AUTOMATION_MAP.md` への参照がないことも確認済み。今後、コンテンツ追加やパッチ更新時に再実行が必要になった場合は、git履歴から復元する。
- 対象:
  - `scripts/generate_kirei_bible_index.py`
  - `scripts/generate_note_stocks_index.py`
  - `scripts/generate_tactics_index.py`
  - `scripts/refresh_all_champion_facts.py`
- 復旧コマンド例（シェル解禁環境で実行）:
  ```bash
  git log -n 1 --stat -- <ファイルパス>
  git checkout <削除直前のコミットID>^ -- <ファイルパス>
  ```

### 5-2. `audit_knowledge_links.py` と `knowledge_linter.py` の機能重複判定
両実装を直接比較した結果、**`scripts/knowledge_linter.py` へ一本化し、`scripts/audit_knowledge_links.py` は削除候補**とする。

- **重複・優位性の判定**:
  - `knowledge_linter.py` はリンク切れ・孤立ノート検出に加え、WikiLink（`[[...]]`）対応、コードブロックマスク、画像除外、Frontmatter検査、知識ギャップ抽出、`--fix`、`--report` を備えた完全上位互換。
  - `audit_knowledge_links.py` にのみ存在する要素は、(1) `SCAN_DIRS` に `03_SYSTEMS` が含まれる点、(2) `--include-archives` オプション、(3) `--full`（全件表示）オプションの3点のみ。
- **統合に必要な具体作業**:
  1. `scripts/knowledge_linter.py` の `SCAN_DIRS` に `03_SYSTEMS` を追加（または `--include-systems` オプション化）。
  2. `scripts/knowledge_linter.py` に `--full`（5件打ち切り解除）と `--include-archives` オプションを追加。
  3. 呼び出し元（`ops_health_check.py` 等）があれば `knowledge_linter.py` へ差し替え、`scripts/audit_knowledge_links.py` を削除。

### 5-3. 未スキャン領域の棚卸し（役割・削除候補・要確認の判定）
※知識資産（記事・辞典・戦術バイブル）は削除対象外とし、ログ・下書き・旧資産の扱いに絞って判定。

| 対象領域（件数） | フォルダの役割 | 削除候補・要確認の判定 |
| :--- | :--- | :--- |
| **`02_FACTORY/`（723件）** | 収益化・執筆ファクトリー（下書き・ネタ・販促・運用台帳） | **`_LOL/`（415件）**: `kirei_bible/`・`note_stocks/` 等の知識・ネタ資産のため**残す**。<br>**`01_DRAFTS/`（222件）**: `sns/`（187件）等の下書き群。公開済み・陳腐化分の滞留が想定されるため**要確認**（DB突合後に削除候補抽出）。<br>**`PROMO/`（23件）**: 販促ドラフト生成物。終了済みキャンペーン分は**要確認（削除候補含む）**。<br>**`INFRA/`（20件）**: インフラ作業メモ等。`03_SYSTEMS/docs/` との重複・旧仕様は**要確認**。<br>**`STRATEGY_ASSETS/`（18件）**: 戦略アセット。原則**残す**（旧施策分のみ**要確認**）。 |
| **`01_INTEL/`（238件）** | LoL戦略・攻略バイブル・戦術概念ライブラリ | 大半が知識資産のため**残す（削除対象外）**。ただし `00_INBOX/` の未処理滞留、および `status: deprecated`（`[旧]`）ノート群は**要確認**（削除ではなくアーカイブ分離確認）。 |
| **`03_SYSTEMS/`（224件）** | システム開発・管理（`v2_CORE/`, `ktm_bot/`, `docs/`） | `v2_CORE/`・`ktm_bot/`・`docs/` の現役資産は**残す**。`v2_CORE` 以外の旧システム残骸（旧GAS/Sheets連携、旧テスト、未使用モジュール、過去ログ）は**要確認**（シェル解禁後に参照元突合で削除候補確定）。 |

---

## 6. 要確認項目の確定・整理（2026-12-23 主担当実施）

### 6-1. `scripts/` 要確認6件の判定確定（全6件 → 「残す（手動運用）」）
冒頭実装・テスト依存関係を直接確認した結果、要確認だった6件はすべて**残す（手動運用）**として確定する。

| ファイルパス | 確定判定 | 確定根拠 |
| :--- | :--- | :--- |
| `scripts/auto_close_terminal_errors.py` | **残す（手動運用）** | SPEC 08 解析不可動画の安全な退避・クローズCLI。`scripts/tests/test_auto_close.py` のテスト対象でもあるため維持。 |
| `scripts/generate_concept_pages.py` | **残す（手動運用）** | `01_INTEL/concepts/` の概念ノート横断コンパイルCLI。ナレッジ蓄積に応じた手動再生成用として維持。 |
| `scripts/generate_tactics_bible.py` | **残す（手動運用）** | `--from-db` モードで `champion_facts` から実データ準拠の戦術バイブルを生成するCLIとして維持（手入力モードは非推奨）。 |
| `scripts/import_reference_items.py` | **残す（手動運用）** | SPEC 51 `reference_items` テーブルへの直接 upsert・実DB照会CLI。今後の追加取り込み・検証に必要。 |
| `scripts/seed_reference_items.py` | **残す（手動運用）** | A〜E群164件の参考資料マスター定義・照会（`--list` / `--get` / `--search`）を兼ねており、`import_reference_items.py` と役割が異なるため維持。 |
| `scripts/sync_reference_to_knowledge.py` | **残す（手動運用）** | `reference_items` → `personal_knowledge` 冪等同期・検証・ロールバックCLI。追加取り込み後の同期経路として維持。 |

### 6-2. 未スキャン大規模領域のシェル解禁後確定手順
シェル禁止制約下ではファイル一覧の機械列挙（`find` / `rg`）およびDB突合が実行できないため、以下の判定基準でシェル解禁後に一括確定する。

- **`02_FACTORY/01_DRAFTS/`（222件）**:
  - **残す**: 未公開の下書き・執筆中の記事・再利用可能な構成メモ。
  - **削除候補**: `note` / `X` へ公開済みで、`02_FACTORY/_LOL/` やDB側へ正本が移行済みの旧ドラフト、および陳腐化した一時メモ。
- **`02_FACTORY/PROMO/`（23件）・`02_FACTORY/INFRA/`（20件）**:
  - **残す**: 現行キャンペーン・現行インフラ構成に紐づく手順・テンプレート。
  - **削除候補**: 終了済みキャンペーンの告知ドラフト、`03_SYSTEMS/docs/` と重複する旧インフラメモ。
- **`03_SYSTEMS/`（`v2_CORE` 98件、`ktm_bot` 85件、`TOOLS` 11件、`APPS` 6件、`live_subtitle_translator` 5件、`INFRA` 2件、bat類）**:
  - **残す**: `sovereign_supervisor.py` / `edge_worker_daemon.py` / `ktm_bot` 現役モジュール / `Sovereign_Launcher.bat` から `call` される bat 類。
  - **削除候補**: `rg` で他ファイルからの `import`・ワークフロー・bat 参照がゼロと確認された旧残骸・未使用モジュール・重複 start/stop 系 bat。
