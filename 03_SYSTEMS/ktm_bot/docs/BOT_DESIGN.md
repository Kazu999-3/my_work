---
title: "KTM Bot & Discord（03_SYSTEMS/ktm_bot）詳細設計書"
status: experimenting
source_type: empirical
published_at: 2026-12-23
captured_at: 2026-12-23
verified_at: 2026-12-23
tags: [KTM, Bot, Discord, CloudflareWorkers, Supabase, Architecture, Design, SSoT]
---

# KTM Bot & Discord（`03_SYSTEMS/ktm_bot`）詳細設計書

本書は、プロジェクト全体設計書（正本：[`KTM_DESIGN.md`](../../../02_FACTORY/KTM_DESIGN.md)）の配下に位置する **⑤ Bot & Discord（`03_SYSTEMS/ktm_bot`）の個別設計書** である。
実コード（`03_SYSTEMS/ktm_bot/wrangler.toml`・`package.json`・`src/**`、`shared/ktm_rules_copy.mjs`、`.github/workflows/ktm-bot-deploy.yml` 等、および連携先 `04_PORTAL`・`05_PILOT` の関連実装・migration 115/116）および確定台帳（[`03_SYSTEMS/docs/secrets-ledger.md`](../../docs/secrets-ledger.md)）から直接確認できた仕様のみを記載する。未確認・未確定の事項や実コード突合で検知した不整合は推測で補完せず、すべて「8. 未決事項」へ集約する。

> **更新ルール**: コマンド・ボタン・Modal・Cron・連携API・決定事項を変更した場合は、必ず実コードと突合して本書を更新し、全体構成や決定事項に影響する変更は [`KTM_DESIGN.md`](../../../02_FACTORY/KTM_DESIGN.md) へも同期する。

---

## 1. 概要（役割、技術構成、デプロイ、cron一覧）

### 1.1 位置づけと役割

- **上位正本**: [`02_FACTORY/KTM_DESIGN.md`](../../../02_FACTORY/KTM_DESIGN.md)（プロジェクト全体設計書）
- **対象コミュニティ**: Discord サーバー **KTM LoL部**（`GUILD_ID: 1485636149379858567`、メンバー98名・うちゴールド以下55名）
- **最上位KPIへの貢献**: 中初級者（ゴールド以下）の離脱防止・定着を支える **コミュニティのフロントエンド（入口・通知・点呼・募集基盤）**。
- **主な責務**:
  1. **週末定期カスタム運用**: 土日 21:00〜 の定期カスタム募集カード（土曜・日曜の2枚分離）の自動投稿、参加・辞退・スタイル切替・気になる通知、中間リマインド、当日 20:00 の開催可否判定と代替導線、月曜朝の自動締切。
  2. **都度募集運用**: `#募集` チャンネルの入口パネル・プリセット募集・`/recruit` スマート入力・募集カード操作・満員成立時のコイン報酬連携・3時間経過の自動消灯。
  3. **オンボーディング ＆ ロール操作**: `/welcome` パネル（通知ロール・プレイスタイル6種トグル・参加登録ボタン＋Modal）、および5分間隔の `#📝自己紹介` 監視による自動登録トリガー。
  4. **戦績・経済・師弟のDiscord入口**: `/stats`・`/ranking`・`/coins`・`/casino`・`/tip`、師弟（教えて先輩）の登録・引き受け・シークレットお見合い便回答、カジノ勝敗ベット。
  5. **定刻オーケストレーション**: Cloudflare Workers の正確な Cron を起点に、Portal の SoloQ Coach Daily・Pilot 毎朝ダイジェストDM・GitHub Actions 定期ワークフロー5本を相乗りで定刻起動する。

### 1.2 技術構成と対象Discordリソース

| 項目 | 仕様・実測値 | 出典ファイル |
| :--- | :--- | :--- |
| **実行基盤** | Cloudflare Workers（Worker名: **`ktm-os-worker`** / パッケージ名: `ktm-sovereign-worker` v3.0.0） | `wrangler.toml`, `package.json` |
| **エントリ / 仕様** | `src/index.js`（ES Modules、`"type": "module"`、`compatibility_date = "2024-04-17"`） | `wrangler.toml`, `package.json` |
| **ランタイム依存** | **外部ランタイムライブラリゼロ**（Web標準 `fetch` / `crypto.subtle` Ed25519 のみ使用）。開発依存は `wrangler ^4.120.0`（Node.js 22以上必須） | `package.json`, `src/utils/security.js` |
| **共有正本ファイル** | `shared/ktm_rules_copy.mjs`（帯境界MMR 1450・ルール文面正本）、`04_PORTAL/src/shared/ktm_tiers.json`（MMR⇔ランク変換表） | `src/ui/embeds.js`, `src/utils/ktmRank.js` |
| **CFストレージ** | **KV / D1 / R2 / Durable Objects は未使用**（`wrangler.toml` バインディングなし）。永続化は Supabase PostgREST に集約 | `wrangler.toml`, `src/utils/supabase.js` |
| **サブリクエスト対策** | Workers Free プランの上限（50サブリクエスト/実行）に備え、1回の定期実行で操作する旧カード枚数を `MAX_CARDS_PER_RUN = 4` に制限 | `src/handlers/jobs/periodicCards.js` |

#### Discord サーバー定数マップ（`src/config.js` 実コード準拠）

| 定数名 | ID / 値 | 用途 |
| :--- | :--- | :--- |
| `GUILD_ID` | `1485636149379858567` | KTM LoL部 サーバーID |
| `PERIODIC_RECRUIT_CHANNEL_ID` / `MATCH_CHANNEL_ID` | `1528646515533287497` | 週末定期カスタム募集・リマインド・20:00判定専用チャンネル |
| `RECRUIT_CHANNEL_ID` | `1485995531434987541` | `#募集`（都度募集カード・末尾入口パネル） |
| `INTRO_CHANNEL_ID` | `1485646578621616209` | `#📝自己紹介`（`intro_watch` 監視対象） |
| `STATS_CHANNEL_ID` | `1489910822368186468` | `/stats` 戦績板の出力先 |
| `CUSTOM_VC_CHANNEL_ID` | `1485636150725972104` | `🟦 TEAM-BLUE` カスタムVC |
| `ERROR_LOG_CHANNEL_ID` | `1550118540038774865` | システム例外アラート送信先（`ADMIN_WEBHOOK_URL` 未設定時） |
| `NOTIFICATION_ROLE_ID` | `1513531261950492833` | 募集通知ロール（ON/OFFトグルおよびメンション対象） |
| `LOWBAND_CHAT_CHANNEL_ID` | `""`（未設定） | 初中級チャット仮押さえアンケート投稿先（設定時に水曜自動投稿が有効化） |
| `PORTAL_URL` | `https://my-work-8jbd.vercel.app` | Portal API 接続先既定値（`env.PORTAL_API_URL \|\| env.LOCAL_API_URL` 優先） |
| `PILOT_URL` | `https://ktm-pilot.vercel.app` | Pilot API 接続先既定値（`env.PILOT_API_URL` 優先） |

#### 全体アーキテクチャ図

```mermaid
flowchart LR
    Discord["Discord サーバー (KTM LoL部)"]
    Worker["Cloudflare Workers: ktm-os-worker (src/index.js)"]
    Supabase[("Supabase PostgreSQL (PostgREST / pg_cron)")]
    Portal["Portal: 04_PORTAL (my-work-8jbd.vercel.app)"]
    Pilot["Pilot: 05_PILOT (ktm-pilot.vercel.app)"]
    GHA["GitHub Actions (Kazu999-3/my_work)"]

    Discord <-->|"Interactions POST (Ed25519検証) / REST API v10"| Worker
    Worker <-->|"Service Role Key (台帳・設定・実行履歴)"| Supabase
    Worker -->|"X-Bot-Secret / CRON_SECRET"| Portal
    Worker -->|"x-digest-secret (毎朝ダイジェスト取得)"| Pilot
    Worker -->|"workflow_dispatch (GITHUB_ACTIONS_TOKEN)"| GHA
    Supabase -->|"pg_cron 保険/見張り (CRON_SECRET)"| Portal
    Portal -->|"BOT_TRIGGER_KEY (/trigger-scheduled)"| Worker
```

### 1.3 `src/` 配下ファイル責務マップ（全38ファイル）

`03_SYSTEMS/ktm_bot/src/` 配下の全モジュールと単一責務の対応表。

