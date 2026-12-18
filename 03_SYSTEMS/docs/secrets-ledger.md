---
title: "Sovereign OS シークレット・環境変数 統合台帳"
status: verified
source_type: official
published_at: 2026-12-08
captured_at: 2026-12-08
verified_at: 2026-12-08
tags: [Security, Infrastructure, Secrets, Ledger, SSoT]
---

# 🔐 Sovereign OS シークレット・環境変数 統合台帳

> **絶対原則**: 本ファイルには **シークレットの値（トークン・パスワード・キー文字列）を一切記載しない**。名前・置き場所・用途・コード参照箇所・移行状態のみを管理する単一の真実の源（SSoT）とする。
> **出典**: Bot 指示文45（`03_SYSTEMS/ktm_bot/docs/specs/45-secret-inventory-and-naming.md`）および 2026-12-08 実コード全量調査。

---

## 📏 1. 命名規則（全プラットフォーム共通）

1. **同一鍵＝同一名**: 同じ鍵・同じ値を複数プラットフォームに配置する場合、すべて同じ環境変数名に統一する。略称の揺れ（`GH_` vs `GITHUB_`、`KTM_` vs `BOT_`）を作らない。
2. **プラットフォーム標準名の例外**:
   - Vercel の `CRON_SECRET` はプラットフォーム標準名のため変更しない（他の全箇所を `CRON_SECRET` に揃える）。
   - Next.js のブラウザ露出変数（`NEXT_PUBLIC_*`）はフレームワーク制約のため例外とする。
   - Supabase Vault（`vault.decrypted_secrets`）の小文字スネークケース名（`vercel_cron_secret`, `github_dispatch_token`）は既存 SQL 関数から参照されているため名前を維持し、値のみ本台帳と同期管理する。
3. **接頭辞の基準**:
   - **外部サービス固有の鍵**: サービス名を先頭に置く（`DISCORD_BOT_TOKEN`, `SUPABASE_SERVICE_ROLE_KEY`, `GITHUB_ACTIONS_TOKEN`, `RIOT_API_KEY`, `GEMINI_API_KEY`, `YOUTUBE_*`）。
   - **自前の内部連携シークレット**: 「受け手（守られる側）」の接頭辞を付ける（`PORTAL_BOT_SECRET`, `PILOT_DIGEST_SECRET`, `PILOT_SESSION_SECRET`, `PILOT_SECRET_TOKEN`, `BOT_TRIGGER_KEY`, `BOT_WORKER_URL`）。

---

## 🗺️ 2. 管理対象プラットフォーム（全5か所）

| 略称 | プラットフォーム / プロジェクト | 2026-12-08 棚卸し件数 |
|---|---|---|
| **P** | Vercel `my-work-8jbd`（`04_PORTAL`） | 27件（26ユニーク名、Webhook Prod/Preview別） |
| **Pi** | Vercel `ktm-pilot`（`05_PILOT`） | 13件 |
| **CF** | Cloudflare Worker `ktm-os-worker`（`03_SYSTEMS/ktm_bot`） | 9件（全て Secret） |
| **GH** | GitHub Actions Repository secrets（`Kazu999-3/my_work`） | 15件 |
| **SV** | Supabase Vault（`vault.decrypted_secrets`） | 2件（`pg_cron` から参照） |

---

## 🔄 3. 改名・統一・削除・ローテーション対象一覧

