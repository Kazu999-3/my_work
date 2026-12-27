---
title: "KTM Portal（04_PORTAL）詳細設計書"
status: experimenting
source_type: empirical
published_at: 2026-12-23
captured_at: 2026-12-23
verified_at: 2026-12-24
tags: [KTM, Portal, NextJS, Supabase, Architecture, Design, SSoT]
---

# KTM Portal（`04_PORTAL`）詳細設計書

本書は、プロジェクト全体設計書（正本：[`KTM_DESIGN.md`](../../02_FACTORY/KTM_DESIGN.md)）の配下に位置する **KTM Portal（`04_PORTAL`）の個別設計書** である。
実コード（`04_PORTAL/src/**`、`04_PORTAL/package.json`、`04_PORTAL/vercel.json`、`04_PORTAL/next.config.ts`）および確定運用記録（`03_SYSTEMS/docs/secrets-ledger.md`、`02_FACTORY/DAILY_LOG.md`）から確認できた仕様のみを記載し、推測による補完は行わない。

> **更新ルール**: 画面・API・認証・Supabaseテーブル・決定事項を変更した場合は、必ず実コードと突合して本書を更新し、全体構成に影響する変更は [`KTM_DESIGN.md`](../../02_FACTORY/KTM_DESIGN.md) へも同期する。

---

## 1. 概要（役割、技術構成、デプロイ）

### 1.1 位置づけと役割

- **上位正本**: [`02_FACTORY/KTM_DESIGN.md`](../../02_FACTORY/KTM_DESIGN.md)（プロジェクト全体設計書）
- **ミッション**: Discord コミュニティ「KTM」（98名・うちゴールド以下55名）の **公式Web基盤**。最上位KPIである **中初級者（ゴールド以下）の離脱防止・定着** と、週末（土日 21:00）定期カスタムの公平かつ円滑な運営を支える。
- **担当コアプロダクト**: 7大コアプロダクトのうち、**①バランサー**・**②MMR** を主担当とし、加えて名簿・戦績・師弟マッチング（教えて先輩）・カジノ・オンボーディング個別案内・運営状況可視化を提供する。

### 1.2 技術構成と境界ルール

| 項目 | 仕様・実測値 | 出典ファイル |
| :--- | :--- | :--- |
| **フレームワーク** | Next.js `16.4.6`（App Router / Turbopack）、React `19.2.8`、TypeScript（`strict: true`） | `04_PORTAL/package.json`, `tsconfig.json` |
| **スタイリング / UI** | Tailwind CSS `^4`、`lucide-react`、`framer-motion`、`canvas-confetti` | `04_PORTAL/package.json` |
| **可視化 / Markdown** | `recharts`（動的読込で初回JS削減）、`react-markdown` + `remark-gfm` | `04_PORTAL/package.json`, `player/[id]/page.tsx` |
| **データ / バリデーション** | `@supabase/supabase-js`（PostgreSQL + Realtime）、`zod` | `04_PORTAL/package.json` |
| **通知 / PWA** | `web-push`（VAPID Web Push）、`manifest.webmanifest` + Service Worker（`PwaRegister`） | `04_PORTAL/src/app/layout.tsx`, `api/push/send/route.ts` |
| **セキュリティヘッダ** | `X-Frame-Options: DENY`、`CSP: frame-ancestors 'none'`、`X-Content-Type-Options: nosniff`、`Referrer-Policy: strict-origin-when-cross-origin` | `04_PORTAL/next.config.ts` |
| **境界ルール（厳守）** | **`04_PORTAL` 外のファイルを `import` しない**。共有JSON（`ktm_tiers.json` 等）は `04_PORTAL/src/shared/` に自己完結して保持する（Vercelビルド時の `Module not found` 防止）。`05_PILOT` と共通の純粋ロジックは `packages/shared/src/lib/` を正本（SSoT）とし、`npm run sync:shared` で `04_PORTAL/src/lib/` へ同期＋CI（`shared-sync-check`）でドリフト検知する（2026-12-28 導入） | `04_PORTAL/next.config.ts`（`turbopack.root`）, `01_INTEL/NEXUS_INDEX.md`, `packages/shared/README.md` |

### 1.3 デプロイ・実行基盤

- **ホスティング**: Vercel プロジェクト **`my-work-8jbd`**（本番URL: `https://my-work-8jbd.vercel.app`）
- **Root Directory**: `04_PORTAL`
- **実行リージョン**: `hnd1`（東京リージョン、`04_PORTAL/vercel.json`）
- **定期実行（Vercel Cron）**: **`crons: []`（全廃済み）**。Vercel無料枠（Fluid Active CPU 4時間/月）保護のため、定期ジョブは GitHub Actions（`.github/workflows/portal-weekly-crons.yml` 手動実行維持）や Cloudflare Workers（`ktm_bot`）、Supabase `pg_cron` へ退避済み。

```mermaid
flowchart LR
    User["ブラウザ / PWA (一般・管理者)"] -->|"HTTPS"| Vercel["Vercel: my-work-8jbd (root: 04_PORTAL / hnd1)"]
    Bot["ktm_bot (Cloudflare Workers)"] -->|"x-bot-secret"| Vercel
    Cron["GitHub Actions / Supabase pg_cron"] -->|"CRON_SECRET"| Vercel

    subgraph Portal["04_PORTAL (Next.js 16 App Router)"]
        Proxy["src/proxy.ts (/admin*, /api/admin*, /ktm-admin* のみ)"]
        UI["17画面 (App Router UI)"]
        API["Route Handlers (/api/*)"]
        Shared["src/shared/*.json (外部import禁止)"]
    end

    Vercel --> Portal
    Proxy -->|"管理パスのみ通過"| UI
    Proxy -->|"管理APIのみ通過"| API
    Vercel -->|"matcher対象外は各ルート個別認証"| API
    API <-->|"Service Role / RPC"| Supabase[("Supabase PostgreSQL + Realtime")]
    API <-->|"Account/League/Match API"| Riot["Riot Games API (Asia)"]
    API <-->|"OAuth2 / REST v10 / Webhook"| Discord["Discord API"]
    API -->|"VAPID"| Push["Web Push 配信"]
    API -->|"比較・深掘り分析"| Gemini["Gemini API"]
```

### 1.4 必須環境変数一覧（Vercel `my-work-8jbd` / `04_PORTAL`）

環境変数の全体台帳（正本）は [`03_SYSTEMS/docs/secrets-ledger.md`](../../03_SYSTEMS/docs/secrets-ledger.md) を参照する。**本書・台帳ともにシークレットの値は一切記載しない。**

| カテゴリ | 環境変数名 | 公開範囲 | 必須度 | 主な用途・参照箇所 |
| :--- | :--- | :---: | :---: | :--- |
| **Supabase** | `NEXT_PUBLIC_SUPABASE_URL` | ブラウザ可 | **必須** | Supabase プロジェクトURL（`supabaseClient.ts` / `supabaseAdmin.ts`） |
| **Supabase** | `NEXT_PUBLIC_SUPABASE_ANON_KEY` | ブラウザ可 | **必須** | クライアント参照・Realtime用 anon キー |
| **Supabase** | `SUPABASE_SERVICE_ROLE_KEY` | サーバー専用 | **必須** | サーバー側RLSバイパス書き込み用（`supabaseAdmin.ts`）。未設定時は anon にフォールバックし管理書き込みが全滅するため本番必須 |
| **認証** | `ADMIN_SESSION_SECRET` | サーバー専用 | **必須** | `admin_session` および `ktm_user_session` の HMAC-SHA256 署名・検証鍵（`proxy.ts` / `adminSession.ts` / `userSession.ts`） |
| **認証** | `ADMIN_PASSWORD` | サーバー専用 | フォールバック | パスワードログイン廃止後も `ADMIN_SESSION_SECRET` 未設定時のフォールバック署名鍵・緊急時手元トークン生成用として残存 |
| **認証** | `ADMIN_DISCORD_IDS` | サーバー専用 | 推奨 | 管理者許可 Discord ID（カンマ区切り）。未設定時はオーナーID（`697220229964759130`）のみ管理者扱い |
| **認証** | `DISCORD_CLIENT_ID` *(または `NEXT_PUBLIC_DISCORD_CLIENT_ID`)* | ブラウザ可 | 推奨 | Discord OAuth2 クライアントID（未設定時はコード内既定値を使用） |
| **認証** | `DISCORD_CLIENT_SECRET` | サーバー専用 | **必須** | Discord OAuth2 トークン交換用（`/api/auth/discord/callback`） |
| **内部連携** | `PORTAL_BOT_SECRET` | サーバー専用 | **必須** | `ktm_bot`・GitHub Actions からの `x-bot-secret` 認証（`botAuth.ts`）。未設定時は全拒否（fail-open廃止済み） |
| **内部連携** | `CRON_SECRET` | サーバー専用 | **必須** | GitHub Actions・Supabase `pg_cron` からの認証。`proxy.ts`/`verifyAdminSession` 系は `x-cron-secret`、`/api/cron/*` は `Authorization: Bearer`、`/api/push/send`・`/api/onboarding/process-intro` は両方対応（詳細は第6.1節） |
| **内部連携** | `BOT_TRIGGER_KEY` / `BOT_WORKER_URL` | サーバー専用 | 連携時必須 | Portal から `ktm_bot`（Cloudflare Worker）を呼び出すバックアップ等のトリガー認証・接続先 |
| **内部連携** | `GITHUB_ACTIONS_TOKEN` | サーバー専用 | 連携時必須 | `src/lib/edgeTask.ts` 等からの GitHub Actions ディスパッチ用 |
| **Discord** | `DISCORD_BOT_TOKEN` | サーバー専用 | **必須** | 個別案内チャンネル監視・一斉連絡・ロール同期・フォーラムスレッド作成 |
| **Discord** | `DISCORD_GUILD_ID` | サーバー専用 | **必須** | KTM Discord サーバー ID |
| **Discord** | `DISCORD_KTM_WEBHOOK_URL` | サーバー専用 | **必須** | 試合結果・カジノ高額当選・エラー等の Discord 通知 Webhook（Prod / Preview で分離管理） |
| **外部API** | `RIOT_API_KEY` | サーバー専用 | **必須** | Riot Games API（PUUID/ランク同期、`/analyzer` 戦績取得） |
| **外部API** | `GEMINI_API_KEY` | サーバー専用 | **必須** | `/analyzer` の深掘り・2人比較AI分析 |
| **外部API** | `RIOT_GAME_NAME` / `RIOT_TAG_LINE` | サーバー専用 | 任意 | `/api/analyzer/deep-intel` 等でプレイヤー未指定時のオーナー Riot ID 既定値 |
| **Web Push** | `NEXT_PUBLIC_VAPID_PUBLIC_KEY` | ブラウザ可 | **必須** | ブラウザ側 Push 購読登録用 VAPID 公開鍵 |
| **Web Push** | `VAPID_PRIVATE_KEY` | サーバー専用 | **必須** | `web-push` 配信署名用 VAPID 秘密鍵（`/api/push/send`） |
| **Web Push** | `VAPID_SUBJECT` | サーバー専用 | 推奨 | VAPID サブジェクト（未設定時は `mailto:admin@ktm.local`） |

---

## 2. 画面一覧と役割（一般/管理者、モバイル下部ナビ4件）

### 2.1 共通レイアウト・ナビゲーション構造

- **ルートレイアウト（`src/app/layout.tsx`）**: `ThemeProvider`（既定ライトテーマ、FOUC防止スクリプト内蔵）、`PwaRegister`、`Toaster`、`OfflineNotifier`、`ApiErrorWatcher`、`Sidebar`、`BackButton`、`BackToTop` を全画面共通で配置。
- **デスクトップサイドバー（`src/components/Sidebar.tsx`）**: 折りたたみ対応（`localStorage: sovereign_sidebar_collapsed`）。`main` / `play`（カスタムで遊ぶ）/ `records`（みんなの記録）/ `social`（交流）/ `help`（困ったとき）/ `admin`（管理者のみ）の6グループで構成。下部に `UserAuthWidget`（Discordログイン・コイン残高・デイリーボーナス `+100` ワンタップ受取）および管理者ログイン時のみ `PushOptIn` を表示。
- **カスタム内サブナビ（`CustomSubNav`）**: `/balancer`・`/balancer/record`・`/history`・`/festival/pick` 上部で相互切替可能。
- **モバイル下部ナビ（4件固定＋メニューボタン）**:
  - 固定4項目: **①ホーム（`/`）**、**②カスタム（`/balancer`、`/history`・`/festival` 配下もアクティブ判定）**、**③教えて先輩（`/mentorship`、未マッチ後輩数バッジ付き）**、**④マイページ（`/mypage`）**
  - 右端に **「メニュー」ボタン** を配置し、押下で全機能ボトムシートドロワーを展開。
  - 下スクロールで自動退避・上スクロールで即時復帰するスマート退避機能を搭載。

```mermaid
flowchart TD
    Layout["RootLayout + Sidebar.tsx"]
    Layout --> MobileNav["モバイル下部ナビ (4件 + メニュー)"]
    MobileNav --> M1["ホーム (/)"]
    MobileNav --> M2["カスタム (/balancer)"]
    MobileNav --> M3["教えて先輩 (/mentorship)"]
    MobileNav --> M4["マイページ (/mypage)"]
    MobileNav --> Drawer["メニュー (全機能ドロワー)"]

    Layout --> Groups["画面グループ (全17画面)"]
    Groups --> General["一般向け (13画面)"]
    Groups --> Admin["管理者向け (3画面)"]
    Groups --> Auth["認証 (1画面)"]

    General --> G1["/ , /mypage , /player , /player/[id]"]
    General --> G2["/balancer , /balancer/record , /history , /festival/pick"]
    General --> G3["/leaderboard , /casino , /casino/rules , /mentorship , /guide"]
    Admin --> A1["/ktm-admin , /ktm-admin/weekly-stats , /analyzer"]
    Auth --> Au1["/login"]
```

### 2.2 全17画面一覧