| 層・ディレクトリ | ファイルパス（`03_SYSTEMS/ktm_bot` 起点） | 主な責務 |
| :--- | :--- | :--- |
| **エントリ / 設定** | `src/index.js` | Worker エントリ（`fetch` / `scheduled`）、管理HTTPエンドポイント6本、Ed25519署名検証、Interaction 振り分け、`normalizeEnv` |
| | `src/config.js` | Discord ID群（サーバー・チャンネル・ロール・オーナー）・Portal / Pilot 既定URL定義、`getPortalUrl()` |
| **コマンド / 入口ハンドラ**<br>(`src/handlers/`) | `src/handlers/commands.js` | コア5コマンド（`/recruit`, `/stats`, `/lane`, `/ign`, `/welcome`）処理（※未配線 `handleRolesCommand` 残存） |
| | `src/handlers/ranking.js` | `/ranking` リーダーボード（最多勝利・最高勝率・最多参戦）集計および Embed 応答 |
| | `src/handlers/bet.js` | コイン・カジノ3コマンド（`/coins`, `/casino`, `/tip`）および勝敗ベット（`bet_team:*` / `bet_modal:*`） |
| | `src/handlers/onboarding.js` | `/welcome` Row 3 簡易参加登録ボタン・Modal 送信（`onboarding_open_modal` / `onboarding_submit_modal`） |
| | `src/handlers/components.js` | Message Component（ボタン・セレクト）のセレクトID読替、7グループ順次ルーティング、`executeMentorshipClaim()` |
| | `src/handlers/modals.js` | Modal Submit 振り分け（都度募集・一括登録・IGN・レーン・管理者・師弟・募集編集） |
| | `src/handlers/lowbandPoll.js` | 初中級チャット仮押さえアンケート生成、水曜12:00自動連動、投票/確定/一斉参加ボタン処理 |
| | `src/handlers/scheduled.js` | Cron / 手動トリガー振り分け、`bot_cron_runs` 記録、`*/5` 相乗り（`coach_daily`・GitHub Actions 5本・月曜カード締切等） |
| **ボタン分割ハンドラ**<br>(`src/handlers/buttons/`) | `src/handlers/buttons/registrationMentorship.js` | 一括登録（`portal_register`）、師弟申込/引き受け、シークレットお見合い便回答、チェックイン終了ガード |
| | `src/handlers/buttons/portalBasics.js` | IGN/レーン/戦績ボタン、都度募集プリセット＆時刻選択、プレイスタイル6種ロールトグル |
| | `src/handlers/buttons/notifySubstitute.js` | 募集通知ロール（`toggle_recruit_notification`）の ON/OFF トグル |
| | `src/handlers/buttons/periodicRecruit.js` | 土日定期募集の参加/辞退/気になる通知、観戦合流、格上設定切替、合同卓感想回答、代理追加（`proxy_add_*`） |
| | `src/handlers/buttons/adminQuickActions.js` | 管理者クイック操作（勝敗修正・MMR調整/初期化・ランク同期）、旧クイック募集（`quick_recruit:*`） |
| | `src/handlers/buttons/recruitCard.js` | 都度募集カード操作（参加/ロール参加/見学/辞退/10人拡張/締切/削除/編集）、満員報酬・ラストワン促進・初参加案内 |
| **定期ジョブハンドラ**<br>(`src/handlers/jobs/`) | `src/handlers/jobs/periodicCards.js` | 水曜12:00定期募集カード2枚投稿、前回カード物理削除、`closePeriodicCard()`、旧形式移行/リセット、集計読込、リマインド自浄、本文再同期 |
| | `src/handlers/jobs/eventNotify.js` | 金19:00/土日17:00中間リマインド、土日20:00開催可否判定、合同卓繰上/見送りDM、日曜11:00翌日感想DM |
| | `src/handlers/jobs/maintenance.js` | 開始予定（または投稿）+3時間経過の都度募集自動消灯（`cleanupStaleAdhocRecruitments`）、誤クローズ復元（`reopenAdhocRecruitment`） |
| | `src/handlers/jobs/weeklyReports.js` | 個人週間レポート配信（2026-10-26 停止済み・冒頭即 `return`） |
| | `src/handlers/jobs/introWatcher.js` | `#📝自己紹介` の未処理プリチェック（`checkPendingIntros`）および Portal `/api/onboarding/process-intro` 呼出 |
| | `src/handlers/jobs/pilotDigestDm.js` | 毎日 06:00〜08:59 の Pilot 新着ダイジェスト取得およびオーナー宛てバッチ分割DM送信 |
| **サービス / UI** | `src/services/onboardingModal.js` | 参加登録ボタン・Modal ペイロード生成、入力検証（`parseOnboardingModalSubmission`）、`introWatcher` フォールバック判定 |
| | `src/ui/embeds.js` | 都度募集・`/welcome`・プレイスタイル・土日定期カスタム（`applyDayCardState` 単一経路）の Embed / Components 生成 |
| **ユーティリティ**<br>(`src/utils/`) | `src/utils/security.js` | Discord Interactions Ed25519 署名検証（Web Crypto API） |
| | `src/utils/api.js` | `fetchWithRetry()`、Discord REST 送受信、Interaction PATCH / Followup、`fetchPortalAPI()`、`sendDirectMessage()` |
| | `src/utils/supabase.js` | Supabase PostgREST 通信（`GET`/`HEAD` 指数バックオフリトライ、`fetchSupabaseAll()` ページング） |
| | `src/utils/alert.js` | システム例外アラート送信（`ADMIN_WEBHOOK_URL` 優先 → エラーログチャンネル、配送結果返却） |
| | `src/utils/discordRoles.js` | ギルドメンバーロール `PUT`/`DELETE`、プレイスタイルロール表示名定義（`PLAYSTYLE_ROLE_NAMES`） |
| | `src/utils/guildEmojis.js` | ギルドカスタム絵文字の10分インメモリキャッシュ、ランク/レーン絵文字整形 |
| | `src/utils/helpers.js` | レーン/こだわり度入力検証、`/recruit` スマート入力解析、開始時刻 JST→UTC 変換、カード埋め込みメタデータ復元 |
| | `src/utils/ktmRank.js` | `04_PORTAL/src/shared/ktm_tiers.json` ベースの MMR⇔ランク変換、代表MMR・最高レーンMMR・経験度バッジ判定 |
| | `src/utils/recruitmentStatus.js` | 週末定期カスタム単日状態計算、2帯制・案A合同卓・厳格保護判定、バナー文言生成 |
| | `src/utils/recruitmentLedger.js` | 募集台帳（`recruitment_participants` / `recruitment_interests`）CRUD、DB→表示行/メタデータ再構築、名簿＋試合履歴マージ取得 |
| | `src/utils/recruitmentAudit.js` | 募集操作監査ログ（`recruitment_activity_logs`）のベストエフォート記録 |
| | `src/utils/recruitPermission.js` | 日常運用管理者ID解決（`getAdminDiscordIds`）、`recruitments` 作成およびステータス更新（`markRecruitmentStatus`） |
| | `src/utils/recruitEntryPanel.js` | `#募集` 末尾入口パネル・プリセット/時刻選択/詳細Modal生成、都度募集カード共通投稿（`postAdhocRecruitmentCard`） |
| | `src/utils/periodicChannelTopic.js` | 定期カスタムチャンネルトピック文言生成、10分クールダウン/429回避付き同期（`syncPeriodicChannelTopic`） |

### 1.4 デプロイ・CI・管理HTTPエンドポイント

- **自動デプロイ（`.github/workflows/ktm-bot-deploy.yml`）**:
  - トリガー: **`master` ブランチへの push**（パスフィルタ `03_SYSTEMS/ktm_bot/**`）および手動 `workflow_dispatch`。
  - 手順: Node.js 22 セットアップ → `npm install` → `npx wrangler deploy`（認証: `CLOUDFLARE_API_TOKEN`）。
  - 失敗検知: デプロイ失敗時は本番Workerが旧コードで動き続け無言放置になるため、ワークフロー内で GitHub Issue「`🚨 KTM Botのデプロイが失敗しています`」を自動起票（既存Open Issueがあればコメント追記して量産を防止）。
- **CI（`.github/workflows/ci.yml` `bot-syntax` ジョブ）**:
  - `src/**/*.js` 全ファイルへ `node --check`（構文検査）を実行後、`npx wrangler deploy --dry-run --outdir=/tmp/bot_bundle` でバンドル検証を実施。
- **手元ドライラン検証**:
  - `npm run dryrun:recruitment`（`scripts/dry_run_recruitment_status.mjs`）により、土日2帯制・案A合同卓・厳格保護・DB台帳・文字数上限の不変条件を Discord 非投稿で検証可能。

#### HTTP エンドポイント一覧（`src/index.js`）

| パス | Method | 認証方式 | 主な役割 |
| :--- | :---: | :--- | :--- |
| `/` | `POST` | Discord Ed25519 署名検証 | Interactions Webhook 受信（Ping / Command / Component / Modal） |
| `/trigger-scheduled` | `GET` | `BOT_TRIGGER_KEY`（定数時間比較） | 定期ジョブの手動・`pg_cron` 保険キック（`?mode=&source=`）。全 `mode` 一覧は下表参照 |
| `/check-intro-pending` | `GET` | `BOT_TRIGGER_KEY` | `#📝自己紹介` の未処理件数プリチェック（Vercel起動要否の手動確認用） |
| `/sync-periodic-content` | 任意 | `BOT_TRIGGER_KEY` | 現行定期カスタムカードの本文・Embed・トピックを最新ロジックでサイレント再同期 |
| `/reopen-adhoc-recruit` | 任意 | `BOT_TRIGGER_KEY` | 誤って自動クローズされた未満員の都度募集カードを復元（`?message_id=` 任意） |
| `/sync-recruit-entry-panel` | 任意 | `BOT_TRIGGER_KEY` | `#募集` 末尾の募集入口パネルを旧削除＋サイレント再投稿 |
| `/sync-bot-description` | 任意 | `BOT_TRIGGER_KEY` | Discord API `PATCH /applications/@me` で Bot の About Me 説明文を更新 |

#### `/trigger-scheduled` の `mode` 一覧（`src/index.js` / `src/handlers/scheduled.js` 実コード準拠）

`GET /trigger-scheduled?mode=<mode>&source=<source>`（`source` 既定 `'manual'`、最大20文字）で指定可能な全 `mode` の挙動一覧。`selftest_alert` 以外はすべて `handleScheduledEvent({ cron: "manual", mode, source }, ...)` を経由し、親側で `bot_cron_runs` に実行履歴を記録する。

| `mode` 値 | 実行される処理 | 時刻窓・重複ガード | 備考・`bot_cron_runs` 記録 |
| :--- | :--- | :--- | :--- |
| **`selftest_alert`** | `notifyAdminError()` の配送自己診断（`src/index.js` 特別分岐） | なし（即時実行） | `handleScheduledEvent` 非経由（`bot_cron_runs` 未記録）。配送結果をプレーンテキストで HTTP 200 / 500 返却 |
| **`weekly_recruit`** | `postWeeklyRecruitment(env, { isBackupKick: true })` | チャンネル上の今週分カード有無で二重投稿防止 | 新規投稿が発生した場合、Cloudflare 本命 Cron 空振りとして管理者アラート送信 |
| **`weekly_recruit_reset`** | `resetPeriodicCards(env)` | なし（手動復旧専用） | 既存の未クローズ定期カードを全クローズし、旧形式カードから参加者を引き継いで土日カード再投稿 |
| **`weekly_recruit_migrate`** | `migrateLegacyPeriodicCards(env)` | 旧形式（土日同居）カードのみ対象 | 手動移行専用。旧1枚カードから新2枚カードへ参加者を引き継ぎ移行 |
| **`weekly_report`** | 前週末定期カードの Discord 側クローズ（最大4枚）＋`cleanupStaleAdhocRecruitments()` | `isClosedCard()` 済みスキップ | 週間レポート配信は停止済み。Discord `PATCH` のみで DB `recruitments.status` は未更新 |
| **`check_2000`** | `checkCustomStatusAt2000(env)` | 土日 19:50〜21:00 JST 枠内のみ・直近30分重複防止あり | 枠外・平日は `skipped` を記録 |
| **`intro_watch`** | **`watchPendingIntros(env)` のみ** | 未処理自己紹介0件時は Portal 呼出スキップ | **注意**: `event.cron === "manual"` のため **`*/5` 相乗りジョブ群は一切発火しない**（第1.5節参照） |
| **`coach_daily`** | `runCoachDailyJob(env, { ignoreWindow: true, skipDedupe: true, recordRun: false })` | **時刻窓・当日重複を無視して即時実行** | `bot_cron_runs` は親 `handleScheduledEvent` 側で1行記録 |
| **`pilot_digest_dm`** | `runPilotDigestDmJob(env, { ignoreWindow: true, skipDedupe: true, recordRun: false })` | **時刻窓・当日成功済・3分ロックを無視して即時実行** | `bot_cron_runs` は親 `handleScheduledEvent` 側で1行記録 |
| **`health_report_dispatch`** | `runGitHubDispatchJob`（`health-report.yml`） | **時刻窓・当日重複を無視して即時実行** | `recordRun: false`（親側記録）。HTTP 204 成功判定 |
| **`portal_onboarding_dispatch`** | `runGitHubDispatchJob`（`portal-weekly-crons.yml`, `job=onboarding-daily`） | 同上 | 同上 |
| **`portal_lottery_dispatch`** | `runGitHubDispatchJob`（`portal-weekly-crons.yml`, `job=lottery`） | 同上 | 同上 |
| **`portal_sync_matches_dispatch`** | `runGitHubDispatchJob`（`portal-weekly-crons.yml`, `job=sync-matches`） | 同上 | 同上 |
| **`portal_freshness_dispatch`** | `runGitHubDispatchJob`（`portal-weekly-crons.yml`, `job=freshness-check`） | 同上 | 同上 |
| **`event_notify`** | `sendEventUsersNotification(env, { lookaheadHours: 72 })` | 土日 21:00 以降・全枠確定・直近1時間重複はスキップ | 金曜は土日両方、土曜は土曜のみ、日曜は日曜のみ対象 |
| *(空文字 / 未定義値)* | 実行なし | — | `{ action: 'skipped', reason: '該当する処理が無い' }` を記録し HTTP 200 返却 |

> **補足**: `*/5` 相乗りジョブのうち、**日曜 11:00 合同卓翌日感想DM（`runCombinedFollowupDmJob`）には `/trigger-scheduled` 用の専用 `mode` が実装されていない**（`cleanupStaleAdhocRecruitments` は `mode=weekly_report` 経由で実行可）。

### 1.5 Cron 一覧（Cloudflare Free 5本上限 ＆ 相乗り設計）

> [!IMPORTANT]
> **Cloudflare Workers Cron の曜日体系に注意**: Cloudflare Cron の曜日フィールドは **`1=日曜〜7=土曜`** であり、標準Unix cron（`0=日曜〜6=土曜`）と1日ズレる。2026-09-21 に全5本が1日早く発火（日曜20:00判定が未発火）した再発障害を経て修正済みのため、`wrangler.toml` と `src/handlers/scheduled.js` の両方を必ず同期確認すること。

