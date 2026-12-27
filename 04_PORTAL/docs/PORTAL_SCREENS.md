---
title: "KTM Portal（04_PORTAL）画面設計書"
status: experimenting
source_type: empirical
published_at: 2026-12-23
captured_at: 2026-12-23
verified_at: 2026-12-24
tags: [KTM, Portal, NextJS, UI, Screens, Design, SSoT]
---

# KTM Portal（`04_PORTAL`）画面設計書

本書は、ポータル詳細設計書（[`PORTAL_DESIGN.md`](./PORTAL_DESIGN.md)）およびプロジェクト全体設計書（[`KTM_DESIGN.md`](../../02_FACTORY/KTM_DESIGN.md)）の配下に位置する **全17画面（一般13・管理者3・認証1）の画面設計書** である。
すべての記述は実コード（`04_PORTAL/src/app/**/page.tsx`、`04_PORTAL/src/components/**`、`04_PORTAL/src/context/**`、`04_PORTAL/src/proxy.ts`、`04_PORTAL/src/hooks/useCurrentUser.ts`）から直接確認した内容に基づき、未確認事項・仕様と実装の差異は推測で補完せず第4章「未決事項・未確認事項」へ明記する。

> **更新ルール**:
> **設計書先行（2026-12-24確定）**: 実装の前に設計書を先に直し、設計書から実装に写る順序で進める。変更したら同日中に設計書へ反映し、設計書と実装の食い違いを残さない。
> 画面の追加・削除・タブ変更・権限変更・ナビゲーション変更を行った場合は、実コードと突合して本書および [`PORTAL_DESIGN.md`](./PORTAL_DESIGN.md) を同時更新する。

---

## 1. 画面遷移図

### 1.1 全17画面 遷移マップ

```mermaid
flowchart TD
    subgraph Nav["共通ナビゲーション (Sidebar / モバイル下部ナビ4件 + ドロワー)"]
        N_Home["ホーム (/)"]
        N_My["マイページ (/mypage)"]
        N_Bal["カスタム (/balancer)"]
        N_Ment["教えて先輩 (/mentorship)"]
        N_Drawer["メニュー内その他画面"]
    end

    subgraph General["一般画面 (13画面)"]
        S_Top["/ (トップ)"]
        S_My["/mypage"]
        S_PlayerIdx["/player (リダイレクト専用)"]
        S_PlayerId["/player/[id] (選手カルテ/設定)"]
        S_Bal["/balancer (チーム分け)"]
        S_Rec["/balancer/record (試合結果記録)"]
        S_Hist["/history (過去の試合)"]
        S_Fest["/festival/pick (お祭りピック)"]
        S_Lb["/leaderboard (順位表＆名簿)"]
        S_Cas["/casino (カジノ)"]
        S_CasRules["/casino/rules (ルール＆確率)"]
        S_Ment["/mentorship (教えて先輩)"]
        S_Guide["/guide (使い方ガイド)"]
    end

    subgraph Admin["管理者画面 (3画面)"]
        S_Admin["/ktm-admin (管理ダッシュボード)"]
        S_Weekly["/ktm-admin/weekly-stats (期間別成績)"]
        S_Ana["/analyzer (ディープアナライザー)"]
    end

    subgraph AuthAndDraft["認証 (1画面)"]
        S_Login["/login (管理者認証)"]
    end

    subgraph External["外部・認証エンドポイント"]
        E_OAuth["/api/auth/discord -> Discord OAuth2"]
        E_Pilot["ktm-pilot.vercel.app/admin/dashboard"]
    end

    %% トップからの主要導線
    S_Top --> S_My
    S_Top --> S_Ment
    S_Top --> S_Bal
    S_Top --> S_Cas
    S_Top --> S_Lb
    S_Top --> S_Hist
    S_Top --> S_Fest
    S_Top --> S_Guide

    %% リダイレクト・連携導線
    S_My -->|"ログイン済: router.replace"| S_PlayerId
    S_My -->|"未ログイン: ボタン押下"| E_OAuth
    S_PlayerIdx -->|"サーバー即時redirect (?tab=roster)"| S_Lb
    S_Guide -->|"Riot ID検索"| S_PlayerId
    S_Lb -->|"選手名クリック"| S_PlayerId

    %% カスタム4画面相互遷移 (CustomSubNav + 結果記録連携)
    S_Bal <-->|"CustomSubNav / ?pending_id / sessionStorage"| S_Rec
    S_Bal <-->|"CustomSubNav"| S_Hist
    S_Bal <-->|"CustomSubNav"| S_Fest
    S_Rec <-->|"CustomSubNav"| S_Hist
    S_Hist <-->|"CustomSubNav"| S_Fest

    %% カジノ導線
    S_Cas <-->|"ルールを見る / カジノへ戻る"| S_CasRules
    S_Cas -->|"未ログイン: ボタン押下 (returnTo=/casino)"| E_OAuth
    Nav -->|"UserAuthWidget (returnTo=/casino)"| E_OAuth

    %% 管理者・認証導線
    S_Admin -->|"ツールバー: 直近7日間成績"| S_Weekly
    S_Weekly -->|"管理ダッシュボードへ戻る"| S_Admin
    S_Admin -->|"外部リンク: パイロット管制塔"| E_Pilot
    S_Admin -.->|"未認証 (proxy.ts -> ?returnTo=/ktm-admin)"| S_Login
    S_Weekly -.->|"未認証 (proxy.ts -> ?returnTo=...)"| S_Login
    S_Ana -.->|"未認証案内ボタン"| S_Admin
    S_Login -->|"Discord管理者ログイン (returnTo既定:/ktm-admin)"| E_OAuth
    E_OAuth -->|"認証完了: /mypage・/casino・Sidebar起点 (既定)"| S_Cas
    E_OAuth -->|"認証完了: /login起点 (returnTo指定時)"| S_Admin
```

#### Discord OAuth 起点別の遷移先（`src/lib/oauthState.ts`・`src/app/api/auth/discord/**`）

`safeReturnTo()` の既定フォールバック先は **`/casino`** である。認証失敗時（`no_code` / `state_mismatch` / `token_failed` 等）は各 `returnTo` に `?auth_error=<理由>` を付与して戻る。

| ログイン起点 | 呼出エンドポイント（`returnTo` 指定） | 認証成功後の遷移先 | 発行されるセッションCookie |
| :--- | :--- | :--- | :--- |
| サイドバー / モバイルドロワー（`UserAuthWidget`） | `/api/auth/discord?returnTo=/casino`（`loginWithDiscord()` 既定値） | `/casino` | `ktm_user_session`（管理者は `admin_session` も同時発行） |
| カジノ（`/casino` `UserStatusPanel`） | `/api/auth/discord?returnTo=/casino` | `/casino` | 同上 |
| マイページ入口（`/mypage`） | `/api/auth/discord?returnTo=/mypage` | `/mypage`（2026-12-27是正。以前は未指定で `/casino`） | 同上 |
| 管理認証ログイン（`/login`） | `/api/auth/discord?returnTo=<URL指定値 or /ktm-admin>` | 指定 `returnTo`（既定 `/ktm-admin`） | 同上（非管理者は戻り先で再ガード／`/login` 警告表示） |
| 管理保護画面の未認証アクセス（`proxy.ts`） | `/login?returnTo=<元パス>` 経由で `/api/auth/discord?returnTo=<元パス>` | 元パス（`/ktm-admin`, `/ktm-admin/weekly-stats` 等） | 同上 |

### 1.2 カスタム開催〜試合記録〜精算の業務フロー遷移

```mermaid
flowchart LR
    Top["/ (トップ)"] -->|"参加準備"| MyPage["/mypage -> /player/[id]?tab=settings"]
    MyPage -->|"希望/NGレーン・帯設定保存"| Balancer["/balancer (チーム分け)"]
    Balancer -->|"編成確定 (edge_tasks: balancer_pending 3h)"| Casino["/casino (15分締切 勝敗予想)"]
    Balancer -->|"結果記録へ (?pending_id=...)"| Record["/balancer/record (スクショOCR/手動入力)"]
    Record -->|"POST /api/match/record -> MMR/コイン/ベット精算"| BalancerAfter["/balancer?recorded=1 (sessionStorage参照で直前結果ハイライト)"]
    Record -.->|"履歴反映"| History["/history & /ktm-admin?tab=history"]
    Record -.->|"集計反映"| Stats["/leaderboard & /player/[id] & /ktm-admin/weekly-stats"]
```

### 1.3 主要URLクエリ・画面間受け渡し契約

| 画面 | 受理するURLクエリ / ストレージ受け渡し | 実コード上の挙動・注意点 |
| :--- | :--- | :--- |
| `/balancer` | **`sessionStorage['ktm_last_match_result']` のみ**（URLクエリは読み取らない） | `/balancer/record` 完了時は `/balancer?recorded=1` へ遷移するが、`/balancer` 側は `recorded=1` を参照せず、`sessionStorage` の15分以内データのみで直前試合結果ハイライトを表示する |
| `/balancer/record` | `?pending_id=<id>`（任意） / フォールバック `localStorage['balancer_last_result']` | `pending_id` 指定時は `GET /api/balancer/pending?id=...` から10名編成を復元し、保存成功後に `DELETE` する |
| `/analyzer` | **`?name=<名前>` または `?summoner=<名前>`**（両方受理・`name` 優先）、`&tag=<TAG>`（既定 `JP1`） | 管理者認証完了後、いずれかのパラメータがあれば `${queryName}#${queryTag}` で初回自動解析を実行する |
| `/leaderboard` | `?tab=ranking\|roster\|synergy\|meta\|winrate` | 5タブ切替とURL同期（`/player` からは `?tab=roster` でリダイレクト） |
| `/guide` | `?tab=quickstart\|rules\|bot\|portal`、アンカー `#portal-mmr` | 4タブ切替とURL同期 |
| `/player/[id]` | `?tab=summary\|analytics\|soloq\|chemistry\|history\|settings` | **初回読込（初期state）のみ参照**（タブ切替時のURL更新・`searchParams` 再監視は行わない）。旧値 `lanes`/`champions` は `analytics` へ正規化。`settings` はログイン中の本人のみ表示 |
| `/festival/pick` | `?theme=<テーマID>&players=<2-10>&picks=<1-3>&team=<1\|0\|true>&view=<region\|role\|class\|theme\|all>` / `localStorage['ktm_festival_pick_saved_state']` | 共有URLリンク生成（`handleCopyShareLink`）と初回マウント時の状態復元に対応（`theme` 指定時は対象外を全除外し `view='theme'` へ切替）。除外設定・ドラフト結果等の手動一時保存／復元は `localStorage['ktm_festival_pick_saved_state']` を使用 |
| `/mypage` | `?tab=<任意>`（既定 `settings`、2026-12-27統一） | ログイン済み時に `/player/[name]?tab=<tab>` へ引き継いで `router.replace` |
| `/ktm-admin` | `?tab=players\|history\|onboarding\|ops\|paths` | `window.history.replaceState` で同期（未使用の `'analyzer'` 文字列も型・条件に残存） |
| `/login` | `?returnTo=<相対パス>`、`?auth_error=<コード>` | `returnTo` は `/` 始まりかつ `//` 除外の相対パスのみ許可（既定 `/ktm-admin`） |

---

## 2. 共通レイアウト

全画面は `04_PORTAL/src/app/layout.tsx`（`RootLayout`）にラップされ、デスクトップでは左固定サイドバー＋右メイン領域（`md:flex-row`）、モバイルではメイン領域（下部余白 `pb-20`）＋ボトム固定ナビゲーションの構成をとる。

### 2.1 ルートレイアウト構成と共通ユーティリティ