| # | URL（ディレクトリ） | 区分 | 対象 | ナビグループ | 主な役割・仕様 |
| :---: | :--- | :--- | :--- | :--- | :--- |
| 1 | `/`（トップ） | 一般 | 全員 | `main` / モバイル | ポータル玄関口。次回カスタム開催状況カード（土日21:00・MMR1450帯内訳案内）、4大機能カード（マイページ・教えて先輩・バランサー・カジノ）、サブ機能グリッド、下部固定参加CTA |
| 2 | `/mypage` | 一般 | ログイン | `main` / モバイル | 本人設定・カルテの入口。`/api/player/preferences` を取得し、ログイン済みなら `/player/[name]?tab=[tab]` へ自動リダイレクト、未ログインならDiscordログイン案内を表示 |
| 3 | `/player` | 一般 | 全員 | — | プレイヤー一覧インデックス。サーバー側で `/leaderboard?tab=roster` へ即時リダイレクト |
| 4 | `/player/[id]` | 一般 | 全員 | `main`（`/player/*`） | プレイヤー詳細カルテ（他者閲覧・本人設定共用）。サマリー・分析（全レーン重ね合わせMMR推移グラフ・Hextech5軸レーダー）・ソロQ・相性/ライバル・履歴・設定（希望/NGレーン・格上許可・デイリー受取・師弟進捗）の6タブ構成 |
| 5 | `/balancer` | 一般 | 全員 | `play` / モバイル | チーム分けバランサー。参加者名簿、MMR1450基準の2帯編成、格差診断、ハンデ指定、BO3管理、お祭りシャッフル、チーム分け結果モーダル、進行中試合表示、管理者向けVC管理・MMR整合性確認 |
| 6 | `/balancer/record` | 一般 | 全員 | `play`（一体導線） | 試合結果記録画面。`/balancer` の進行中試合（`pending_id`）を引き継ぎ、スクショOCR（D&D・`Ctrl+V` 貼り付け対応＋クラウドエイリアス学習）または手動入力で10名スタッツ・勝敗・試合時間・最終戦フラグを登録 |
| 7 | `/history` | 一般 | 全員 | `play` | 過去の試合履歴閲覧。管理画面と共用の `MatchHistoryPanel` を配置し、プレイヤー/勝敗/ロール/公式・お祭りフィルタとMMR内訳・与ダメージバーを表示 |
| 8 | `/festival/pick` | 一般 | 全員 | `play` | お祭りピック＆少人数ドラフト。地域・ロール・クラス・縛りテーマ絞り込み、除外トグル、2〜10人ドラフト、5v5大会ドラフトモーダル、日曜お題モーダル、設定共有URL・キャプチャプレビュー |
| 9 | `/leaderboard` | 一般 | 全員 | `records` | 順位表＆名簿。ロール別MMRランキング、メンバー名簿（`RosterPanel`）、デュオ・チーム相性（`SynergyPanel`）、メタ統計、勝率の5タブ構成 |
| 10 | `/casino` | 一般 | ログイン（閲覧可） | `records` | カジノ総合ハブ。カスタム勝敗予想ベット、ミニゲーム4種（スロット・バカラ・ブッシュスカウト・Plinko）、ショップ（チケット購入・発動宣言・スクラッチ）、チップ送金、デイリーおみくじ・破産救済、コイン長者番付 |
| 11 | `/casino/rules` | 一般 | 全員 | `records`（`/casino`内） | カジノ全ゲームのルール・配当・当選確率・実測RTP公開ページ（静的キャッシュ `revalidate = 86400`） |
| 12 | `/mentorship` | 一般 | 全員 | `social` / モバイル | 教えて先輩！掲示板（`MentorshipHubPanel`）。後輩・先輩プロフィール登録/検索、引き受け・相談申請、シークレットお見合い便回答、成立ペア管理、フォーラムスレッド作成、成長カルテ |
| 13 | `/guide` | 一般 | 全員 | `help` | 総合使い方ガイド。クイックスタート・公式ルール＆特殊マッチ・Discord Bot使い方・ポータル機能ガイドの4タブ＋ヘッダー内Riot ID戦績検索 |
| 14 | `/login` | 認証 | 管理者 | — | 管理認証ページ。**Discord管理者アカウントログイン専用**（パスワード入力欄は2026-10-19に廃止）。認証済みなら `returnTo`（既定 `/ktm-admin`）へ遷移 |
| 15 | `/ktm-admin` | 管理者 | 管理者 | `admin` | コミュニティ管理ダッシュボード。4タブ（`players`: 名簿編集 / `history`: 戦績履歴・編集 / `onboarding`: 個別案内 / `ops`: 運営状況）＋別ページ `/ktm-admin/weekly-stats`・外部リンク（パイロット管制塔） |
| 16 | `/ktm-admin/weekly-stats` | 管理者 | 管理者 | `admin`（`/ktm-admin`内） | メンバー成績・MMR増減一覧。期間切替（1週間/2週間/1ヶ月/3ヶ月）、MMR増減順ソート、データなしメンバー非表示、非アクティブバッジ表示 |
| 17 | `/analyzer` | 管理者 | 管理者 | `admin` | LoLディープアナライザー。Riot API（最大35試合）＋Gemini AIによる単体プレイヤー深掘り分析（4タブ：概要/チャンプ/セッション/心理）および2人直接比較モード（`PlayerCompareView`） |

※ 試作機能 `/replay-paths`（および管理画面 `paths` タブ・`ReplayPathsPanel`・関連API）は 2026-12-24 に撤去済み（ルートは 404 / API は 410 Gone 化、物理ファイルも削除済み）。

---

## 3. 主要機能

### 3.1 バランサー（`/balancer`・`/balancer/record`）

- **2帯制ロビー編成（`src/lib/balancer/tierBand.ts`）**: 代表MMR **`1450`** を境界に上位帯（`UPPER`）・下位帯（`LOWER`）を判定。
  - **格上繰り上げ（`tier_promotion_pref`）**: `mix_ok`（優先繰り上げ） / `fill_only`（既定・穴埋め時のみ） / `never`（上の帯NG：上位帯編成から厳格保護で除外）。
  - **格下サポート（2026-12-24 統一確定）**: フラグ（`allow_lower_support`）設定に関係なく **上位帯全員を中初級ベース卓の補充候補**（MMR昇順・Pity降順）とし、オフレーン制限（MMR `1450〜1549` は第1希望以外 `NON_PRIMARY`、MMR `1550` 以上は第1・第2希望以外の完全オフロール限定 `STRICT_OFFROLE`）を維持する。仕様コメント・UIフラグ（管理画面列・バランサーバッジ/トグル）・`forceOffroleForLowerBand`・Bot側判定をすべて現行仕様へ統一済み。
- **公平チーム分け＆格差診断**: 参加10名〜100名（CPU保護上限）を受け付け、レーン別MMR最適化＋希望レーン考慮で複数提案を生成（`/api/balancer`）。対面格差 `GAP_THRESHOLD = 250` を超える外れ値を警告し、ハンデ参加時は計算上 `-150`（またはカスタム値）を差し引く。
- **進行中試合連携＆結果記録（一体運用）**: 確定したチーム分けを `edge_tasks`（`task_type: 'balancer_pending'`、有効期限3時間）へ保存し、`/balancer/record?pending_id=...` とカジノ勝敗予想の両方へ自動連携する。記録画面はスクショのOCR自動解析と学習済みエイリアス同期（`/api/admin/ocr-aliases`）を備え、確定後は `/api/match/record` がバリデーション→MMR計算→DB永続化（二重記録防止シグネチャ付き）→コイン/ベット/JP精算→Discord Webhook・VCクリア・Push通知を一括実行し、`sessionStorage`（`ktm_last_match_result`）経由で `/balancer` へ直前結果サマリーを表示する。

### 3.2 MMR（実力評価・整合性・ランクアイコン）

- **初期MMRテーブル（`src/lib/mmr.ts` `RANKS`）**: `IRON: 1100` / `UNRANKED: 1200` / `BRONZE: 1250` / `SILVER: 1350` / `GOLD: 1500` / `PLATINUM: 1650` / `EMERALD: 1800` / `DIAMOND: 2000` / `MASTER: 2200` / `GRANDMASTER: 2400` / `CHALLENGER: 2600`（全ティア一意）。
- **レーン別＆総合MMR計算**: `TOP` / `JG` / `MID` / `ADC` / `SUP` の5レーン別MMRと総合MMRを管理。試合ごとの増減内訳（ベース勝敗 `+14/-22`・ELO格上/格下補正・高勝率補正・KDAボーナス・格上撃破・対面減衰・プレースメント `×1.5`・18分未満早期投了緩和 `-50%`）を算出し、お祭り試合（`EXHIBITION` / `EVENT`）は変動0で保護する。
- **整合性監視＆全試合再計算**: `/api/mmr/check-integrity` で現在値と全履歴累積値のズレを検知し、`IntegrityStatus` から `/api/mmr/rebuild`（`performFullMmrRebuild`）を実行して全プレイヤーのMMRを復元する。試合編集（`PUT /api/admin/match/[id]`）やお祭りトグル切替時にも自動でリビルドが走る。
- **ランクアイコン表示（`src/components/RankMedalIcon.tsx`）**: `IRON`〜`DIAMOND` の7ティアは Discord カスタム絵文字画像（`cdn.discordapp.com/emojis/*.webp?size=48`）を表示し、絵文字未設定の `MASTER` / `GRANDMASTER` / `CHALLENGER` / `UNRANKED` は既存SVGメダルへフォールバックする。

### 3.3 カジノ（`/casino`・`/casino/rules`）

- **勝敗予想（パリミュチュエル方式）**: `/balancer/pending` の進行中試合に対し、Discordチーム発表時刻（`announcedAt`）から **15分間（`BET_DEADLINE_MINUTES`）** ベットを受け付ける。オッズは改ざん防止のためサーバー側（`POST /api/bet`）で再計算し、未精算ベットは `edge_tasks`（`task_type: 'custom_bet'`）で管理、試合記録時に自動精算される。
- **コイン配布・経済制御**:
  - デイリーおみくじ（`PUT /api/bet` `type: 'daily'`、サイドバー・マイページからも受取可能）、月1回の破産救済保険（`type: 'rescue'`）、チップ送金（`/api/bet/tip`）。
  - **ミニゲーム**: スロット（`/api/bet/slot`）、バカラ、ブッシュ・スカウト（Mines）、ジグスPlinko、スクラッチくじ。すべての確率・実測RTP（200万回試行・解析値）を `/casino/rules` で公開。
  - **ショップ＆ジャックポット**: ショップ購入（`/api/bet/shop`）と次回試合でのアイテム発動Discord宣言（`/api/bet/shop/announce`）。ジャックポット金庫（`ktm_settings` キー `casino_jackpot_pool`）は積立上限 `JACKPOT_CAP = 5000`・払い出し後リセット `0` に是正済み。全増減を `coin_transactions` 台帳へ記録（`src/lib/coinLedger.ts`）。

### 3.4 師弟（教えて先輩：`/mentorship`）

- **プロフィール＆掲示板**: 後輩（`PUPIL`）と先輩（`MENTOR`、最大受入人数 `max_pupils` 1〜10）のカードを登録・検索・フィルタリング（`/api/mentorship/profiles`）。後輩の募集カードには鮮度ラベル・期限管理を適用し、初回プロフィール登録でコインボーナスを進呈。
- **マッチング＆シークレットお見合い便**:
  - 後輩からの申請・先輩からの引き受けに加え、管理者限定の相性マッチング「シークレットお見合い便」（`/api/mentorship/matchmaker`）を提供。片方が見送っても相手に通知されない非公開ルールを採用。
  - ペア成立時に Discord フォーラム専用スレッドを作成可能。師弟・お見合い通知はDMではなく本人の **個別案内チャンネル** へ送信する。
- **バッジ**: サイドバーは5分おきに未マッチ後輩数（`status=OPEN&roleType=PUPIL`）をポーリングしてバッジ表示する。

### 3.5 メンバー成績（`/ktm-admin/weekly-stats`）

- **期間選択集計**: `/api/admin/weekly-stats?days=7|14|30|90` により、直近1週間・2週間・1ヶ月・3ヶ月の公式試合実績とMMR増減を集計（`src/lib/weeklyMemberStats.ts`）。
- **表示仕様**: APIは `is_active` の状態に関わらず全メンバーの集計結果を返し、UI側で **`m.hasData === true`（期間内に出場あり）のメンバーのみ** に絞り込んで表示する（データなしユーザーは非表示）。ヘッダーの対象人数表示も絞り込み後の件数（`sortedMembers.length`）に統一し、`!m.isActive` のメンバーには「非アクティブ」バッジを付与する。

### 3.6 個別案内（`/ktm-admin?tab=onboarding`）

- **チャンネル監視（`src/lib/onboardingChannels.ts`）**: メンバーごとのプライベート案内チャンネル（`🔒・{名前}-案内`）一覧を Discord API から取得し、`onboarding_channel_state` テーブルの `last_message_id` と差分比較する。変化したチャンネルのみ最新メッセージを取得することで API 負荷を最小化しつつ、本人発言の新着を検知して管理者へ Push 通知する。
- **一斉連絡＆絞り込み（`OnboardingChannelsPanel.tsx`）**: 未読・要返信・未出場の新しい人（`newNoPlay`）・初参加して2回目がまだ（`firstTimeOnly`）・休眠常連・次回募集未参加/対面不足ロール等で絞り込み、定型文テンプレートから個別メンション付きで一斉送信できる。直近4日以内のカスタム募集案内（`last_custom_nudge_at`）を検知し再送を防止する。
- **自己紹介取り込み（維持確定）**: `/api/onboarding/process-intro` により `#📝自己紹介` から未処理メンバーの名簿登録・ロール付与・個別案内部屋開通を実行可能。Botの `/welcome` 参加登録ボタンは2026-12-24に撤去し、自己紹介自動取得に一本化した。

### 3.7 Riotエラー修正（`/ktm-admin` 名簿タブ内 `RiotErrorPanel`）

- **エラー検出と個別修正フロー（`useRosterSync.ts` / `RiotErrorPanel.tsx`）**:
  1. Discord同期後または単体/部分Riot同期（`/api/admin/riot-sync`、5人または8人チャンク直列実行）で「Riot IDが存在しない」「PUUIDが見つからない」等のエラーが発生したプレイヤーを `RiotErrorPanel` へ一覧表示。
  2. 管理者が正しい `Name#TAG` を入力し「保存して再同期」を押下。
  3. `/api/admin/players/save`（サービスロール）で `ign` を保存 → `/api/admin/riot-sync`（`playerIds: [id]`）で1名のみ即時再同期 → 成功時は自動で `/api/mmr/rebuild` を実行しMMRのズレを防止。
