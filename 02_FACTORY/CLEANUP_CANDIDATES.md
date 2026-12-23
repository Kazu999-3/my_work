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

---

## 7. 要確認フォルダの判定結果（2026-12-23 主担当実施・範囲限定）

機械抽出済みの内訳およびサンプルファイルの直接閲覧に基づき、4領域の判定結果を確定する（移動・削除は未実施）。

| 対象領域 | 判定 | 判定根拠・確認事実 |
| :--- | :--- | :--- |
| **`02_FACTORY/01_DRAFTS/note/`**（29件） | **残す（公開済み正本＋下書き）** | `profile_intro.md` や `zyra_jg_guide.md` 等は `status: published` かつ実績メタデータ付きで保存されており、公開済み記事のローカル正本アーカイブおよび執筆中下書きとして価値がある。 |
| **`02_FACTORY/01_DRAFTS/sns/`**（192件） | **削除候補（エラー生成物・旧パッチ自動生成物）** | `INDEX.md`（187件記載）およびサンプル（`ai_promo_sovereign_draft_26.9.1_Anivia_Top.md`、`26.10.1_Bel'Veth_Jungle.md`）を直接確認した結果、「プロモーション案の生成に失敗いたしました。」「分析中に一時的なエラーが発生した。」といったエラー文言のみの失敗ファイルが混在し、かつ旧パッチ（26.9〜26.10等）の自動生成SNS下書きが大半を占めるため。 |
| **`02_FACTORY/PROMO/THREADS/`**（`ai_promo_sovereign_draft_*` 大半） | **削除候補（エラー生成物・旧パッチ生成物）** | `ai_promo_sovereign_draft_26.8.1_Aatrox_Jungle.md` はエラー1行のみ。`26.9.1_Ahri_Mid.md` 等も旧パッチ（26.8〜26.9）の自動生成プロモであり、現行運用では役目を終えている。 |
| **`02_FACTORY/PROMO/SOCIAL/`（3件）・`FUNNELS/`（1件）** | **残す（設計・型資産）** | `OLE_PRO_BETA_PROMO.md` や `Lillia_Q2_Funnel.md` はファネル設計・フックの型として再利用価値が高いため維持。 |
| **`02_FACTORY/INFRA/sns_assets/`**（`recycled_sovereign_draft_*` 12件） | **削除候補（旧SNSドラフト残骸）** | `01_DRAFTS/sns/` と同系統のリサイクルSNS下書きであり、インフラ資産ではない旧生成物のため削除候補。 |
| **`02_FACTORY/INFRA/`**（SQLスキーマ4件・`imperial_assets` 画像2件・`assets` 2件） | **要確認（重複・参照確認待ち）** | SQLスキーマは `supabase/` 等との重複・現行DBとの差分確認が必要。画像・`assets` はシェル解禁後に `rg` でポータル・記事からの参照有無を確認し、未参照なら削除候補とする。 |
| **`03_SYSTEMS/`**（`v2_CORE` 98件、`ktm_bot` 85件） | **残す（現役コア）** | 現行のコアシステム（`sovereign_sync.py`, `edge_worker_daemon.py` 等）および Discord Bot 本体のため維持。 |
| **`03_SYSTEMS/`**（`TOOLS` 11件、`APPS` 6件、`live_subtitle_translator` 5件、`INFRA` 2件、bat類） | **要確認（旧残骸切り分け待ち）** | シェル禁止制約下のため全件の `import`・ワークフロー・`Sovereign_Launcher.bat` からの `call` 突合が未実施。シェル解禁後に `rg` で参照元ゼロと確認されたものを削除候補へ確定する。 |

---

## 8. 棚卸し要確認の最終判定（2026-12-23 主担当実施・範囲限定）

### 8-1. `02_FACTORY/INFRA/`（SQL4件・画像2件・assets 2件）
| ファイルパス | 判定 | 判定根拠・理由 |
| :--- | :--- | :--- |
| `02_FACTORY/INFRA/agent_prompts_schema.sql`<br>`02_FACTORY/INFRA/edge_tasks_schema.sql`<br>`02_FACTORY/INFRA/genetic_ab_test_schema.sql`<br>`02_FACTORY/INFRA/prompts_migration_v6.sql` | **要確認** | 初期DB構築時のスキーマ・マイグレーションSQL。シェル禁止下で `supabase/` 配下との重複突合が未実施のため、重複確認後に削除候補化または残す判定を確定する。 |
| `02_FACTORY/INFRA/imperial_assets/`（画像2件）<br>`02_FACTORY/INFRA/assets/Ahri.md` | **要確認** | `Ahri.md` はバイナリ形式（2177 bytes）。記事・ポータルからの参照有無をシェル解禁後に確認し、未参照なら削除候補とする。 |
| `02_FACTORY/INFRA/assets/NOTE_DRAFTS/26.07.md` | **削除候補** | パッチ26.07（2026-04-02）の旧メタサマリー下書きであり、現行運用では役割終了のため。 |