```mermaid
flowchart TD
    HTML["html lang=ja (FOUC防止テーマ適用script / pwa-early-catch script)"]
    HTML --> Body["body (flex flex-col md:flex-row min-h-screen)"]
    Body --> TP["ThemeProvider (localStorage: ktm-theme / 既定 light)"]
    TP --> PWA["PwaRegister (SW登録・デスクトップ右下最小化アイコン・手動ガイドモーダル)"]
    TP --> Toast["Toaster (トースト通知)"]
    TP --> Offline["OfflineNotifier (オフライン時上部警告バナー)"]
    TP --> ErrWatch["ApiErrorWatcher (自サイト/api/*の404/5xxを/api/logs/errorへ自動送信・5分重複排除)"]
    TP --> SB["Sidebar (デスクトップ左サイドバー / モバイル下部ナビ4件 + ボトムシートドロワー)"]
    TP --> MainWrap["div flex-1 min-w-0 pb-20 md:pb-0"]
    MainWrap --> Back["BackButton (戻るボタン・一部主要画面は非表示)"]
    MainWrap --> Children["各画面コンポーネント (children)"]
    TP --> TopBtn["BackToTop (300px以上スクロールで右下表示)"]
```

| 共通コンポーネント | 出典ファイル | 主な役割・挙動 |
| :--- | :--- | :--- |
| **`ThemeProvider` + FOUC防止script** | `src/app/layout.tsx`, `src/context/ThemeContext.tsx` | React ハイドレーション前に `localStorage['ktm-theme']` を読み取り `html.dark` と `colorScheme` を即時適用 |
| **`PwaRegister`** | `src/components/PwaRegister.tsx` | `/sw.js` 登録。スタンドアロン起動中や7日間非表示設定時は非表示。PCでは右下最小化アイコン（`Download`）→展開でネイティブプロンプトまたは手動手順モーダルを表示 |
| **`OfflineNotifier`** | `src/components/OfflineNotifier.tsx` | `window` の `offline`/`online` イベントを監視し、オフライン時に画面上部中央へ赤バナーを表示 |
| **`ApiErrorWatcher`** | `src/components/ApiErrorWatcher.tsx` | `window.fetch` をラップし、自ドメイン `/api/*`（`/api/logs/error` 除外）が `404` または `5xx` を返した際に `/api/logs/error` へ自動通報（同一API・同一ステータスは5分間隔で重複排除） |
| **`BackButton`** | `src/components/BackButton.tsx` | `h-0` スティッキー配置の戻るボタン。履歴があれば `router.back()`、なければ `/balancer` へ遷移。`/`, `/balancer`, `/balancer/record`, `/casino`, `/leaderboard`, `/history`, `/guide`, `/player/*`, `/admin*` 等では非表示（`/ktm-admin` や `/mentorship`、`/festival/pick`、`/casino/rules` 等は表示対象） |
| **`BackToTop`** | `src/components/BackToTop.tsx` | `scrollY > 300` で右下（モバイルは下部ナビ上 `bottom-20`）へ最上部スクロールボタンを表示（※ `/balancer`・`/history`・`/festival/pick`・`/mentorship`・`/guide` の5画面では別コンポーネント `ScrollToTopButton` も重複配置されており二重表示。第4章参照） |
| **`CustomSubNav`** | `src/components/CustomSubNav.tsx` | カスタム系4画面（`/balancer`, `/balancer/record`, `/history`, `/festival/pick`）の上部に配置する4タブ切替バー（`/balancer` は完全一致、他3画面は前方一致でアクティブ判定） |

### 2.2 デスクトップサイドバー（`src/components/Sidebar.tsx`）

- **表示条件**: `md`（768px）以上で左端に `sticky top-0 h-screen` 表示。幅は展開時 `w-64` / 折りたたみ時 `w-20`。
- **折りたたみ状態永続化**: `localStorage['sovereign_sidebar_collapsed']`（`'true'` で折りたたみ復元）。
- **上部ヘッダー**: `KTM PORTAL` ロゴ（`/` リンク）、`ThemeToggle (variant="compact")`（展開時は上部、折りたたみ時は下部へ移動）、折りたたみトグルボタン。
- **メニュー6グループ構成**:

| グループキー | 見出し表示 | 項目（ラベル → 遷移先） | 備考 |
| :--- | :--- | :--- | :--- |
| `main` | なし | ホーム（`/`）、マイページ（ログイン時は `/player/[name]?tab=settings`、未ログイン時は `/mypage`） | `/player/*` 閲覧中もマイページをアクティブ表示 |
| `play` | カスタムで遊ぶ | チーム分け（`/balancer`）、過去の試合（`/history`）、お祭りピック（`/festival/pick`） | 画面上部の `CustomSubNav` と連動 |
| `records` | みんなの記録 | 順位表 ＆ 名簿（`/leaderboard`）、カジノ（勝敗予想）（`/casino`） | — |
| `social` | 交流 | 教えて先輩（`/mentorship`） | 相談待ち後輩数（`/api/mentorship/profiles?status=OPEN&roleType=PUPIL` を表示中のみ5分間隔ポーリング）を「`N名募集中`」バッジ表示 |
| `help` | 困ったとき | 使い方ガイド（`/guide`） | — |
| `admin` | 管理者 | 管理画面（`/ktm-admin`、`/admin` プレフィックスもアクティブ判定）、LoLディープアナライザー（`/analyzer`） | **管理者判定完了かつ管理者の場合のみ表示**（`user.isAdmin` / オーナーID `697220229964759130` / `POST /api/auth/verify`） |

- **下部ウィジェット**:
  - **`UserAuthWidget`**:
    - 未ログイン時: 「Discordでログイン」ボタン（`useCurrentUser().loginWithDiscord()` → `/api/auth/discord?returnTo=/casino`）。
    - ログイン時: アバター＋表示名（`/player/[name]?tab=settings` リンク）＋所持コイン残高＋**デイリーボーナスワンタップ受取ボタン**（未受取なら `+100` アニメーションボタン→`PUT /api/bet` `type: 'daily'`＋紙吹雪演出、受取済なら `受取済` バッジ）＋ログアウトボタン（`POST /api/auth/logout`）。
  - **`PushOptIn`**: 管理者判定完了かつ管理者の場合のみ、デスクトップサイドバー下部へ表示（詳細は第2.5節）。

### 2.3 モバイル下部ナビ（4件固定＋メニューボタン）

`md:hidden` で画面最下部へ固定表示（`safe-area-inset-bottom` 対応）。**固定項目は4件を維持**する確定方針（[`PORTAL_DESIGN.md`](./PORTAL_DESIGN.md) 第7章）に準拠する。

| 配置順 | ラベル | 遷移先 | アクティブ判定 / バッジ |
| :---: | :--- | :--- | :--- |
| 1 | **ホーム** | `/` | 完全一致 |
| 2 | **カスタム** | `/balancer` | `/balancer*`, `/history*`, `/festival*` |
| 3 | **教えて先輩** | `/mentorship` | `/mentorship*` / 未マッチ後輩数（`mentorshipCount > 0`）を数値バッジ表示 |
| 4 | **マイページ** | `/player/[name]?tab=settings`（未ログイン時は `/mypage`） | `/mypage*`, `/player/*` |
| 5（右端） | **メニュー** | ボトムシートドロワー展開 | 全機能グリッド（`play`/`records`/`social`/`help`＋管理者時は `admin`）＋上部 `ThemeToggle` ＋ `UserAuthWidget` を表示。展開中は `document.body.style.overflow = 'hidden'` で背景スクロールをロック |

- **スマート退避（オートハイド）**: `scrollY >= 50` で下方向へ `8px` 超スクロールすると `translate-y-[120%]` で自動退避し、上方向へ `8px` 超スクロールまたは `scrollY < 50`（またはドロワー展開中）で即座に復帰する。

### 2.4 テーマ切替

- **状態管理（`src/context/ThemeContext.tsx`）**:
  - 型: `Theme = 'light' | 'dark' | 'system'`、保存先: `localStorage['ktm-theme']`。
  - **既定値は `'light'`**（2026-09-30変更。ダークモードの中和レイヤー列挙漏れ由来の表示崩れを避けるため、明示的に選択したユーザーのみダーク適用。既に `'dark'` / `'system'` を保存済みのユーザー設定は維持）。
  - `layout.tsx` 内のインライン `<script>` と `ThemeContext` の判定条件を一致させ、初期描画時のちらつき（FOUC）を防止している。
- **UIコンポーネント（`src/components/ThemeToggle.tsx`）**:
  - `variant="compact"`（サイドバー・モバイルドロワー配置）: 現在の `resolvedTheme` を反転する2値切替ボタン（`dark` ⇄ `light`）。
  - `variant="full"`（`/player/[id]` の設定タブ `PlayerSettingsPanel` 配置）: 「ライト / ダーク / 自動（OS設定連動）」の3択セグメントボタン。

### 2.5 プッシュ通知

- **UIコンポーネント（`src/components/PushOptIn.tsx`）**:
  - `'serviceWorker' in navigator && 'PushManager' in window` を満たすブラウザでのみ描画。マウント時に `reg.pushManager.getSubscription()` で購読状態を確認。
  - **有効化（購読）**: `NEXT_PUBLIC_VAPID_PUBLIC_KEY` を確認 → `Notification.requestPermission()` → `reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey })` → `POST /api/push/subscribe` へ `{ subscription, userAgent, scope }` を送信。
  - **無効化（解除）**: `DELETE /api/push/subscribe` へ `{ endpoint }` を送信後、`sub.unsubscribe()` を実行（サーバー削除失敗時も警告ログを出してブラウザ側解除を完了）。ブラウザ単位で1購読のため、`scope` ごとの個別解除は不可。
- **配置箇所と `scope` の実態**:
  - `Sidebar.tsx`（デスクトップサイドバー下部）にて、**管理者ログイン時のみ** `<PushOptIn collapsed={isCollapsed} />` を配置している（モバイルドロワーには未配置）。
  - なお、`Sidebar.tsx` の呼び出しでは `scope` props を省略しているため、`PushOptIn` の既定値 **`scope = 'general'`** が送信される実装となっている。管理者専用UIであるにもかかわらず管理者配信対象（`scope = 'admin'`）として登録されない**不具合疑い（高）**であり、他画面での `scope="admin"` 指定有無および `/api/push/subscribe` のサーバー側管理者検証未実装リスクとあわせて第4章で管理する。

### 2.6 共通状態管理・エラー/空表示方針

#### 状態管理レイヤー

| 区分 | 主な仕組み・キー | 対象範囲・ライフサイクル |
| :--- | :--- | :--- |
| **認証・権限正本** | `useCurrentUser`（`GET /api/auth/me`）、`POST /api/auth/verify` | HttpOnly Cookie（`ktm_user_session` / `admin_session`）をサーバー検証。旧 `localStorage['ktm_current_user']` はフック初期化時に自動削除 |
| **テーマ状態** | `ThemeContext` + `localStorage['ktm-theme']` | `'light' \| 'dark' \| 'system'`（既定 `'light'`）。`layout.tsx` の事前 `<script>` で FOUC 防止 |
| **URLクエリ同期** | `useSearchParams` / `window.history.replaceState` | タブ選択・検索条件・戻り先・`pending_id` 等（詳細は第1.3節） |
| **ブラウザ永続化（`localStorage`）** | `sovereign_sidebar_collapsed`, `balancer_active_ids`, `balancer_last_result`, `ktm_ocr_aliases`, `lol_analyzer_recent_searches`, `ktm_last_tier_[id]`, `ktm_welcome_dismissed_[id]`, `ktm_festival_pick_saved_state` | 画面設定・作業キャッシュ・履歴・バナー非表示フラグ |
| **一時受け渡し（`sessionStorage`）** | `ktm_last_match_result`（15分TTL） | 試合記録完了直後の `/balancer` ハイライト表示専用 |
| **リアルタイム / ポーリング** | Supabase Realtime（`/ktm-admin` 名簿）、`useVisiblePolling` 5分間隔（サイドバー後輩募集数） | 通信負荷を抑えるためサイドバーは可視タブ時のみ更新 |

#### 共通エラー境界・404・通知