- **Riot API耐障害性（`src/lib/riot.ts`）**: コピペ由来の不可視文字を除去する `stripInvisibleChars`、429発生時に `Retry-After` を尊重して最大2回（上限15秒）リトライする `fetchWithRateLimitRetry`、およびレート制限を上位へ識別伝播させる `RiotRateLimitError` を実装。

```mermaid
flowchart LR
    Intro["Discord 自己紹介自動取得"] -->|"x-bot-secret"| UpdatePuuid["/api/player/update-puuid"]
    UpdatePuuid --> Players[("ktm_players")]
    RiotErr["RiotErrorPanel (管理画面)"] -->|"ign修正保存 + 単体再同期"| RiotSync["/api/admin/riot-sync"]
    RiotSync <-->|"429リトライ付"| RiotAPI["Riot API"]
    RiotSync --> Players

    Players --> Balancer["/balancer -> /api/balancer"]
    Balancer -->|"3h保持"| Pending[("edge_tasks: balancer_pending")]
    Pending --> Casino["/casino (15分締切ベット)"]
    Pending --> Record["/balancer/record -> /api/match/record"]
    Record --> Matches[("ktm_matches / ktm_match_participants")]
    Record --> Coins[("coin_transactions")]
    Record --> Players
    Matches --> Weekly["/ktm-admin/weekly-stats"]
    Matches --> History["/history & 管理画面 (共用MatchHistoryPanel)"]
```

---

## 4. API一覧（主要なもの）

実コードから確認した主要 Route Handlers（`04_PORTAL/src/app/api/**`）。

| カテゴリ | エンドポイント | Method | 認証要件 | 主な役割 |
| :--- | :--- | :--- | :--- | :--- |
| **認証** | `/api/auth/discord` | `GET` | なし | Discord OAuth2 開始（state nonce発行・Cookie保存） |
| **認証** | `/api/auth/discord/callback` | `GET` | OAuth state | トークン交換・`ktm_players`照合/自動作成・`ktm_user_session`（管理者なら`admin_session`も）発行 |
| **認証** | `/api/auth/me` | `GET` | `ktm_user_session` | 現在ログイン中ユーザーの最新残高・ランク・デイリー受取状況・管理者判定を返却 |
| **認証** | `/api/auth/verify` | `POST` | 管理者Cookie / `x-cron-secret` | 管理者セッション有効性検証（`verifyAdminSession`） |
| **認証** | `/api/auth/logout` | `POST` | なし | `ktm_user_session` と `admin_session` の両Cookieを同時破棄（2026-12-24是正済み） |
| **認証** | `/api/auth/login` | `POST` | — | **廃止済み（HTTP 410 Gone）**（パスワードログイン撤去） |
| **バランサー** | `/api/balancer` | `POST` | なし（上限100名） | 参加者の帯別・レーン別MMR最適化チーム分け提案生成 |
| **バランサー** | `/api/balancer/pending` | `GET` / `POST` | `POST`: ログイン/管理者 | 確定済み進行中チーム分けの保存・取得（`edge_tasks` 3時間TTL） |
| **試合・履歴** | `/api/match/record` | `POST` | ブラウザ可 / Botは`x-bot-secret` | 試合結果登録、MMR・コイン・ベット・JP精算、Discord/Push通知（`dry_run`対応） |
| **試合・履歴** | `/api/match/history` | `GET` | なし | 過去の試合履歴一覧取得（`limit`ページング対応） |
| **試合・履歴** | `/api/admin/match/[id]` | `PUT` / `DELETE` | 管理者 | 試合結果・お祭りトグル編集、Discord結果メッセージ更新、MMR自動リビルド |
| **MMR** | `/api/mmr/check-integrity` | `GET` | 管理者 | 全プレイヤーの現在MMRと全試合累積値の整合性検査（`verifyAdminSession` 必須、proxy対象外） |
| **MMR** | `/api/mmr/rebuild` | `POST` | 管理者 | 全試合履歴からの全プレイヤーMMRフル再計算（`performFullMmrRebuild`） |
| **順位・個人** | `/api/leaderboard` | `GET` | なし | ロール別MMRランキング集計（サーバー側集計＋キャッシュ） |
| **順位・個人** | `/api/leaderboard/meta` | `GET` | なし | チャンピオン別ピック数・勝率・平均KDAメタ統計 |
| **順位・個人** | `/api/player/preferences` | `GET` / `POST` | `ktm_user_session` | ログイン本人のプロフィール・希望レーン設定・実績集計の取得/更新 |
| **順位・個人** | `/api/player/update-puuid` | `POST` | `x-bot-secret` | Bot（自己紹介取り込み等）からのRiot ID/PUUID・ランク・希望レーン登録/更新 |
| **カジノ** | `/api/bet` | `GET` / `POST` / `PUT` | `POST`/`PUT`: 本人・ログイン | 残高・番付・投票統計取得 / 勝敗予想ベット / デイリーおみくじ・救済保険受取 |
| **カジノ** | `/api/bet/shop` | `GET` / `POST` | `POST`: 本人/管理者 | 所持チケット取得・ショップアイテム購入 |
| **カジノ** | `/api/bet/shop/announce` | `POST` | 本人 | 購入アイテムの次回試合発動をDiscordへ宣言 |
| **カジノ** | `/api/bet/tip` | `POST` | 本人 | メンバー間コインチップ送金 |
| **カジノ** | `/api/bet/slot` 等 | `POST` | 本人 | スロット等のカジノミニゲーム抽選・精算 |
| **師弟** | `/api/mentorship/profiles` | `GET` / `POST` 等 | 書込: 本人/Bot/管理者 | 後輩・先輩プロフィール一覧・登録・期限更新 |
| **師弟** | `/api/mentorship/matches` | `GET` / `POST` 等 | 書込: 本人/Bot/管理者 | 申請・承諾・引き受け・フォーラムスレッド作成 |
| **師弟** | `/api/mentorship/matchmaker` | `GET` / `POST` | 候補閲覧・送信: 管理者 / 回答: 本人 | シークレットお見合い便の生成・送信・承諾/見送り回答 |
| **管理・同期** | `/api/admin/players/list` | `GET` | 管理者 | 名簿全件取得 |
| **管理・同期** | `/api/admin/players/save` | `POST` | 管理者 | `save_ktm_players_batch` RPCによる名簿フルカラム一括更新（トランザクション） |
| **管理・同期** | `/api/admin/riot-sync` | `POST` | 管理者Cookie / `x-cron-secret` ※1 | Riot ID改名・PUUID・SoloQランク・マスタリー・Discord高位ロール同期 |
| **管理・同期** | `/api/admin/weekly-stats` | `GET` | 管理者 | 期間指定（7/14/30/90日）メンバー成績・MMR増減集計 |
| **管理・同期** | `/api/admin/onboarding-channels` | `GET` / `POST` | 管理者 | 個別案内チャンネル一覧・発言状態同期・一斉連絡送信 |
| **管理・同期** | `/api/onboarding/process-intro` | `GET` / `POST` | `CRON_SECRET`（`Bearer` / `x-cron-secret`）/ Bot / 管理者 | `#📝自己紹介` チャンネルからの新メンバー自動取り込み・案内開通 |
| **管理・同期** | `/api/admin/ops-summary` | `GET` | 管理者 | Bot定期実行ログ・週次/月次定着推移・募集ログ・ランク/レーン分布集計 |
| **管理・同期** | `/api/admin/ocr-aliases` | `GET` / `POST` | 管理者（`GET`/`POST`とも必須） | 試合結果スクショOCR用プレイヤー名エイリアス辞書同期（`proxy.ts`＋`verifyAdminSession`） |
| **分析** | `/api/analyzer/deep-intel` | `POST` | 管理者 | 単体プレイヤーのRiot Match-V5＋Gemini深掘り分析 |
| **分析** | `/api/analyzer/compare` | `POST` | 管理者 | 2人プレイヤー直接比較アナライザー |
| **通知** | `/api/push/subscribe` | `POST` / `DELETE` | `general`: なし / 非`general`（`admin`等）: 管理者 ※2 | Web Push購読情報の登録（scope和集合マージ）・解除 |
| **通知** | `/api/push/send` | `POST` | 管理者 / `CRON_SECRET`（`Bearer` / `x-cron-secret`） | 全購読者または指定scopeへのWeb Push配信 |
| **通知** | `/api/push/notify-admin` | `POST` | `x-bot-secret` | 外部ワーカー（`herald.py` 等）からの管理者通知登録＋Push配信＋エラー時Discord転送 |

> **認証要件の注記**:
> - **※1 `/api/admin/riot-sync` の `proxy.ts` との矛盾**: ルート内部（`src/app/api/admin/riot-sync/route.ts`）には `verifyAdminSession` 失敗時に `verifyBotSecretStrict`（`x-bot-secret`）へフォールバックする実装がある。しかし `/api/admin/*` は一次ゲート `src/proxy.ts` の `matcher` 対象であり、`proxy.ts` は `x-bot-secret` を許可していないため、Cookie または `x-cron-secret` を伴わない `x-bot-secret` 単独リクエストはルート到達前に **`proxy.ts` で 401 遮断**される（実態は管理者Cookie または `x-cron-secret` 必須。第6.2節・第8.2節参照）。
> - **※2 `/api/push/subscribe` の特権scope保護**: `scope` 未指定または `"general"` は無認証で購読可能だが、`"admin"` を含む `"general"` 以外の `scope` 指定時はサーバー側で `verifyAdminSession(req)` を必須化し、未認証時は `401` で拒否する（2026-12-24是正済み、第6.2節参照）。

---

## 5. データ（Supabase主要テーブル・DB更新ルール）

### 5.1 主要14テーブル一覧（確認範囲限定）

本一覧は、シェル禁止環境下で `04_PORTAL` のコア機能（バランサー・MMR・試合記録・カジノ基本・師弟・個別案内・運営状況・Push通知）から直接参照・更新を確認した **主要14テーブル** を整理したものであり、**`04_PORTAL` が参照する全テーブルの網羅棚卸しではない**。

> **範囲外の既知テーブル例（本表未掲載）**: **`mines_sessions`**（カジノ「ブッシュ・スカウト」の進行・二重払い防止管理、`/api/bet/mines`）、**`replay_paths`**（試作リプレイ道筋、`/api/replay-paths`）、**`coach_analyses`**（ソロQコーチ分析履歴）等の個別・補助・旧機能テーブルが存在する。これらを含む全テーブルの網羅一覧およびRLS/DDL棚卸しは第8.2節の未決事項（優先度高）として管理する。

書き込み権限は、クライアント（`anon`）直書きを RLS＋カラム単位GRANT で非センシティブ列に限定し、名簿フル更新（`save_ktm_players_batch` RPC）・MMR計算・コイン精算・管理操作はすべてサーバー側 Route Handler（`supabaseAdmin`: `SUPABASE_SERVICE_ROLE_KEY`）経由で実行する。

| テーブル名 | 主な役割 | 主な参照・更新元 |
| :--- | :--- | :--- |
| **`ktm_players`** | メンバー名簿正本（`discord_id`, `name`, `ign`, `puuid`, `highest_rank`, `mmr`, `mmr_top`〜`mmr_sup`, `role_preferences`, `initial_prefs`, `ng_lane_1/2`, `is_active`, `allow_lower_support`, `tier_promotion_pref`, `pity`, `coins`, `metadata`） | 全機能（管理画面は Realtime 購読＋`save_ktm_players_batch` RPC） |
| **`ktm_matches`** | カスタム試合マスタ（`id`, `created_at`, `winning_team`, `match_type`, `riot_match_id`, `result_message_id`） | `/api/match/record`, `/api/match/history`, `/api/admin/match/[id]`, `/api/admin/weekly-stats` |
| **`ktm_match_participants`** | 試合ごとの10名参加・スタッツ・MMR増減明細（`match_id`, `player_name`, `discord_id`, `team`, `role`, `champion_name`, KDA, ダメージ, `mmr_delta`） | `/api/match/record`, `/api/leaderboard`, `/api/player/preferences`, `/api/mmr/rebuild` |
| **`coin_transactions`** | コイン増減の監査台帳（`delta`, `balance_after`, `reason: CoinReason`, `metadata`）。23種の理由コードで発行・消費を全量追跡 | `src/lib/coinLedger.ts`（カジノ・試合精算・師弟報酬・ショップ・チップ） |
| **`ktm_settings`** | ポータル・コミュニティ設定KV（`casino_jackpot_pool`、目標ランク、オンボーディングメンター設定 等） | `src/lib/jackpot.ts`, `src/lib/coachSettings.ts` |
| **`edge_tasks`** | 汎用タスク＆短期永続ストア。Portalでは `task_type='balancer_pending'`（進行中試合・3時間TTL）および `task_type='custom_bet'`（未精算勝敗予想ベット）に利用 | `/api/balancer/pending`, `/api/bet`, `/api/match/record` |
| **`balancer_predictions`** | チーム分け予測勝率および試合結果DiscordメッセージIDの記録 | `/api/balancer/pending`, `/api/admin/match/[id]` |
| **`mentorship_profiles`** | 教えて先輩の先輩（`MENTOR`）・後輩（`PUPIL`）募集プロフィール | `/api/mentorship/profiles`, `/api/mentorship/matchmaker` |
| **`mentorship_matches`** | 師弟申請・お見合い便オファー・成立ペア | `/api/mentorship/matches`, `/api/mentorship/matchmaker` |
| **`onboarding_channel_state`** | 個別案内チャンネルごとの最終発言ID/時刻/発言者種別・既読ID・通知済みID・最終募集案内日時（`last_custom_nudge_at`） | `src/lib/onboardingChannels.ts`, `/api/admin/onboarding-channels` |
| **`bot_cron_runs`** | `ktm_bot` 定期実行（水曜募集・リマインド・20:00判定等）の実行結果履歴 | `/api/admin/ops-summary` |
| **`recruitment_activity_logs`** | カスタム募集の参加・辞退・スタイル変更・合同卓繰上履歴 | `/api/admin/ops-summary`（Botが書き込み、Portal管理画面が可視化） |
| **`push_subscriptions`** | ブラウザごとのWeb Push購読情報（`endpoint`, `p256dh`, `auth`, `scopes[]`: `general` / `admin`） | `/api/push/subscribe`, `/api/push/send` |
| **`admin_notifications`** | 管理者向け通知履歴（ベル未読バッジ件数・エラー/新着ログ） | `src/lib/notify.ts`, `/api/push/notify-admin` |