| 正式名（統一後） | 現在の別名・残骸 | 置き場所（現状） | 主なコード参照箇所 | ステータス / アクション |
|---|---|---|---|---|
| **`CRON_SECRET`** | `vercel_cron_secret` (SV)<br>*(旧 `PORTAL_CRON_SECRET` / `VERCEL_CRON_SECRET` 削除済)* | P, CF, GH, SV | `04_PORTAL/src/app/api/cron/*` 等12件<br>`03_SYSTEMS/ktm_bot/src/handlers/scheduled.js`<br>`.github/workflows/portal-weekly-crons.yml` 等5件<br>`04_PORTAL/supabase/migrations/93,96,100,115,116` | **✅ ローテーション＆疎通検証完了（2026-12-08）**<br>4か所統一・Portal再デプロイ・HTTP 200実測済 |
| **`BOT_TRIGGER_KEY`** | *(旧 `KTM_TRIGGER_KEY` / `INTERNAL_GAS_SECRET` 削除済)* | P, CF, GH | `03_SYSTEMS/ktm_bot/src/index.js`<br>`04_PORTAL/src/app/api/cron/bot-backup/route.ts`<br>`.github/workflows/ktm-bot-cron-backup.yml`, `onboarding-intro-watcher.yml` | **✅ 統一＆疎通検証完了（2026-12-08）**<br>3か所新値統一・旧名削除・HTTP 200実測済 |
| **`BOT_WORKER_URL`** | *(旧 `KTM_WORKER_URL` 削除済)* | P, GH | `04_PORTAL/src/app/api/cron/bot-backup/route.ts`<br>`.github/workflows/ktm-bot-cron-backup.yml`, `onboarding-intro-watcher.yml` | **✅ 統一完了（2026-12-08）**<br>GH登録・旧名削除済 |
| **`GITHUB_ACTIONS_TOKEN`** | `github_dispatch_token` (SV)<br>*(旧 `GH_ACTIONS_TOKEN` 削除済)* | P, CF, SV *(任意でPi)* | `03_SYSTEMS/ktm_bot/src/handlers/scheduled.js`<br>`04_PORTAL/src/lib/edgeTask.ts`<br>`05_PILOT/src/app/api/admin/tasks/trigger`, `retry-all` | **✅ 統一完了（2026-12-08）**<br>P新名登録・旧名削除済 |
| **`DISCORD_BOT_TOKEN`** | `DISCORD_TOKEN` (CF) | P, CF | `04_PORTAL` 14ファイル + `scripts/` 19ファイル<br>`03_SYSTEMS/ktm_bot/src/` 11ファイル | **⏳ 意図的保留（デュアル参照済）**<br>Bot再発行による切断回避のため次回更新時に統一 |
| **`SUPABASE_SERVICE_ROLE_KEY`** | *(旧 `SUPABASE_KEY` 削除済)* | P, Pi, CF, GH | `04_PORTAL/src/lib/supabaseAdmin.ts`, `edgeTask.ts`<br>`05_PILOT/src/lib/supabaseClient.ts`, `proxy.ts`<br>`03_SYSTEMS/ktm_bot/src/utils/supabase.js`<br>`.github/workflows/` 9件 | **✅ 統一＆疎通検証完了（2026-12-08）**<br>全4か所統一・旧名削除済 |
| *(削除)* | `DISCORD_KTM_CHANNEL_ID` (P) | *(削除済)* | 参照 0件 | **✅ 削除完了（2026-12-08）** |
| *(Pi専用)* | `YOUTUBE_OAUTH_CLIENT_ID` (P)<br>`YOUTUBE_OAUTH_CLIENT_SECRET` (P)<br>`YOUTUBE_OAUTH_REFRESH_TOKEN` (P) | Pi のみ *(P削除済)* | `05_PILOT/src/app/api/youtube/*` のみ | **✅ P側残骸3件削除完了（2026-12-08）** |
| **`YOUTUBE_MANUAL_REVIEW_PLAYLIST_ID`** | *(P側誤配置削除済・Piへ移行済)* | Pi のみ | `05_PILOT/src/app/api/youtube/queue/route.ts`<br>`scripts/auto_close_terminal_errors.py` | **✅ 移行＆P側削除完了（2026-12-08）** |

---

## ✅ 4. 現状維持シークレット一覧（命名統一済み・固有用途）

| カテゴリ | 名前 | 置き場所 | 用途 |
|---|---|---|---|
| **内部連携** | `PORTAL_BOT_SECRET` | P, CF, GH | Bot / GitHub Actions → Portal の `X-Bot-Secret` 認証 |
| | `PILOT_DIGEST_SECRET` | Pi, CF | Bot → Pilot の毎朝ダイジェスト API 認証 |
| | `PILOT_SECRET_TOKEN` | Pi, GH | Pilot ログイン・管理 API 認証 |
| **Supabase** | `NEXT_PUBLIC_SUPABASE_URL` | P, Pi | Next.js クライアント公開用 Supabase URL |
| | `NEXT_PUBLIC_SUPABASE_ANON_KEY` | P, Pi | Next.js クライアント公開用 anon キー |
| | `SUPABASE_URL` | CF, GH | Cloudflare Worker / GitHub Actions 用 Supabase URL |
| | `DATABASE_URL` | GH | Postgres 直接接続（`db-backup`, `migrate`, `health-report`） |
| **外部API・共通** | `GEMINI_API_KEY` | P, Pi, GH | Gemini API キー |
| | `RIOT_API_KEY` | P, Pi, GH | Riot Games API キー |
| | `RIOT_GAME_NAME` | P, Pi | オーナー Riot ID（GameName） |
| | `RIOT_TAG_LINE` | P, Pi | オーナー Riot ID（TagLine） |
| | `GROQ_API_KEY` | GH | `absorber.yml` 音声文字起こし用 |
| | `CLOUDFLARE_API_TOKEN` | GH | `ktm-bot-deploy.yml` Wrangler デプロイ用 |
| | `BACKUP_PASSPHRASE` | GH | `db-backup.yml` バックアップ暗号化合言葉 |
| | `YOUTUBE_COOKIES_TXT` | GH | `absorber.yml`, `ktm-cloud-worker.yml` yt-dlp 用 |
| **Portal固有** | `ADMIN_PASSWORD` | P | Portal 管理者ログインパスワード |
| | `ADMIN_SESSION_SECRET` | P | Portal セッション署名鍵 |
| | `DISCORD_CLIENT_SECRET` | P | Discord OAuth ログイン用 |
| | `DISCORD_GUILD_ID` | P | KTM Discord サーバー ID |
| | `DISCORD_KTM_WEBHOOK_URL` | P *(Prod/Preview 2件)* | Discord 通知 Webhook（本番・検証で意図的に分離） |
| | `VAPID_SUBJECT` | P | Web Push VAPID サブジェクト |
| | `VAPID_PRIVATE_KEY` | P | Web Push VAPID 秘密鍵 |
| | `NEXT_PUBLIC_VAPID_PUBLIC_KEY` | P | Web Push VAPID 公開鍵 |
| **Pilot固有** | `PILOT_SESSION_SECRET` | Pi | Pilot セッション署名鍵 |
| | `DISCORD_PILOT_WEBHOOK_URL` | Pi | Pilot 直結 Discord `#エラーログ` 通知 Webhook（04 経由を廃止し 05 完結化） |