| 異常系・状態 | 担当コンポーネント / ファイル | ユーザーへの表示・挙動 |
| :--- | :--- | :--- |
| **画面描画エラー** | `src/app/error.tsx`（`Error`） | `/api/logs/error` へ自動通報し、エラー詳細枠・「再読み込み（`reset()`）」・「トップへ戻る（`/`）」ボタンを表示 |
| **ルートレイアウト重大エラー** | `src/app/global-error.tsx`（`GlobalError`） | `/api/logs/error` へ自動通報し、「システム重大エラー」と「再読み込みを試す」を表示 |
| **存在しないURL（404）** | `src/app/not-found.tsx`（`NotFound`） | 「404 ページが見つかりませんでした」表示＋「ホームへ戻る」リンク（※実コードの遷移先は `/` ではなく `/balancer`。第4章参照） |
| **API 404 / 5xx** | `ApiErrorWatcher` | 同一API・同一ステータスを5分重複排除しつつ `/api/logs/error` へ自動通報（画面操作自体は各画面のエラー表示に委譲） |
| **オフライン** | `OfflineNotifier` | 画面上部中央へ赤色のオフライン警告バナーを固定表示 |
| **操作フィードバック** | `Toaster`（トースト）＋各画面インラインバナー | 成功/失敗の即時通知はトーストまたは画面内アラート枠（`bg-danger-*` / `bg-success-*`）で表示 |

#### 標準ローディング・空表示・権限制御パターン

- **ローディング**: 初回全画面取得時は中央スピナー（`Spinner` / `RefreshCw animate-spin`）またはスケルトン（`PlayerSettingsPanel`・`UserStatusPanel`）を表示。管理画面（`/ktm-admin`）と `/analyzer` は認証判定（`authLoading` / `isAuthenticated === null`）をデータ読み込みより先に評価し、未認証時の無限ローディングを防止している。
- **未認証 / 非管理者**: `proxy.ts` 対象（`/ktm-admin*`）は `/login?returnTo=...` へサーバーリダイレクト。対象外（`/analyzer` 等）やログイン必須操作（`/casino`・`/mentorship`・`/mypage`）は画面内に認証案内カード／Discordログイン導線を表示。
- **空状態（0件・未設定・進行中なし）**: 一覧・進行中データがない場合は空のまま放置せず、進行中試合なし案内（`/casino`）、未設定ガイドバナー（`PlayerSettingsPanel`）、`WelcomeGuide`（`/analyzer`）、0件メッセージ（`/leaderboard`・`/history`・`/mentorship`・`/ktm-admin/weekly-stats`）を表示する。


#### UX改善方針（2026-12-24 実画面棚卸し指摘・実装済み）

1. **導線の一本化**: ホームは主CTAを「希望レーン登録・参加準備（`/mypage`）」に統一し、重複フローティングCTAを撤去・他機能カードをセカンダリへ格下げした。
2. **表形式画面のスマホ対応**: 順位表（メタ統計）・週間成績はスマホ時にカード表示、デスクトップ時に見出し行固定へ対応した（管理画面の名簿は既存スマホカード＋PCテーブル構成を維持）。
3. **ローディング表示**: 共通 `Spinner` へ補足説明文を追加し、順位表・週間成績・選手カルテ等にスケルトン（`SkeletonList`）と読み込み対象の説明文を追加した。
4. **文字サイズ**: サイドバーのグループ見出し・項目・ユーザー表示・モバイルボトムバーおよび補助テキストの最低サイズを引き上げた。
5. **カジノの主役整理**: `BetTab` の賭け金・予想ボタン直前に現在残高表示を配置し、予想ボタンと残高を一目で追えるようにした。
6. **文章中心ページ**: ガイド・ルールページ上部にステップ表示（3ステップ）と戻り導線を配置した。
7. **タップ領域**: バランサー（`QuickActionBar`）および師弟カード（`MentorshipCard`）の操作ボタン高さ44px程度（`min-h-[44px]`）を確保した。
8. **選手カルテ**: タブ名・現在位置表示を強調し、勝率（%）・KDA（倍）・推定MMR（pt / 1450基準）の単位・意味補足を明記した。

#### UX改善 残課題（2026-12-24 本番5画面確認・モバイル447×841／デスクトップ1280×800）

上記8件の本番確認で見つかった細部の崩れ4件。バッジ・ボタン・見出しは原則1行表示（`whitespace-nowrap`＋`shrink-0`）とし、横幅が足りない場合は折り返しではなくレイアウト側（列数・ブレークポイント）で逃がす。

1. **ホーム右上「利用ガイド」ボタン2行折り返し**（デスクトップ）: ボタンとラベルに `whitespace-nowrap` / `shrink-0` を付け、ヘッダー右側が圧縮されても1行を維持する。
2. **順位表のバッジ折り返しと5カラム重なり**: モバイルヘッダーの「コミュニティ」バッジは `whitespace-nowrap shrink-0` で1行化し、見出し側を `min-w-0` で縮小可能にする。デスクトップの全レーン並列は1280px幅で5カラムだと1列が狭く選手名・試合数・ランクバッジが重なるため、5カラム化を `2xl`（1536px）以上に後ろ倒しし、`xl` では3カラムを維持する。行内は名前を省略（truncate）し、試合数・勝率・ランクバッジは折り返さない。
3. **選手カルテのヒーローカード重なり**（デスクトップ）: 選手名側とステータス枠の横並びを `xl` から `2xl` 以上に後ろ倒しし、それ未満ではステータス枠を下段に回す。両ブロックに `min-w-0` を付け、ステータス枠内は折り返しで吸収する。
4. **カジノ下部バッジ・見出し改行崩れ**（モバイル）: 「詳細ガイドを見る」バッジは `whitespace-nowrap shrink-0` で1行化し、見出し側を縮小可能にする。ショップ見出し「KTMショップ」は `whitespace-nowrap` で単語途中（ショ／ップ）の改行を防ぐ。

#### UX改善 第2弾（2026-12-24 チーム分け・管理者ページ実画面棚卸し指摘）

原則: 主操作を1つに絞る／アイコンだけの操作に文字ラベルを付ける／必須・危険・対象範囲を操作前に明示する。既存動作を壊さない最小変更とする。

**チーム分け（`/balancer`）**
- 参加状況は「参加希望N名／出場10名／待機M名」と分解表示し、待機の決め方（公平抽選等、実装の実態に合わせる）を近くに明記する。「参加13/10人」のような圧縮表記は使わない。
- アイコンだけの操作（王冠・×等）には短い文字ラベルを付け、タップ領域は44px程度（`min-h-[44px]`）を確保する。

**試合記録（`/balancer/record`）**
- 見出し近くに必須（勝者・プレイヤー）／任意（チャンピオン・KDA等）を明記し、未入力件数を保存ボタン近くに常時表示する。
- K/D/Aは初期値0ではなく空欄＋プレースホルダーとし、「未入力」と「本当に0」を区別する。OCR反映箇所は色付けして保存前確認を促す。
- プレイヤー選択は検索付きとし、参加者を優先表示、同名・重複選択時は警告を出す。
- 陣営入替は実行前に確認を挟み、保存前にも勝者・スコア・入力済み人数の確認サマリーを表示する。

**管理画面（`/ktm-admin`）**
- 操作ボタンは日常／取込・同期／一括・危険にグループ分けし、危険操作は赤系＋対象人数表示＋確認ダイアログ必須とする。
- 名簿表は氏名列を固定し、列の表示切替を用意、初期表示は主要列だけにする。
- 削除は編集と隣接させずメニュー内へ移し、文字ラベルと確認を付ける。
- 運営タブは集計期間を統一表記し、0件カードは1行に畳む。

**週間成績（`/ktm-admin/weekly-stats`）・アナライザー（`/analyzer`）**
- 週間成績: 戻るボタンは1つに統一し、期間切替と並び替えはデザインを分離、名前検索を追加する。見出しは選択期間に連動させる。
- アナライザー: 入力例（Riot ID形式）と用語説明を入力欄近くに明記し、入力後も常時ラベルを残す。各モードに1行説明を付け、実行ボタンは結果が分かる文言にする。

#### UX改善 第3弾（2026-12-24 残課題の調査・修正）

本人が「そのままでよい」と決定した2点（分析・用語集・戦績が参加者選択より先に並ぶ／下部バーの「お祭りランダム」と「チーム分け実行」が同格）は変更しない。それ以外の残課題を以下で扱う。

**チーム分け（`/balancer`）**
- 参加者リスト（約99名初期表示）は、既存の状態フィルター（全員／参加予定／見学のみ／不参加）を「参加中だけ」等の分かりやすい導線として目立たせ、「最近参加（直近30日以内）」フィルターと「名前順」並び替えをワンタップで選べるクイック導線を追加する。最近参加は名簿APIが返す `days_since_last_match`（最終参加からの日数）で判定し、データがない人は対象外とする。
- 同名（表示名が重複する）プレイヤーには、名前の横に識別子（Riot ID／Discord名など名簿が持つ別名。なければ名簿No.）を小さく併記し、誤選択を防ぐ。同名でない人には出さない。
- ヘッダー右上の小さな数値（接戦度・満足度）には、数値だけでなく対象期間・母数（直近N戦）が分かるラベルを添える。

**試合記録（`/balancer/record`）**
- OCR反映後は、信頼度サマリーを表示する: 名前が名簿と一致した人数／学習済み別名で解決した人数／未特定の人数、チャンピオン・K/D/A等が読み取れず未反映（空欄）の項目数。黄色の色付け（第2弾）に加え、「どこまで信用してよいか」「何が未反映か」を保存前に一目で分かる形にする。未特定・未反映がある場合はその旨を警告色で示す。

**管理画面（`/ktm-admin`）**
- 名簿表の行クリック（操作ボタン・入力要素のクリックを除く）で、そのメンバーの詳細ドロワー（右側スライドイン）を開く。既存のプロフィールモーダルがある場合はそれを流用し、二重実装しない。
- 個別案内タブは、目的の違う情報（案内対象の一覧／一斉送信文／メンター関連）を小見出し・サブタブで分け、選択中フィルターと該当人数を固定表示する。
- 運営タブは読み込み中にスケルトン（カード形プレースホルダー＋読み込み対象の説明文）を表示し、止まって見えないようにする。

**実利用頻度の計測（`/analyzer`・`/festival/pick`）**
- 調査結果: 画面閲覧の計測手段（アクセス解析・ページビューログ）は現状ない。既存の `api_usage_logs` はGemini API使用量専用で流用しない。
- 最小限の計測として、実利用に相当するAPI呼び出し（アナライザー実行 `/api/analyzer/deep-intel`・`/api/analyzer/compare`、お祭りピックのお題取得 `/api/festival/theme`）に構造化サーバーログ（`[usage] analyzer` 等）を1行出す。新規テーブル・新規cronは作らない。Vercelログで30日程度観測してから存廃・改善優先度を判定する。閲覧だけ（実行なし）は数えられない制約を明記する。

**参照なしAPI 4件の判定（削除は本人の判断待ち）**
- `/api/coach/custom`: 呼び出し元なし。ただし「専属AIコーチ先行テスト（KAZUKI限定）」として意図的に残されたAPIで、削除すると機能自体が消える。**削除不可（保留）**。使うなら画面導線の追加が先。
- `/api/discord/proposals`: **2026-12-24削除済み**（本人確認のうえ削除。呼び出し元なし・無認証公開APIだった。チーム分け4案のDiscord投票投稿は廃止）。
- `/api/mentorship/checkin`: **2026-12-24削除済み**（2026-11-05撤廃済み機能の410スタブだった）。
- `/api/mentorship/reviews`: 旧APIの互換スタブ（空配列返却）。古いJSキャッシュ対策で、アクセスがゼロになった段階で完全撤去する方針が既に記録されている。**削除候補だが、アクセス有無を確認してから**。

---

## 3. 画面ごとの設計（全17画面）

### 全17画面クイック対応表