### 5.2 DB更新ルール（同時実行・JSONB巻き戻り防止）

並行リクエストによる二重計上・残高不整合・設定上書きを防ぐため、`ktm_players` への更新では以下を厳守する（読取→アプリ計算→丸ごと `UPDATE` は禁止）。

| 対象操作 | 必須ルート / RPC | 禁止事項・設計理由 | 出典ファイル |
| :--- | :--- | :--- | :--- |
| **名簿一括保存** | `save_ktm_players_batch` RPC（migration 48） | 複数プレイヤーの個別連続 `UPDATE` 禁止（トランザクション整合性を確保） | `/api/admin/players/save` |
| **コイン増減・持ち物追加** | `apply_player_coin_delta` RPC（migration 106 / `updatePlayerCoinsAndInventory` 経由） | 読取残高からの上書き禁止（連打時に負けが消える競合を防止）。同時に `coin_transactions` 台帳へ記録 | `src/lib/playerCoins.ts` |
| **所持アイテム消費** | `consume_player_items` RPC（migration 110 / `consumeInventoryItems` 経由） | 読取配列の丸ごと書き戻し禁止（1枚のチケットで2回発動する競合・同時購入消失を防止） | `src/lib/playerCoins.ts` |
| **1回限り報酬の排他受取** | **`claim_player_once` RPC**（migration 108） | デイリーおみくじ（`lastDailyClaim`）・月1回破産救済保険（`lastRescueMonth`）は、単一 `UPDATE` で受取印を付けられた場合のみ報酬を付与（並行リクエストによる二重受取を防止） | `/api/bet` (`PUT`) |
| **観戦待機者Pity加算** | **`increment_ktm_spectator_pity` RPC** | 試合記録時の観戦待機者への Pity 加算（`p_amount: 10`）は読取→上書きではなく DB 上の原子的加算で行う | `/api/match/record` |
| **`role_preferences` 設定更新** | **`patchPlayerPrefs`**（`patch_player_prefs` RPC / migration 111） | **`role_preferences` の JSONB 丸ごと上書きを禁止**。同JSONB内には希望レーン等とサーバー管理キー（`coins`, `inventory`, `lastDailyClaim`, `lastRescueMonth`, `betStreak`, `maxBetStreak`）が同居しており、丸ごと書き戻すと並行更新されたコインや受取印が古い値へ巻き戻る。必ず `patchPlayerPrefs` 経由で対象キーのみ部分マージする（サーバー所有キーは渡しても上書き不可） | `src/lib/playerCoins.ts`, `/api/player/preferences` |

### 5.3 主要テーブル概念ER図

```mermaid
erDiagram
    ktm_players ||--o{ ktm_match_participants : "participates"
    ktm_matches ||--|{ ktm_match_participants : "contains 10"
    ktm_matches ||--o| balancer_predictions : "tracks"
    ktm_players ||--o{ coin_transactions : "ledger"
    ktm_players ||--o{ mentorship_profiles : "registers"
    mentorship_profiles ||--o{ mentorship_matches : "pairs"
    ktm_players ||--o| onboarding_channel_state : "private channel"
    ktm_players ||--o{ recruitment_activity_logs : "joins/leaves"
    push_subscriptions
    admin_notifications
```

> **注記（通知2テーブルの分離）**: `push_subscriptions` と `admin_notifications` の間に DB 上の外部キー（FK）関係は存在せず、独立したテーブルである。アプリ層（`src/lib/notify.ts` → `sendPushToScope('admin', ...)`）が `admin_notifications` へ通知履歴を保存する際に、`scopes` 配列に `'admin'` を含む `push_subscriptions` レコードへ並列で Web Push 配信を行う。

---

## 6. 認証（Discord OAuth、管理者パスワード）

### 6.1 認証方式の全体像

| 認証方式 | 対象 | Cookie / ヘッダ | 署名・有効期限・仕様 |
| :--- | :--- | :--- | :--- |
| **Discord OAuth2（一般ユーザー）** | 一般メンバー・管理者 | `ktm_user_session`（HttpOnly, Lax, Secure in prod） | `/api/auth/discord` でワンタイム `nonce` を `state` と Cookie に保存しログインCSRFを防止。`/api/auth/discord/callback` で `identify` 取得→`ktm_players` 照合/自動作成→HMAC-SHA256署名付き（`base64url(JSON).HMAC("user:"+base64url)`、**30日間有効**）Cookieを発行。フロントは `/api/auth/me` を唯一の正本とする |
| **管理者セッション（Discord管理者一本化）** | 管理者 | `admin_session`（HttpOnly, Lax, Secure in prod）＋`ktm_user_session` | `callback` 時に `isAdminDiscordId(discordId)`（環境変数 `ADMIN_DISCORD_IDS` またはオーナーID `697220229964759130`）が真なら、`admin_session`（`admin:<expiresAt>.HMAC`、**7日間有効**）も同時発行する |
| **管理者パスワード認証（廃止済み）** | — | `/api/auth/login`（**HTTP 410 Gone**） | **2026-10-19 にユーザー判断で廃止**（総当たり攻撃の入口遮断とパスワード管理撤廃のため）。`/login` 画面にもパスワード入力欄は存在しない。ただし**緊急時（Discord OAuth障害時）の非常口**として、`.env.local` の `ADMIN_SESSION_SECRET`（フォールバック `ADMIN_PASSWORD`）で `admin_session` トークンを手元生成して検証通過できる仕組みのみバックエンドに残存 |
| **Next.js 16 認証ゲート（`src/proxy.ts`）** | `/admin/*`, `/api/admin/*`, `/ktm-admin*` **のみ** | Edge Runtime Proxy | 保護対象パスのみ `matcher` で限定（Vercel CPU節約）。Web Crypto（SubtleCrypto HMAC-SHA256＋定数時間XOR比較）で ①`x-cron-secret`（`CRON_SECRET`）、②`admin_session`、③管理者IDの `ktm_user_session` のいずれかを検証。未認証時はAPIなら `401 JSON`、画面なら `/login?returnTo=...` へリダイレクト |
| **Bot / 外部自動化 → Portal API** | `ktm_bot`, Pythonワーカー | `x-bot-secret` ヘッダ | `src/lib/botAuth.ts`（`verifyBotSecret` / `verifyBotSecretStrict`）で `PORTAL_BOT_SECRET` と照合。2026-12-10 に fail-open を廃止し、未設定・不一致時は必ず `401` 拒否 |
| **Cron → Portal API** | GitHub Actions / `pg_cron` | `x-cron-secret` / `Authorization: Bearer` | ルート系統ごとに受け付けるヘッダ形式が異なる（下記「`CRON_SECRET` ヘッダの使い分け」参照） |

#### `CRON_SECRET` ヘッダの使い分け（実コード準拠）

同じ環境変数 `CRON_SECRET` を使うが、検証箇所によって受け付けるHTTPヘッダ形式が異なるため、呼び出し元（GitHub Actions・`pg_cron` 等）は以下を厳守する。

| ヘッダ形式 | 適用対象・出典 | 非対応ヘッダを送った場合 |
| :--- | :--- | :--- |
| **`x-cron-secret: <CRON_SECRET>` のみ** | `src/proxy.ts`（`/admin/*`, `/api/admin/*`, `/ktm-admin*`）および `verifyAdminSession`（`src/lib/adminSession.ts`）のみを使う管理API全般（`/api/auth/verify`, `/api/mmr/*`, `/api/analyzer/*` 等） | `Authorization: Bearer` のみでは **401 拒否** |
| **`Authorization: Bearer <CRON_SECRET>` のみ** | `/api/cron/*` 系の Cron 専用ルート（例: `src/app/api/cron/soloq-coach/route.ts`） | `x-cron-secret` のみでは **401 拒否** |
| **両方対応**（`Bearer` 直接検証＋`verifyAdminSession` 経由で `x-cron-secret` も通過） | `/api/push/send`（`src/app/api/push/send/route.ts`）、`/api/onboarding/process-intro`（`src/app/api/onboarding/process-intro/route.ts`） | いずれか一致で通過（両方不一致・未設定時は 401） |

### 6.2 認証境界の二段構えと無認証公開リスク

`04_PORTAL` の管理者認証は、**Edge 一次ゲート（`src/proxy.ts`）** と **各ルート個別の二次検証（`verifyAdminSession`）** の **二段構え** になっている。

- **一次ゲート対象（`src/proxy.ts` の `matcher`）**: **`/admin/*`、`/api/admin/*`、`/ktm-admin*`（`/ktm-admin` および `/ktm-admin/:path*`）のみ**。Vercel 無料枠（Fluid Active CPU 4時間/月）を消費しないよう、それ以外の全パスでは `proxy.ts` 自体が起動しない。なお `proxy.ts` は `x-cron-secret`・`admin_session`・管理者 `ktm_user_session` の3系統のみを許可しており **`x-bot-secret` は対象外**である。このため、`/api/admin/riot-sync` のルートハンドラ内に `verifyBotSecretStrict`（`x-bot-secret`）フォールバックが実装されていても、`x-bot-secret` 単独での呼び出しは `proxy.ts` 一次ゲートで 401 遮断され到達しない（第8.2節の未決事項参照）。
- **一次ゲート対象外の管理機能（個別検証ルート）**: **`/analyzer`、`/api/analyzer/*`、`/api/mmr/*`（`/api/mmr/check-integrity`・`/api/mmr/rebuild`）、`/api/discord/*`、`/api/push/send`** 等の管理者向け画面・APIは `proxy.ts` の `matcher` 対象外である。API側は各 Route Handler 冒頭で `verifyAdminSession(req)`（`src/lib/adminAuth.ts` → `adminSession.ts`）を呼び出し、画面 `/analyzer` はクライアント側で `POST /api/auth/verify` を叩いて権限を検証している。

> [!WARNING]
> **管理者API追加時の無認証公開リスク**: `/api/admin/*` 配下以外のプレフィックス（例: `/api/mmr/*`、`/api/discord/*`、`/api/analyzer/*`、新規プレフィックス等）に管理者向け Route Handler を追加する際、`verifyAdminSession(req)` の呼び出しを書き忘れると **`proxy.ts` によるフォールバック遮断が効かず、そのまま無認証で外部公開される**。新規の管理者APIは原則 `/api/admin/*` 配下に配置し、別プレフィックスへ置く場合はハンドラ先頭での `verifyAdminSession` 実装を必須チェック項目とする。

#### Web Push 購読（`/api/push/subscribe`）の `scope: "admin"` 登録条件

`POST /api/push/subscribe`（`src/app/api/push/subscribe/route.ts`）はブラウザごとの Web Push 購読情報を `push_subscriptions` へ和集合マージ保存する。一般通知（`scope` 未指定または `"general"`）は無認証で購読可能だが、**`"admin"` を含む `"general"` 以外の特権 `scope` が指定された場合はサーバー側で `verifyAdminSession(req)` を必須検証**し、未認証リクエストは `401` で遮断する（2026-12-24是正済み）。

### 6.3 ログアウト時の挙動（`ktm_user_session`・`admin_session` 同時破棄）

`POST /api/auth/logout`（`src/app/api/auth/logout/route.ts`）は、一般ログインセッション（`ktm_user_session`）と管理者ログインセッション（`admin_session`）の両Cookieを `cookieStore.delete` および `maxAge: 0`（`httpOnly: true`, `sameSite: 'lax'`, 本番 `secure: true`, `path: '/'`）で同時破棄する（2026-12-24是正済み）。これにより、共有端末等で管理者がログアウトした後に管理権限が残存するリスクを解消している。

### 6.4 認証フロー図

```mermaid
sequenceDiagram
    actor User as ユーザー / 管理者
    participant Browser as ブラウザ (04_PORTAL)
    participant Proxy as src/proxy.ts (Edge)
    participant API as /api/auth/*
    participant Discord as Discord OAuth2
    participant DB as Supabase (ktm_players)

    User->>Browser: Discordでログイン押下 (/login 等)
    Browser->>API: GET /api/auth/discord?returnTo=...
    API-->>Browser: Set-Cookie(oauth_state=nonce) + Discordへリダイレクト
    Browser->>Discord: 認可同意 (scope=identify)
    Discord-->>Browser: GET /api/auth/discord/callback?code=...&state=...
    Browser->>API: callback リクエスト
    API->>API: nonce照合 (CSRF検証)
    API->>Discord: トークン交換 + /users/@me 取得
    API->>DB: findOrCreatePlayer (名簿照合・自動作成)
    API-->>Browser: Set-Cookie(ktm_user_session 30d HMAC署名)
    opt isAdminDiscordId(discordId) === true
        API-->>Browser: Set-Cookie(admin_session 7d HMAC署名)
    end
    Browser->>Proxy: GET /ktm-admin (Cookie同送)
    Proxy->>Proxy: Web Crypto HMAC-SHA256 検証 (admin_session or 管理者ktm_user_session)
    Proxy-->>Browser: 通過 (未認証は /login へリダイレクト)
```

---

## 7. 決定事項

全体設計書（`KTM_DESIGN.md`）の確定事項および Portal 固有の確定設計（覆さないルール・捨てた案と理由）。

1. **モバイル下部ナビは4件維持（ホーム / カスタム / 教えて先輩 / マイページ ＋ メニューボタン）**
   - 理由：スマホ画面下部の視認性・片手操作性を維持するため、固定項目を増やさず残余機能はボトムシートドロワーへ集約する。
2. **過去の試合は共用コンポーネントとする**
   - 理由：`src/app/ktm-admin/MatchHistoryPanel.tsx` を一般閲覧（`/history`）と管理者編集（`/ktm-admin?tab=history`）で共用し、UI・フィルタ・MMR内訳ロジックの二重管理を防ぐ。
3. **バランサーと結果記録は一体運用とする**
   - 理由：`/balancer` と `/balancer/record` を `CustomSubNav`・進行中試合データ（`balancer_pending`）・直前試合サマリー（`sessionStorage`）で連結し、カスタム進行の一連の導線を分断しない。