#### 本命 Cron 5本（`wrangler.toml` `[triggers] crons`）

| # | cron式（UTC / CF曜日） | 発火時刻（JST） | ジョブ名（`bot_cron_runs.job`） | 実行内容 |
| :-: | :--- | :--- | :--- | :--- |
| ① | `0 3 * * 4` | 毎週水曜 12:00 | `weekly_recruit` | 未クローズの前回定期カードを物理削除・DB `closed` 化（※`🔒 [受付終了]` 済みカードは `isClosedCard()` で除外されるため削除・DB更新されない。第8章参照）・期限切れ都度募集掃除・今週の土曜/日曜カード2枚独立投稿・トピック更新・初中級仮押さえ同期 |
| ② | `0 10 * * 6` | 毎週金曜 19:00 | `event_notify` | 土日両日分の残り枠お知らせ投稿・旧リマインドメッセージ自浄・トピック更新 |
| ③ | `0 8 * * 7,1` | 毎週土日 17:00 | `event_notify` | 当日分の残り枠お知らせ投稿（土曜の中初級不足時は「🎯 誘ってほしい」ロールへ週1回メンション）・旧リマインド自浄 |
| ④ | `0 11 * * 7,1` | 毎週土日 20:00 | `check_2000` | 当日分の開催可否判定（開催確定 / 第2戦確定 / 観戦枠依頼 / 助っ人急募 / 中止＋カード締切）、合同卓繰上・上の帯NG見送り個別DM、開催確定時の LoL ID 再描画（※観戦依頼・助っ人急募導線とカード締切に確定バグあり。第8章参照） |
| ⑤ | `*/5 * * * *` | 5分間隔 | `intro_watch`（＋相乗り群） | `#📝自己紹介` の未処理検知（未処理あり時のみ Portal `/api/onboarding/process-intro` 呼出）および下記相乗りジョブ群を実行（**Cloudflare ネイティブ Cron 発火時のみ**） |

#### ⑤ `*/5 * * * *`（`intro_watch`）への相乗りジョブ一覧（`src/handlers/scheduled.js`）

> [!IMPORTANT]
> **相乗りジョブの発火条件（`src/handlers/scheduled.js` L662）**: 下記相乗りジョブ群は `if (cronExpression.includes("*/5 * * * *"))` のガード配下に置かれているため、**Cloudflare ネイティブ Cron（`event.cron === "*/5 * * * *"`）から起動された場合のみ発火する**。手動キックや `pg_cron` 保険で `/trigger-scheduled?mode=intro_watch` を呼んだ場合は `event.cron === "manual"` となるため、`watchPendingIntros()` のみが実行され相乗りジョブ群は一切走らない。相乗りジョブを手動実行する場合は、`coach_daily`・`pilot_digest_dm`・各 `*_dispatch`・`weekly_report` を個別 `mode` で指定すること。

Cloudflare Free プランの 5本上限を維持しつつ時刻精度を担保するため、`*/5` 実行時に JST 時刻窓と `bot_cron_runs`（または `recruitment_activity_logs`）による冪等ガードで以下を相乗り実行する。各相乗り処理は失敗しても `intro_watch` 本体を止めない。

| 相乗りジョブ名 | 実行窓（JST） | 冪等制御 | 処理内容・送信先 |
| :--- | :--- | :--- | :--- |
| **`coach_daily`** | 毎日 05:20〜05:29 | `bot_cron_runs` 当日1回 | Portal `GET /api/cron/soloq-coach`（`Bearer <CRON_SECRET>`、270秒タイムアウト） |
| **`pilot_digest_dm`** | 毎日 06:00〜08:59 | 当日 `success` 済スキップ / `running` 3分ロック（失敗時は09:00まで再試行） | Pilot `GET /api/digest?date=昨日`（`x-digest-secret`）取得 → オーナー（`CONFIG.ADMIN_ID`）へDM配信 |
| **`health_report_dispatch`** | 毎日 06:25〜06:34 | `bot_cron_runs` 当日1回 | GitHub Actions `health-report.yml` を `workflow_dispatch` 起動（30秒タイムアウト） |
| **`portal_onboarding_dispatch`** | 毎日 20:00〜20:09 | `bot_cron_runs` 当日1回 | GitHub Actions `portal-weekly-crons.yml`（`job: onboarding-daily`）起動（30秒タイムアウト） |
| **`portal_lottery_dispatch`** | 毎週日曜 22:00〜22:09 | `bot_cron_runs` 当日1回 | GitHub Actions `portal-weekly-crons.yml`（`job: lottery`）起動（30秒タイムアウト） |
| **`portal_sync_matches_dispatch`** | 毎週月曜 09:00〜09:09 | `bot_cron_runs` 当日1回 | GitHub Actions `portal-weekly-crons.yml`（`job: sync-matches`）起動（30秒タイムアウト） |
| **`portal_freshness_dispatch`** | 毎週火曜 00:00〜00:09 | `bot_cron_runs` 当日1回 | GitHub Actions `portal-weekly-crons.yml`（`job: freshness-check`）起動（30秒タイムアウト） |
| **合同卓翌日感想DM**（`runCombinedFollowupDmJob`） | 毎週日曜 11:00〜11:59 | `recruitment_activity_logs`（`COMBINED_FEEDBACK_SENT`） | 前日の土曜合同卓（上位ベース）繰り上げ参加者へワンクリック感想DM送信（※`/trigger-scheduled` 専用 `mode` なし） |
| **月曜カード自動締切** | 毎週月曜 09:00〜09:09 | `isClosedCard` 判定 | 前週末の定期カスタムカードを灰色化＋ボタン無効化（旧5本目 `0 0 * * 2` 除外に伴う移設）。**※確定バグ注意**: Discord メッセージへの `PATCH`（`🔒 [受付終了]` 付与）のみ実施し **Supabase `recruitments.status` は `'closed'` へ更新しない**。さらに翌水曜12:00の `closePreviousPeriodicRecruitments()` も `isClosedCard()` で既クローズカードを除外するため、**月曜締切済みカードは翌水曜に物理削除も DB `'closed'` 化もされず残留する**（第8章参照） |
| **都度募集自動消灯**（`cleanupStaleAdhocRecruitments`） | 毎回（5分ごと） | 対象カード抽出 | 開始予定（または投稿）から3時間以上経過した未満員の都度募集をサイレント受付終了＋末尾入口パネル再投稿 |

#### 3層冗長化・監視フロー（Cloudflare 本命 × Supabase `pg_cron` 保険・見張り）

旧 GitHub Actions バックアップ（`ktm-bot-cron-backup.yml`・`onboarding-intro-watcher.yml`）は実測1〜5時間遅延のためスケジュール停止済み（手動 `workflow_dispatch` のみ残置）。現行は migration 115/116 の Supabase `pg_cron` による時間厳守の保険・見張りで保護する。

```mermaid
flowchart TD
    CF["本命: Cloudflare Cron (5本)"] -->|"実行ごとに記録"| Runs[("Supabase: bot_cron_runs")]
    PGBackup["保険: Supabase pg_cron (予定+7〜15分 / cron_bot_backup)"] -->|"running/success有無を確認"| Runs
    PGBackup -->|"未実行・error時のみ起動"| PortalBackup["Portal: /api/cron/bot-backup"]
    PortalBackup -->|"source=pg_cron"| Trigger["Bot: /trigger-scheduled"]
    Trigger --> Runs

    PGWatch["見張り: Supabase pg_cron (予定+35〜40分 / cron_bot_watch)"] -->|"success未達・エラー文言を検査"| Runs
    PGWatch -->|"異常時のみ起動"| PortalAlert["Portal: /api/cron/bot-backup?alert=1"]
    PortalAlert --> AdminNotif["管理者通知 + Discord #エラーログ"]
```

---

## 2. コマンド一覧（増やさない方針、新機能は既存コマンドに相乗り）

### 2.1 コマンド運用方針

- **現行9コマンド固定（増やさない）**: コマンド乱立によるメンバーの迷いを防ぐため、新規のスラッシュコマンドは原則追加しない。
- **既存コマンド・パネルへの相乗り**: 新機能は既存コマンドの出力パネルやボタンUIへ統合する（例：参加登録機能は新設案 `/setup-onboarding` を撤回し、`/welcome` の Row 3 ボタンへ相乗り）。
- **幽霊コマンド防止**: コードからコマンドを削除しただけでは Discord 側登録が残り無反応の幽霊コマンドになるため、削除時は必ず [`03_SYSTEMS/TOOLS/unregister_discord_commands.mjs`](../../TOOLS/unregister_discord_commands.mjs)（`--list` → ドライラン → `--apply`）でグローバルおよび全ギルドの登録を個別 `DELETE` する。

### 2.2 現行9コマンド一覧（`src/index.js` 実コード準拠）

| # | コマンド | ハンドラ | 応答形式 | 主なオプション・挙動 | 連携先 |
| :-: | :--- | :--- | :--- | :--- | :--- |
| 1 | **`/welcome`** | `handleWelcomeCommand` (`src/handlers/commands.js`) | 即時表示（公開） | KTM LoL部の案内文＋ウェルカムバナー＋3行の操作ボタン（通知ON/OFF・プレイスタイル・募集開始・Portal 直リンク3種・**参加登録ボタン相乗り**）を投稿 | `src/ui/embeds.js`, `src/services/onboardingModal.js` |
| 2 | **`/ign`** | `handleSetIgn` (`src/handlers/commands.js`) | 即時応答→非同期更新（Ephemeral） | `name`（または `サモナー名`）で `Name#Tag` を受け取り、PUUID・SoloQランクを同期（未登録でも名簿自動作成） | Portal `/api/player/update-puuid` |
| 3 | **`/lane`** | `handleLaneCommand` (`src/handlers/commands.js`) | 引数あり: Deferred更新 / 引数なし: Modal | メイン・サブ・NG1・NG2・希望の強さ（1〜3）・`allow_higher` を設定。引数なし時は `portal_lane_modal` を展開 | Portal `/api/player/update-lane` |
| 4 | **`/recruit`** | `handleRecruitDirect` (`src/handlers/commands.js`) | 即時投稿＋非同期台帳登録 | `text`/`query`/`input`/`memo` のフリー入力スマート解釈（`parseSmartRecruitInput`）または `mode`/`time`/`max`/`player1〜5` で都度募集カードを作成 | `recruitments`, `recruitment_participants`, `/api/push/notify-recruit` |
| 5 | **`/stats`** | `handleStatsCommand` (`src/handlers/commands.js`) | Ephemeral完了＋専用ch発表 | 通算勝敗・直近5試合・優先枠補正ポイント（Pity）・ポジション別MMR色付きバー・OP.GGリンクを `STATS_CHANNEL_ID` へ投稿 | Portal `/api/player/stats` |
| 6 | **`/ranking`** | `handleRankingCommand` (`src/handlers/ranking.js`) | Deferred（公開） | 最多勝利TOP5・最高勝率（3戦以上）TOP5・最多参戦TOP3を集計表示＋Portal リンク・マイ戦績ボタン（※現行 `ktm_players` 取得が `limit=50` のため中初級層漏れあり。第8章参照） | Supabase（`ktm_players`, `ktm_matches`, `ktm_match_participants`） |
| 7 | **`/coins`** | `handleCoinsCommand` (`src/handlers/bet.js`) | Deferred（Ephemeral） | 所持KTMコイン残高とコインの貯め方一覧＋Webカジノリンクを表示（取得失敗時は推測値1000を出さずエラー表示） | Portal `GET /api/bet` |
| 8 | **`/casino`** | `handleCasinoCommand` (`src/handlers/bet.js`) | Deferred（公開） | コイン長者番付 TOP10＋Webカジノリンクを表示 | Portal `GET /api/bet` |
| 9 | **`/tip`** | `handleTipCommand` (`src/handlers/bet.js`) | Deferred（公開） | `user`, `amount`（既定100）, `message` で仲間へコイン送金（自分宛ては拒否） | Portal `POST /api/bet/tip` |