| # | URL | 区分 | 権限（実コード基準） | 主な実装ファイル（`04_PORTAL/src/app/` 配下） |
| :---: | :--- | :--- | :--- | :--- |
| 1 | `/` | 一般 | 全員（認証不要） | `page.tsx` |
| 2 | `/balancer` | 一般 | 全員閲覧可 / 一部運営ツールは管理者のみ | `balancer/page.tsx` |
| 3 | `/balancer/record` | 一般 | 画面閲覧可 / **未ログイン含むブラウザから無認証で送信可**（OCRエイリアス同期は管理者のみ有効） | `balancer/record/page.tsx` |
| 4 | `/leaderboard` | 一般 | 全員（認証不要） | `leaderboard/page.tsx` |
| 5 | `/history` | 一般 | 全員閲覧可 / 編集・お祭り切替・削除は管理者のみ | `history/page.tsx`, `ktm-admin/MatchHistoryPanel.tsx` |
| 6 | `/casino` | 一般 | 閲覧可 / ベット・ミニゲーム・購入・送金・ボーナスはDiscordログイン必須 | `casino/page.tsx` |
| 7 | `/casino/rules` | 一般 | 全員（静的ページ・認証不要） | `casino/rules/page.tsx` |
| 8 | `/mentorship` | 一般 | 全員閲覧可 / 登録・申請はログイン必須 / お見合い便送信・強制削除は管理者のみ | `mentorship/page.tsx`, `mentorship/MentorshipHubPanel.tsx` |
| 9 | `/guide` | 一般 | 全員（認証不要） | `guide/page.tsx` |
| 10 | `/festival/pick` | 一般 | 全員（日曜お題設定は運営用表記） | `festival/pick/page.tsx` |
| 11 | `/player` | 一般 | 全員（サーバー即時リダイレクト） | `player/page.tsx` |
| 12 | `/player/[id]` | 一般 | 全員閲覧可 / 設定タブ・デイリー受取は本人のみ | `player/[id]/page.tsx`, `player/PlayerSettingsPanel.tsx` |
| 13 | `/mypage` | 一般 | **独立画面ではなく**ログイン済なら `/player/[自分の名前]?tab=settings` へリダイレクト / 未ログインは案内表示 | `mypage/page.tsx` |
| 14 | `/ktm-admin` | 管理者 | 管理者必須（`proxy.ts` 一次ゲート ＋ `/api/auth/verify` 二重検証） | `ktm-admin/page.tsx` |
| 15 | `/ktm-admin/weekly-stats` | 管理者 | 管理者必須（`proxy.ts` 一次ゲート ＋ `/api/auth/verify` 二重検証） | `ktm-admin/weekly-stats/page.tsx` |
| 16 | `/analyzer` | 管理者 | 管理者必須（`proxy.ts` 対象外・画面内 `/api/auth/verify` ＋ API側 `verifyAdminSession`） | `analyzer/page.tsx` |
| 17 | `/login` | 認証 | 全員アクセス可（Discord管理者ログイン専用） | `login/page.tsx` |

---

### 3.1 一般画面（13画面）

#### 1. トップ（`/`）
- **出典**: `src/app/page.tsx`
- **目的**: KTM コミュニティ公式ポータルの玄関口として、次回カスタム案内および主要機能（マイページ・教えて先輩・バランサー・カジノ・統計系）へ迷わず誘導する。
- **主要要素**:
  - トップヘッダー（タイトル・`Official` バッジ・`/guide` リンク）
  - 次回カスタム開催状況カード（開催日時「毎週末 21:00〜」、開催確定「10名以上で確定」、帯内訳「MMR1450基準：上位帯 / 中初級帯」、参加状況「Discordで受付中」、`/balancer` へのCTA）
  - 「いま募集中」リスト（2026-12-27追加。`recruitments` 台帳の募集中・定期カスタム以外をモード/開始予定/参加人数/募集主で表示し、Discord募集カードへリンク。0件時は案内文、取得失敗時はセクション非表示）
  - 4大コア機能カード（マイページ＆希望レーン設定 `/mypage`、教えて先輩！掲示板 `/mentorship`＋初回先輩登録ボーナス表示、チーム分けバランサー `/balancer`、カジノ `/casino`）
  - サブ機能クイックグリッド4枚（順位表＆名簿 `/leaderboard`、デュオ・チーム相性（独立URLではなくタブ。順位表側は `/leaderboard?tab=synergy`、選手カルテ側は相性タブ `?tab=chemistry`。実画面確認では `?tab=synergy` 表記も観測されたため統一要確認）、過去の試合履歴 `/history`、お祭りピック `/festival/pick`）
  - フッター（`/guide#portal-mmr` 用語・MMRガイドリンク）
  - 画面下部固定フローティングCTAバー（「希望レーン登録・参加準備」→`/mypage`、「バランサーを開く」→`/balancer`）
- **操作**: 各カード・リンク・下部固定CTAからの画面遷移のみ（入力フォームや書き込み操作なし）。
- **表示データ**: 静的案内テキストおよび定数（`MENTORSHIP_FIRST_PROFILE_BONUS_COINS`, `COIN_UNIT`）＋「いま募集中」リスト（サーバー側で `recruitments`/`recruitment_participants` を読む。2026-12-27追加）。
- **権限**: 全員閲覧可能（認証不要）。

#### 2. チーム分けバランサー（`/balancer`）
- **出典**: `src/app/balancer/page.tsx` および `src/app/balancer/_parts/**`, `src/app/balancer/components/**`
- **目的**: 参加メンバーのレーン別MMR・希望/NGレーン・MMR1450基準の2帯制に基づき、公平な5v5チーム編成・格差診断・進行中試合確定・BO3管理を行う。
- **主要要素**:
  - `CustomSubNav`（チーム分け / 試合記録 / 過去の試合 / お祭りピック）
  - 直前の試合結果＆MMR変動サマリーカード（`sessionStorage['ktm_last_match_result']` 存在かつ15分以内のみ表示）
  - 参加者層サマリー（`ExperienceSummary`）、用語解説（`MatchingGlossary`）、手順ガイド（`UsageGuide`）
  - 観戦スタジアムビュー（`BalancerStadiumView`：確定済み進行中試合がある場合のみ表示）
  - ヘッダー操作バー（`BalancerHeader`：選出モード `fair`/低レート優先/高レート優先、探索強度200固定、BO3リセット、実行ボタン、日曜お祭りシャッフル等）
  - 当日定期カスタム勝率バー（`TodayCustomStatsBar`：JST 5:00起点）
  - 2帯混在時ステータスバー（自動帯判定・全員フラット切替・管理者向け帯選択展開）
  - MMR整合性ズレ警告バナー（ズレ検知時のみ自動表示＋自動修復ボタン）
  - 管理者専用「運営ツール」折りたたみパネル（初期閉：`BalancerVcManager`、`GapDiagnosisPanel`、`TableSplitPanel`）
  - 参加者リストテーブル（`PlayerListTable`：13列・検索/希望ロール/参加状態フィルタ・ソート・インライン参加/固定/見学切替）
  - スティッキー下部クイックアクションバー（`QuickActionBar`）
  - モーダル群：`BalanceResultModal`（複数提案切替、ドラッグ＆ドロップ/セレクト入替、陣営全体入替、BO3進行、Discord送信、テキストコピー、試合記録画面へ遷移）、`ProfileModal`
- **操作**:
  - 参加/不参加・レーン固定・見学固定・希望レーンの変更、検索・フィルタ・ソート
  - チーム分け実行（`POST /api/balancer`、最低10名）、日曜お祭り完全ランダムシャッフル（クライアント生成）
  - 提案案の比較・手動入替・確定保存（`POST /api/balancer/pending`）・Discord発表・`/balancer/record?pending_id=...` 遷移
  - （管理者）ハンデ設定（既定 `-150`）、帯分け卓の手動切替、VC操作、MMRフル再計算（`POST /api/mmr/rebuild`）、統計アナウンス
- **表示データ**: `usePlayerRoster` 経由の名簿データ、確定進行中試合（`GET /api/balancer/pending`）、`sessionStorage['ktm_last_match_result']`（15分以内。URLクエリ `?recorded=1` は読み取らず `sessionStorage` のみで判定）、当日カスタム統計、（管理者のみ）MMR整合性検査（`GET /api/mmr/check-integrity`）・予測勝率/満足度統計。
- **状態・エラー/空表示**: 初回読込時は全画面 `Spinner`。参加者10名未満実行時やAPI失敗時は閉じるボタン付きインラインバナー表示、厳格保護で両帯とも10名未満時は全員フラット実行の確認ダイアログ、MMRズレ検知時は赤警告バナー＋自動修復ボタンを表示。確定済み進行中試合がない場合は `BalancerStadiumView` を非表示。
- **権限**:
  - 一般閲覧・チーム分け計算・お祭りシャッフルは全員利用可能。
  - 運営ツール（VC管理・帯分け詳細・格差診断・ハンデ）・MMR再計算・整合性チェック・管理者向け統計は `POST /api/auth/verify` で管理者確認された場合のみ表示・実行可能。

#### 3. 試合結果記録（`/balancer/record`）
- **出典**: `src/app/balancer/record/page.tsx` および `src/app/balancer/record/_parts/**`
- **目的**: 終了したカスタム試合の10名分スタッツ・チャンピオン・勝敗・試合時間を登録し、MMR・コイン・カジノベット・Discord通知を一括確定する。
- **主要要素**:
  - `CustomSubNav`
  - ヘッダー操作ボタン（「陣営入替 Blue ⇄ Red」、「直前のチーム分け構成（10人）を反映」）
  - スクリーンショット画像OCR取込エリア（`Ctrl+V` 貼り付け・ドラッグ＆ドロップ・クリック選択。リザルト画面および観戦TAB画面に対応）
  - 2チーム入力グリッド（`TeamStatsTable` × 2：BLUE 5名・RED 5名、プレイヤー名・チャンピオン選択・K/D/A・視界・与ダメ・被ダメ・回復/シールド・対物ダメ・CS等）
  - 試合サマリー操作部（`MatchSummaryControls`：勝利チーム選択、試合時間入力、最終戦フラグ、保存送信ボタン）
  - `ChampionSelectorModal`（チャンピオン検索・選択・再読込）
- **操作**:
  - URL `?pending_id=...`（`GET /api/balancer/pending?id=...`）または `localStorage['balancer_last_result']` からの10名自動読込
  - 画像貼付/アップロードによるOCR自動解析（`useOcrImageProcessor`）およびプレイヤー名修正時のOCRエイリアス自動学習（`saveOcrAlias`）
  - 陣営丸ごと入替、各セル手動編集、チャンピオン選択
  - 保存実行（`POST /api/match/record`）→ 成功時に `pending_id` 削除（`DELETE /api/balancer/pending`）・`sessionStorage['ktm_last_match_result']` 保存 → `/balancer?recorded=1` へ遷移（受信側の `/balancer` はクエリを参照せず `sessionStorage` のみでハイライト表示）
- **表示データ**: プレイヤー候補一覧（`GET /api/players/list`）、チャンピオン一覧（`GET /api/riot/champions`）、進行中チーム分け編成、OCRエイリアス辞書（`GET /api/admin/ocr-aliases` ※管理者セッション時のみ取得成功しローカルとマージ）。
- **状態・エラー/空表示**: 初期読込時は中央スピナー、OCR解析中は解析中アニメーション表示。勝敗未選択・10名未入力・プレイヤー重複・チャンピオン取得失敗・保存失敗時は画面上部バナーでエラー表示。`pending_id` もローカルキャッシュもない場合は10名空欄グリッドで開始。
- **権限**:
  - 画面表示および `POST /api/match/record` は **未ログイン含むブラウザから無認証で送信可能**（`x-bot-secret` ヘッダ付与時のみ Bot 認証を実施し、通常のブラウザ送信では `ktm_user_session` / `admin_session` ともに未検証。[`PORTAL_DESIGN.md`](./PORTAL_DESIGN.md) 第4章参照）。
  - クラウドOCRエイリアス同期（`/api/admin/ocr-aliases`）は管理者のみ `200 OK`（一般時は無視してローカル辞書のみ利用）。