4. **MMRアイコンはDiscord絵文字を採用する**
   - 理由：`RankMedalIcon.tsx` で `IRON`〜`DIAMOND` の7ティアに Discord カスタム絵文字画像（WebP）を使用し、DiscordサーバーとPortalの視覚言語を統一する。絵文字がない `MASTER` 以上・`UNRANKED` は既存SVGへ自動フォールバックし、呼び出し側propsは変えない。
5. **メンバー成績（`/ktm-admin/weekly-stats`）はデータなしユーザーを非表示とする**
   - 理由：APIは全メンバー集計（非アクティブ含む）を返す一方、画面上は `m.hasData === true`（選択期間内に出場あり）のみ表示し、ヘッダーの対象人数も絞り込み後の件数へ揃えることでノイズを排除する。
6. **管理画面ログインはDiscord OAuthに一本化し、管理者パスワードログインは廃止する**
   - 捨てた案：`/login` のパスワード入力フォームおよび `POST /api/auth/login`（2026-10-19に `410 Gone` 化）。
   - 理由：総当たり攻撃の入口を塞ぎパスワード運用負荷をなくすため。緊急時のみ `ADMIN_SESSION_SECRET` によるトークン手元生成で対応する。
7. **`04_PORTAL` 外からの `import` を禁止し、`vercel.json` の `crons: []` を維持する**
   - 理由：Vercel Root Directory `04_PORTAL` での独立ビルド破綻を防ぎ、無料枠（Fluid Active CPU 4時間/月）の枯渇を恒久防止するため。
8. **リプレイ道筋（`/replay-paths`・`ReplayPathsPanel`・`paths`タブ・関連API）は撤去済み（2026-12-24）**
   - 理由：試作機能であり、最上位KPI（中初級者定着）に直結しないため。サイドバー・管理タブ・パネル参照を撤去し、ルートは404・APIは410 Gone化済み（物理ファイルはシェル解禁後に削除）。
9. **個別案内（`onboarding` タブ）・自己紹介取り込み（`/api/onboarding/process-intro`）・Riotエラー修正（`RiotErrorPanel`）は必須機能として維持し、一括オート同期は復活させない**
   - 理由：新規定着支援とRiot連携保守に直結する。自己紹介自動取得に一本化し、Bot `/welcome` の参加登録ボタンは2026-12-24に撤去済み。一方、全員一括同期はAPI負荷・障害切り分け困難のため個別/チャンク同期＋エラー修正に集約した。
10. **週間レポート自動配信は復活させず、`/ktm-admin/weekly-stats`（期間選択可能）で代替する**
    - 理由：運用判断により自動配信を停止済みのため。
11. **格下サポート（中初級帯への上位補充）はフラグ関係なく上位帯全員を候補とし、オフレーン制限を維持する（2026-12-24 確定）**
    - 捨てた案：`allow_lower_support` 責任者フラグ ON 限定への巻き戻し。
    - 理由：現行の自動補充ロジックに合わせ、仕様コメント・UIトグル・`forceOffroleForLowerBand`・Bot側合同卓判定を統一することで仕様乖離と運用手間を排除。
12. **Portal 側裏方ジョブ（`soloq-coach` / `soloq-history-sync` / `soloq-trends` / `freshness-check` / ワーカー通知 `/api/push/notify-admin`）は `05_PILOT` へ移設済み（2026-12-24 確定）**
    - 理由：個人分析・知識鮮度・ワーカー通知の責務を `05_PILOT` へ完結させ、将来的な `04_PORTAL` 負荷・責務分離を完了するため（旧04ルートは移行互換のため残置）。

---

> **設計書先行（2026-12-24確定）**: 実装の前に設計書を先に直し、設計書から実装に写る順序で進める。変更したら同日中に設計書へ反映し、設計書と実装の食い違いを残さない。


> **2026-12-24棚卸し注記**: 実APIルートは111件（`src/app/api/**/route.ts`）。第4章一覧は主要約35件のみで、管理系・同期系を中心に約76件が未掲載。網羅一覧化は第8.2節の未決に含める。参照が見つからなかったAPI 4件（`/api/coach/custom`、`/api/discord/proposals`、`/api/mentorship/checkin`、`/api/mentorship/reviews`）はリポジトリ全体検索でも呼び出し元なし。うち `/api/discord/proposals`（無認証公開API）と `/api/mentorship/checkin`（410スタブ）は2026-12-24に本人確認のうえ削除済み。残り2件は削除未判断。あわせて同日、呼び出し元ゼロだったポータルDM送信関数 `sendDiscordDirectMessage`、ランク昇格祝賀 `sendRankUpgradeNotification`（昇格検知・ロール付与は残す）、先輩スカウト `notifySeniorScout`・`findBestSeniorMentor`、Web Push `/api/push/notify-recruit` も削除済み。
> **cron系API判定（2026-12-24）**: `lottery`・`sync-matches` は `portal-weekly-crons.yml` からPortal側を継続呼び出し。`bot-backup` は pg_cron ウォッチドッグ経由で現役。`freshness-check`・`soloq-trends`・`soloq-coach` はPilotへ移管済みでPortal側は互換残置。
> **マイグレーション（2026-12-24）**: 149（`gemini_response_cache`/`champion_power_spikes` RLS有効化）、150（孤児テーブル整理：4件削除・5件削除済み確認）、151（`knowledge_cards`/`knowledge_card_feedback`、RLS有効化・service_roleのみ）を本番適用済み。
> **使用頻度要確認**: `/analyzer`（管理者専用、deep-intel/compare API参照あり）と `/festival/pick`（導線あり、日曜お題API参照あり）は実利用頻度の計測手段がなく要確認のまま。

## 8. 未決事項（全体設計書Portal分の解消状況含む）

### 8.1 全体設計書（`KTM_DESIGN.md`）の未決事項のうち今回解消したPortal項目

実コード確認により、[`KTM_DESIGN.md`](../../02_FACTORY/KTM_DESIGN.md) 第6章の未決事項のうち以下6件を Portal 側として解消した（次回の全体設計書同期時に反映可能）。

| 全体設計書の未決項目 | 解消結果（実コード確認済み） |
| :--- | :--- |
| **プッシュ通知のトリガー・送信元・配信基盤** | **解消**: `web-push`（VAPID鍵）＋`push_subscriptions`（`general`/`admin` scope管理）＋`admin_notifications`。送信元は `createAdminNotification`（`src/lib/notify.ts`）経由で ①個別案内チャンネル新着検知（`onboardingChannels.ts`）、②外部ワーカー通知（`/api/push/notify-admin`）、③試合記録通知（`matchRecord/notifier.ts`）および `/api/push/send` |
| **Bot → Portal API 間の認証方式** | **解消**: `src/lib/botAuth.ts` による `x-bot-secret` ヘッダと環境変数 `PORTAL_BOT_SECRET` の照合（2026-12-10にfail-open廃止、未設定時は必ず401拒否） |
| **Portal ↔ Riot API 連携のエンドポイント・レート制限対策** | **解消**: `src/lib/riot.ts` が Asia リージョン API を呼び出し。`fetchWithRateLimitRetry`（429時 `Retry-After` 尊重・最大2回/15秒上限リトライ）、`RiotRateLimitError`、`stripInvisibleChars`（不可視文字除去）、および `useRosterSync.ts` の5〜8名チャンク直列処理＋`RiotErrorPanel` 個別再同期で対策済み |
| **Supabase 主要テーブル名の棚卸し（Portal分）** | **主要14テーブルを確認（範囲限定・一部未網羅）**: 本書第5.1節にコア機能から直接確認した主要14テーブルを記載。ただし `mines_sessions`・`replay_paths`・`coach_analyses` 等の個別・補助テーブルは未網羅のため、全量棚卸しは第8.2節の未決事項（優先度高）へ継続 |
| **Portal 側の定期実行（Vercel Cron）の有無** | **解消**: `04_PORTAL/vercel.json` は `"crons": []`。Vercel Cron は全廃済み（GitHub Actions `portal-weekly-crons.yml` 手動枠・Bot・`pg_cron` へ移設済み） |
| **管理画面 `ops` タブ、`/analyzer`、`/festival/pick`、`/` の仕様詳細** | **解消**: 本書第2章・第3章に実コードベースの仕様・役割・主要APIを記載済み |
| **SPEC 01 のファイルパス特定と設計書・実コード突合（2026-12-24）** | **解消**: 正本パスは [`04_PORTAL/docs/specs/01-numbers-and-labels-SPEC.md`](./specs/01-numbers-and-labels-SPEC.md)。全4課題とも実装済みを確認：①特典・単位は `src/lib/constants/rewards.ts` にSSoT定数化（`コイン` / 初期 `1000` / 教えて先輩初回 `500`）※軽微残存として `src/app/guide/tabs/GuidePortalTab.tsx` L167 に「カスタム勝利時+600ptへ爆増」の `pt` 表記が1箇所あり、②ロール表記は `src/lib/roleUtils.ts`（`normalizeRole`）で `JG` 統一済み、③`/history`（`MatchHistoryPanel.tsx`）は初期 `50件`・追加 `+50件` で整合済み、④チャンピオン総数は DataDragon `16.23.1` 準拠 **全173体**（`championMetadata.ts` に `Locke`・`Yunara`・`Zaahen` 収録済み） |
| **ログアウト時 `admin_session` 同時破棄 ＆ `/api/push/subscribe` 管理者認証必須化（2026-12-24）** | **解消**: `/api/auth/logout` で `USER_SESSION_COOKIE` と `ADMIN_SESSION_COOKIE` を両方破棄するよう是正。`/api/push/subscribe` で `scope !== "general"` 時に `verifyAdminSession(req)` を必須化し未認証は `401` 拒否へ是正 |
| **判断確定済み項目の反映（2026-12-24）** | **解消**: ①格下サポートを「フラグ関係なく上位帯全員候補・オフレーン制限維持」に仕様コメント・UI・Bot側まで統一、②自己紹介取り込みの維持確定を第7章へ記録、③リプレイ道筋のルート・メニュー・管理タブ・パネル撤去（404/410化・物理削除済み）、④裏方ジョブ4系統（`soloq-coach` / `soloq-history-sync` / `soloq-trends`・`freshness-check` / ワーカー通知 `/api/push/notify-admin`）の `05_PILOT` 移設完了 |

### 8.2 残存するPortal未決事項

| 優先度 | 未決事項 | 確認・判断内容 |
| :---: | :--- | :--- |
| **解消** | **Supabase 全テーブルの網羅棚卸し ＆ RLSポリシー実測（2026-12-28）** | 本番 `public` スキーマ全60テーブルを `pg_tables`/`pg_policies` で機械実測。**60/60テーブル（100%）で RLS 有効**、`anon`/`public` 書き込みポリシーは **0件**（公開ポリシーは21テーブルの `SELECT` のみ）を確認済み |
| **解消** | **`/api/admin/riot-sync` の `proxy.ts` と `x-bot-secret` フォールバックの矛盾解消（2026-12-28）** | 外部呼び出し元ゼロを確認し、`riot-sync/route.ts` の到達不能な `verifyBotSecretStrict` フォールバックを撤去。Bot側管理ボタンも Portal `/ktm-admin` へ一本化済み |
| **低** | **主要APIの500エラー通知（`after()`化）の本番 `#エラーログ` 到達確認** | コード実装済みだが本番イベント発生時の到達実測待ち（`TODO.md` 連動） |
| **低** | **カジノコイン使い道の実装（後回し）** | 方針はコイン消費システム設計仕様書（2026-12-24、lol_discord.md）で確定。収集系・コーチ機能・PvPミニゲーム等の実装は後回し。総流通約7.5万枚・未使用約4.4万枚 |

---

> 💡 **思考トリガー**: `04_PORTAL` の次期変更で `ktm_players` や `ktm_matches` に新カラムを追加するとき、RLS（`anon` 直書き制限）と `save_ktm_players_batch` RPC・`performFullMmrRebuild` の3箇所のうちどこが更新漏れしやすいか、実装前にチェックする習慣を付けられるか？


## UX改善方針・実画面棚卸し反映（2026-12-24）

- `/mypage` は独立画面ではなく `/player/[自分の名前]?tab=settings` へのリダイレクト（2026-12-27にsummaryから統一）。
- デュオ・チーム相性は独立URLではなくタブ（順位表 `?tab=synergy`／選手カルテ相性タブ）。
- `/login` は管理認証専用ページ（一般ユーザーには非管理者案内を表示）のため、ログイン済みデフォルト転送先は現行 `/ktm-admin` 維持（`returnTo` 指定時はそちらを優先）で確定（2026-12-28）。
- UX指摘8件（導線一本化、表のスマホ対応、スケルトン、文字サイズ、カジノ主役整理、ガイドのステップ表示、タップ領域44px、カルテのタブ強調・単位補足）は `PORTAL_SCREENS.md` 第2.6節に設計として反映済み・未実装。設計書先行のため、実装はこの設計を正として行う。

## カスタムチーム分けの各案にNGレーンを表示（2026-12-26 本人指示）

- 経緯: 本人「ポータルのカスタムチーム分けでそれぞれの案をだしてるけどNGレーンも一応表示させてほしい」。
- 仕様: バランサーのチーム分け結果（案A〜等の候補プラン表示、BalanceResultModal等）で、各プレイヤーのNGレーン（ng_lane_1 / ng_lane_2、最大2つ）を各案の表示にも出す。NGレーンが無いプレイヤーは何も出さない（表示をうるさくしない）。
- 目的: 案を見比べる時点で「この案は誰かのNGレーンに入っていないか」を目視確認できるようにする。判定側でNGレーンが除外・ペナルティされているかどうかによらず、表示として出す。
- やらないこと: バランサーの判定ロジック（スコア・ペナルティ・候補生成）の変更、保存値の変更。
- 状態: 実装済み（tsc --noEmit通過、本番表示確認はプッシュ・デプロイ後）。各案の対面行（LaneMatchupRow、BLUE/RED両側）と観戦／待機メンバー欄に、NGがある人だけ `NG:TOP/JG` 形式の赤系バッジを表示。現在の配置レーンがNGに当たる場合は濃赤で強調。データは名簿（players）のng_lane_1/2を正とし、引けない場合のみ案データ側ng1/ng2にフォールバック。確定後の対戦カード（BalancerStadiumView）は候補プラン表示ではないため対象外。