### 2.3 廃止・統合済みコマンドの記録

| 区分 | 対象コマンド | 処置・理由 |
| :--- | :--- | :--- |
| **エイリアス廃止** | `/bet`, `/rich`, `/send-coins`, `/award`, `/panel`, `/command`, `/ktm_portal` | 1機能複数名称の混乱解消のため主名称（`/coins`, `/casino`, `/tip`, `/ranking`, `/welcome`）へ統一 |
| **機能廃止・統合** | `/portal`, `/roles`, `/welcome-panel`, `/roulette`, `/memo`, `/patch`, `/balance`, `/forge` | `/welcome` への統合、Webバランサー移行、利用実績なし等による削除（※`src/handlers/commands.js` に未配線の `handleRolesCommand` が残存。第8章参照） |
| **撤回案** | `/setup-onboarding` | コマンド増加を避けるため撤回し、`/welcome` の Row 3 へ相乗り |
| **幽霊コマンド除去** | `/anchan_chat` | 実装不在の残骸登録を `unregister_discord_commands.mjs` 対象へ追加 |

---

## 3. ボタン・Modal・定期投稿（募集、参加登録、師弟、カジノ等）

### 3.1 インタラクションルーティング構造

```mermaid
flowchart TD
    Post["POST / (Ed25519署名検証通過)"]
    Post --> T1["type=1: Ping -> { type: 1 }"]
    Post --> T2["type=2: Application Command -> 9コマンド振り分け"]
    Post --> T3["type=3: Message Component"]
    Post --> T5["type=5: Modal Submit"]

    T3 --> OB["handleOnboardingButton (onboarding_open_modal)"]
    OB -->|未一致| BET["bet_team:* -> handleBetButton"]
    BET -->|未一致| COMP["handleButtonInteraction (セレクト読替 -> 6グループ順次評価 + 末尾フォールバック)"]
    COMP --> G1["1. registrationMentorship (登録・師弟・お見合い)"]
    G1 --> G2["2. portalBasics (IGN・レーン・募集入口・プレイスタイル)"]
    G2 --> G3["3. notifySubstitute (募集通知ロールトグル)"]
    G3 --> G4["4. periodicRecruit (土日定期・観戦合流・格上設定・感想・代理追加)"]
    G4 --> G5["5. adminQuickActions (管理メニュー・即募集・MMR初期化)"]
    G5 --> G6["6. lowbandPoll (初中級日程仮押さえ)"]
    G6 --> G7["7. recruitCard (末尾フォールバック: 都度募集カード操作)"]

    T5 --> OM["handleOnboardingModalSubmit (onboarding_submit_modal)"]
    OM -->|未一致| BM["bet_modal:* -> handleBetModalSubmit"]
    BM -->|未一致| MOD["handleModalSubmit (募集・登録・IGN・レーン・管理・師弟・募集編集)"]
```

> **セレクトメニューのID読み替え（`src/handlers/components.js`）**:
> - `recruit_manage:<owner>`（募集主メニュー）は選択値に応じて `edit_recruit_init` / `upgrade_to_10` / `proxy_add_init` / `close` / `close_silent` / `delete_recruit` へ読み替えて既存ロジックを再利用する。
> - `join_role_select:<owner>`（ノーマル用ロール選択）は `join_role:<role>:<owner>` へ読み替える。

### 3.2 Workers + Discord Interaction 実装規約

Cloudflare Workers（Free プラン）上で Discord Interactions Webhook を安定稼働させるための実装規約（実コードの過去障害是正から定着した不変ルール）。

1. **3秒初回応答厳守 ＆ Deferred パターン（`ctx.waitUntil`）**
   - Discord Interactions は **3秒以内** に初回 HTTP 応答を返さないと失敗扱いになるため、Supabase・Portal・Discord REST を呼ぶ処理は即時に `type: 5`（思考中、非公開は `flags: 64`）または `type: 6`（ボタンのサイレント承認）を返し、実処理は `ctx.waitUntil(...)` 内へ分離して `patchInteractionResponse()` または `sendInteractionFollowup()` で結果を反映する。
   - **「成功断定の即時応答＋`waitUntil`」は禁止**（2026-09-29 是正）：投稿・保存の成否確定前に「✅ 完了しました」と返さない。必ず成否確認後にメッセージを上書きする。
   - **現行例外（未是正）**: `src/handlers/buttons/registrationMentorship.js` L246〜357 のシークレットお見合い便3ボタン（`secret_match_accept:` / `secret_match_decline_all:` / `secret_match_decline:`）は、裏側の `ctx.waitUntil` で `fetchPortalAPI('/api/mentorship/matchmaker', ...)` を呼ぶ一方、成否を待たずに同期で `type: 7`（`UPDATE_MESSAGE`）を返して「選択しました／見送りを記録しました（クローズ完了）」と成功断定し `components: []` でボタンも撤去している（`catch` 内も `console.error` のみで管理者通知・ユーザー再回答手段なし。第8章参照）。
2. **Discord API ヘルパーのエラー確認と例外通知**
   - `sendDiscordMessage()` / `fetchWithRetry()` は HTTP 4xx や最終リトライ後の 5xx でも例外を `throw` せず `Response` を返す仕様のため、呼び出し側は必ず `res.ok` を明示確認する。
   - 非同期 `ctx.waitUntil` 内や定期ジョブで例外を握りつぶさず `notifyAdminError()` へ通知する。また `src/index.js` の `interaction` のように `catch` 節で参照する変数は必ず `try` ブロックの外で宣言する（2026-10-07 教訓）。
3. **Workers Free サブリクエスト上限（50回/実行）とタイムアウト予算**
   - 定期ジョブでの過去カード走査・一括更新は `MAX_CARDS_PER_RUN = 4`（`src/handlers/jobs/periodicCards.js`）を上限とし、50サブリクエスト超過による後続 `fetch` 全滅を防止する。
   - 外部通信には明示タイムアウトを付与する：`fetchWithRetry`（既定10秒、`429 Retry-After` は上限5秒キャップ）、`fetchSupabase`（`GET`/`HEAD` のみ10秒×最大3回指数バックオフ）、`fetchPortalAPI`（既定15秒・`process-intro` 45秒）、`runGitHubDispatchJob`（30秒）、`coach_daily`（270秒）、`pilot_digest_dm`（65秒）、`commands.js` 初期バッジ更新（8秒）。
   - **現行タイムアウト未設定（抜け）箇所**: 以下の生 `fetch()` 呼び出しは `AbortSignal.timeout` / `AbortController` が未設定（かつリトライなし）のため、上流ハング時に Workers 実行を拘束し得る（第8章参照）：
     - `src/utils/api.js` L50 `patchInteractionResponse()` / L64 `sendInteractionFollowup()`
     - `src/utils/discordRoles.js` L10 `addMemberRole()` / L19 `removeMemberRole()`
     - `src/utils/alert.js` L58 `ADMIN_WEBHOOK_URL` 宛て POST
     - `src/utils/periodicChannelTopic.js` L122 チャンネルトピック `PATCH`
     - `src/handlers/jobs/introWatcher.js` L26 `checkPendingIntros()` の Discord メッセージ一覧取得
     - `src/handlers/components.js` L86 `executeMentorshipClaim()` の `/api/mentorship/matches` POST（`fetchPortalAPI` 未使用）
     - `src/index.js` L120 `/sync-bot-description` の `PATCH /applications/@me`
     - その他ハンドラ内の単発 Discord 生 `fetch`（`src/handlers/commands.js` L66、`src/handlers/buttons/periodicRecruit.js` L321/L398/L475/L537/L806/L982、`src/handlers/buttons/adminQuickActions.js` L44/L135、`src/handlers/buttons/recruitCard.js` L249）
4. **インメモリキャッシュの揮発性前提 ＆ DB冪等化**
   - `src/utils/guildEmojis.js` の10分キャッシュや `src/handlers/buttons/recruitCard.js` の15分ロック（`lastOneNotifyLock` / `fullRewardLock`、上限200件）は Isolate 単位の揮発メモリであり、コールドスタートや複数 Isolate で消える。厳密な1回実行・二重課金防止は必ず DB（`bot_cron_runs`・`recruitments.interested_notified_at`・`recruitment_activity_logs`・Portal 側冪等チェック）で担保する。
5. **入口入力検証・単一描画経路・Discord 文字数上限保護**
   - Modal 入力は Portal 送信前に入口検証（`normalizeLaneInput` / `normalizeWeightInput` / `parseOnboardingModalSubmission`）し、無効値のまま成功扱いしない。
   - 定期カードの Embed 更新は正規表現による部分置換を禁止し `applyDayCardState()` 単一経路を通す。Embed フィールド 1,024文字上限は `formatLinesSafe()` で切り詰め保護する。

### 3.3 ボタン・セレクト・Modal 全機能一覧

#### A. 参加登録・プロフィール・ロール切替

| UI種別 | `custom_id` | 起点 | 動作・入力項目・連携先 |
| :--- | :--- | :--- | :--- |
| **ボタン → Modal** | `onboarding_open_modal` → `onboarding_submit_modal` | `/welcome` Row 3 | **簡易参加登録**（2項目：`riot_id`, `main_lane`）。`src/services/onboardingModal.js` で検証し Portal `/api/player/update-puuid` へ送信 |
| **ボタン → Modal** | `portal_register` → `portal_register_modal` | 旧パネル互換 | **一括登録**（5項目：`ign`, `main`, `sub`, `weight`, `ng1`）。`normalizeLaneInput`/`normalizeWeightInput` で入口検証し `/api/player/update-puuid` へ送信 |
| **ボタン → Modal** | `portal_ign` → `portal_ign_modal` | 旧パネル互換 | サモナー名（`ign`）のみ登録 → `/api/player/update-puuid` |
| **ボタン → Modal** | `portal_lane` → `portal_lane_modal` | `/lane`・旧パネル | 希望/NGレーン5項目（`main`, `sub`, `weight`, `ng1`, `ng2`）検証 → `/api/player/update-lane` |
| **ボタン** | `portal_stats` | `/ranking` 等 | `/stats` と同一処理を実行 |
| **ボタン** | `toggle_recruit_notification` | `/welcome` Row 1 | `CONFIG.NOTIFICATION_ROLE_ID` を直接 `PUT/DELETE` トグル |
| **ボタン** | `portal_playstyle` | `/welcome` Row 1 | プレイスタイル設定パネルを Ephemeral 表示 |
| **ボタン** | `playstyle_role:<key>` | プレイスタイルパネル | 6種（`soloq`/`flex`/`aram`/`casual`/`learner`/`invite_me`）のロールIDを `ktm_settings.discord_role_sync` から取得し直接トグル |

#### B. 都度募集（`#募集` 入口パネル・プリセット・募集カード）