#### 4. 順位表 ＆ 名簿（`/leaderboard`）
- **出典**: `src/app/leaderboard/page.tsx`, `RosterPanel.tsx`, `SynergyPanel.tsx`
- **目的**: KTMコミュニティのロール別MMR順位、メンバー名簿、デュオ相性、チャンピオンメタ統計、レーン別勝率マトリクスを横断閲覧する。
- **主要要素**:
  - ヘッダー（`/guide#portal-mmr` リンク付き）＋折りたたみ解説パネル（SoloQ vs 推定MMR、レーン別延べ人数、初期MMR仮値）
  - 1段フラット5タブ切替（URLクエリ `?tab=ranking|roster|synergy|meta|winrate` と同期）:
    1. **ロール別順位（`ranking`）**: 最低試合数フィルタ（1/3/5/10戦以上）、プレイヤー名検索、ソート切替（MMR順/勝率順/試合数順）、スマホ用ロールピル（ALL/TOP/JG/MID/ADC/SUP）、5ロール別順位カード（`RankMedalIcon`・`LaneBadge`・選手リンク）
    2. **メンバー名簿（`roster`）**: `RosterPanel`（ユニークメンバー一覧・検索・詳細遷移）
    3. **デュオ相性（`synergy`）**: `SynergyPanel`（ペア勝率・シナジー一覧）
    4. **メタ統計（`meta`）**: 最低試合数（1/2/3/5戦以上）、使用者表示トグル、ソート可能テーブル（チャンピオン・ピック数・勝率・平均KDA・主な使用者＋`/player/[name]` リンク）
    5. **レーン別勝率（`winrate`）**: `WinrateMatrixPanel`（レーン別勝率一覧）
- **操作**: タブ切替、最低試合数・検索・ソート条件変更、各プレイヤー名クリックによる `/player/[name]` 遷移。
- **表示データ**: `GET /api/leaderboard?minGames=...`、`GET /api/leaderboard/meta`、`RosterPanel`/`SynergyPanel`/`WinrateMatrixPanel` の各集計データ。
- **状態・エラー/空表示**: タブ選択は URL `?tab=` と同期。読込中はスピナー表示、絞り込み結果や最低試合数条件で対象0件時は該当なしメッセージを表示。
- **権限**: 全員閲覧可能（認証不要）。

#### 5. 過去の試合履歴（`/history`）
- **出典**: `src/app/history/page.tsx`, `src/app/ktm-admin/MatchHistoryPanel.tsx`
- **目的**: これまでのカスタム試合結果・10名スタッツ・MMR変動内訳を振り返る。管理画面の戦績タブと **完全共用コンポーネント（`MatchHistoryPanel`）** を使用。
- **主要要素**:
  - `CustomSubNav`
  - `MatchHistoryPanel`: フィルタバー（プレイヤー検索、勝敗 `ALL/WIN/LOSS`、ロール `ALL/TOP/JG/MID/ADC/SUP`、試合種別 `ALL/NORMAL/EVENT`）、全展開/全折りたたみボタン、試合アコーディオン一覧（初期表示は全件折りたたみ・直近50件取得＋「さらに読み込む」50件追加）、各試合内の10名詳細（チャンピオンアイコン・サモナースペル・アイテムスロット・KDA・与ダメージバー・MMR変動と内訳ツールチップ）
  - （管理者のみ）試合編集モーダル（プレイヤー/チャンピオン/スタッツ変更・タップ/ドラッグ入替）、公式戦⇄お祭り戦トグルボタン、削除ボタン
- **操作**: 各種フィルタ絞り込み、アコーディオン開閉、追加読込（`GET /api/match/history?limit=...`）、選手名クリックで `/player/[name]` 遷移。（管理者のみ）試合編集・お祭り種別切替（`PATCH/PUT /api/admin/match/[id]`）・削除（`DELETE /api/admin/match/[id]`）。
- **表示データ**: `GET /api/match/history`、プレイヤー候補（`GET /api/players/list`）、DataDragon チャンピオン・アイテム・サモナースペル情報。
- **状態・エラー/空表示**: 取得中はローディング表示、フィルタ条件に一致する試合がない場合は空状態メッセージを表示。管理操作の成否はトースト/アラートで通知。
- **権限**: 閲覧・検索は全員可能。編集・種別切替・削除ボタンは `POST /api/auth/verify` で管理者確認時のみ表示・実行可能。

#### 6. カジノ（`/casino`）
- **出典**: `src/app/casino/page.tsx` および `src/app/casino/_casino/**`, `src/app/casino/components/**`
- **目的**: 進行中カスタムの勝敗予想ベット、ミニゲーム4種、コインショップ・スクラッチ、チップ送金、デイリーおみくじ・破産救済、収支ランキングを提供するコミュニティ経済ハブ。
- **主要要素**:
  - `CasinoHero`: タイトル、`/casino/rules` 導線、サーバー共有ジャックポット金庫バナー（積立額・直近総取り当選者）
  - `CasinoTabNav`（4メインタブ）:
    1. **🎯 勝敗予想（`bet`）**: `BetTab`（進行中試合のBLUE/RED編成、締切カウントダウン15分、パリミュチュエル動的オッズ見積り、賭け先・賭け金フォーム、自分のベット状況、投票統計・番付）
    2. **🎮 ミニゲーム（`games`）**: 4種切替サブピル（🎰 KTMスロット `KtmSlotGame`、💣 ジグスPlinko `KtmPlinkoGame`、🌿 ブッシュ・スカウト `KtmMinesGame`、🃏 バカラ `KtmBaccaratGame`）
    3. **🛒 ショップ（`shop`）**: `ShopTab`（スクラッチくじ・全損保険チケット・勝利ボーナス激闘チケット・週末メガ宝くじ等の購入、所持アイテム表示）
    4. **📊 収支ランキング（`profit`）**: `ProfitRankingTab`
  - `LuckyDayBanner`（毎月7・17・27日のラッキーデー案内）
  - `UserStatusPanel`（ログイン状態・残高・連勝数・所持チケット発動宣言・デイリーおみくじ/破産救済ボタン・チップ送金ボタン・ログアウト）
  - `CoinGuide`（コイン入手/利用ガイド）
  - モーダル群：`TipModal`（チップ送金）、`OmikujiModal`（おみくじ演出）、`ScratchModal`（スクラッチ削り演出）
- **操作**:
  - 勝敗予想ベット（`POST /api/bet`、確認ダイアログあり・出場選手は自分の試合へベット不可・両建て防止で既投票チームを自動選択）
  - ミニゲームプレイ（各ゲーム専用API呼び出し後に残高更新）
  - アイテム購入（`POST /api/bet/shop`、スクラッチは `POST /api/bet/scratch`）、所持チケットの次回試合発動Discord宣言（`POST /api/bet/shop/announce`）
  - デイリーおみくじ・破産救済受取（`PUT /api/bet` `type: 'daily' | 'rescue'`）、チップ送金（`POST /api/bet/tip`）
- **表示データ**: `useCasinoData` 経由の進行中試合・投票統計・ジャックポット残高・所持インベントリ・連勝記録・プレイヤー一覧・ランキング、`useCurrentUser` の最新残高。
- **状態・エラー/空表示**: `userLoading` 中はスケルトン表示。進行中試合がない場合はベット待機（空状態）表示、出場選手本人の試合はベット無効化、所持チケット0枚時はショップ案内文を表示。APIエラーや残高不足はトースト・タブ内メッセージ（`betMessage`/`shopMessage`）で通知。
- **権限**: 画面閲覧・ルール確認・ランキング閲覧は未ログインでも可。ベット・ミニゲーム・ショップ購入・チケット発動宣言・チップ送金・おみくじ/救済受取は **Discordログイン必須**（未ログイン時はログイン誘導）。

#### 7. カジノ ルール ＆ 確率一覧（`/casino/rules`）
- **出典**: `src/app/casino/rules/page.tsx`
- **目的**: 全カジノゲームのルール・配当・当選確率・実測/理論還元率（RTP）・ハウスエッジ・ベット上限・ラッキーデー仕様を透明性高く公開する。
- **主要要素**:
  - ヘッダー（「カジノへ戻る」→`/casino` リンク）
  - 還元率（RTP）・期待値・ハウスエッジの解説カード
  - 重要ルール（ベット上限1〜10,000コイン、確定後キャンセル不可）およびラッキーデー（毎月7・17・27日：払い戻し1.03倍・おみくじ2倍・バカラ対象外）
  - 各ゲーム別ルール＆確率表（KTMスロット、ジグスPlinko、ブッシュ・スカウト、KTMバカラ、勝敗予想ベット、デイリーおみくじ＆破産救済、闇のスクラッチくじ、ショップ特権アイテム、週末メガ宝くじ）
- **操作**: 閲覧および `/casino` への戻り遷移のみ。
- **表示データ**: 静的テーブルデータ（Server Component、`export const revalidate = 86400` で1日キャッシュ）。
- **権限**: 全員閲覧可能（認証不要）。

#### 8. 教えて先輩！掲示板（`/mentorship`）
- **出典**: `src/app/mentorship/page.tsx`, `src/app/mentorship/MentorshipHubPanel.tsx`
- **目的**: 教わりたい後輩（`PUPIL`）と教えたい先輩（`MENTOR`）をつなぎ、募集カード登録・申請/引き受け・シークレットお見合い便・成立ペア管理・Discordフォーラムスレッド作成を行う。
- **主要要素**:
  - ヘッダー（師弟心得モーダル起動、新規カード作成/編集ボタン、（管理者のみ）シークレットお見合い便送信モーダル・Discord募集板即時同期ボタン）
  - 自分宛てのシークレットお見合い便バナー（オファー受信時のみ表示：「話してみたい」承諾 / 個別見送り / 全て見送り）
  - 3タブ構成（後輩募集 `PUPIL` / 先輩一覧 `MENTOR` / 成立ペア・申請管理 `MATCHES`）
  - フィルタ群（レーン `ALL/TOP/JG/MID/BOT/SUP`、フリーワード検索、アクティブのみ、募集中のみ）
  - プロフィールカード一覧（`MentorshipCard`）および成立ペア・送受信申請一覧
  - モーダル群：`MentorshipProfileModal`（登録/編集）、`MentorshipRequestModal`（相談申請）、先輩引き受け確認モーダル、`MentorshipKickoffModal`（キックオフガイド）、`MentorshipGuidelinesModal`（心得）、`SecretMatchmakerModal`（管理者向けお見合い便作成）
- **操作**:
  - 後輩/先輩プロフィール登録・編集（`POST /api/mentorship/profiles`、初回ボーナス進呈・紙吹雪演出）
  - 相談申請・先輩引き受け・承諾・専用Discordフォーラムスレッド作成（`POST /api/mentorship/matches`）
  - シークレットお見合い便への回答（`POST /api/mentorship/matchmaker` `action: 'RESPOND_OFFER'`、見送り時は相手へ非通知）
  - （管理者）お見合い便の生成送信、Discord募集板同期（`POST /api/mentorship/sync-discord`）、任意マッチ/申請の強制削除（`DELETE /api/mentorship/matches?id=...`）
- **表示データ**: `GET /api/mentorship/profiles?status=ALL`、`GET /api/mentorship/matches`、`GET /api/mentorship/matchmaker`（自分宛てオファー・先輩資格・ユーザーティア情報）。
- **状態・エラー/空表示**: 取得中はローディング表示、10秒タイムアウトまたはAPI失敗時は `fetchError` エラー表示、絞り込み結果や申請/ペアが0件の場合は空状態表示。二重送信防止ステート（`acceptingMatchId`/`creatingThreadMatchId`）を持ち、操作結果はトーストで通知。
- **権限**: 閲覧・検索は全員可。カード作成・申請・引き受け・お見合い回答はDiscordログイン必須（先輩登録は資格判定 `canBeMentor` あり）。お見合い便作成・Discord同期・強制削除は管理者のみ。