## ポータル第1弾10件（2026-12-27 本人指示・実装）

実画面棚卸しで見つかった食い違い・分かりにくさの是正10件。判定ロジック・保存値・API契約は変えず、表示・導線・文言の是正に限る（希望設定のおまかせ保存とマイページ遷移先のみ挙動是正）。

1. **ガイドの食い違い修正**: 存在しない機能（デイリーログインボーナス、OP.GG一括コピー／カスタムリンク生成、相性の宿敵＆カモ・3〜5人グループ、全50テーマ等）の説明を実在機能に合わせて削除・修正。コイン長者番付は順位表ではなくカジノ勝敗予想タブ下（`BetTab`）が実在場所として案内。MMR初期値は「全員1200」ではなく最高ランクから推定（未ランク基準1200、レーン希望で減衰）へ統一し、KDAボーナス基準・格差補正幅も現行計算（`src/lib/mmr.ts`）に合わせる。
2. **希望設定の保存**: 全項目が変更時自動保存であることを文言で統一（存在しない「設定を保存する」ボタンへの言及を削除）。「第1希望をおまかせにする」「第2希望をおまかせにする」も押した瞬間に `executeSave` で保存する。
3. **マイページのログイン後遷移**: `/mypage` 未ログイン時のDiscordログインは `returnTo=/mypage` を付け、ログイン後にマイページへ戻る。入口によるタブ違い（サイドバー=settings／`/mypage` 既定=summary）を `settings` に統一する。
4. **カジノの単位表記統一**: 表示単位は「コイン」に統一（`pt`・「チップ」表記を表示から排除。内部識別子・API・保存値は不変）。
5. **教えて先輩の整理**: 呼び方を「先輩・後輩」に統一（師匠・弟子の表示を排除）。初期タブは先輩一覧（MENTOR）。カード作成／編集ボタンは後輩用・先輩用を常時並べて表示し、タブ切替でラベルが silently 変わる状態をなくす。
6. **お祭りピックの整理**: ヘッダーボタンを目的別（抽選・ドラフト／共有・保存／運営／リセット）にグルーピング。全リセットとテーマおまかせダイスは実行前に確認ダイアログを出す。運営用（日曜お題設定）ボタンは管理者のみに表示し、一般ユーザーには今週のお題の表示のみ出す。
7. **履歴のMMR内訳**: `title` ツールチップ（ホバー専用）に加え、MMR変動値をタップ／クリックすると内訳を行内に展開表示する（スマホ対応）。
8. **順位表の名前クリック統一**: 全タブ（ロール別順位・名簿・デュオ相性・メタ統計の使用者・レーン別勝率）でプレイヤー名から選手カルテ（`/player/[name]`）へ遷移できる。
9. **レーン別勝率のスマホ表示**: スマホ（sm未満）は横スクロール表ではなくプレイヤーごとのカード表示に切り替え、英語見出し（PLAYER／OVERALL）を日本語（プレイヤー／総合）に統一する。
10. **最大の天敵リンク修正**: 天敵は対面チャンピオン（`opponentChampion`）でありプレイヤーではないため、`/player/[チャンピオン名]` への誤リンクを外し、チャンピオン名の表示のみにする。

- 状態: 実装済み（tsc --noEmit通過。375px横スクロール・本番表示はプッシュ・デプロイ後確認）。

## 教えて先輩の呼び方統一（Discord・API通知文）（2026-12-27 本人指示）

- 経緯: ポータル第1弾5で画面表示を「先輩・後輩」に統一したが、Discord側・API通知文に「師弟／師匠／弟子」が残っていたため、本人指示でそちらも統一する。
- 仕様: ユーザーに見える文言（Discord Embed・投稿文・ボタン、API応答の `message` / `error`、フォールバック表示名、通知文、ガイド文言）は「師匠→先輩／弟子→後輩／師弟→先輩・後輩（文脈により「教えて先輩」）」に揃える。Bot側は BOT_DESIGN 決定事項14。
- ガイド（Botタブ）のボタン案内はDiscord常設ボタンの実文言「🙋‍♂️ 教えてほしい (後輩)」（緑）／「🧑‍🏫 教えるよ (先輩)」（青）と一致させる。
- やらないこと: 内部識別子（custom_id、関数名、DBカラム名、API契約のキー）の変更。既存チャンネル名の旧称照合（`🤝師弟募集` 等のフォールバック検索）と、過去メッセージ判定用の文字列照合は互換のため残す。コードコメント・設計書・SPEC内の旧称は履歴・内部用語として残してよい。
- 状態: 実装済み（Botテスト・tsc --noEmit通過。本番表示はプッシュ・デプロイ後確認）。

## ポータル第2弾10件（2026-12-27 本人指示・実装）

実画面棚卸しで見つかった分かりにくさ・誤操作リスクの是正10件。判定ロジック・保存値・API契約は変えず、表示・導線・文言・確認手順の是正に限る（アクティブフィルター初期状態のみ表示既定の是正）。

1. **履歴の検索サマリーと勝敗フィルター**: 名前検索時の戦績サマリーは読み込み済み分（直近50件）の集計であることを明記し、「さらに読み込む」で数字が変わる旨を添える。勝敗フィルター（勝利のみ／敗北のみ）は名前入力前から表示する。
2. **カジノ未ログイン案内**: 未ログイン時はショップ・ミニゲーム等の操作前にログイン案内を先に出す（押してから「ログインが必要です」と分かる状態をなくす）。試合待機パネルの「バランサーでチーム分けを行う」ボタンは、一般メンバー向けの案内（開催を待つ・観戦／予想の導線）に変える。
3. **宝くじまとめ買い**: 1口・5口・10口ボタンを離して大きくし誤タップを防ぐ。購入前に、商品が「自動適用」か「Discordで発動宣言」かを商品カード上で表示する。
4. **Discord発動宣言の事前確認**: 発動宣言は実行前に、投稿先チャンネルと投稿文面を表示して確認できるようにする（確認なしの全体通知誤爆を防ぐ）。
5. **賭け金入力の注意喚起**: 入力額が残高の何%かを表示し、「確定後の取り消し不可」を目立たせる。
6. **カジノルールの目次とリンク**: `/casino/rules` にページ内目次を追加し、冒頭「遊び方3ステップ」からカジノの該当機能へ飛べるリンクを付ける。
7. **教えて先輩の未ログイン案内とアクティブフィルター**: 未ログイン時はカード作成・オファー操作の前にログイン案内を出す。「アクティブのみ（直近60日に活動）」フィルターは初期OFFを採用（2026-12-27実装時決定。一覧は全件取得済みでクライアント側絞り込みのみのため初期OFFでも通信量は増えず、並び順はアクティブ優先・休止中バッジ付き）。
8. **後輩カード引き受けの即成立明示**: 後輩カードからの引き受けは後輩の承認なしで即ペア成立＋Discordスレッド作成まで進むことを、押す前に明示する（先輩カードへの申請→承認との違いが分かる文言にする）。
9. **円満解散の専用確認画面**: ブラウザ標準 `prompt()` による理由入力をやめ、専用の確認モーダル（理由入力＋実行／キャンセル）にする。
10. **ガイドのRiot ID検索候補**: ガイドの戦績検索は入力中に候補を表示し、表記の完全一致でなくても探せるようにする（Discord名／Riot ID／`#JP1` 有無で迷わない導線）。

- 状態: 実装済み（tsc --noEmit通過、既存テスト250件全通過、git diff --check通過。375px・本番表示はプッシュ・デプロイ後確認）。補足: 現行ショップ4品は全て自動適用で発動宣言必須商品は現行ラインナップに無いため、商品カードは各品の自動適用の具体説明を表示し、宣言必須商品向け表示分岐も用意。発動宣言の投稿先はDiscord #ショップ通知チャンネル（環境変数で差し替え・フォールバックあり得るため本番設定値は未確認）。ガイド検索候補は既存 `GET /api/players/list` 再利用（新規APIなし、初回フォーカス時遅延取得）。

## レーン×ランク分布表（2026-12-27 本人指示・実装）

- 経緯: 本人「完了ページでメンバーのレーン分布やランク分布は管理してるけどレーンとランクを噛み合せたものは管理してないから新たに作成して。意図としては特定のランクのレーンが少ないから（プラチナjg）」。※「完了ページ」は管理ページの意。
- 場所: 管理画面「運営」タブ（`OpsSummaryPanel`）の詳細表示内、既存「最高ランクとメインレーンの分布」セクションに、レーン×ランクのクロス集計表を追加する。対象切替（直近60日に出た人／名簿全員）は既存分布と共通。
- 定義: ランク=最高ランク（`highest_rank` のティア部分、不明はランクなし）。レーン=メインレーンで、2026-12-27 本人指示により Discord のレーンロール（TOP/JG/MID/ADC/SUP、自己紹介取込時に第1希望の1つだけ排他付与されるロール）から取得する。既存のメインレーン分布（横棒）も同じ取得元に揃え、表と分布の合計が合うようにする。レーンロールが付いていない人・サーバーにいない人・Discord ID が無い人は「未設定」行に入れる（希望設定への個別フォールバックはしない）。複数のレーンロールが付いている場合は TOP→JG→MID→ADC→SUP の順で先に当たったものを採用する。行は TOP/JG/MID/ADC/SUP を主とし、「未設定」は人数がいる場合のみ下段に分けて出す（Discord に「どこでも」ロールは無いため ALL 行は出ない）。列はランクなしを一番左に置き、アイアン〜ダイヤモンドまで（ダイヤより上は現状いないため 2026-12-27 本人指示で列を省略。API の集計値自体は全ティア分を返し、表示列のみ絞る。行合計・列合計・総計は表示列の範囲で数える）。右端に行合計、最下段に列合計。
- 少ない組み合わせの見せ方: 0人は赤系、1人は黄系でセルを強調し凡例を付ける（例: プラチナ×JGが0〜1人なら一目で分かる）。
- データ: DB変更なし。既存 `GET /api/admin/ops-summary` の `distribution.{all,active}` にクロス集計 `cross` を追加して返す（既存フィールドは不変）。レーンロールの取得は同API内で Discord のギルドメンバー一覧（`GET /guilds/{id}/members?limit=1000`、Botトークン）を1回引いて `discord_id` で突合する（DBにロール所持のコピーは無いため）。Discord取得に失敗した場合のみ、表が全員「未設定」に崩れないよう希望設定の第1希望（`role_preferences.primary`、BOT→ADC・JUNGLE→JG・SUPPORT→SUPに正規化）で代用し、`distribution.laneSource`（`discord`／`prefs`）で取得元を返す。レーンロールIDの対応表は `src/lib/discordRoleSync.ts` の `DISCORD_LANE_ROLES`（付与側 `onboardingProcessor.ts` の `ONBOARDING_ROLES.LANE_*` と同じID。変える時は両方を揃える）。
- スマホ: 表は枠内横スクロール（レーン列は固定表示）とし、ページ全体の横スクロールは出さない（375px基準）。
- やらないこと: バランサー判定・保存値の変更。最高ランク分布（横棒）の定義は不変。
- 状態: 実装済み（tsc --noEmit・既存テスト通過。375px・本番表示はプッシュ・デプロイ後確認）。2026-12-27 追補（本人指示）: メインレーンの取得元を希望設定から Discord レーンロールへ変更、列を「ランクなし＋アイアン〜ダイヤモンド」に変更（ランクなしは一番左）。

## ポータル第3弾10件（2026-12-27 本人指示・実装）

実画面棚卸しで見つかった分かりにくさの是正10件。判定ロジック・保存値・API契約は変えず、表示・導線・文言の是正に限る（カルテのタブURL同期のみ導線の是正）。用語説明は「短い説明をその場に添える」形を基本とし、専門用語そのものの改名はしない（LoL用語・既存の呼び方は維持）。

1. **履歴の折りたたみ見出し**: `/history`（`MatchHistoryPanel`）の試合見出し行に参加者名（両チーム）を出し、開かなくても誰の試合か分かるようにする。検索中の名前・ログイン中の自分の試合は強調表示する。
2. **履歴の用語説明**: KDA・MMR変動・格上補正・高勝率補正・対面減衰・プレースメント・早期投了緩和・お祭り等の用語に短い説明を添える（凡例・注記・ツールチップ等、スマホでも読める形）。アイテム／サモナースペルのアイコンには名称（title／alt／ラベル）を付ける。
3. **カジノの専門用語説明**: RTP・期待値・ジャックポット・オッズ・パリミュチュエル方式・両建て不可・連勝ストリーク等に短い説明を添える。
4. **カジノルールの用語と日付**: `/casino/rules` の専門用語（二項分布・ハウスエッジ・利確・ナチュラル等）に説明を添え、免責欄の古い日付表記（「2026-09-22 時点」等）は現行仕様に合わせて更新する。数値・確率そのものは変えない。
5. **ガイドの専門用語と構造**: `/guide` の Bot・スラッシュコマンド・MMR・Pity・ARAM・BO3 等に初心者向けの短い説明を添える。上部「参加3ステップ」と4タブの重なりは、3ステップがどのタブに対応するか分かる表示に整理する。
6. **お祭りピックの用語・テーマ数・一時保存**: ピック・ドラフト・プール・BAN・リロール・オフメタ等に説明を添える。テーマ数の表記（全50種／全19種等の食い違い）は実データのテーマ数に統一する。一時保存は自分のブラウザ内（localStorage）のみで全員共有ではないことを明記する。
7. **お祭りピックのアイコン操作**: チャンピオンアイコンのクリックが「除外（❌）」であることを、押す前に分かる表示にする（凡例・ホバー／選択状態の明示等。クリック動作自体は変えない）。
8. **プレイヤーカルテのタブURL**: `/player/[id]` のタブ切替でURL（`?tab=`）が変わり、再読み込み・ブックマーク・共有で同じタブが開く。既存の `?tab=settings` 等の入口は維持する。
9. **プレイヤーカルテの上部サマリー**: 設定タブ等では上部サマリーカードを畳めるようにし、目的のフォームまでスクロールしなくて済む形にする（既定表示は現行維持でよい）。
10. **管理画面の用語**: パイロット管制塔・Active・全員メンテ・IGN・お見合い便・合同卓繰上・本命／保険等に短い説明を添える。スマホで「05」とだけ表示されるパイロット管制塔ボタンは、何のボタンか分かる表示に直す。