| UI種別 | `custom_id` | 起点 | 動作・仕様 |
| :--- | :--- | :--- | :--- |
| **ボタン** | `portal_recruit` | `/welcome`・中止告知 | プリセット選択パネル（Ephemeral）を表示 |
| **ボタン** | `recruit_preset:<key>` | `#募集` 末尾パネル等 | `normal_now`（ノーマル5人）/ `normal_gold`（ゴールド以下歓迎5人）/ `custom`（10人）/ `aram`（5人）は時刻選択パネルを表示。`detail` は詳細Modal（`portal_recruit_modal`）を展開 |
| **ボタン** | `recruit_time:<preset>:<code\|asap\|custom>` | 時刻選択パネル | `asap`（集まり次第）または未来時刻（21:00/22:00/23:00）で即カード投稿。`custom` はプリセット初期値付きで `portal_recruit_modal` を展開 |
| **Modal** | `portal_recruit_modal` | `detail` / `custom` | `mode`, `time`, `max`, `rank_condition`, `memo` で `#募集` へカード投稿＋DB台帳記録＋Push呼出 |
| **ボタン** | `quick_recruit:<mode>:<max>` | 旧クイック募集 | デフォルト設定で即カード投稿 |
| **ボタン** | `join_any:<owner>` / `toggle_spectate:<owner>` / `leave_recruit:<owner>` | 都度募集カード | 参加（二度押し離脱）・見学/補欠切替・辞退。DB台帳（`recruitment_participants`）を SSoT とし、同時押し定員超過時は作成時刻順で後着を自動ロールバック |
| **セレクト** | `join_role_select:<owner>`（→ `join_role:<role>:<owner>`） | ノーマル募集カード | `Top`/`Jg`/`Mid`/`Adc`/`Sup` 指定参加（ロール重複時は後着ロールバック） |
| **セレクト** | `recruit_manage:<owner>` | 募集カード Row 3 | 募集主または管理者（`getAdminDiscordIds`）が操作：`edit`（→`edit_recruit_modal:*`）、`upgrade`（10人カスタム拡張）、`proxy`（募集主のみ→ユーザーセレクト `proxy_add_submit:*` ※現行 DB `recruitment_participants` 未同期バグあり。第8章参照）、`close`（通知あり締切）、`close_silent`（サイレント締切）、`delete`（解散削除＋参加者メンション） |

- **都度募集の自動演出・サイドエフェクト（`src/handlers/buttons/recruitCard.js`）**:
  - **ラストワン促進**: 定員-1に初めて達した瞬間、旧リマインドを削除し返信投稿（`metadata.lastOneNotified` ＋ メモリ15分ロックで連投防止）。
  - **満員成立**: 初めて定員到達した瞬間（メモリ15分ロック＋Portal側DB冪等チェック）、①募集成立コイン報酬（`/api/bet/recruit-reward`：カスタム主+200/参加者+100、ノーマル等主+100/参加者+50）、②カスタム時のみ希望レーン状況Embed、③確定メンション返信、④ノーマル/ARAMはDB `closed` 化、⑤`#募集` 末尾入口パネルのサイレント再投稿を実行。
  - **初参加者オンボーディング**: `role_preferences.primary` 未設定ユーザーが初参加した際、Portal `/api/bot/member-channel-message` 経由で本人の個別案内チャンネルへ設定案内を送信。

#### C. 週末定期カスタム（土日2枚分離カード）・初中級仮押さえ

| UI種別 | `custom_id` | 起点 | 動作・仕様 |
| :--- | :--- | :--- | :--- |
| **ボタン** | `join_periodic_auto:<style>`（土曜）<br>`join_periodic_sunday:<style>`（日曜） | 土日定期募集カード<br>（および20:00助っ人急募通知） | `style`: `full`（フル）/ `single`（1戦のみ）/ `late`（途中参加）/ `spectator`（観戦希望）/ `leave`（辞退）/ `interested`（⭐気になる）。DB台帳を更新し `applyDayCardState()` でカード再描画＋トピック同期（※20:00 `HELP_RECRUIT` 通知の `${def.joinPrefix}:single` ボタンは Embed なし通知メッセージ自身を参照するため必ず例外失敗する確定バグあり。第8章参照） |
| **ボタン** | `set_tier_pref:<msgId>:<mix_ok\|fill_only\|never>` | 土曜×中初級帯の参加直後 Ephemeral | `ktm_players.tier_promotion_pref`・`allow_higher` を即時更新し、定期カードの「（上の帯NG）」表記と合同卓見込みを再描画 |
| **ボタン** | `spectator_accept:<dayKey>:<lobbyKey>` | 20:00観戦枠への参加依頼 | 21:00前のみ有効。観戦希望者を第1戦フル参加へ切替、10名到達時は開催確定を自動告知（※現行は押された20:00依頼メッセージ自身を `interaction.message.id` として参照するため DB 不一致＆Embed不在で100%機能不全の確定バグあり。第8章参照） |
| **ボタン** | `combined_feedback:<msgId>:<good\|hard\|fun>` | 日曜11:00 合同卓感想DM | 回答を `recruitment_activity_logs`（`COMBINED_FEEDBACK`）へ記録 |
| **ボタン** | `lowband_poll:toggle:<dateKey>` | 初中級チャット仮押さえ | 中初級帯（MMR 1450未満）のみ候補日の仮押さえをトグル（`ktm_settings.lowband_poll_current`） |
| **ボタン** | `lowband_poll:confirm_best` | 初中級チャット仮押さえ | 運営のみ。最多票の候補日を集中日として確定し告知 |
| **ボタン** | `lowband_poll:quick_join_sat` | 確定後カード・水曜リマインド | 今週の土曜定期募集カードへそのままフル参加登録 |

- **定期募集の重要仕様**:
  - **土曜（実力均等カスタム）**: 代表MMR **`1450`** 境界で「💎 上位帯ロビー」「🍀 中初級帯ロビー」の2帯制。10〜19名時は **案A合同1卓＋厳格保護**（上位ベースでは中初級 `never` を除外、中初級ベースでは上位 `allow_lower_support` のみ補充対象、両成立時はネイティブ人数優先・同数なら中初級ベース優先）を `evaluateCombinedStatus()` で判定。
  - **日曜（お祭りカスタム）**: ランク不問・帯分けなしの単一集計（MMR変動なし）。
  - **開催確定後の辞退ペナルティ**: 辞退前に `isReady === true` だった場合、`ktm_players.pity` を `0` にリセットし本人へ通知。
  - **「⭐ 気になる」通知**: 残り2名以下になった瞬間、`recruitments.interested_notified_at` の原子的更新で1回限り送信（DM優先、DM拒否ユーザーのみチャンネルメンションへフォールバック）。
  - **LoL ID 表示タイミング**: 募集受付中の行折り返しを防ぐため、**当日 20:00 の開催判定後かつ開催確定時のみ**参加者行へ `（LoL: IGN）` を表示。

#### D. 師弟（教えて先輩）・カジノ・管理者クイック操作

| カテゴリ | `custom_id` | 動作・連携先 |
| :--- | :--- | :--- |
| **師弟登録** | `mentorship_apply_pupil` → `mentorship_pupil_modal`<br>`mentorship_apply_mentor` → `mentorship_mentor_modal` | レーン入力を `normalizeLaneInput` で検証し、Portal `/api/mentorship/profiles` へ `PUPIL` / `MENTOR` 登録 |
| **師弟引き受け** | `mentorship_claim_pupil:<id>` → `mentorship_claim_modal:<id>` | ひとこと入力モーダル経由で `executeMentorshipClaim` → Portal `/api/mentorship/matches`（`CLAIM_MENTOR`）を呼び出し、ペア成立＋両名+300コイン＋スレッドURL案内 |
| **シークレットお見合い便** | `secret_match_accept:<id>` / `secret_match_decline:<id>` / `secret_match_decline_all:*` | Portal `/api/mentorship/matchmaker`（`RESPOND_OFFER_BOT`）へ回答送信し、元メッセージのボタンを撤去してクローズ（※現行、API 成否を待たずに `type: 7` で成功断定＆ボタン撤去する規約例外あり。第3.2節・第8章参照） |
| **師弟チェックイン（終了）** | `mentorship_checkin_pupil_*` / `mentorship_checkin_mentor_*` | 成長カルテ撤廃済みのため「機能終了」の Ephemeral 案内のみ返却 |
| **カジノ勝敗ベット** | `bet_team:<BLUE\|RED>` → `bet_modal:<BLUE\|RED>` | 賭け金入力 → Portal `POST /api/bet` → 成立時は公開 Followup、失敗時は Ephemeral エラー更新 |
| **管理者クイック操作** | `admin_fix_match` → `admin_fix_match_modal`<br>`admin_adjust_mmr` → `admin_adjust_mmr_modal`<br>`admin_sync_ranks`<br>`admin_init_mmr` → `exec_init_mmr:<all\|new_only>`<br>`portal_menu_cancel` | 危険操作は `CONFIG.ADMIN_ID` 単一チェック（`admin_init_mmr` 確認画面のみ `getAdminDiscordIds`）。Portal の `/api/admin/fix-match`, `/api/admin/adjust-mmr`, `/api/riot/sync-ranks`, `/api/admin/init-mmr` を呼出（※`/api/admin/*` 認証矛盾あり、第8章参照） |

### 3.4 週末定期カスタム ライフサイクル図

```mermaid
flowchart LR
    Wed["水曜 12:00 JST (weekly_recruit): 未クローズ前回カード削除 -> 土日2枚独立投稿"]
    Fri["金曜 19:00 JST (event_notify): 土日残り枠お知らせ + 旧通知自浄"]
    Wknd17["土日 17:00 JST (event_notify): 当日残り枠お知らせ (土曜中初級不足時は誘ってほしい通知)"]
    Wknd20["土日 20:00 JST (check_2000): 開催判定 (確定 / 第2戦確定 / 観戦依頼 / 助っ人 / 中止)"]
    Sun11["日曜 11:00 JST (*/5 相乗り): 前日合同卓繰上参加者へ感想DM"]
    Mon09["月曜 09:00 JST (*/5 相乗り): 前週末カード自動締切 (Discord灰色化・ボタン無効化 / DB未更新)"]

    Wed --> Fri --> Wknd17 --> Wknd20
    Wknd20 -->|"合同卓上位ベース確定時"| Sun11
    Wknd20 --> Mon09
```

> **月曜自動締切と水曜削除の競合（確定バグ）**: 月曜 09:00〜09:09 の相乗り枠（`src/handlers/scheduled.js` L662〜674）は Discord カードへ `🔒 [受付終了]` を付与して灰色化・ボタン無効化するだけで `recruitments.status` を `'closed'` へ更新しない。一方、翌水曜 12:00 の `closePreviousPeriodicRecruitments()`（`src/handlers/jobs/periodicCards.js` L195）は **`if (!embed || isClosedCard(m)) return false;`** で既クローズカードを除外するため、**月曜締切済み（および土日20:00中止済み）のカードは翌水曜に物理削除されない**。結果、月曜締切経由のカードはチャンネルにも残留し、DB 上も `'open'` のまま残る（第8章参照）。

---

## 4. Portal・Pilotとの連携（API、通知、ロール同期）

### 4.1 Bot → Portal / Pilot / GitHub 連携API一覧