#### 9. 総合使い方ガイド（`/guide`）
- **出典**: `src/app/guide/page.tsx` および `src/app/guide/tabs/**`
- **目的**: 新規・既存メンバー向けに、カスタム参加手順・公式ルール・Discord Bot コマンド・ポータル機能（MMRや帯基準1450の見方含む）を1画面に集約して案内する。
- **主要要素**:
  - ヘッダー＋クイック戦績検索フォーム（Riot ID入力 → `/player/[検索語]` へ遷移）
  - 4タブ切替（URLクエリ `?tab=quickstart|rules|bot|portal` と同期）:
    1. **⚡ クイックスタート（`GuideQuickStartTab`）**
    2. **📜 公式ルール ＆ 特殊マッチ（`GuideRulesTab`）**
    3. **🤖 Discord Bot 使い方（`GuideBotTab`）**
    4. **🌐 ポータル機能ガイド（`GuidePortalTab`、`#portal-mmr` アンカー対応。MMR説明は基本点 `+14/-22`・KDAボーナス・デス0特例・格上撃破・集計KDA定義を実装どおり表示）**
- **操作**: タブ切替、Riot ID検索フォーム送信。
- **表示データ**: 静的ドキュメントコンテンツ（各タブコンポーネント内定義）。
- **権限**: 全員閲覧可能（認証不要）。

#### 10. お祭りピックセレクター（`/festival/pick`）
- **出典**: `src/app/festival/pick/page.tsx` および `src/app/festival/pick/_parts/**`, `FestivalTournamentDraftModal.tsx`, `SundayThemeModal.tsx`
- **目的**: 日曜お祭りカスタムや少人数カスタム向けに、地域・ロール・クラス・特殊縛りテーマでチャンピオン候補を絞り込み、除外（❌）やドラフト/ルーレット抽選・大会式5v5ドラフトを行う。
- **主要要素**:
  - `CustomSubNav`
  - ヘッダー統計＆操作ボタン群：残り候補数/除外数、今週の日曜お題ボタン（`🛡️ 運営用` ラベル付き → `SundayThemeModal`）、🎲 テーマおまかせダイス、⚔️ 大会式ドラフト (5v5)（`FestivalTournamentDraftModal`）、📸 1枚プレビュー（`CapturePreviewModal`）、🔗 設定URL共有、💾 一時保存・📂 復元、❌ 全リセット
  - 折りたたみ抽選方式ガイド
  - 少人数（2〜10人）ドラフト抽選パネル（人数・1人あたり1〜3択・個人戦/チーム戦切替・個別リロール・結果コピー）
  - ビュー切替（地域/ロール/クラス/テーマ別）・検索窓・チャンピオン一覧（`ChampionPoolView`、地域ごと折りたたみ・グループ一括❌/解除・個別❌トグル）＋単発1体/5体ルーレット
- **操作**: チャンピオン個別/グループ除外トグル、テーマ一発絞り込み、ドラフト/ルーレット抽選・単体再抽選・結果コピー、設定URL生成コピー、ブラウザ一時保存/復元（`useFestivalStorage`）、大会式5v5ドラフト・1枚キャプチャプレビュー・日曜お題確認/設定。
- **表示データ**: `src/lib/championMetadata.ts`（`ALL_METADATA_CHAMPIONS`, `REGIONS`, `CLASSES`, `ROLES_LIST`, `FESTIVAL_THEMES`）、DataDragon チャンピオンアイコン、ブラウザ永続化状態（`localStorage['ktm_festival_pick_saved_state']`）および共有URLクエリパラメータ（第1.3節参照）。
- **状態・エラー/空表示**: 残り候補が0体の場合は大会式ドラフト等の抽選ボタンを無効化。`SundayThemeModal` の保存失敗（非管理者 403 含む）はトーストでエラー通知。
- **権限**: 全員利用可能。なお、「今週のお題（`SundayThemeModal`）」の保存API（`POST /api/festival/theme`）はサーバー側で `verifyAdminSession` 必須（非管理者は 403）だが、UI上は非管理者にも `🛡️ 運営用` ボタンおよび編集・保存フォームが表示される（UI方針は第4章へ計上）。

#### 11. プレイヤー一覧インデックス（`/player`）
- **出典**: `src/app/player/page.tsx`
- **目的**: `/player` への直接アクセスをコミュニティ名簿タブへ誘導するリダイレクト専用ルート。
- **主要要素**: UIなし（Server Component で即時 `redirect('/leaderboard?tab=roster')` を実行）。
- **操作**: なし（自動遷移）。
- **表示データ**: なし。
- **権限**: 全員（認証不要）。

#### 12. プレイヤー詳細カルテ（`/player/[id]`）
- **出典**: `src/app/player/[id]/page.tsx`, `src/app/player/PlayerSettingsPanel.tsx`, `src/app/player/MentorshipProgressCard.tsx`, `src/app/player/[id]/charts/PlayerCharts.tsx`
- **目的**: 任意のプレイヤーの公式カルテ（通算戦績・MMR推移・得意チャンプ・相性・試合履歴）を閲覧する画面であり、**ログイン中の本人が自分のカルテを開いた場合は「マイページ（希望設定・デイリー受取・師弟進捗）」を兼ねる**。
- **主要要素**:
  - 本人専用バナー（`isMe === true` のみ）：所持コイン残高、🎁 今日のデイリーボーナス受取ボタン（`PUT /api/bet` `type: 'daily'`）、⚙️ 希望・師弟設定タブへのショートカット
  - 選手ヒーローヘッダー（得意チャンピオン公式スプラッシュ背景、名前・ランクメダル・メインタグ・OP.GG外部リンク、前回訪問時からの昇降格バナー）
  - 5〜6タブ構成（URLクエリ `?tab=...` は初回読込のみ参照、`lanes`/`champions` は `analytics` へ正規化）:
    1. **総合カルテ（`summary`）**: 通算勝率・KDA・直近10戦調子・連勝/連敗・25系統プレイスタイルアーキタイプ診断・主要チャンププール・ミニMMR推移・（本人時）師弟進捗カード
    2. **⚔️ KTMカスタム分析（`analytics`）**: レーン別（TOTAL/ALL全レーン同時/TOP/JG/MID/ADC/SUP）MMR推移グラフ（直近10/30/全期間、5戦移動平均・勝率トレンド重ね合わせ・ティア境界線）、レーン別成績ソート（勝率/試合数/KDA/標準）、Hextech 5軸レーダーチャート（折りたたみ開閉）、対面得意/苦手チャンピオン
    3. **🎮 ソロキュー戦績（`soloq`）**: Riot チャンピオンマスタリー、ソロQプレイスタイル情報、ソロQ手動同期ボタン
    4. **🤝 相性＆好敵手（`chemistry`）**: 味方シナジーTOP3・課題の味方・対面ライバル/チーム対戦ライバル（レーン対面/チーム切替・ソート・最低試合数フィルタ）
    5. **📜 試合履歴（`history`）**: 個人の過去カスタム試合一覧
    6. **⚙️ 希望設定（`settings`・`isMe === true` のみ表示）**: `PlayerSettingsPanel`（第1/第2希望レーン、NGレーン最大2つ、希望の強さ weight 1〜3、格上許可 `allow_higher`、帯繰り上げ希望 `tier_promotion_pref`、Riot ID `ign`、Discordプレイスタイルロール5種切替、テーマ切替 `ThemeToggle variant="full"`。※自動保存の不整合あり、第4章参照）
- **操作**: タブ切替、MMRグラフのレーン/期間/勝率重ね合わせ切替、ソート・フィルタ操作、ソロQ同期（`POST /api/player/sync-soloq`）。（本人のみ）デイリーボーナス受取、希望レーン/NG/帯設定/IGNの自動保存（`POST /api/player/preferences`）、Discordプレイスタイルロール切替、テーマ3択切替。
- **表示データ**: `GET /api/player/lookup?id=...`、`GET /api/player/profile?name=...`、`GET /api/player/chemistry?name=...`、`localStorage['ktm_last_tier_[id]']`、DataDragon マスタリー/スプラッシュ画像。グラフ部品（`recharts`）は `next/dynamic`（`ssr: false`）で遅延読込。
- **状態・エラー/空表示**: プレイヤー未発見時はエラーカード＋`/leaderboard` 戻りリンクを表示。`PlayerSettingsPanel` は `player` 未到着時スケルトン表示、希望未設定時は案内バナー、保存失敗時はエラーメッセージ＋「再試行する」ボタン、Discordサーバー未参加時はプレイスタイル操作無効＋赤警告を表示。
- **権限**:
  - 他者カルテの閲覧・分析・ソロQ同期は全員可能（プレイヤー未発見時はエラーカード＋`/leaderboard` 戻りリンク表示）。
  - 本人専用バナー・デイリー受取・`settings` タブはログイン中の本人（`isMe`：`discord_id` または表示名/ユーザー名一致）のみ表示。設定保存は `ktm_user_session` 必須。

#### 13. マイページ入口（`/mypage`）
- **出典**: `src/app/mypage/page.tsx`
- **目的**: ログイン状態を確認し、ログイン済みなら本人カルテへ自動誘導し、未ログインならDiscordログイン案内を表示するエントリポイント。
- **主要要素**:
  - 読み込み中スピナー
  - 未ログイン時案内カード（利用可能機能の紹介、エラー時警告枠、「Discordでログインする」→ `/api/auth/discord` ボタン）
- **操作**:
  - マウント時に `GET /api/player/preferences`（`credentials: "include"`）を呼出。成功時は `/player/[playerName]?tab=[tab]`（`tab` 既定 `summary`）へ `router.replace` で自動遷移。
  - 未ログイン時は「Discordでログインする」ボタン押下で `/api/auth/discord`（`returnTo` 未指定のため認証完了後は既定の `/casino` へ遷移）へ移動。
- **表示データ**: `/api/player/preferences` の認証・プレイヤー名レスポンスのみ。
- **状態・エラー/空表示**: 判定中は中央スピナー。未ログイン時は案内カードを表示し、通信エラー等（「ログインが必要です。」以外のエラー）の場合は警告枠を併記。
- **権限**: 全員アクセス可（ログイン済みなら即座に本人ページへ遷移、未ログイン時はログイン誘導）。

---

### 3.2 管理者画面（3画面）

#### 14. KTM 管理ダッシュボード（`/ktm-admin`）
- **出典**: `src/app/ktm-admin/page.tsx` および `src/app/ktm-admin/_admin/**`, `OnboardingChannelsPanel.tsx`, `OpsSummaryPanel.tsx`, `MatchHistoryPanel.tsx`, `ProfileModal.tsx`, `DiscordRoleSyncModal.tsx`
- **目的**: メンバー名簿・MMR管理、戦績履歴の修正、個別案内チャンネル監視・一斉連絡、運営KPI・Bot稼働状況確認を一元管理する運営中枢画面。
- **主要要素**:
  - 認証バー（外部リンク「パイロット管制塔」→ `https://ktm-pilot.vercel.app/admin/dashboard`、ログイン中表示、ログアウトボタン）
  - 4タブ切替（URLクエリ `?tab=players|history|onboarding|ops` 同期。※型定義に `'analyzer'` が残存するがUIボタン・描画分岐はなく `/analyzer` へ独立済み）:
    1. **名簿の編集（`players`）**:
       - `AdminToolbar`（名前/IGN/Discord ID検索、自動保存ステータス、「Activeに参加+1」、自己紹介取込、`Discord & Riot同期`、全員メンテ、`ロール設定`モーダル、**`/ktm-admin/weekly-stats` リンク**、ローディング強制解除）
       - `RiotErrorPanel`（同期エラー時の `Name#TAG` 個別修正＆再同期）
       - `IntegrityStatus`（MMR整合性ステータス＆全試合再計算ボタン）
       - `AdminExperienceSummary`、`RosterFilters`（参加状態・希望ロール絞り込み）
       - 名簿本体（PC：`PlayerTableDesktop`、モバイル：`PlayerCardsMobile`、ソート・インライン自動保存・単体Riot再同期・`ProfileModal`）
       - `SyncPreviewModal`、`MmrInfoPanel`、`DiscordRoleSyncModal`
    2. **戦績履歴・勝敗登録（`history`）**: 共用 `MatchHistoryPanel`（管理者権限で編集・お祭りトグル・削除が有効）
    3. **個別案内（`onboarding`）**: `OnboardingChannelsPanel`（個別案内チャンネル一覧・未読/要返信/未出場新人/初参加2回目未達/休眠常連/不足対面候補フィルタ・実力Tier差許容幅・直近4日案内済除外・定型文4種・一斉連絡・送信履歴・退会整理・自己紹介取込）、`MatchmakerSection`（お見合い便）、`MentorSettingsSection`（メンター設定）
    4. **運営（`ops`）**: `OpsSummaryPanel`（今週アクティブ・新規定着率・要フォロー常連30日以上未参加の3KPIカード、週次/月次推移、合同卓繰上定着、下位ベース補充候補、最高ランク/メインレーン分布＋レーン×ランク分布表（メインレーンはDiscordのレーンロールから取得、取得失敗時のみ希望設定の第1希望で代用。行=メインレーンTOP/JG/MID/ADC/SUP＋未設定、列=ランクなし（一番左）＋アイアン〜ダイヤモンド、0人=赤・1人=黄で強調、対象切替は分布と共通、表は枠内横スクロールでレーン列固定）、Bot定期実行ログ、募集アクティビティログ）