- 状態: 実装済み（tsc --noEmit通過、既存テスト250件全通過、git diff --check通過。375px・本番表示はプッシュ・デプロイ後確認）。補足: テーマ数は実データ19件で統一（ホームの「全50種」も是正）。バカラ配当の画面内食い違いは実配当（PLAYER×2.00／BANKER×1.95／TIE×9.0）に合わせてヘッダー文言を是正。アイテムアイコンの名称はアイコン群全体への名称一覧（title/aria-label）で、個別altではない。カルテの上部サマリーは設定タブでは最初から畳む。

## ポータル第4弾10件（2026-12-27 本人指示・実装）

実画面棚卸しで見つかった分かりにくさの是正10件。判定ロジック・保存値・API契約は変えず、表示・導線・文言の是正に限る。用語説明は第3弾と同じく「短い説明をその場に添える」形を基本とし、専門用語そのものの改名はしない。

1. **教えて先輩の用語とレーン表記**: `/mentorship` のお見合い便・オファー・キックオフガイド・メンション・フォーラムスレッド・AI相性スコア等に短い説明を添える。レーン表記は表示を ADC に統一する（保存値 `BOT` は不変、表示ラベルのみ）。
2. **カルテの用語**: `/player/[id]` の IGN・MMR・KDA・Hextech 5軸・Victory Blueprint・マスタリー・シナジー等に短い説明を添える。診断文中の専門用語（CC・ピール・エンゲージ等）にも注釈を添える形にする（診断文そのものの生成ロジックは不変）。
3. **カルテの設定入口**: 設定タブの中身は希望設定（`PlayerSettingsPanel`）のみで教えて先輩の設定項目は無いため、「⚙️ 希望・教えて先輩設定」ボタンは実態に合わせて「希望設定」に改め、教えて先輩の募集・カードは `/mentorship` への導線を添える。
4. **NGレーン選択の明示**: NGは最大2つで、2つ選んだ状態で3つ目を選ぶと古い方が自動で外れる。選んだ時点で「○○のNGが外れました」と画面内で分かる表示を出し、黙って外れる状態をなくす（選択・保存の挙動自体は不変）。
5. **ソロQ同期の範囲と結果表示**: 「最新戦績を同期」は他人のカルテでも押せる（認証なしセルフサービス、プレイヤー単位10分クールダウン）。対象はそのカルテのプレイヤーのソロキュー直近15試合であることをボタン近くに明記し、結果・失敗は `alert()` ではなく画面内表示にする。
6. **マイページ入口の前提**: `/mypage` 未ログイン画面に前提を明記する。ログイン自体はDiscordアカウントのみで、名簿未登録でもログイン時に自動作成される（サーバー参加・自己紹介はログインの前提ではない）。ただしカスタム参加・名簿登録はDiscordの自己紹介が前提である旨を添える。
7. **ログイン画面**: `/login` は管理者認証画面であることを明示しつつ、一般メンバー向けの戻り先（ホーム・マイページ）リンクを置く。個人名の表記（「かずき」）は「管理者のDiscordアカウント」に一般化する。認証確認中スピナーには「ログイン状態を確認中…」の文言を付ける。
8. **週次成績の名称と説明**: 入口名「📈 直近7日間成績」は実態（1週間・2週間・1ヶ月・3ヶ月切替）に合わせて「📈 期間別成績」に改める。「非アクティブ」バッジは名簿のActive（参加中）チェックが外れている意味であること、「現在MMR」は名簿の現在値であることを画面内に明記する。メンバー名からカルテ（`/player/[name]`）へ遷移できるようにする。並び替え「MMR増減の大きい順」はプラスの大きい順（絶対値ではない）である旨を添える。
9. **アナライザーの用語と自動解析の明示**: `/analyzer` の専門用語（ボトルネック・パワースパイク・VS Head-to-Head・ティルト・MBTI・LP・CS/min・KP%等）に短い説明を添える。目標ランクを変更すると（入力済みなら）自動で再解析が走ること、サンプル候補・最近検索したサモナーをクリックすると即解析が走ることを、押す前に分かる表示にする（動作自体は不変）。
10. **アナライザー未認証とJP鯖注意**: 未認証画面の「管理者ログイン」は `/login?returnTo=/analyzer` へ送り、ログイン後にアナライザーへ戻れるようにする。「JP鯖のみ対応」は検索欄近くで見落としにくい注意表示にし、JP鯖以外はランク情報が取れない旨を添える。

- 状態: 実装済み（tsc --noEmit通過、既存テスト250件全通過、git diff --check通過。375px・本番表示はプッシュ・デプロイ後確認）。補足: サーバー側生成の相性理由文に「BOT」が含まれる場合は表示変換対象外。アナライザー比較モードの検索欄にはJP鯖注意を追加していない（個人分析側のみ）。

## ポータル第5弾10件（2026-12-27 本人指示・実装）

実画面棚卸しで見つかった分かりにくさの是正10件。判定ロジック・保存値・API契約は変えず、表示・導線・文言の是正に限る（5の一斉送信メンション初期値は送信オプションの初期表示のみで、送信仕様自体は不変）。

1. **期間別成績の凡例**: `/ktm-admin/weekly-stats` の凡例に出ている内部名（`is_active`・`ktm_players.mmr` 等）を平易な言葉に置き換える。
2. **プレイヤー一覧の転送案内**: `/player` は `/leaderboard?tab=roster` へ即時転送している。黙って飛ばず、転送先（順位表の名簿）と理由が分かる案内画面を挟むか、転送先で案内を表示する。
3. **管理画面の名簿編集**: 名簿のインライン編集は即時自動保存のため、保存されたことが分かる表示（保存中／保存済み）と、直前の変更を取り消す手段を付ける（保存仕様・APIは不変）。
4. **戦績タブの登録導線**: 「戦績履歴・勝敗登録」タブ（`?tab=history`）に新規試合登録（`/balancer/record`）への導線を置く。
5. **個別案内の整理**: 一斉送信のメンション初期値をONからOFFにし、誤って全員に通知が飛ぶ事故を防ぐ。個別案内タブの詰め込み（機能の並び・見出し）を整理する。
6. **自己紹介取込の入口統一**: 管理画面内に2か所ある自己紹介取込の入口を1か所に寄せる（取込処理自体は不変）。
7. **空画面の是正**: `?tab=analyzer` はタブ型に残っているが描画対象が無く空画面になる。既定タブ（名簿）へ案内し、空画面を出さない。
8. **カジノのデイリー説明**: サイドバーの「+100」とカジノのおみくじは同一枠である。実仕様: どちらも `PUT /api/bet` の `type: 'daily'` で、`lastDailyClaim` により1日1回まで。受取額は固定100ではなくおみくじ抽選で100〜300コイン（小吉100・中吉150・大吉200・大大吉300、ラッキーデー7・17・27日は2倍）。カジノ側に「サイドバーの+100／カルテの今日のボーナスと同じ1日1回枠で、どこで受け取ってもその日は終了」である旨と受取額の範囲を明記し、固定額に見える表記は実態に合わせる。
9. **カルテのデイリー説明**: 本人バナーの「今日のボーナス受取 (+100コイン)」も8と同じ同一枠・抽選額である旨を明記し、固定額に見える表記は実態に合わせる。
10. **順位表レーン別勝率の整理**: レーン別勝率タブの情報量を整理し、見出しと凡例（勝率の色分け・試合数の読み方等）を読みやすくする（数値・並びは不変）。

- 状態: 実装済み（tsc --noEmit通過、既存テスト250件全通過、git diff --check通過。375px・本番表示はプッシュ・デプロイ後確認）。補足: 名簿編集の取り消しは直前1件分。第1希望ALL化で第2希望が自動変更された場合は第2希望側が直前の変更として記録される。レーン別勝率の色分け基準はデスクトップとスマホで一部異なる既存仕様を変えず、凡例で明記した。

## ポータル第6弾10件（2026-12-27 本人指示・実装）

実画面棚卸し（前半画面中心）で見つかった誤操作・戻れない・表示の食い違いの是正10件。判定ロジック・保存値・API契約は変えず、表示・導線・確認・文言の是正に限る。

1. **チーム分け結果の再表示**: 結果モーダルを閉じると、Discord送信前の未送信案は再表示できず、再実行確認でキャンセルするしか戻れない。未送信案がある間は「結果表示（未送信）」ボタンを出し、再実行確認文は未送信案がある場合「未送信の案を上書きしますか」に分ける（送信済みの再実行確認は従来文言）。
2. **スマホ・タブレットの参加者詳細設定**: 1024px未満のカード表示には「設定▼」が無く、第2希望・NG・格上挑戦・全レーンMMRを展開できない。カード表示にも展開と詳細設定を追加する（保存仕様は不変）。
3. **メンバー一括操作の確認と復元**: 「全員参加ON」「全員解除」「Discord募集メンバーを反映」は確認なしで即発動し、復元用保存まで上書きする。実行前確認を追加し、変更前の構成を退避して戻せるようにする。
4. **試合記録の構成反映の上書き確認**: 「直前のチーム分け構成（10人）を反映」は確認なしで、OCR・手入力したチャンピオンやK/D/Aを初期化する。入力済みがある場合は上書き確認を出す。
5. **404の戻り先**: `not-found.tsx` の「ホームへ戻る」リンク先が `/balancer` になっている。文言どおり `/` へ直す。
6. **トップの開催状況・長者番付案内**: 「次回カスタム開催状況」「参加状況・あと何名」は固定文言で人数も受付導線も無い。固定案内に見合う見出し・項目名へ改め、参加方法への導線を付ける。あわせて「順位表＆名簿」の副題「コイン長者番付」は実在場所（カジノ勝敗予想タブ下）に合わせる。
7. **ログアウトの誤タップ防止**: ログアウトは確認なし・アイコンのみで、デイリー受取ボタンの隣にあり誤タップしやすい。確認を挟み、文字ラベルと `aria-label` を付け、デイリーボタンとの距離を空ける。
8. **サイドバー折りたたみ時のデイリーバッジ**: バッジが絶対配置だが親に基準位置が無く、開閉ボタン付近へ飛ぶ可能性がある。親へ基準位置（`relative`）を付ける。
9. **名簿のランク順**: 最高ランクを文字列比較しているため実力順にならない。ティアとディビジョンを数値化して比較し、未ランクは末尾にする（表示のみ、保存値不変）。
10. **順位表の検索時順位**: 名前検索で絞り込むと絞り込み後の並びで順位バッジが付き、誰でも1位表示になる。本来の順位を維持し、ソート切替時の注記文も選択中の並びに合わせる。

- 状態: 実装済み（tsc --noEmit通過、既存テスト250件全通過、git diff --check通過。375px・本番表示はプッシュ・デプロイ後確認）。補足: 一括操作前の退避は1段のみで、連続実行時は直前の構成で上書きされる。送信後の選手入れ替え・別候補選択は未送信扱い。試合記録の上書き確認は名前のみの手入力変更を判定に含めない（初期表示で構成が自動反映されるため）。

### 第6弾本番確認×2件の是正（2026-12-27）

本番確認で3（Discord募集メンバー反映）と4（試合記録の構成反映）が「確認なしで即時反映」と判定された。コード確認の結果、どちらも実行経路は1本で確認ダイアログを通っていたが、以下の弱点があった。

- 3: 確認は募集メンバー取得（fetch）の後にブラウザ標準ダイアログ（`confirm()`）で出していた。標準ダイアログは表示・操作の確認が取りにくく、環境によっては見えないまま進んだように見える。
- 4: 入力済み判定がスコア項目のみで、名前だけ手入力変更した場合は確認なしに上書きされていた（上記補足の既知の穴）。

是正: 両方とも画面内モーダル確認（共通 `ConfirmDialog`）に置き換える。一括操作3種（全員参加ON・全員解除・Discord募集メンバー反映）すべて同じモーダル確認を通す。試合記録の入力済み判定には、反映先構成と異なる名前の入力も含める（自動反映された名前そのままの場合は確認を出さない）。判定ロジック・保存値・API契約は不変。

## ポータル第7弾10件（2026-12-27 本人指示・実装）

実画面棚卸しの残件（説明と表記の整理が中心）10件。判定ロジック・保存値・API契約は変えず、表示・導線・確認・文言の是正に限る（BO3進行の localStorage 保持のみ新規追加）。