| 連携先 | エンドポイント | Method | 認証ヘッダ | 呼び出し元（Bot） | 用途・備考 |
| :--- | :--- | :---: | :--- | :--- | :--- |
| **Portal** | `/api/player/update-puuid` | `POST` | `X-Bot-Secret` | `/ign`, `onboarding_submit_modal`, `portal_register_modal`, `portal_ign_modal` | Riot ID・PUUID・SoloQランク・希望レーン登録（未登録自動作成） |
| **Portal** | `/api/player/update-lane` | `POST` | `X-Bot-Secret` | `/lane`, `portal_lane_modal` | 希望/NGレーン・こだわり度・`allow_higher` 更新 |
| **Portal** | `/api/player/stats` | `POST` | `X-Bot-Secret` | `/stats`, `portal_stats` | 個人カスタム戦績・ロール別MMR・Pity取得 |
| **Portal** | `/api/bet` | `GET` / `POST` | `X-Bot-Secret` | `/coins`, `/casino`, `bet_modal:*` | コイン残高・長者番付取得、勝敗ベット実行 |
| **Portal** | `/api/bet/tip` | `POST` | `X-Bot-Secret` | `/tip` | メンバー間チップ送金 |
| **Portal** | `/api/bet/recruit-reward` | `POST` | `X-Bot-Secret`（厳格） | `src/handlers/buttons/recruitCard.js`（満員成立時） | 募集成立コイン報酬付与（`recruitmentMessageId` でDB冪等） |
| **Portal** | `/api/mentorship/profiles` | `POST` | `X-Bot-Secret` | `mentorship_pupil_modal`, `mentorship_mentor_modal` | 後輩・先輩プロフィール登録 |
| **Portal** | `/api/mentorship/matches` | `POST` | `X-Bot-Secret` | `executeMentorshipClaim` (`src/handlers/components.js`) | `CLAIM_MENTOR`（引き受け→ペア結成＋両名+300コイン）。※`fetchPortalAPI` を経由せず `CONFIG.PORTAL_URL` 直参照＋タイムアウト未設定の生 `fetch` で呼出 |
| **Portal** | `/api/mentorship/matchmaker` | `POST` | `X-Bot-Secret` | `secret_match_*` ボタン | シークレットお見合い便の承諾/見送り回答 |
| **Portal** | `/api/onboarding/process-intro` | `POST` | `X-Bot-Secret` | `src/handlers/jobs/introWatcher.js`（未処理検知時のみ） | `#📝自己紹介` の名簿登録・ロール付与・個別案内チャンネル開通（45秒タイムアウト） |
| **Portal** | `/api/bot/member-channel-message` | `POST` | `X-Bot-Secret`（厳格） | `src/handlers/buttons/recruitCard.js`（初参加者設定案内） | 本人の個別案内チャンネルへメンション付き送信（旧DMから移行） |
| **Portal** | `/api/push/notify-recruit` | `POST` | `X-Bot-Secret` | 都度募集・定期募集投稿時 | Web Push通知トリガー（※Portal側実装でユーザー要望により現在スキップ中） |
| **Portal** | `/api/cron/soloq-coach` | `GET` | `Authorization: Bearer <CRON_SECRET>` | `runCoachDailyJob`（毎日 05:20〜05:29 相乗り） | SoloQ Coach Daily 実行（270秒タイムアウト） |
| **Portal** | `/api/admin/fix-match`<br>`/api/admin/adjust-mmr`<br>`/api/admin/init-mmr`<br>`/api/riot/sync-ranks` | `POST` | `X-Bot-Secret` | `src/handlers/buttons/adminQuickActions.js`, `src/handlers/modals.js` | 管理者クイック操作（※`/api/admin/*` は Portal `src/proxy.ts` で `X-Bot-Secret` 非許可のため要精査。第8章参照） |
| **Pilot** | `/api/digest?date=YYYY-MM-DD` | `GET` | `x-digest-secret: <PILOT_DIGEST_SECRET>` | `runPilotDigestDmJob`（毎日 06:00〜08:59 相乗り） | 前日分の Pilot 新着ダイジェスト取得（65秒タイムアウト）。保存済みを優先取得、未生成時のみシークレット一致で生成→`daily_digests` 永続化 |
| **GitHub** | `/repos/Kazu999-3/my_work/actions/workflows/<file>/dispatches` | `POST` | `Authorization: Bearer <GITHUB_ACTIONS_TOKEN>` | `runAllGitHubDispatchJobs`（`*/5` 相乗り） | `health-report.yml` および `portal-weekly-crons.yml` 4ジョブの定刻起動（HTTP 204 成功判定、30秒タイムアウト） |

> **URL 解決の混在（要統一・第8章参照）**: `src/config.js` の `getPortalUrl(env)` は `env.PORTAL_API_URL || env.LOCAL_API_URL || CONFIG.PORTAL_URL` の優先順で解決し、`fetchPortalAPI()`・`runCoachDailyJob()`・`/welcome`・定期募集カード群はこれを使用する。一方、**`src/handlers/components.js` L82（`executeMentorshipClaim` の API 送信先）**、および **`src/handlers/ranking.js` L117・`src/handlers/bet.js` L68/L126・`src/ui/embeds.js` L176（リンクボタンURL）** は `CONFIG.PORTAL_URL` を直接参照しており、環境変数 `PORTAL_API_URL` / `LOCAL_API_URL` の上書きが効かない混在状態になっている。Pilot URL は `src/handlers/jobs/pilotDigestDm.js` L440 で `env?.PILOT_API_URL || CONFIG.PILOT_URL` を使用する。

### 4.2 通知経路の使い分け

| 通知種別 | 経路・送信先 | 送信制御・耐障害性 |
| :--- | :--- | :--- |
| **システム例外アラート**（`src/utils/alert.js`） | ① `env.ADMIN_WEBHOOK_URL`（優先）→ ② `ADMIN_LOG_CHANNEL_ID \|\| CONFIG.ERROR_LOG_CHANNEL_ID`（`1550118540038774865`） | 赤Embed送信＋配送結果 `{ delivered, via, status }` 返却。`/trigger-scheduled?mode=selftest_alert` で疎通自己診断可能 |
| **初参加者への設定案内** | Portal `/api/bot/member-channel-message` → **本人の個別案内チャンネル** | 2026-10-20 ユーザー判断で DM から個別案内チャンネルへ統一 |
| **メンバー向け直接DM**（`sendDirectMessage`） | Discord DM チャンネル | ①「⭐ 気になる」あと2名以下通知（DM拒否時はチャンネルメンションへフォールバック）、②土曜合同卓の繰り上げ・上の帯NG見送り・翌日感想ワンクリックDM（`recruitment_activity_logs` 冪等） |
| **Pilot 毎朝ダイジェストDM** | オーナー（`CONFIG.ADMIN_ID`）との DM チャンネル | 0件日は見出し1通のみ。注目記事は最大5枚・合計5,500字単位で自動バッチ分割、その他は1行要約一覧（3,600字単位分割） |
| **チャンネルトピック同期**（`src/utils/periodicChannelTopic.js`） | `PATCH /channels/{PERIODIC_RECRUIT_CHANNEL_ID}` | Discord レート制限対策として10分クールダウン・同文言スキップ・429時サイレントスキップを実装 |

### 4.3 Discord ロール同期の役割分担（Bot × Portal）

| ロール群 | 管理主体 | ロール一覧・ID保管先 | 同期タイミング |
| :--- | :--- | :--- | :--- |
| **募集通知ロール** | **Bot 直接** | `CONFIG.NOTIFICATION_ROLE_ID`（`1513531261950492833`） | `/welcome` の `toggle_recruit_notification` ボタン押下時に即時 `PUT/DELETE` |
| **プレイスタイルロール（6種）** | **作成: Portal**<br>**切替: Bot 直接** | `ktm_settings`（`key='discord_role_sync'`）の `playstyle_roles`: `soloq`, `flex`, `aram`, `casual`, `learner`, `invite_me` | Portal 管理画面で作成・ID保存。Bot の `playstyle_role:*` ボタン押下時に即時 `PUT/DELETE` |
| **経験度ロール（5種）** | **Portal**（`04_PORTAL/src/lib/discordRoleSync.ts`） | `ktm_settings.discord_role_sync.roles`: `🔰 初参加`, `🌱 ライト`, `👑 常連`, `🎖️ 経験者`, `⏳ 復帰勢` | Portal 管理画面のロール同期・オンボーディング時に一括/個別同期（変更不要メンバーはAPI呼出ゼロ） |
| **ランクロール（6種）** | **Portal**（`04_PORTAL/src/lib/discordRoleSync.ts`） | `DISCORD_RANK_ROLES`（エメラルド〜アイアン&アンレート） | `/api/player/update-puuid` 実行時やロール同期時に `ktm_players.highest_rank` と高位優先で双方向同期 |

> [!WARNING]
> **ロール名定義の二重管理注意**: Bot の `PLAYSTYLE_ROLE_NAMES`（`src/utils/discordRoles.js`）と Portal の `PLAYSTYLE_ROLE_DEFINITIONS`（`04_PORTAL/src/lib/discordRoleSync.ts`）は独立デプロイのためファイルを共有できない。プレイスタイルロールの表示名を変更する際は必ず両方を同時に更新すること。

---

## 5. データ（Supabase、KV等）

### 5.1 ストレージ構成概要

- **Cloudflare KV / D1 / R2**: **すべて未使用**（`wrangler.toml` にバインディングなし）。
- **Supabase（PostgreSQL / PostgREST）**: `src/utils/supabase.js` 経由で `SUPABASE_SERVICE_ROLE_KEY`（旧 `SUPABASE_KEY` フォールバック）により RLS をバイパスして直接アクセスする。`GET`/`HEAD` のみ 5xx・タイムアウト（10秒）に対し指数バックオフで最大3回リトライし、1,000件超テーブルは `fetchSupabaseAll`（`Range` ヘッダページング、最大10ページ）で全件取得する。
- **Discord メッセージ埋め込み（フォールバック／軽量状態保持）**: 都度募集カードは Embed サムネイルの 1x1 透明ピクセル URL クエリ（`1x1.png?metadata=<JSON>`）にメタデータを埋め込む。定期募集カードは DB 台帳を SSoT としつつ、DB 未移行カードに限りカード本文パース＋同時押し競合リトライ（最大3回）へフォールバックする。
- **Worker インメモリキャッシュ（Isolate 単位・揮発）**:
  - `src/utils/guildEmojis.js`: ギルドカスタム絵文字一覧（`ktm_*` ランク絵文字、`role_*` レーン絵文字）の10分間キャッシュ（IDをハードコードせず実行時に名前解決）。
  - `src/handlers/buttons/recruitCard.js`: `lastOneNotifyLock`・`fullRewardLock`（同一メッセージの15分間二重発火防止ロック、上限200件）。

### 5.2 Bot が直接読み書きする Supabase テーブル一覧（全9テーブル）

| テーブル名 | Bot 側の操作 | 主な用途・参照モジュール |
| :--- | :--- | :--- |
| **`ktm_players`** | `GET`, `PATCH` | 名簿・MMR・希望レーン・格上設定取得（`src/utils/recruitmentLedger.js`, `src/handlers/ranking.js`, `src/handlers/buttons/recruitCard.js`）。Bot 直接 `PATCH` は ①開催確定後辞退の `pity: 0` リセット、②`set_tier_pref` による `tier_promotion_pref`/`allow_higher` 更新のみ。新規作成・Riot/レーン更新は Portal API 経由 |
| **`ktm_matches`** | `GET` | `/ranking` の勝敗集計（`src/handlers/ranking.js`） |
| **`ktm_match_participants`** | `GET` | `/ranking` の参加戦績集計、`fetchPlayerRowsMap` による経験度バッジ（初参加/ライト/常連/復帰勢）の Portal 同一基準集計 |
| **`recruitments`** | `GET`, `POST`, `PATCH` | 定期・都度募集カード台帳（`discord_message_id`, `mode`, `max_count`, `status`, `start_at`, `interested_notified_at`）。※月曜自動締切時は未更新であり、さらに翌水曜12:00の `closePreviousPeriodicRecruitments()` も `isClosedCard()` で月曜締切済みカードを除外するため、月曜経由のカードは DB 上 `'open'` のまま残留するバグあり（第8章参照） |
| **`recruitment_participants`** | `GET`, `POST` (UPSERT), `PATCH` | 定期・都度募集の**参加者名簿 SSoT**（`on_conflict=recruitment_id,discord_id` で同時押し耐性を確保、辞退は `is_cancelled=true` 論理削除） |
| **`recruitment_interests`** | `GET`, `POST`, `DELETE` | 定期募集の「⭐ 気になる」登録・解除・参加時自動削除 |
| **`recruitment_activity_logs`** | `GET`, `POST` | 参加・辞退・スタイル変更・代理追加・合同卓繰上（`COMBINED_PROMOTE`）・見送り（`COMBINED_EXCLUDED_NOTIFIED`）・感想DM送信/回答（`COMBINED_FEEDBACK_SENT` / `COMBINED_FEEDBACK`）の監査＆冪等ログ |
| **`ktm_settings`** | `GET`, `POST` (UPSERT), `PATCH` | KV 的設定ストア。Bot 書込キー：`recruit_entry_panel`, `periodic_channel_topic_state`, `lowband_poll_current`, `invite_me_weekly_notify`。Portal 共有読取キー：`discord_role_sync`, `sunday_festival_theme` |
| **`bot_cron_runs`** | `GET`, `POST`, `PATCH` | 定期実行・相乗りジョブの実行結果履歴、当日冪等チェック、`pilot_digest_dm` の3分 `running` ロック、および `pg_cron` 保険/見張りの判定正本 |