- **操作**: 名簿インライン編集（自動保存：`POST /api/admin/players/save`）、Discord/Riot同期（`/api/admin/riot-sync` 等）、自己紹介取込（`POST /api/onboarding/process-intro`）、MMR再計算（`POST /api/mmr/rebuild`）、戦績修正、個別案内一斉送信（`POST /api/admin/onboarding-channels/broadcast`、既読化は `POST /api/admin/onboarding-channels/read`、退会整理は `POST /api/admin/onboarding-channels/cleanup-departed` ※`/api/admin/onboarding-channels` 本体は `GET` のみで `POST` は 405）、ログアウト（`POST /api/auth/logout` → `/login`）。
- **表示データ**: 名簿全件（`useAdminRoster` / Realtime購読）、MMR整合性、試合履歴、個別案内チャンネル＆次回募集情報（`GET /api/admin/onboarding-channels`）、運営サマリー（`GET /api/admin/ops-summary`）。
- **状態・エラー/空表示**: 認証判定（`authLoading`）を名簿読込より先に評価し、非管理者は即座に `/login` 誘導カードを表示。処理結果は `message` バナー（`error`/`info`/`success`）で通知し、Riot同期失敗時は `RiotErrorPanel` で個別修正可能。ローディング固着時はツールバーの強制解除ボタンでリセット可能。
- **権限**: **管理者必須**。`src/proxy.ts` の一次ゲート対象（未認証時は `/login?returnTo=/ktm-admin` へリダイレクト）＋画面内 `POST /api/auth/verify` 二重検証。

#### 15. メンバー成績・MMR増減一覧（`/ktm-admin/weekly-stats`）
- **出典**: `src/app/ktm-admin/weekly-stats/page.tsx`
- **目的**: 週報自動配信の代替として、任意の直近期間における出場メンバーの試合数・勝敗・勝率・MMR増減を一目で把握する。
- **主要要素**:
  - ヘッダー（「管理ダッシュボードへ戻る」→`/ktm-admin`、タイトル、対象メンバー数表示 ※絞り込み後の `sortedMembers.length` に統一）
  - 期間切替ボタン（`1週間 (7日)` / `2週間 (14日)` / `1ヶ月 (30日)` / `3ヶ月 (90日)`、既定7日）
  - ソート切替ボタン（`MMR増減の大きい順` / `試合数の多い順`）＋手動更新ボタン
  - 成績テーブル（メンバー名＋`!m.isActive` 時の「非アクティブ」バッジ、ランクメダル `RankMedalIcon` / メインレーン `LaneBadge`、試合数、勝敗、勝率、MMR増減色分け / 現在MMR）
- **操作**: 期間切替、ソート切替、再取得（`GET /api/admin/weekly-stats?days=7|14|30|90`）、`/ktm-admin` への戻り遷移。
- **表示データ**: `GET /api/admin/weekly-stats` の集計結果のうち、UI側で **`m.hasData === true`（選択期間内に出場実績あり）のみ** に絞り込んで表示（データなしメンバーは非表示とする確定仕様）。
- **状態・エラー/空表示**: 認証判定・取得中はスピナー表示、取得エラー時はエラー表示、選択期間内の出場メンバーが0名の場合は空状態メッセージを表示。
- **権限**: **管理者必須**。`src/proxy.ts` の一次ゲート対象（`/ktm-admin/:path*`）＋画面内 `POST /api/auth/verify` 二重検証（非管理者時は `/login` リンク表示）。

#### 16. LoLディープアナライザー（`/analyzer`）
- **出典**: `src/app/analyzer/page.tsx` および `src/app/analyzer/_analyzer/**`, `PlayerCompareView.tsx`
- **目的**: ノーマル・カスタムを除外した SoloQ ランク戦履歴（Riot Match-V5）と Gemini AI により、単体プレイヤーの目標ランク対比分析および2人プレイヤー直接比較を行う運営・管理者専用ツール。
- **主要要素**:
  - コンセプトバナー（SoloQ専属）
  - 解析モード切替タブ（`🎯 個人目標分析 (single)` / `⚔️ 2人プレイヤー直接比較 (compare)`）
  - 個人目標分析モード:
    - `AnalyzerSearchPanel`（`Riot ID (Name#TAG)` 入力、目標ランク選択 既定 `Emerald IV`、検索履歴最大8件 `localStorage['lol_analyzer_recent_searches']` の再検索/個別削除/全消去）
    - `WelcomeGuide`（未解析時の案内）
    - 解析レポート（`ReportHeader`、`TargetGapCard`、`ReportTabNav` 4タブ：`overview` 概要 / `champions` チャンピオン別 / `session` セッション分析 / `psychology` 心理・プレイスタイルMBTI）
  - 2人比較モード: `PlayerCompareView`（2名の直接比較）
- **操作**: サモナー検索・目標ランク変更・解析実行（`POST /api/analyzer/deep-intel`）、URLクエリ **`?name=...` または `?summoner=...`**（どちらも受理、`&tag=...` 省略時は `JP1`）による自動解析、モード切替、レポート4タブ切替、チャンピオン切替、2人比較実行（`POST /api/analyzer/compare`）、検索履歴管理。
- **表示データ**: Riot API SoloQ戦績＋Gemini AI 分析結果（`deep-intel` / `compare`）、ローカル保存の最近検索リスト。
- **状態・エラー/空表示**: 権限確認中はスピナー、未認証時は管理者限定カード表示。未解析時は `WelcomeGuide` を空状態ガイドとして表示し、504/408 タイムアウトや解析失敗時は赤色のエラー枠（`error`）を表示。
- **権限**: **管理者必須**。ただし **`src/proxy.ts` の `matcher` 対象外** であり、画面側で `POST /api/auth/verify` を検証（未認証時は「このページは管理者限定です」カード＋`/`, `/mypage`, `/ktm-admin` リンクを表示）、API側で `verifyAdminSession` を個別検証する。

---

### 3.3 認証画面（1画面）

#### 17. 管理認証ログイン（`/login`）
- **出典**: `src/app/login/page.tsx`
- **目的**: 管理画面へアクセスするための **Discord管理者アカウント認証専用ページ**（パスワード入力フォームおよび `POST /api/auth/login` は 2026-10-19 に廃止済み）。
- **主要要素**:
  - 認証確認中スピナー（最大2秒タイムアウトでフォーム表示へフォールバック）
  - 認証カード（ロゴ・タイトル、「Discordアカウントで管理者ログイン」ボタン）
  - エラー・非管理者案内バナー（URL `?auth_error` 検出時、または一般Discordアカウントでログイン済みだが `!user.isAdmin` の場合に警告表示）
- **操作**:
  - マウント時に `POST /api/auth/verify` で既存管理者セッションを検証し、有効なら `returnTo`（先頭 `/` かつ `//` で始まらない相対パスのみ許可、既定 `/ktm-admin`）へ `router.replace`。
  - 「Discordアカウントで管理者ログイン」押下で `loginWithDiscord(returnTo)` → `/api/auth/discord?returnTo=...` を実行。
- **表示データ**: `useCurrentUser` の現在ログインユーザー情報、URLクエリ `returnTo` / `auth_error`。
- **権限**: 全員アクセス可能（`src/proxy.ts` でも `/login` は除外通過）。管理機能へ遷移できるのは `ADMIN_DISCORD_IDS` またはオーナーID（`697220229964759130`）の Discord アカウントのみ。

---

## 4. 未決事項・未確認事項

実コード確認の範囲内で判明した未確認点・既知の整理課題を推測せず列挙する（[`PORTAL_DESIGN.md`](./PORTAL_DESIGN.md) 第8.2節と連動）。

| 優先度 | 対象画面・箇所 | 未決・未確認の内容 |
| :---: | :--- | :--- |
| **不具合疑い（高）** | 共通レイアウト（`PushOptIn` / `Sidebar.tsx`） | 1) デスクトップサイドバーの管理者専用 `<PushOptIn />` が `scope` 未指定のため既定 `'general'` を送信しており、管理者Push購読として機能しない**不具合疑い**がある。なお `/api/push/subscribe` の `scope: "admin"` 無認証登録は2026-12-24に管理者認証必須化で是正済み。<br>2) モバイルドロワーには `PushOptIn` が未配置であり、スマホPWAからの管理者Push購読導線を設けるか。
| **済（2026-12-27）** | `/player/[id]`（`PlayerSettingsPanel.tsx`） | 自動保存の不整合は第1弾10件で是正済み（文言を自動保存に統一、おまかせ2ボタンも即時保存）。 |
| **中** | `/balancer/record`（試合結果記録） | 画面および `POST /api/match/record` は**未ログイン含むブラウザから無認証で送信可能**だが、運用上「無認証のまま開放し続けるか / Discordログインまたは管理者限定へ絞るか」の権限方針確認。 |
| **済（2026-12-27）** | `/festival/pick`（`SundayThemeModal` UI方針） | 第1弾10件で「運営用ボタンは管理者のみ表示、一般ユーザーは今週のお題表示のみ」に決定・実装済み。保存APIは従来どおりサーバー側 `verifyAdminSession` 検証。 |
| **中** | 共通レイアウト・各画面（`BackToTop` 二重表示） | `RootLayout` が全画面へ `BackToTop`（`scrollY > 300`, `z-40`）を配置している一方、`/balancer`・`/history`・`/festival/pick`・`/mentorship`・`/guide` の5画面で別コンポーネント `ScrollToTopButton`（`scrollY > 200`, `z-30`）も個別配置されており、スクロール時に右下で二重表示される。共通 `BackToTop` へ一本化する整理が必要。 |
| **中** | 共通（404フォールバック先：`not-found.tsx` / `BackButton.tsx`） | `src/app/not-found.tsx` の「ホームへ戻る」リンクおよび `BackButton.tsx` の履歴なし戻り先がトップ `/` ではなく **`/balancer`** を指している。現行の玄関口 `/` へ統一するか `/balancer` を維持するかの方針決定。 |
| **中** | 共通（`BackButton.tsx` 表示対象） | 現行の `/ktm-admin` や `/mentorship`・`/festival/pick` 等が非表示リスト `SELF_NAV_PAGES` に含まれず「戻る」ボタンが表示される。サイドバー／サブナビ併設画面での表示要否整理。 |
| **中** | `/login`（ログイン済み転送先） | ログイン済みだと `/ktm-admin` へ転送される。一般ユーザー導線としてはホーム/マイページへの遷移が自然という改善案（2026-12-24実画面棚卸し）。管理者専用画面として現行維持か、一般向け遷移に変えるか未決。 |
| **済（参考）** | 共通UX（第2.6節UX改善方針） | 2026-12-24実画面棚卸しのUX指摘8件は2026-12-24に全件実装・設計書同期完了。 |
| **低** | 複数画面（デッドUI・未使用コード撤去） | 以下の一括撤去・清掃：<br>・`ktm-admin/page.tsx`: 未使用 `'analyzer'` タブ型（`?tab=analyzer` で空画面化）および旧パスワード認証コメント<br>・`BackButton.tsx`: 旧画面パス（`/coach`, `/lane-guides`, `/champions`, `/synergy`）<br>・`SundayThemeModal.tsx`: 未使用の `isAdmin` ステート（`true` 固定）<br>・`PlayerSettingsPanel.tsx`: 未使用の `toggleNgRole` 関数と存在しない保存ボタン参照文言 |