1. **帯分け不足ダイアログの内訳**: 「キャンセルで内訳を確認できます」の内訳（`TableSplitPanel`）は管理者だけ開けた。表示データは参加者リストで既に見えている範囲のため、一般ユーザーにも閲覧専用（`readOnly`、帯選択・解除ボタン非表示、「閲覧専用」バッジ）で開く。運営ツール自体は管理者専用のまま。
2. **結果モーダルの選手入れ替え**: 選手枠クリックで無通知に待機へ入っていた。発火は ⇄ ボタンだけにし（ドラッグ＆ドロップとプルダウン選択は従来どおり）、選択中バナーと「選択を解除」を出す。⇄ は44pxタップ領域＋状態別 title/aria-label。プルダウンのグループ名は「青チーム（BLUE）」「赤チーム（RED）」「見学・待機メンバー」に日本語化。
3. **BO3の勝利ボタン**: 進行は `useState` のみで未保持、勝敗未記録でも次戦へ進め、二重記録もできた。「画面上の進行メモでMMRは更新されない（更新は『試合結果を記録』）」旨を明記し、進行を localStorage（`ktm_bo3_series_state`）へ保存・復元する。勝敗未記録では次戦へ進めず、記録済みの試合は勝利ボタンを無効化する。
4. **接戦度診断の点数**: 既存の品質統計に接戦度 = `100 − |予測勝率 − 0.5| × 200`（50%で100点）があった。同じ式で「接戦度: ○○点 / 100点」バッジを見出し横に表示する（90点以上で緑）。数値・判定は不変。
5. **バランサーの用語・単位統一**: 本日戦績の `lpChange` は Riot の LP ではなく `mmr_delta` 合計のため表示を `pt` に統一。見学固定（出場しない人）＝「見学」、出場希望で10人枠に入れなかった人＝「待機」に統一し、混在リストは「見学・待機メンバー」＋個人別バッジ。待機優先度（Pity）は待機の人だけに付く旨の説明誤りも是正。「格上挑戦」等の呼び方は設定名「格上対面」・許可状態「⚔️格上対面OK」に統一。試合記録のエラー表示は警告色＋`role="alert"` に。
6. **お祭りランダム**: 配置は現状維持（同格配置、本人の決定）。既存結果（未送信案または確定済み）がある場合だけ共通 `ConfirmDialog` で上書き確認を出し、キャンセル時は既存結果モーダルを再表示する。スマホで隠れていた「(MMR無視)」を常時表示に。
7. **デイリー受取ボタン**: 「100〜300」だけの表記を「🎁 デイリー受取」にし、抽選100〜300コイン・ラッキーデー2倍・カジノ／カルテと同一1日1回枠の説明は title/aria-label に保持。結果の `alert()` は画面内トースト（サイドバー）とボタン近くの画面内エラー表示（カルテ失敗時）に置換。
8. **スマホのログイン導線とメニュー名**: 未ログイン時、スマホ下部バーの「マイページ」枠を Discord色の「ログイン」ボタンに差し替え直接ログインへ。下部バーの「カスタム」を「チーム分け」に改名し現在地表示の誤点灯を解消。メニューに「試合記録」項目を追加して画面上部タブと4項目・同じ名前に統一し、チーム分けの現在地は `/balancer` 完全一致のみ。下部バーに無い画面では「メニュー」自体を現在地表示にする。
9. **順位表の読み込みと失敗表示**: 全画面ローディングは初回取得時のみ。再取得時はタブ内に「更新中」を出し表は前回内容を薄く維持（古いレスポンスの上書き防止付き）。取得失敗時はエラーと「再読み込み」を出し、「対象データなし」と混同させない（メタ統計も同様）。
10. **メタ統計とデュオ相性**: メタ統計にスマホ用並び替えボタン（ピック数／勝率／平均KDA、再タップで昇降切替）、0件案内（集計対象なしと絞り込み0件を区別）、KDA注釈を追加。デュオ相性は味方同チームの集計であることを明記し、「勝率順／試合数順」切替を追加。

- 状態: 実装済み（tsc --noEmit通過、既存テスト250件全通過、git diff --check通過。375px・本番表示はプッシュ・デプロイ後確認）。補足: BO3進行は復元されるがチーム編成自体は保持しないため、再読み込み直後は確定済み編成が無いとスコアボードを開けない場合がある（ヘッダーの進行バナーと終了操作は表示）。お祭りランダムの確認は確定済み結果だけがある場合も出す。ガイド・マイページ側の「格上との対面」等の表記は今回の対象外。`AramRotationPanel` は現状未import（用語統一のみ実施）。

### 第7弾 本番確認△2件の是正（2026-12-27 本人指示）

本番確認で△だった2件の文言是正。判定ロジック・保存値・API契約は不変。

1. **pt表記と「ポイント」の混在**: 本日戦績の表示は `pt` に統一済みだが、バランサーの待機説明（`BalancerHeader`）と用語解説（`PageSections` の待機優先度）に「ポイント」が残っていた。待機優先度の単位表記も `pt` に統一する（「次回優先されるpt（待機優先度）」「貯まるpt」「0pt」）。ガイド側の「譲り合いポイント」等の表記は今回の対象外。
2. **BO3の明記**: 進行中スコアボード（`BalancerBo3Manager`）には「画面上の進行メモでMMRは更新されない」旨の常時表示があったが、開始前は結果モーダルのBO3開始ボタンの `title` 属性内のみで常時表示ではなかった。開始ボタン周辺（ボタン行の下）に同じ旨を常時表示テキストで出す。

## ポータル第8弾15件（2026-12-27 本人指示・再棚卸し候補の実装）

再棚卸しで見つかった誤操作・不可逆操作・表示の食い違いの是正15件。判定ロジック・保存値・API契約は変えず、表示・確認・文言の是正に限る。

1. **試合記録の保存確認**: `/balancer/record` の「試合結果を保存してMMR更新」は確認なしで即確定していた。共通 `ConfirmDialog` で勝者・入力人数・K/D/A空欄人数・名簿外の名前の有無と「確定するとMMR更新・ベット精算・Discord通知が実行されます」を明示してから送信する。
2. **結果モーダルのDiscord送信結果**: `/balancer` 結果モーダルでは送信・コピー・陣営入替の成否バナーがモーダル背後に隠れていた。モーダル内に結果を表示し、送信済みの編成ではボタン文言を「① Discord送信済み（再送信）」＋バッジに切り替え、再送信確認では送信済みである旨を明記する（二重投稿防止）。
3. **ミニゲームの賭け金ガード**: `/casino` のPlinkoは盤面タップで即コイン消費していたため、投下は専用ボタンのみに限定し通信中は無効化する。バカラは金額入力中の空欄を許容して送信時に検証し、`MAX` や高額（残高の一定割合超）では確認を挟む。未ログイン・残高不足時は実行ボタンを無効化する。
4. **コイン贈呈の確認**: `/casino` のコイン贈呈は確認なしで即送金（取消不可）＋Discord公開通知まで進んでいた。贈呈前に相手・金額・残高割合・Discord公開通知・取消不可の確認を挟み、残高超過時は無効化する。カジノ内ログアウトにも確認を付け、「コインを贈る」との間隔を空ける。
5. **教えて先輩の承諾・期間延長確認**: `/mentorship` の承諾（通常オファー・お見合い便）と期間延長は確認なしで即確定していた。承諾・延長の前に確認（相手名・実行内容・スレッド作成の有無）を挟み、延長文言は「⚡ 期間を14日延長する」に改める。送信中は無効化する。
6. **勝敗予想の発表待ち表示**: `/casino` 勝敗予想でDiscord発表前は上部バナー「📢 発表待ち」と対戦カード見出し・フォーム欄「締め切られました（試合進行中）」が真逆だった。見出しとフォーム欄でも発表待ちを先に分岐し「📢 Discordでのチーム発表待ち（発表後に受付開始）」に一致させる。
7. **MMRガイドリンクの到達**: `/guide#portal-mmr` へのリンク（トップ・順位表・カルテ・履歴）が既定タブ先頭に着地し解説に到達しなかった。ハッシュに対応するタブを自動で開いて対象位置へスクロールする。
8. **お祭り1枚プレビューモーダル**: `/festival/pick` の上部操作バーが折り返しなし1行で、375pxでは「閉じる (Esc)」が画面外に切れていた。ボタン群に折り返しを付け「閉じる」を常時押せる位置に独立配置し、Esc・背景クリックで閉じる処理を追加する。
9. **個別案内の整理結果表示**: `/ktm-admin?tab=onboarding` の「退出者の部屋を整理」は結果が表示されなかった（プロパティ名の不一致と表示位置）。タブ上部の常時見える位置に完了バナーを出し、プロパティ名を揃える。
10. **順位表の取得失敗表示**: `/leaderboard?tab=roster` と `?tab=synergy` は取得失敗を「0件」と誤表示していた。エラー枠（`role="alert"`）と「再読み込み」ボタンを追加し、0件と明確に分ける。
11. **カルテ設定タブの空画面**: `/player/[id]?tab=settings` を未ログイン・非本人で開くと空画面になっていた。案内（ログインが必要／本人のみ編集可）を表示する。
12. **お祭りの残り候補数とドラフト確認**: `/festival/pick` の残り候補数が検索中にマイナス表示になる問題を直し、大会式ドラフトのリセット・復元に確認を付ける。
13. **アナライザー比較モードの試合数表記**: `/analyzer` 比較モードの対象試合数初期値18と表示「直近15試合」の不一致を揃える（実挙動に合わせる）。
14. **教えて先輩の保存・申請失敗時の入力保持**: `/mentorship` のカード保存・申請が失敗時にモーダルが閉じて入力が消えていた。失敗時はモーダルを開いたままエラーを表示し、入力を保持する。
15. **試合記録OCRサマリーの集計**: `/balancer/record` のOCRサマリー集計が `setStats` アップデータ内加算に依存し表示が不安定になり得た。集計を決定的な計算に置き換える。

- 状態: 実装済み（tsc --noEmit通過、既存テスト250件全通過、git diff --check通過。375px・本番表示はプッシュ・デプロイ後確認）。補足: 結果モーダル内バナーはページ側メッセージをそのまま表示するため、開いた時点で残っていた無関係なメッセージも出る場合がある（閉じるボタンで消せる）。バカラ初期額100が残高未満だと開いた直後から不足エラーと無効化表示になる。アナライザー比較は選択肢に「直近18試合」を追加して表示を実挙動に合わせた（初期値・送信値は不変）。

## CI portal-test 是正（2026-12-27）

- 症状: master 8d63ffa の CI `portal-test` が失敗（pilot-test・bot-syntax・Portalデプロイは成功）。
- 原因: `npx eslint src` のエラー1件。第6弾で入れた `BalancerHeader.tsx` の `playersRef.current = players`（描画中の ref 更新）が `react-hooks/refs` に違反していた。テスト250件と tsc は通過していたため、ローカル検証（tsc＋テスト）では検出できなかった。
- 是正: ref の更新を `useEffect` 内へ移す。Discord募集取得中の最新構成保持という目的は、描画確定後の effect 更新で満たす。判定ロジック・保存値・API契約は不変。
- 教訓: Portal の検証は CI と同じく tsc＋eslint＋テストの3点で行う。

## いま募集中リスト（2026-12-27 本人指示・実装）

- トップ（`/`）の週末カスタム案内の下に「いま募集中」セクションを表示する。データは Bot が記録する `recruitments` 台帳（`status='open'` かつ `mode != '定期カスタム'`）と `recruitment_participants`（辞退除く参加人数・見学人数）から、サーバー側（`src/lib/activeRecruitments.ts`）で取得する。新しいAPI・保存値は作らない。
- 期限切れの除外は Bot の自動消灯（開始予定または投稿から3時間）と同じ基準で表示側でも行い、消灯前の古い募集を「募集中」と出さない。開始時刻が未定（`start_at` なし）は投稿時刻基準。
- 各行はモード（ノーマル/フレックス/ARAM/カスタム/5vs5）・開始予定（JST、未定は「集まり次第」）・参加人数/定員・募集主名を表示し、Discordの募集カードへリンクする（参加操作はDiscord側のみ。ポータルから参加はしない）。
- 取得失敗時はセクション自体を出さない（トップの他要素を壊さない）。0件時は「いま募集中の募集はありません」と案内を出す。

## MMR・KDA仕様確定（2026-12-27 AI会議室 議題2・本人決定）

- 基本点は勝ち `+14`／負け `-22`（旧 `+18/-20`）。KDA記録100試合で1人1試合平均約 `+4` 膨らんでいた分（主因KDAボーナス平均 `+4.6`）を相殺する。`calculateNewMMR` と `calculateNewMMRDetailed` の両方で同じ値を使う。
- KDAボーナスは現行維持: `(KDA-基準KDA)×5`、上限 `+15`、基準は勝ち TOP3.0/JG7.0/MID4.5/ADC5.8/SUP4.5、負け 1.2/1.6/1.0/1.4/1.1。
- デス0の単試合KDAは `(キル+アシスト)×1.2` を正式仕様とする（MMR・履歴表示）。集計KDAは別定義で、合計(K+A)÷合計デス（デス合計0ならK+A合計）。
- 内訳（`mmr_breakdown`）に格上撃破 `giantKilling`（`+2〜+6`）を含め、内訳の合計が最終変動と合うようにする。旧レコードは `?? 0` フォールバックで表示する。
- KDA未入力と0を区別する: 記録画面の空欄は `null` として保存し、K/D/Aのいずれかが未入力ならKDAボーナスとデス0特例を適用しない（格上撃破は勝利時のみ通常どおり、敗北時はKDA条件を満たさない扱い）。過去データは区別不能のため遡及しない。
- 管理画面 `MmrInfoPanel` とガイド（`#portal-mmr`）の説明を実装に合わせる。
- 過去全試合の再計算（Rebuild）と参加者への告知は、プッシュとは別作業として本人の判断で実施する（Rebuild前にDBバックアップ必須）。次回測定はKDA記録200試合到達時。

## KTMデジタルトレカ Phase 1 MVP（2026-12-28 本人承認・管理者限定プレビュー実装）

- 置き場所: `/casino?tab=cards`（`CardsTab.tsx`）。`CARDS_ADMIN_ONLY = true`（`src/lib/tradingCards.ts`）の間は、UI上で管理者以外へ非表示かつ API（`/api/cards`, `/api/cards/open-pack`, `/api/cards/fuse`）も `isAdminDiscordId` で 403 拒否する。全体公開時は同フラグを `false` に変更するのみ。
- DB: `ktm_user_cards`（migration 154、RLS有効・`anon`/`authenticated` 権限剥奪、サーバー専用）。コイン収支は `coin_transactions`（`card_pack` / `card_fusion`）へ記録。
- バランス: 1パック3枚＝300コイン（N 55% / R 27% / SR 12% / SSR 5% / UR 1%、Foil 10%）、錬金フュージョン＝同レア3枚＋100コインで1ランク上を確定錬成（N→R→SR→SSR→UR）。選手カードは `ktm_players` と `ktm_match_participants` の実測データから `ATK/DEF/SPD/CONDITION/signatureChamp` を自動算出し、LoL公式縦長アート×Hextech枠で描画。
- **Phase 2 & 3（2026-12-28 実装・管理者限定プレビュー継続）**:
  - **⚔️ 5v5ドリームチーム対戦**: `ktm_user_decks`（migration 155、RLS有効・サーバー専用）＋ `/api/cards/deck`・`/api/cards/battle`（`CardsBattlePanel.tsx`）。手持ち5枚編成（得意ロール一致+10%）・CPU 3難易度（初級/中級/王者）・1日3戦上限・3フェーズ実況ログ・報酬コイン（`card_battle`）。
  - **🏆 ファンタジーKTM**: `ktm_fantasy_entries`（migration 155、RLS有効・サーバー専用）＋ `/api/cards/fantasy`（`CardsFantasyPanel.tsx`）。所持カードから最大3名エントリーし、最新カスタム結果（勝利+100 / 高KDA+80 / 最多ダメ+120）を二重受取防止付きで精算（`card_fantasy`）。