---

## 6. 認証・権限（管理者判定、署名検証）

### 6.1 リクエスト署名検証・シークレット認証

```mermaid
sequenceDiagram
    participant Discord as Discord Gateway
    participant External as Portal / pg_cron / 管理者
    participant Worker as ktm-os-worker (src/index.js)
    participant Target as Portal / Pilot / GitHub

    Discord->>Worker: POST / (x-signature-ed25519, x-signature-timestamp, body)
    Worker->>Worker: verifySignature() [Web Crypto Ed25519]
    alt 署名不一致
        Worker-->>Discord: 401 Invalid signature
    else 署名一致
        Worker-->>Discord: type 1/4/5/6/7/9 応答 (重処理は ctx.waitUntil)
        Worker->>Target: X-Bot-Secret / Bearer CRON_SECRET / x-digest-secret / Bearer GITHUB_ACTIONS_TOKEN
    end

    External->>Worker: GET /trigger-scheduled 等 (x-bot-trigger-key / Bearer / ?key=)
    Worker->>Worker: timingSafeEqualStr(provided, env.BOT_TRIGGER_KEY)
    alt 未設定または不一致
        Worker-->>External: 401 Unauthorized
    else 一致
        Worker-->>External: 200 OK (ジョブ実行 / 自己診断結果)
    end
```

- **Discord Interactions 署名検証（`src/utils/security.js`）**:
  - `POST` 受信時に `x-signature-ed25519`・`x-signature-timestamp`・生ボディを Web Crypto API（`Ed25519`）で検証し、不正リクエストを即 `401` 拒否。
  - 公開鍵は `env.DISCORD_PUBLIC_KEY` を優先し、未設定時は `src/index.js` 内の既定公開鍵へフォールバックする。
- **管理エンドポイント認証（`src/index.js`）**:
  - `extractTriggerSecret()` により `x-bot-trigger-key` → `Authorization: Bearer` → `?key=`（後方互換）の順でシークレットを抽出し、`timingSafeEqualStr()` で `env.BOT_TRIGGER_KEY` と定数時間比較する。`BOT_TRIGGER_KEY` 未設定時は必ず `401`（fail-closed）。
- **外部連携シークレットの正規化（`normalizeEnv`）**:
  - `DISCORD_TOKEN` は `env.DISCORD_BOT_TOKEN || env.DISCORD_TOKEN`、`SUPABASE_KEY` は `env.SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_KEY` として新名優先のデュアル参照を行う（[`secrets-ledger.md`](../../docs/secrets-ledger.md) 準拠）。

### 6.2 管理者判定（意図的な二段階権限設計）

`src/config.js` と `src/utils/recruitPermission.js` に明記された通り、**モデレーターへ危険な操作の権限まで渡さないよう意図的に二段階へ分離**している（統合禁止）。

| 権限レベル | 判定ロジック | 対象操作 |
| :--- | :--- | :--- |
| **Level 1: オーナー限定** | `userId === CONFIG.ADMIN_ID`（`697220229964759130` 単一固定） | `admin_fix_match`（勝敗修正）、`admin_adjust_mmr`（MMR手動調整）、`admin_sync_ranks`（ランク同期）、`exec_init_mmr`（MMR一括初期化実行）、Pilot 毎朝ダイジェストDM宛先 |
| **Level 2: 日常運用管理者** | `getAdminDiscordIds(env)`（`env.ADMIN_DISCORD_IDS` カンマ区切り＋常に `CONFIG.ADMIN_ID` を包含） | 他人の都度募集の編集・10人拡張・締切・削除、`admin_init_mmr` 確認画面表示、初中級仮押さえの開催日確定（※`src/handlers/lowbandPoll.js` は Discord 権限 `MANAGE_GUILD` / `ADMINISTRATOR` も追加許可） |
| **募集主本人限定** | `userId === metadata.owner` | 都度募集の編集・拡張・締切・削除、および**メンバー代理追加（`proxy_add_init`：募集主のみ）** |

### 6.3 Cloudflare Worker 環境変数・シークレット一覧（値非記載）

正本台帳 [`03_SYSTEMS/docs/secrets-ledger.md`](../../docs/secrets-ledger.md) および `src/**` 実参照箇所より整理（**値は一切記載しない**）。

| 変数名 | 必須度 | 主な用途 |
| :--- | :---: | :--- |
| `DISCORD_BOT_TOKEN` *(現行 `DISCORD_TOKEN` デュアル参照)* | **必須** | Discord REST API v10（メッセージ送受信・ロール操作・DM・トピック・絵文字取得） |
| `SUPABASE_URL` | **必須** | Supabase PostgREST 接続先URL |
| `SUPABASE_SERVICE_ROLE_KEY` *(旧 `SUPABASE_KEY` フォールバック)* | **必須** | Supabase RLS バイパス読み書き |
| `BOT_TRIGGER_KEY` | **必須** | `/trigger-scheduled` ほか全管理HTTPエンドポイントの認証鍵 |
| `PORTAL_BOT_SECRET` | **必須** | Bot → Portal API の `X-Bot-Secret` 認証 |
| `CRON_SECRET` | **必須** | `coach_daily` → Portal `/api/cron/soloq-coach` の `Authorization: Bearer` 認証 |
| `PILOT_DIGEST_SECRET` | **必須** | `pilot_digest_dm` → Pilot `/api/digest` の `x-digest-secret` 認証 |
| `GITHUB_ACTIONS_TOKEN` | **必須** | `*/5` 相乗りからの GitHub Actions `workflow_dispatch` 5ジョブ起動 |
| `ADMIN_DISCORD_IDS` | 推奨 | 日常運用モデレーターの Discord ID（カンマ区切り） |
| `DISCORD_PUBLIC_KEY` / `DISCORD_GUILD_ID` / `PORTAL_API_URL` / `LOCAL_API_URL` / `PILOT_API_URL` / `ADMIN_WEBHOOK_URL` / `ADMIN_LOG_CHANNEL_ID` / `LOWBAND_CHAT_CHANNEL_ID` / `ENVIRONMENT` | 任意 | 未設定時は `src/config.js` / `src/index.js` / `src/utils/alert.js` の既定値へフォールバック（`LOCAL_API_URL` は `getPortalUrl()` で `PORTAL_API_URL` 未設定時の第2優先、`ENVIRONMENT` はアラート Embed フッター表示・既定 `'production'`） |

---

## 7. 決定事項

全体設計書（`KTM_DESIGN.md`）および実コードコメントから確定している不変ルール（やらないこと・捨てた案と理由）。

1. **週間レポート自動配信は停止済みであり、復活させない**
   - 実装実態: `src/handlers/jobs/weeklyReports.js` の `sendWeeklyReports()` は冒頭で即 `return` し、`wrangler.toml` からも `0 0 * * 2` を除外済み（前週末カードの月曜締切のみ `*/5` 相乗りへ移設）。
   - 理由: メンバーへの自動通知不要との運用判断。成績確認は Portal の `/ktm-admin/weekly-stats`（期間選択可能）で代替する。
2. **スラッシュコマンドは現行9コマンドから増やさない（新機能は既存コマンド・パネルに相乗りする）**
   - 捨てた案: `/setup-onboarding` の新設（実装後に撤回）、および `/bet`・`/rich`・`/send-coins`・`/award` 等のエイリアス重複登録。
   - 理由: コマンド数増加によるメンバーの認知負荷・混乱を防ぐため。参加登録は `/welcome` Row 3 へ相乗りし、削除コマンドは `unregister_discord_commands.mjs` で幽霊登録まで根絶する。
3. **募集文面・ルール定数は正本に固定する（二重管理・部分置換の禁止）**
   - 実装実態: 帯境界MMR（`1450`）・初期設定・対面保護目安・判定時刻（`20:00`）と告知文面は `shared/ktm_rules_copy.mjs`（`KTM_RULE_CONSTANTS` / `KTM_RULE_COPY`）を Portal/Bot 共通正本とする。また定期カードのバナー・色・フィールド構築は必ず `applyDayCardState()` 単一経路を通し、正規表現による部分置換（旧 `BANNER_PATTERN`）を廃止した。
   - 理由: 初回投稿とボタン押下後の文言乖離、および Portal ガイドと Bot 案内文の食い違いを構造的に防ぐため。なお日曜定期募集の本文は通知二重鳴り防止のためロールメンションを省く仕様で固定。
4. **週末定期カスタムは土曜・日曜の2枚独立カードとし、DB台帳（`recruitment_participants`）を SSoT とする**
   - 捨てた案: 土日同居の1枚カード、および Discord 本文のみを唯一の正とする運用。
   - 理由: ボタン誤操作・日曜側レコード欠落・同時押しデータ消失を防ぐため。
5. **管理者権限は二段階構成（オーナー単一ID vs 日常運用モデレーター）を維持し統合しない**
   - 理由: 募集の編集・削除権限をモデレーターへ委譲しても、勝敗書き換えやMMR手動調整など危険操作の権限を渡さないため。
6. **初参加者への設定案内は DM ではなく個別案内チャンネルへ送る**
   - 理由: 2026-10-20 ユーザー判断により、DM 分散を避け個別案内チャンネル（Portal `/api/bot/member-channel-message` 経由）へ集約。
7. **GAS（スプレッドシート）連携は廃止済み**
   - 実装実態: `/announce-match`・`/post-report`・`fetchGAS()` は 2026-09-29〜10-20 に削除済み。

---

## 8. 未決事項

本設計書作成時点でコード・確定資料から結論が出ていない項目、および実コード突合で検知した確定バグ・要確認事項（推測せず記録）。