---

## 🔄 5. `CRON_SECRET` ローテーション手順書（値の設定・更新・確認）

> **注意**: 途中で止めると定期ジョブ（`coach_daily`・オンボーディング・宝くじ等）が HTTP 401 になるため、4か所の設定と Portal 再デプロイは同じ時間帯に一気に行う。**秘密情報の値はファイル・チャットに一切保存しない。**

1. **新しいランダム値を用意する**（ローカルで生成し、ブラウザ操作中のみクリップボードに保持。32バイト以上のURLセーフ文字列推奨）。
2. **Vercel `my-work-8jbd`（Portal）**:
   - Settings → Environment Variables → `CRON_SECRET`（Production）を新しい値に更新する。
   - まだ変更を反映しない（後続の3か所を揃えてから再デプロイする、または先に他3か所を更新してから再デプロイする）。
3. **Cloudflare Worker `ktm-os-worker`**:
   - Workers & Pages → `ktm-os-worker` → Settings → Variables and Secrets → `CRON_SECRET`（Secret）を同じ新しい値で上書き（または CLI `npx wrangler secret put CRON_SECRET`）。
   - 旧名 `PORTAL_CRON_SECRET` が残っている場合は、動作確認後に削除する。
4. **GitHub Actions（`Kazu999-3/my_work`）**:
   - Settings → Secrets and variables → Actions → Repository secrets → `CRON_SECRET` を同じ新しい値に更新する。
   - 旧名 `VERCEL_CRON_SECRET` が残っている場合は、動作確認後に削除する。
5. **Supabase Vault（`pg_cron` 参照用）**:
   - Supabase Dashboard → SQL Editor（または Vault 画面）で `vercel_cron_secret` の値を新しい値に更新する（`SELECT vault.update_secret((SELECT id FROM vault.secrets WHERE name = 'vercel_cron_secret'), '<新しい値>');`）。
6. **Vercel Portal 再デプロイ**:
   - Vercel `my-work-8jbd` の最新 Production デプロイを Redeploy して新しい `CRON_SECRET` を読み込ませる。
7. **疎通確認**:
   - Bot の `/trigger-scheduled?mode=coach_daily` を手動実行し、HTTP 200（401 が解消していること）を確認する。
   - GitHub Actions の `Portal Scheduled Crons`（`workflow_dispatch`）で `onboarding-daily` 等を1件手動実行し、HTTP 200 を確認する。

---

## 🧠 設計判断の経緯（没理由）
- **採用（デュアル参照による段階移行）**: 先にコード側を「新名優先・旧名フォールバック」へ更新してデプロイすることで、ダッシュボード上の改名作業を分割しても本番が落ちない構造にした。
- **採用（GitHub Actions `CRON_SECRET` のフォールバック順）**: GitHub Actions には既に古い残骸の `CRON_SECRET` が存在するため、移行期間中は `secrets.VERCEL_CRON_SECRET || secrets.CRON_SECRET` の順で参照する。これにより、ローテーション前は現行の `VERCEL_CRON_SECRET` で動き続け、ローテーション時に `CRON_SECRET` へ新値を上書き＋`VERCEL_CRON_SECRET` を削除した瞬間に無停止で切り替わる。
- **不採用（Discord Bot Token の強制リセット統一）**: Discord Bot Token は再発行（Reset）すると既存接続が即切断されるため、値が手元に無い状態で無理に今リセットする案は不採用とし、コード側のみデュアル参照を先行導入する方針とした。

> 💡 **思考トリガー**: 次回新しい定期ジョブや外部 API キーを追加するとき、Vercel・Cloudflare・GitHub Actions・Supabase Vault のどの組み合わせで共有するかを本台帳に1行追記してから登録すると、名前ズレや残骸の再発を防げるか？