### 8-2. `03_SYSTEMS/TOOLS/`（11件：冒頭直接閲覧により判定）
| ファイルパス | 判定 | 判定根拠 |
| :--- | :--- | :--- |
| `03_SYSTEMS/TOOLS/check_discord_commands.py` | **残す** | Guild/Global の Discord スラッシュコマンド確認CLI（手動運用）。 |
| `03_SYSTEMS/TOOLS/list_channels.js` | **残す** | ギルドチャンネル一覧取得CLI（手動運用）。 |
| `03_SYSTEMS/TOOLS/list_discord_commands.js` | **残す** | Discord コマンド一覧確認CLI（手動運用）。 |
| `03_SYSTEMS/TOOLS/register_portal_commands.js` | **残す** | KTM Bot スラッシュコマンド登録CLI（手動運用・2026-10-19更新）。 |
| `03_SYSTEMS/TOOLS/unregister_discord_commands.mjs` | **残す** | Discord 幽霊コマンド登録解除CLI（手動運用・2026-09-29新設）。 |
| `03_SYSTEMS/TOOLS/post_ktm_announcement.py` | **残す** | 水曜日21時 KTM イベント告知 Webhook 投稿スクリプト（定期イベント用）。 |
| `03_SYSTEMS/TOOLS/fix_yt_titles.py` | **削除候補** | 既存 `kirei_bible` 内「# YouTube Video」タイトル一括修正の単発修復スクリプト。 |
| `03_SYSTEMS/TOOLS/post_welcome_panel.js` | **削除候補** | 固定メッセージID・旧URL（`my-work-8jbd.vercel.app`）への単発ウェルカムパネル投稿用。 |
| `03_SYSTEMS/TOOLS/retrofit_multi_champions.py` | **削除候補** | 既存 `kirei_bible` の `[Champion: X]` タグ一括変換用単発マイグレーション。 |
| `03_SYSTEMS/TOOLS/rewrite_articles.py` | **削除候補** | `02_FACTORY/PRODUCTS/ARTICLES` の文体一括書き換え用単発スクリプト。 |
| `03_SYSTEMS/TOOLS/test_herald.py` | **削除候補** | `herald.announce_article` の模擬データ（旧パッチ `16.8.1`）単発接続テスト。 |

### 8-3. `03_SYSTEMS/APPS/`（6件）
| ファイルパス | 判定 | 判定根拠 |
| :--- | :--- | :--- |
| `03_SYSTEMS/APPS/AssetBundles/dlc_development_assets.manifest`<br>`03_SYSTEMS/APPS/preview.html`<br>`03_SYSTEMS/APPS/src/App.jsx`<br>`03_SYSTEMS/APPS/src/index.css`<br>`03_SYSTEMS/APPS/src/main.jsx`<br>`03_SYSTEMS/APPS/src/main_1.jsx` | **削除候補** | `04_PORTAL`（Next.js）移行前の初期ダッシュボードモックおよび AssetBundle 残骸であり、現行システムでは未使用のため。 |

### 8-4. `03_SYSTEMS/INFRA/`（2件）
| ファイルパス | 判定 | 判定根拠 |
| :--- | :--- | :--- |
| `03_SYSTEMS/INFRA/__init__.py` | **残す** | Python パッケージ初期化ファイル（`sentinel.py` 同階層）。 |
| `03_SYSTEMS/INFRA/sentinel.py` | **残す** | セキュリティ・ディレクトリ構造・構文監査を行う監視哨モジュール（`SovereignSentinel`）。 |

### 8-5. ルート `.bat` / `.ps1`（13件）および ルート PDF（1件）
| ファイルパス | 判定 | 判定根拠 |
| :--- | :--- | :--- |
| `Sovereign_Launcher.bat` | **残す** | 統合コントロールランチャー本体。 |
| `deploy.bat` | **残す** | `04_PORTAL` 手動デプロイスクリプト。 |
| `stop_supervisor.bat`<br>`stop_edge_worker.bat` | **残す** | `Sovereign_Launcher.bat`（`[2]`・`[9]`）から直接 `call` されている必須依存スクリプト。 |
| `start_all.bat` / `start_all.ps1`<br>`start_edge_worker.bat` / `start_edge_worker.ps1`<br>`start_match_watcher.bat`<br>`start_supervisor.bat`<br>`status.bat`<br>`stop_edge_worker.ps1`<br>`stop_match_watcher.bat` | **削除候補** | `Sovereign_Launcher.bat` から `call` されておらず（ランチャーは直接 `wscript.exe` / `check_daemons.py` 等を実行）、機能が重複する個別起動・停止・確認用ラッパーのため。 |
| `コピー～ LOLの教科書 圧縮済み.pdf` | **要確認** | LoL知識資料と推測されるがルート直下に未整理のまま配置されているため、内容を確認のうえ `01_INTEL/` へ移動するか、テキスト抽出済みなら削除候補とする。 |