| 優先度 | 未決事項 | 現状（実コード・資料確認結果）と確認・判断内容 |
| :---: | :--- | :--- |
| **高** | **`src/handlers/jobs/eventNotify.js` L1094 の未定義変数 `now` 参照（確定バグ）** | `checkCustomStatusAt2000()` 末尾（L1094）の `syncPeriodicChannelTopic(env, { summaries: [summary], force: true, now })` において、`now` は関数スコープ・モジュールスコープの双方に未定義（定義済みは `nowJst` のみ）であることを全行確認で確定。引数評価時に同期 `ReferenceError` を投げて `.catch()` を素通りし外側 `catch` へ落ちるため、土日 20:00 の開催判定後に毎回トピック強制更新が失敗し、`notifyAdminError` 発火と `bot_cron_runs` の `error` 記録（`pg_cron` 保険再キック・見張りアラート誘発）を引き起こす。CI（`node --check` / `wrangler --dry-run`）でも素通りするため、`new Date()` へ最優先修正する |
| **高** | **`isAllCancelled` による定期カードの誤クローズ（確定バグ）** | `src/handlers/jobs/eventNotify.js` L1065 の `const isAllCancelled = decisions.every((d) => !d.isReady);` は、`SPECTATOR_REQUEST`（観戦枠への参加依頼）や `HELP_RECRUIT`（助っ人急募）など中止（`type: 'CANCEL'`）以外で `isReady: false` のケースも `true` と誤判定し、`closePeriodicCard()` で定期募集カード本体を受付終了・ボタン全無効化してしまう。結果、観戦枠合流や助っ人エントリーの導線が壊れるため、`decisions.every((d) => d.type === 'CANCEL')` 等へ修正が必要 |
| **高** | **月曜自動締切と水曜前回カード削除（`isClosedCard`）の競合による削除・DBクローズ漏れ（確定バグ）** | 月曜 09:00〜09:09 の相乗り締切（`src/handlers/scheduled.js` L662〜674）は Discord カードへ `🔒 [受付終了]` を付けて灰色化・ボタン無効化するだけで `recruitments.status` を更新しない。一方、翌水曜 12:00 の `closePreviousPeriodicRecruitments()`（`src/handlers/jobs/periodicCards.js` L195）は `if (!embed || isClosedCard(m)) return false;` で既クローズカードを除外するため、**月曜締切済み（および土日20:00中止済み）の前回カードは水曜に物理削除されずチャンネルに残留し、月曜経由のカードは DB `recruitments.status` も永遠に `'open'` のまま残る**。月曜締切側の `closePeriodicCard()` 統一（DB `'closed'` 化）と、水曜前回削除側の `isClosedCard()` 除外見直しが必要 |
| **高** | **`spectator_accept`（20:00 観戦枠合流）導線のカードID誤参照による100%機能不全（確定バグ）** | `src/handlers/jobs/eventNotify.js` L744〜765・L894〜925 は、20:00 判定の観戦枠依頼を定期募集カードとは**別の返信メッセージ**（Embed なし、`spectator_accept:<dayKey>:<lobbyKey>` ボタンのみ）として投稿する。しかし押下ハンドラ `src/handlers/buttons/periodicRecruit.js` L394〜446 は `const msgId = interaction.message.id;`（＝20:00 依頼メッセージ自身の ID）を定期カードIDとして扱うため、`getRecruitmentByMessageId()` が常に `null` になり、フォールバック側も Embed 不在で `readDayEntryLines({})` が空となり、**毎回「観戦希望でエントリーされている方のみが対象」で弾かれて合流が成立しない**（仮に通過しても依頼メッセージ自身を `PATCH` してしまう）。`custom_id` へのカードID埋め込み、または `message_reference` / 当日カード検索からの解決へ修正が必要 |
| **高** | **`HELP_RECRUIT`（20:00 助っ人急募）導線のカードID誤参照による100%例外失敗（確定バグ）** | `src/handlers/jobs/eventNotify.js` L768〜783・L926〜945 は、20:00 判定の助っ人急募を定期募集カードとは**別の返信メッセージ**（Embed なし、`${def.joinPrefix}:single` ボタンのみ）として投稿する。押下時に動く `src/handlers/buttons/periodicRecruit.js` L532 の `join_periodic` ハンドラも `interaction.message.id`（＝助っ人急募メッセージ自身の ID）を取得するため、L548 の `if (!msg.embeds \|\| msg.embeds.length === 0) throw new Error("Embedが見つかりません");` で **100% 例外失敗し、ユーザーには `type: 6` の無反応のまま管理者アラート（`notifyAdminError`）だけが発火する**。定期募集カードへのリンクボタン化、または対象カードIDの解決処理追加が必要 |
| **高** | **`proxy_add_submit`（代理追加）の DB 台帳未同期（確定バグ）** | `src/handlers/buttons/periodicRecruit.js` L982〜1027 の `proxy_add_submit:` は元メッセージの埋め込み `metadata.joined` のみを更新して Discord カードを `PATCH` し、`recruitment_participants` への `recordParticipant()` 登録を行っていない（監査ログ `PROXY_ADD` のみ記録）。そのため次に誰かが都度募集カードの参加・辞退・見学ボタンを押すと、DB 駆動モード（`rebuildAdhocMetadataFromDb`）により `recruitment_participants` から名簿が再構築され、**代理追加したメンバーがカードから消失する**（代理追加による満員成立処理も未発火）。DB 台帳同期の追加が必要 |
| **高** | **Cloudflare Cron 5本上限と cron 統合方針** | 現行 `wrangler.toml` は無料枠上限5本（①水12時・②金19時・③土日17時・④土日20時・⑤5分毎）をフル消費しており、⑤ `*/5` に8種以上のジョブが相乗りしている。①〜④も `*/5` 側の時刻窓判定へ統合して枠を空けるか、Workers 有料プランへ移行するか、現行5本＋`pg_cron` 保険構成を維持するかの判断 |
| **高** | **`/welcome` ボタンの本番反映・文言・入力仕様確認** | 実コード `getWelcomeComponents()` には Row 3 に参加登録ボタン（`onboarding_open_modal`）が実装済みだが、①Discord 本番の既設 `/welcome` パネルが最新3行構成で再投稿済みか実機確認が必要、②`getWelcomeContent()` 本文は `#自己紹介`・マイページ・`/lane` `/ign` のみを案内し Row 3 ボタンへの言及がない、③`src/services/onboardingModal.js` の `VALID_LANES` は `FILL` 許可・`ALL`/`BOT` 非許可であり、`src/utils/helpers.js`（`ALL`/`BOT` 許可）と入力仕様が食い違っている |
| **中** | **`/ranking` の `ktm_players` 取得 `limit=50` による集計漏れ（確定バグ）** | `src/handlers/ranking.js` L20 が `ktm_players` を `order=mmr.desc&limit=50` で取得しているため、メンバー98名（うちゴールド以下55名）に対して MMR 51位以下の中初級者層が `statsMap` に入らず、最多勝利・最高勝率・最多参戦の全ランキングから完全に除外されている。`fetchSupabaseAll` での全件取得へ修正が必要 |
| **中** | **`CRON_SECRET` のヘッダ統一とローテーション運用手順** | [`secrets-ledger.md`](../../docs/secrets-ledger.md) の通り 2026-12-08 に4か所（Portal / CF / GH / SV）の統一・旧名削除・ローテーション・HTTP 200 疎通検証は完了済み。残る論点を ①Portal 側の `Authorization: Bearer` vs `x-cron-secret` ヘッダ統一、②今後の定期ローテーション運用手順の2点に絞って確定する（`DISCORD_TOKEN` → `DISCORD_BOT_TOKEN` 移行は同台帳の通り意図的保留） |
| **中** | **カジノ装飾 revert 理由の確認と方針決定** | 現行 `src/handlers/bet.js` はシンプルな Embed 構成であり、過去に実施されたカジノ装飾 revert の理由がコードコメント・設計書に明文化されていない（シェル禁止のため `git log` 未確認）。revert 理由を確定し、第7章「決定事項（やらないこと）」へ残すか再装飾を検討するかを判断 |
| **中** | **シークレットお見合い便（`secret_match_*`）の規約例外（成功断定即時応答＋エラー握りつぶし）** | `src/handlers/buttons/registrationMentorship.js` L246〜357 の `secret_match_accept:` / `secret_match_decline_all:` / `secret_match_decline:` は、第3.2節の「成功断定の即時応答＋`waitUntil` 禁止」規約に反し、`fetchPortalAPI('/api/mentorship/matchmaker')` の成否を待たずに `type: 7` で成功断定＆ボタン撤去してしまう（`catch` は `console.error` のみで `notifyAdminError` も失敗時再回答手段もなし）。Deferred（`type: 6`）＋成否確定後のメッセージ更新＋エラー通知へ是正が必要 |
| **中** | **URL 解決混在（`getPortalUrl` vs `CONFIG.PORTAL_URL`）と生 `fetch()` タイムアウト未設定の統一** | ①`src/handlers/components.js` L82 `executeMentorshipClaim()`（API送信先）および `src/handlers/ranking.js` L117・`src/handlers/bet.js` L68/L126・`src/ui/embeds.js` L176（リンクボタン）が `getPortalUrl(env)` でなく `CONFIG.PORTAL_URL` を直参照しており `PORTAL_API_URL`/`LOCAL_API_URL` 切替が効かない。②`src/utils/api.js`（`patchInteractionResponse`/`sendInteractionFollowup`）・`src/utils/discordRoles.js`・`src/utils/alert.js`（Webhook）・`src/utils/periodicChannelTopic.js`・`src/handlers/jobs/introWatcher.js`・`src/handlers/components.js`（`executeMentorshipClaim`）・`src/index.js`（`/sync-bot-description`）等の生 `fetch()` にタイムアウト設定が抜けている（第3.2節・第4.1節参照）。`getPortalUrl(env)` / `fetchPortalAPI()` / `AbortSignal.timeout()` への統一が必要 |
| **中** | **Bot 管理者クイック操作（`/api/admin/*`）と Portal `src/proxy.ts` の認証矛盾** | `src/handlers/buttons/adminQuickActions.js`・`src/handlers/modals.js` は `fetchPortalAPI`（`X-Bot-Secret`）で Portal の `/api/admin/fix-match`・`/api/admin/adjust-mmr`・`/api/admin/init-mmr` を呼ぶが、Portal 側 `src/proxy.ts` は `/api/admin/*` で `X-Bot-Secret` を許可しておらず到達前に 401 遮断される構造（[`PORTAL_DESIGN.md`](../../../04_PORTAL/docs/PORTAL_DESIGN.md) 第6.2節連動）。Discord 側管理ボタンを廃止して Portal 管理画面へ一本化するか、認証経路を直すかの判断 |
| **低** | **初中級チャット仮押さえ（`lowbandPoll`）の2027年1月開始手順整合** | `02_FACTORY/TODO.md` には `LOWBAND_CHAT_CHANNEL_ID` 設定または `/post-lowband-poll?channel_id=...` 実行とあるが、現行 `src/index.js` に `/post-lowband-poll` エンドポイントは未実装（水曜12:00の自動連動のみ）。開始前に `src/config.js` 設定のみで足りるか、ワンショットエンドポイントを追加するかを確認 |
| **低** | **残存デッドコード・テストCI化の整理** | ①**到達不能分岐**: `src/handlers/buttons/adminQuickActions.js` L20〜24 の `portal_recruit` / `portal_stats` / `portal_lane` / `portal_ign`（`src/handlers/components.js` で先行する `handlePortalBasicsButtons` が全件処理済みのため到達不能）、②**未使用関数・未呼出監査ログ**: `src/handlers/jobs/periodicCards.js` L162 `updateRecruitment()`（非export・未呼出）、`src/handlers/buttons/recruitCard.js` の未呼出 `recordRecruitmentActivity`（`auditAction`/`auditStyle` 代入のみで都度募集の監査ログ未記録）、`src/ui/embeds.js` L402 `extractPlayersFromEmbed()`、`src/utils/supabase.js` L99 `getPlayersByNames()`、および既知残骸（`src/config.js` `GAS_URL`、`src/handlers/commands.js` `handleRolesCommand`、Portal 側停止中の `/api/push/notify-recruit` 呼出）の撤去整理と、`npm run dryrun:recruitment` の GitHub Actions `ci.yml`（`bot-syntax`）組み込み判断 |

---

> 💡 **思考トリガー**: `03_SYSTEMS/ktm_bot` で水曜・土日以外の新しい定期通知を追加したくなったとき、`wrangler.toml` の 5本上限を崩さず `*/5` 相乗りへ載せるなら、どの JST 時刻窓と `bot_cron_runs` の冪等キー・`pg_cron` 監視要否をセットで設計すれば二重発火と無言停止の両方を防げるか？