---

> 💡 **思考トリガー**: 次にポータルへ新しい画面やタブを追加するとき、`Sidebar.tsx`（PC＋モバイル4件維持）・`CustomSubNav.tsx`・`src/proxy.ts` の `matcher`（管理画面保護）の3箇所のうち、どの更新漏れが最もセキュリティ事故やスマホ導線崩れに直結するか、着手前チェックリストに組み込めるか？

## ポータル第1弾10件（2026-12-27 本人指示・実装）

詳細設計は `PORTAL_DESIGN.md`「ポータル第1弾10件」節を正とする。画面側の要点:

- `/guide`: 実在しない機能説明を削除・修正。コイン長者番付の案内先はカジノ勝敗予想タブ下。MMR初期値は最高ランク推定（未ランク基準1200）で統一。
- `/player/[id]?tab=settings`: 全項目変更時自動保存。「第1／第2希望をおまかせにする」も即時保存。
- `/mypage`: 未ログイン時のログインは `returnTo=/mypage` でログイン後に戻る。既定タブは入口によらず `settings`。
- `/casino`: 表示単位は「コイン」に統一（pt・チップ表記なし）。
- `/mentorship`: 呼び方は先輩・後輩、初期タブは先輩一覧、カード作成／編集は後輩用・先輩用を常時並列表示。
- `/festival/pick`: ボタンは目的別グループ表示。全リセット／テーマダイスは確認ダイアログ付き。運営用ボタンは管理者のみ（一般は今週のお題表示のみ）。
- `/history`: MMR変動値タップで内訳を行内展開（ホバーのツールチップも維持）。
- `/leaderboard`: 全タブで名前からカルテへ遷移。レーン別勝率はスマホでカード表示・見出し日本語（プレイヤー／総合）。
- `/player/[id]`: 最大の天敵（対面チャンピオン）はリンクなし表示。

## ポータル第2弾10件（2026-12-27 本人指示・実装）

詳細設計は `PORTAL_DESIGN.md`「ポータル第2弾10件」節を正とする。画面側の要点:

- `/history`: 検索サマリーは「直近50件の中の集計」と明記（さらに読み込むと数字が変わる旨付き）。勝敗フィルターは名前入力前から表示。
- `/casino`: 未ログイン時は操作前にログイン案内。待機パネルは一般向け案内。宝くじまとめ買いボタンは大きく離して配置し、購入前に自動適用／Discord発動宣言を表示。発動宣言は投稿先・文面の事前確認付き。賭け金入力は残高割合表示＋取り消し不可を強調。
- `/casino/rules`: ページ内目次あり。遊び方3ステップから該当機能へリンク。
- `/mentorship`: 未ログイン案内を操作前に表示。アクティブフィルターで新規カードが隠れない既定（初期OFFまたは明記）。後輩カード引き受けの即成立を事前明示。円満解散は専用確認モーダル。
- `/guide`: Riot ID戦績検索は入力中に候補表示。

## ポータル第3弾10件（2026-12-27 本人指示・実装）

詳細設計は `PORTAL_DESIGN.md`「ポータル第3弾10件」節を正とする。画面側の要点:

- `/history`: 試合見出し行に参加者名を表示し、検索中・自分の試合を強調。用語に短い説明、アイテム／スペルアイコンに名称。
- `/casino`・`/casino/rules`: 専門用語に短い説明。ルールの古い日付表記は現行仕様に更新（数値・確率は不変）。
- `/guide`: 専門用語に初心者向け説明。参加3ステップと4タブの対応が分かる表示。
- `/festival/pick`: 用語説明、テーマ数表記は実データに統一、一時保存はブラウザ内のみと明記。アイコンクリック＝除外が押す前に分かる表示。
- `/player/[id]`: タブ切替でURL（`?tab=`）が変わる。上部サマリーは畳める。
- `/ktm-admin`: 用語に短い説明。スマホのパイロット管制塔ボタンは「05」だけの表示にしない。

## ポータル第4弾10件（2026-12-27 本人指示・実装）

詳細設計は `PORTAL_DESIGN.md`「ポータル第4弾10件」節を正とする。画面側の要点:

- `/mentorship`: お見合い便・オファー・キックオフ・メンション等に短い説明。レーン表示はADCに統一（保存値BOTは不変）。
- `/player/[id]`: IGN・MMR・KDA・Hextech 5軸等と診断文の専門用語に注釈。設定入口は「希望設定」に改め教えて先輩は `/mentorship` 導線。NG 3つ目選択で古いNGが外れたことを画面内表示。ソロQ同期は対象範囲明記＋結果は画面内表示（alert廃止）。
- `/mypage`: 未ログイン画面に前提明記（ログインはDiscordアカウントのみ・名簿自動作成、カスタム参加は自己紹介が前提）。
- `/login`: 一般向け戻り先リンク、個人名表記の一般化、確認中スピナーに文言。
- `/ktm-admin/weekly-stats`: 入口名は「期間別成績」。非アクティブ・現在MMR・並び替えの意味を明記。名前からカルテへリンク。
- `/analyzer`: 専門用語に説明。目標ランク変更・サンプル候補クリックで自動解析が走る旨を事前明示。未認証の管理者ログインは `returnTo=/analyzer` で戻れる。JP鯖のみ対応の注意を目立たせる。

## ポータル第5弾10件（2026-12-27 本人指示・実装）

詳細設計は `PORTAL_DESIGN.md`「ポータル第5弾10件」節を正とする。画面側の要点:

- `/ktm-admin/weekly-stats`: 凡例の内部名を平易な言葉に置き換え。
- `/player`: 順位表の名簿への転送であることが分かる案内を付ける。
- `/ktm-admin`: 名簿編集に保存表示と取り消し。戦績タブに `/balancer/record` 導線。個別案内の一斉送信メンション初期OFFと整理。自己紹介取込の入口を1か所に。`?tab=analyzer` は既定タブへ案内し空画面を出さない。
- `/casino`・`/player/[id]` 本人バナー・サイドバー: デイリー受取はどこで受け取っても同じ1日1回枠（おみくじ抽選100〜300コイン、ラッキーデー2倍）である旨を明記。
- `/leaderboard` レーン別勝率: 見出しと凡例を整理して読みやすく。

## ポータル第6弾10件（2026-12-27 本人指示・実装）

詳細設計は `PORTAL_DESIGN.md`「ポータル第6弾10件」節を正とする。画面側の要点:

- `/balancer`: 未送信案の「結果表示（未送信）」再表示と再実行確認文の分岐。1024px未満カード表示にも参加者の詳細設定展開。一括操作（全員参加ON・全員解除・Discord募集メンバーを反映）に実行前確認（画面内モーダル）と変更前構成への復元。
- `/balancer/record`: 構成反映時、入力済みスコアまたは反映先と異なる名前の入力がある場合は上書き確認（画面内モーダル）。
- 404: 「ホームへ戻る」は `/` へ。
- `/`（トップ）: 開催状況の見出し・項目名を固定案内の実態に合わせ、参加方法への導線。長者番付の案内はカジノ勝敗予想タブ下に合わせる。
- サイドバー: ログアウトに確認・文字ラベル・aria-label、デイリーボタンとの間隔。折りたたみ時デイリーバッジの基準位置。
- `/leaderboard`: 名簿のランク順をティア・ディビジョン数値順（未ランク末尾）に。名前検索時も本来の順位バッジを維持し、ソート注記を選択中の並びに合わせる。

## ポータル第7弾10件（2026-12-27 本人指示・実装）

詳細設計は `PORTAL_DESIGN.md`「ポータル第7弾10件」節を正とする。画面側の要点:

- `/balancer`: 帯分け不足ダイアログの内訳を一般ユーザーにも閲覧専用で表示。結果モーダルの入れ替えは ⇄ ボタン発火＋選択中バナー、選択肢は日本語化。BO3は進行メモである旨の明記、進行の端末内保持、勝敗未記録では次戦へ進めない。接戦度を100点満点で表示。用語・単位は pt／見学／待機／格上対面に統一。お祭りランダムは既存結果がある場合だけ上書き確認、「(MMR無視)」常時表示。
- `/balancer/record`: エラー表示を警告色に。
- サイドバー・下部バー: デイリー受取ボタンの文言と画面内結果表示。未ログイン時は下部バーに「ログイン」。「カスタム」→「チーム分け」、メニューと現在地表示の統一。
- `/leaderboard`: 再取得時はタブ内「更新中」、失敗時はエラー＋再読み込み。メタ統計にスマホ並び替え・0件案内・KDA注釈。デュオ相性は味方同チーム集計の明記と勝率順／試合数順切替。
- 本番確認△2件の是正（2026-12-27）: `/balancer` の待機説明・用語解説に残っていた「ポイント」を `pt` 表記に統一（本日戦績の `pt` 表示と揃える）。結果モーダルのBO3開始ボタン周辺に「画面上の進行メモでMMRは更新されない」旨を常時表示テキストで出す（進行中スコアボード側は既に常時表示）。

## ポータル第8弾15件（2026-12-27 本人指示・再棚卸し候補の実装）

詳細設計は `PORTAL_DESIGN.md`「ポータル第8弾15件」節を正とする。画面側の要点:

- `/balancer/record`: 保存前に勝者・入力人数・K/D/A空欄・名簿外の名前と確定内容（MMR更新・ベット精算・Discord通知）の確認。OCRサマリー集計を安定化。
- `/balancer`: 結果モーダル内にDiscord送信等の結果表示。送信済みは「送信済み（再送信）」＋バッジ、再送信確認で明記。
- `/casino`: Plinko投下は専用ボタンのみ・通信中無効化。バカラは空欄入力許容＋送信時検証、MAX・高額は確認。未ログイン・残高不足時は実行無効化。コイン贈呈は相手・金額・残高割合・公開通知・取消不可の確認、残高超過で無効化。カジノ内ログアウトに確認と間隔。勝敗予想の発表待ち表示を上部バナーと一致。
- `/mentorship`: 承諾・期間延長（「⚡ 期間を14日延長する」）の前に確認、送信中無効化。カード保存・申請の失敗時はモーダルを開いたままエラー表示し入力保持。
- `/guide#portal-mmr`: 対応タブを自動で開いて対象位置へスクロール。
- `/festival/pick`: 1枚プレビューの操作バー折り返し、「閉じる」常時表示、Esc・背景クリックで閉じる。残り候補数のマイナス表示修正、ドラフトのリセット・復元に確認。
- `/ktm-admin?tab=onboarding`: 「退出者の部屋を整理」の完了バナーをタブ上部に表示。
- `/leaderboard?tab=roster`・`?tab=synergy`: 取得失敗時はエラー枠＋再読み込み（0件と区別）。
- `/player/[id]?tab=settings`: 未ログイン・非本人では案内表示（空画面にしない）。
- `/analyzer`: 比較モードの対象試合数の初期値と表示を一致。

## CI portal-test 是正（2026-12-27）

画面の見た目・操作は不変。`BalancerHeader` の ref 更新を描画中から `useEffect` へ移し、ESLint `react-hooks/refs` エラーを解消した。詳細は `PORTAL_DESIGN.md` 同節を正とする。