---

## 9. 最終AIレビュー（2026-12-23 主担当実施・範囲限定）

`bat/ps1` 9件（`start_all`, `start_edge_worker`, `start_match_watcher`, `start_supervisor` 等）を「ランチャー未参照」のみで削除候補とし、本人が手動起動していた運用を見落とした事象を踏まえ、①棚卸し全体の最終レビューを実施した。

### 観点1: 削除完了済み（33件＋219件）に手動運用が混ざっていないか
- **結論: 手動運用の混入リスクは極めて低い（妥当）**
  - **`scripts/` 31件（＋ルート `.md` 2件＝33件）**: `scripts/` 31件はすべて「特定試合ID・特定メッセージID・特定ユーザー宛・特定日付の障害復旧/補填・1回限りの一括修復/移行」であり、繰り返し手動起動する運用CLIは含まれていない（手動運用33件＋要確認から確定した6件＝39件は「残す」で保護済み）。ルート2件（`AI_HANDOFF.md`, `SYSTEM_DESIGN_BY_FUNCTION.md`）も役割重複・旧GAS仕様のため手動運用資産ではない。
  - **219件（`01_DRAFTS/sns/` 192件＋`PROMO/THREADS/`＋`INFRA/sns_assets/` 12件＋`26.07.md` 等）**: エラー文言のみの失敗ファイルおよび旧パッチ（26.7〜26.10等）の自動生成SNS下書き・残骸であり、手動起動や参照の前提がない（公開済み正本アーカイブである `01_DRAFTS/note/` 29件は「残す」に分離済み）。

### 観点2: 判定基準の見直し（「参照なし」だけで削除候補にする基準の是非）
- **結論: 「参照なし」単独での削除候補判定は不十分（基準を改定する）**
  - `start_*` / `stop_*` / `status*` 等の起動・操作系ラッパーは、他スクリプトやランチャーから `call` されていなくても**本人がターミナル等から直接手動起動するエントリポイント**になり得る。
  - **今後の改定基準（3段階チェック）**:
    1. **機械的参照チェック**: `import` / ワークフロー / `package.json` / `Sovereign_Launcher.bat` からの `call` の有無。
    2. **手動エントリポイント確認ゲート**: 起動ラッパーや汎用CLIは、参照がゼロでも即「削除候補」にせず、**本人が手動起動・手動実行していないか確認するまで「要確認」に留める**。
    3. **再実行価値の物理的消滅**: 「特定ID・特定日付・1回限りの修復・旧パッチ自動生成物・エラー残骸」のように再実行価値が明確にないもののみを「削除候補」とする。

### 観点3: 残りの要確認（SQL4件・画像2件・`Ahri.md`・PDF）の扱い
- **結論: 現状の「要確認（削除保留）」のまま、シェル解禁後・本人確認後に確定する**
  - **`02_FACTORY/INFRA/` SQL4件**: シェル解禁後に `supabase/` 配下と `diff` / `rg` で突合し、完全重複・適用済みなら削除候補、未反映なら `03_SYSTEMS/docs/` 等へ整理。
  - **`02_FACTORY/INFRA/imperial_assets/` 画像2件 ＆ `assets/Ahri.md`**: シェル解禁後に `rg` でポータル・記事からの参照有無を確認し、未参照なら削除候補。
  - **ルート直下 PDF（`コピー～ LOLの教科書 圧縮済み.pdf`）**: 本人に参照継続の有無を確認し、`01_INTEL/` へ移動またはテキスト抽出済みなら削除。

### 観点4: ①棚卸し全体の完了可否
- **結論: 条件付きで「①棚卸しフェーズ（リスト化・分類・基準見直し）は完了可」**
  - `scripts/` 未参照88件、ルート直下、`02_FACTORY/` 要確認領域、`03_SYSTEMS/`（`TOOLS`, `APPS`, `INFRA`）の精査と分類は完了し、`bat/ps1` 9件の教訓も判定基準へ反映済み。
  - 上記観点3の要確認残件、`knowledge_linter.py` への統合、および未スキャン領域（`01_INTEL/` の `00_INBOX`・`[旧]` 整理、`03_SYSTEMS/v2_CORE`・`ktm_bot`・`live_subtitle_translator` の機械突合）は**シェル解禁後の次フェーズタスク**として切り出して完了とする。
