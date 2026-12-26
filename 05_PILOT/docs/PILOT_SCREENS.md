---
title: "KTM PILOT（05_PILOT）画面設計書"
status: experimenting
source_type: empirical
published_at: 2026-12-23
captured_at: 2026-12-23
verified_at: 2026-12-24
tags: [KTM, Pilot, 05_PILOT, UI, Screens, NextJS, Design, SSoT]
---

# KTM PILOT（`05_PILOT`）画面設計書

本書は、パイロット詳細設計書（[`PILOT_DESIGN.md`](./PILOT_DESIGN.md)）およびプロジェクト全体設計書（[`KTM_DESIGN.md`](../../02_FACTORY/KTM_DESIGN.md)）の配下に位置する **全15画面（一般・ツール系10画面、管理系5画面）の画面設計書** である。
すべての記述は実コード（`05_PILOT/src/app/**/page.tsx`、`05_PILOT/src/components/**`、`05_PILOT/src/lib/**`、`05_PILOT/src/proxy.ts`）から直接確認した事実のみに基づき、未確認事項・実装と導線の不整合・不具合疑いは推測で補完せず第4章「未決事項・不整合一覧」へ明記する。

> **画面分類の補足（`/note` の位置づけ）**: 本書第3章では URL パスおよび管理系共通ヘッダー（`AdminNavHeader`）の有無を基準に、`/admin/*` 配下の5画面を「管理系」、それ以外の10画面（`/note` を含む）を「一般・ツール系」へ分類している（[`PILOT_DESIGN.md`](./PILOT_DESIGN.md) 第2.2節の並びと統一）。一方、`GlobalNavbar`（`src/components/GlobalNavbar.tsx`）のメニュー構造上は、`/note`（`note下書き`）は「その他」配下の折りたたみ「🔧 運用・管理メニュー」（`ADMIN_OTHER_ITEMS`）内に配置されており、`AdminNavHeader` は非搭載である。

> **更新ルール**: 画面の追加・削除・タブ構成・URLクエリ・権限・ナビゲーションを変更した場合は、実コードと突合して本書および [`PILOT_DESIGN.md`](./PILOT_DESIGN.md) を同時更新する。設計書先行（2026-12-24確定）：実装の前に設計書を先に直し、設計書から実装に写る。変更したら同日中に設計書へ反映し、設計書と実装の食い違いを残さない。

> **実画面棚卸し（2026-12-24）**: 本番実画面を確認した。メイン画面は辞典（`/`）・ブリーフ（`/pregame`）・コーチ（`/coach`）・プール（`/mypool`）の日常4画面で、その他に攻略ライブラリ、レーン攻略バイブル、インゲームHUD、初期設定モーダル、管理系（記事承認、note下書き、運用ダッシュボード、YouTube解析、健全性監査、教本の編集）がある。画面構成は本書の全15画面と一致する。使いやすさ・見やすさの指摘と改善方針は第2.6節、未決・不整合は第4章に反映した（いずれも未実装）。

---

## 1. 画面遷移図

### 1.1 全15画面 遷移マップ

```mermaid
flowchart TD
    subgraph Auth["認証境界 (src/proxy.ts)"]
        Proxy["src/proxy.ts<br/>Cookie: pilot_session 検証"]
        S_Login["/login (ログイン)<br/>※ナビ非表示"]
        AuthLink["/api/auth/link<br/>(?token= ブックマーク認証)"]
    end

    subgraph Core["日常4画面 (PC上部 / スマホ下部固定)"]
        S_Top["/ (チャンピオン辞典)"]
        S_Pregame["/pregame (試合前ブリーフ)"]
        S_Coach["/coach (AIコーチ・コックピット)<br/>試合前 / 試合後 / スタッツ分析"]
        S_MyPool["/mypool (マイプール対策)"]
    end

    subgraph OtherContent["その他: ナレッジ ＆ 記事"]
        S_Library["/library (攻略ライブラリ)"]
        S_Lane["/lane-guides (レーン攻略バイブル)"]
        S_Overlay["/overlay (インゲームHUD)<br/>※ナビ非表示"]
    end

    subgraph OtherAdmin["その他: 運用・管理 (折りたたみ)"]
        S_Note["/note (note下書きファクトリー)"]
        S_Dash["/admin/dashboard (運用ダッシュボード)"]
        S_YT["/admin/youtube (YouTube解析センター)"]
        S_Review["/admin/review (記事の承認＆統合)"]
        S_Health["/admin/dict-health (辞典ヘルス監査)"]
    end

    subgraph SubAndDirect["管理サブ画面 ＆ 外部起点"]
        S_Maint["/admin/dict-maintenance (教本の編集)<br/>※AdminNavHeader等から遷移"]
        S_Share["/share-target (クイック投函)<br/>PWA share_target / ブックマークレット"]
    end

    %% 認証導線
    Proxy -.->|"未認証 (?next=元パス)"| S_Login
    Proxy -.->|"?token= 付与アクセス"| AuthLink
    S_Login -->|"ログイン成功 (safeNext)"| S_Top
    AuthLink -->|"Cookie発行後リダイレクト"| S_Top

    %% 日常4画面の相互連携
    S_MyPool -->|"?my=&enemy="| S_Pregame
    S_MyPool -->|"?my=&enemy=&lane=JUNGLE"| S_Coach
    S_MyPool -->|"?c="| S_Top
    S_Pregame -->|"?my=&enemy=&lane=JUNGLE"| S_Coach
    S_Pregame -->|"?c=&enemy=&t=matchup"| S_Top
    S_Pregame -->|"?q= / ?id="| S_Library
    S_Coach -->|"上部ボタン"| S_MyPool
    S_Coach -->|"上部ボタン"| S_Pregame
    S_Coach -->|"上部ボタン"| S_Overlay
    S_Coach -->|"?c= / ?c=&enemy="| S_Top
    S_Coach -->|"?q="| S_Library

    %% ナレッジ・HUD導線
    S_Lane -->|"?tab=all&lane="| S_Library
    S_Lane -->|"?lane="| S_Coach
    S_Overlay -->|"待機画面リンク"| S_Coach
    S_Overlay -->|"待機画面リンク"| S_Top
    S_Share -->|"単体登録後自動遷移 (非popup時)"| S_Library
    S_Share -->|"戻るリンク"| S_Top

    %% 管理系相互遷移 (AdminNavHeader + 個別リンク)
    S_Dash <-->|"AdminNavHeader / ショートカット"| S_Review
    S_Dash <-->|"AdminNavHeader / ショートカット"| S_YT
    S_Dash <-->|"AdminNavHeader / ショートカット"| S_Maint
    S_Dash <-->|"AdminNavHeader"| S_Health
    S_Review -->|"上部リンク (別タブ)"| S_Lane
    S_Health -->|"?c= 編集リンク"| S_Maint
    S_Health -->|"?c= 確認リンク"| S_Top
    S_Maint -->|"?c= 辞典で開く"| S_Top
```

### 1.2 試合サイクル＆知識循環の主要業務フロー遷移

```mermaid
flowchart LR
    subgraph Pre["① 試合前"]
        P_Pool["/mypool<br/>苦手対面トップ3確認"]
        P_Brief["/pregame<br/>30秒ブリーフ・ライブ自動検出"]
        P_CoachPre["/coach (tab=blueprint)<br/>詳細手順・スキル・AI質問"]
        P_Dict["/?c=ChampId<br/>ビルド・対面・バイブル"]
    end

    subgraph InGame["② 試合中"]
        G_Hud["/overlay<br/>透過HUD (1秒ポーリング)<br/>1行ミッション・次戦ルール"]
    end

    subgraph Post["③ 試合後・分析"]
        A_Post["/coach?tab=postgame<br/>課題・自動振り返り・深層分析"]
        A_Stats["/coach?tab=analyzer<br/>スタッツ深層分析・週間レポート"]
    end

    subgraph Knowledge["④ 知識収集・審査・保守"]
        K_Share["/share-target /<br/>GlobalNavbar 取り込む"]
        K_YT["/admin/youtube<br/>解析キュー・監視・深掘り"]
        K_Rev["/admin/review<br/>承認・分解・教本統合"]
        K_Lib["/library & /lane-guides<br/>知見検索・バイブル閲覧"]
        K_DictM["/admin/dict-health &<br/>/admin/dict-maintenance"]
    end

    P_Pool --> P_Brief --> G_Hud --> A_Post
    P_Pool --> P_CoachPre --> G_Hud
    P_Dict <--> P_Brief
    A_Post -->|"今の課題 / ひとことメモ"| P_Brief
    A_Post -->|"次戦ルール同期"| G_Hud
    A_Post -->|"復習リンク"| K_Lib
    A_Post --> A_Stats
    K_Share --> K_YT --> K_Rev --> K_Lib
    K_Rev --> P_Dict
    K_DictM --> P_Dict
```

### 1.3 URLクエリ・画面間受け渡し契約サマリー

各画面が受理・更新する URL クエリパラメータとストレージ受け渡しを、実コードの「読取タイミング（初回のみ vs 変更追従）」と「URL同期方式（`router.push` / `router.replace` / `history.replaceState` / 同期なし）」で整理する。

| 画面 | 受理クエリ | URL更新方式 | 備考・不整合注記 |
| :--- | :--- | :--- | :--- |
| `/`（トップ） | `?c=<ChampId>`, `?t=build\|matchup\|bible\|library` | `?c=` は `router.push`、`?t=` は `router.replace`（`build` 時は削除） | `/pregame`・`/coach` から `?enemy=` 付きで遷移する導線があるが、`/` 側は `?enemy=` を未参照（※第4章） |
| `/pregame` | `?my=<ChampId>`, `?enemy=<ChampId>` | 同期なし（受信・追従のみ） | 未指定時は `localStorage['pilot_active_matchup_v1']`（`loadActiveMatchup`）→ 初期サンプル `JarvanIV` vs `LeeSin` |
| `/coach` | `?tab=blueprint\|postgame\|analyzer`, `?my=`, `?champion=`, `?enemy=`, `?lane=`, `?matchId=`, `?riotId=` | `?tab=` は `router.push`（`blueprint` 時は削除）。他パラメータは受信・追従のみ | 旧互換 `tab=matchup-memo\|tempo\|reflection` は `postgame` に正規化。`?riotId=` は `CoachRiotIdProvider` が初回読込し `localStorage['coach_riot_id']` を上書き |
| `/mypool` | なし | — | `usePilotSettings` の `favorites` と `usePilotProfile` / `localStorage['coach_riot_id']` を参照 |
| `/lane-guides` | `?lane=COMMON\|TOP\|JG\|MID\|ADC\|SUP` | レーン切替時に `window.history.replaceState` で `?lane=` を更新 | 未指定時は `JG` を既定選択 |
| `/library` | `?q=`, `?id=`, `?article=`, `?src=`, `?lane=`, `?channel=`, `?matchup=1\|true` | 同期なし（受信のみ） | `?id=` / `?article=` / `?src=` で記事詳細モーダルを自動表示。`?channel=` は state 初期値に入るが初回 `fetchArticles` 引数が空文字のため未反映（※第4章） |
| `/note` | なし | — | `localStorage['sovereign_note_publish_status']` で公開状況・URL・スキ/PV・メモを永続化 |
| `/overlay` | なし | — | `localStorage['pilot_next_match_rule_v1']`＋クラウド `ktm_settings`、`localStorage['pilot_knowledge_cards_v1']` を参照 |
| `/share-target` | 単体: `?url=&text=&title=&popup=1`<br/>一括: `?ids=<id1,id2,...>&title=&popup=1` | 同期なし（受信即実行） | `?ids=` があれば一括登録を優先。`?popup=1` 時は完了後に `window.close()`（単体1.5秒・一括3秒）。通常時（非popup）は単体成功後のみ2.2秒で `/library` へ自動遷移（一括時は自動遷移しない※第4章） |
| `/login` | `?next=<同一サイト相対パス>` | — | `safeNext()` で `/` 始まりかつ `//`・`/\` 以外のみ許可（オープンリダイレクト防止）、成功時は `window.location.href` でフルリロード遷移 |
| `/admin/dashboard` | なし | — | 60秒可視時ポーリング（`useVisiblePolling`）。折りたたみ `<details>` 内の `WorkerStatusPanel` も初期表示時から常時マウント・30秒可視時ポーリング |
| `/admin/dict-health` | `?q=`, `?status=ALL\|verified\|ai_generated\|stale`, `?open=<ChampId>` | `search`・`statusFilter`・`openChamp` 変更時に `router.replace` で双方向同期 | 通知やリンクからの絞り込み＋行アコーディオン自動展開に対応 |
| `/admin/dict-maintenance` | `?c=<ChampId>`（既定 `Viego`） | チャンプ切替時に `router.push('/admin/dict-maintenance?c=...')` | 内部タブ（`global`/`roles`/`facts`/`history`）はURL非同期 |
| `/admin/review` | なし | — | フィルタ・検索・ソート・表示件数（初期50件）は画面内 state のみ |
| `/admin/youtube` | `?tab=queue\|channel\|playlist` | 同期なし（初回読込・`searchParams` 追従のみ） | タブボタン押下時の URL 書き換えは未実装（※第4章） |

---

## 2. 共通レイアウト（GlobalNavbar、日常4画面、その他配下）

### 2.1 ルートレイアウトと画面シェルの構成

`src/app/layout.tsx` が全15画面をラップする。ダークテーマ固定（`<html lang="ja" className="dark">`、背景 `#0a0d14`）、スマホでは下部固定ナビ用の余白 `pb-16 md:pb-0` を付与し、PWA マニフェスト（`/manifest.webmanifest`）およびピンチズーム抑止の `viewport` 設定を持つ。

```mermaid
flowchart TB
    Root["RootLayout (src/app/layout.tsx)<br/>lang=ja / dark固定 / pb-16 md:pb-0"]
    Root --> Navbar["GlobalNavbar (src/components/GlobalNavbar.tsx)<br/>※ /overlay と /login では null (非表示)"]
    Root --> Main["children (各ページ本体 flex-1)"]
    Root --> ErrBound["src/app/error.tsx (Client Error Boundary)<br/>本番エラーを 04_PORTAL /api/logs/error へ自動送信"]

    Navbar --> TopBar["PC/スマホ共通 上部固定ヘッダー (sticky top-0 z-50)"]
    Navbar --> BottomNav["スマホ下部固定ボトムバー (md:hidden grid-cols-5)"]
    Navbar --> Modals["共通モーダル群 (3種)"]

    TopBar --> Logo["ロゴ: KTM PILOT (/)<br/>スマホはその他画面滞在時バッジ併記"]
    TopBar --> CorePC["日常4画面リンク (hidden md:flex)<br/>辞典 / ブリーフ / コーチ / プール"]
    TopBar --> OtherPC["その他ドロップダウン (PC)<br/>ナレッジ＆記事 + 運用・管理(折りたたみ)"]
    TopBar --> Actions["右端共通アクション (4要素)<br/>Ctrl+K / SystemStatusBadge / NotificationBell / 取り込む"]

    BottomNav --> CoreSP["日常4画面アイコン (辞典/ブリーフ/コーチ/プール)"]
    BottomNav --> DrawerBtn["その他ボタン → 全画面ドロワー開閉"]

    Modals --> M_Jump["QuickJumpPalette (Ctrl+K / Cmd+K)"]
    Modals --> M_Ingest["KnowledgeIngestModal (即時AI取込 / YTキュー)"]
    Modals --> M_Onboard["OnboardingWizardModal (初回1分ウィザード)"]

    Main --> AdminShell["管理系5画面のみ<br/>AdminNavHeader (src/components/AdminNavHeader.tsx)"]
```

### 2.2 GlobalNavbar のナビゲーション階層（`src/components/GlobalNavbar.tsx`）

`GlobalNavbar` は **pathname が `/overlay` または `/login` の場合は `return null` で完全非表示** とし、それ以外の13画面で共通表示される。アクティブ判定は `href === '/'` のみ完全一致、それ以外は完全一致または `${href}/` 前方一致（`isPathActive`）。

#### 日常4画面（`CORE_NAV_ITEMS`：PC上部バー / スマホ下部ボトムバー常設）

PC画面幅 `xl` 以上ではフル名称、`md〜xl未満` およびスマホ下部バーでは短縮名称（`shortName`）を表示する。

| 順序 | 名称（短縮名） | パス | ツールチップ説明（実コード文言） |
| :--- | :--- | :--- | :--- |
| 1 | チャンピオン辞典（辞典） | `/` | 全チャンピオンの基本データ・対面対策 |
| 2 | 試合前の要点（試合前） | `/pregame` | 試合直前に30秒で要点を確認（JG向け） |
| 3 | コーチ（コーチ） | `/coach` | 試合前の詳細対策・試合後振り返り・スタッツ分析 |
| 4 | よく使うキャラ（よく使う） | `/mypool` | よく使うチャンピオンの苦手対面まとめ |

#### 「その他」配下（PCドロップダウン / スマホ全画面ドロワー）

滞在中の画面が「その他」配下にある場合、PCではボタン表示が `その他: <shortName>` に変化し、スマホではロゴ横に `<shortName>` バッジを表示する。

| グループ | 名称（短縮名） | パス / 動作 | 備考 |
| :--- | :--- | :--- | :--- |
| **ナレッジ ＆ 記事** | 攻略メモの保管庫（攻略メモ） | `/library` | 動画・記事の知見アーカイブ検索 |
| | レーン別の基本（レーン基本） | `/lane-guides` | ロール別の原則・マクロガイド |
| | 試合中の小窓（小窓） | `/overlay` | 試合中オーバーレイ設定（遷移後はナビ非表示） |
| | 初期設定・Riot ID設定 | `OnboardingWizardModal` を強制起動 | 1分セットアップ・ロール・プール変更 |
| **🔧 運用・管理メニュー**<br/>（`<details>` 折りたたみ・管理系パス滞在時のみ自動展開） | 記事の承認（承認） | `/admin/review` | 解析済み知見の承認キュー |
| | note下書き（note） | `/note` | 記事構成・下書きファクトリー |
| | 運用の状態（状態） | `/admin/dashboard` | ヘルス・ワーカー・監視 |
| | YouTube解析（YouTube） | `/admin/youtube` | 動画解析キュー監視 |
| | 辞典の点検（点検） | `/admin/dict-health` | 辞典鮮度・欠損点検 |

※ **ナビ非掲載の3画面**: `/admin/dict-maintenance`（`AdminNavHeader` および `/admin/dashboard`・`/admin/dict-health` から遷移）、`/share-target`（PWA共有・ブックマークレット起点）、`/login`（未認証リダイレクト先）。

#### 右端共通アクション ＆ 共通モーダル

| 要素 | 実装ファイル | 役割・主な仕様 |
| :--- | :--- | :--- |
| **クイックジャンプ（`Ctrl+K`）** | `src/components/QuickJumpPalette.tsx` | `Ctrl+K` / `Cmd+K` で全画面から起動。空時は4画面ショートカット表示、1語入力（略称・エイリアス可）で最大8体の「辞典」「ブリーフ」ボタン表示、スペース/`/`/`vs` 区切り2語入力で対面ペアを認識し `/pregame?my=&enemy=` と `/coach?my=&enemy=` へ直通（同時に `saveActiveMatchup` 保存）。`Esc` で閉じる（※`GlobalNavbar` 側との `Ctrl+K` 二重ハンドラ競合あり、第4章参照）。 |
| **システム稼働バッジ** | `src/components/SystemStatusBadge.tsx` | `GET /api/system/status` を初回＋30秒可視時ポーリング（`useVisiblePolling`）。「Overwolf HUD」「動画の自動解析」の2独立バッジでランプ点灯＆クリックでポップオーバー詳細（稼働ステータス・最終通信・手動更新）を表示。 |
| **通知ベル** | `src/components/NotificationBell.tsx` | `GET /api/admin/notifications` を2分可視時ポーリング。未読件数バッジ（99+上限）、未読のみ切替、個別/全既読化（`POST /api/admin/notifications`）、全削除（`DELETE /api/admin/notifications`・`confirm` 確認）。`system_health` 種別は異常/注意/正常を構造化UI表示。URL解決時に `PILOT_PATHS` 外の相対パスは旧ポータル（`https://my-work-8jbd.vercel.app`）へ外部リンク変換。 |
| **記事・動画を取り込む** | `src/components/KnowledgeIngestModal.tsx` | 2タブ構成：① **即時AI取込**（URL / 反省・殴り書きメモ / Discordログ → `POST /api/knowledge/ingest` の `action: "parse"` でプレビュー → `action: "save"` で辞典保存）、② **YouTube解析キュー**（`GET /api/youtube/queue?limit=25` で最新25件閲覧・`POST /api/youtube/queue` でURL追加・即時AI解析へ転用・`DELETE /api/youtube/queue?id=` でクローズ）。 |
| **初回1分オンボーディング** | `src/components/OnboardingWizardModal.tsx` | `usePilotProfile` 読込完了後、DB未登録（`hasRemoteProfile === false`）かつ `onboardedAt`・`riotId` ともに空の初回アクセス時に自動起動（または「その他」メニューから手動起動）。3ステップ（①Riot ID＋メインロール → ②`GET /api/soloq/recent-matches?riotId=&count=10` の直近10戦抽出＋ロール候補からマイプール★選択〔`PUT /api/pilot/settings`〕 → ③基本サイクル案内＆プロファイル保存〔`PUT /api/pilot/settings`〕）。 |

### 2.3 管理系共通サブナビゲーション（`src/components/AdminNavHeader.tsx`）

管理系5画面（`/admin/dashboard`, `/admin/youtube`, `/admin/review`, `/admin/dict-health`, `/admin/dict-maintenance`）の上部に共通配置されるサブナビバー。

- 左端に「← 辞典へ（`/`）」ボタンを配置。
- 3つのグループピル（① 知見パイプライン: `記事の承認` / `YouTube解析`、② チャンピオン教本: `健全性監査` / `教本の編集`、③ システム: `ダッシュボード`）で管理5画面間を1クリック横断可能。
- 右端に画面固有の `action` スロット（更新ボタン・戻るボタン等）を持ち、下段に画面タイトル・サブタイトルを描画する。

### 2.4 共通の権限・状態管理・エラー境界

- **権限・認証境界（`src/proxy.ts`）**:
  - `/login`、`/tools/*`、`/api/auth/*`、静的アセット・PWAアイコン/マニフェストを除く **全14画面および全API** が `pilot_session` Cookie（HMAC-SHA256署名・30日有効・残り15日未満でスライディング自動延長）による保護対象。
  - 未認証で画面へアクセスした場合は `/login?next=<元パス＋クエリ>` へリダイレクト、API の場合は `401 JSON` を返却。
  - `?token=<合言葉>` 付きアクセスは `/api/auth/link?t=...&next=...` へ転送し、レート制限（15分10回・フェイルクローズ503）付きで Cookie 発行後に元URLへ遷移。
- **共通状態管理レイヤー**:
  - **URLクエリ**: 画面状態（対象チャンプ・タブ・フィルタ）の共有・リロード耐性。
  - **クラウド＋端末同期**: `usePilotProfile`（`localStorage['pilot_profile_v1']`＋`localStorage['coach_riot_id']` ⇔ `ktm_settings['pilot_profile']`）、`usePilotSettings`（`pilot_fav_champions`・`pilot_custom_roles`・`pilot_custom_item_dict` ⇔ `GET / PUT /api/pilot/settings`）、`nextMatchRule`（`pilot_next_match_rule_v1` ⇔ `ktm_settings['pilot_next_match_rule']`）。なお `PUT /api/pilot/settings` は `profile` / `pilot_profile` をはじめ全6設定キーの短縮名・DBキー名の双方を受理する（`src/app/api/pilot/settings/route.ts`）。
  - **端末ローカル専用**: `pilot_active_matchup_v1`（直近選択対面）、`pilot_pregame_laners_v1`（ブリーフのレーン顔ぶれ前回値）、`pilot_knowledge_cards_v1`（Knowledge Card（Phase 3a-2でDB永続化、localStorageはフォールバック））、`sovereign_note_publish_status`（note公開ステータス）、`lol_analyzer_recent_searches`（スタッツ検索履歴最大8件）。
  - **可視時ポーリング（`src/lib/useVisiblePolling.ts`）**: `document.visibilityState === 'visible'` の間のみ実行し、裏タブ時の Fluid Active CPU・API消費を抑止。
- **共通エラー境界（`src/app/error.tsx`）**:
  - クライアント描画エラーを捕捉し、本番環境では `NEXT_PUBLIC_ERROR_LOG_URL`（既定 `https://my-work-8jbd.vercel.app/api/logs/error`）へ `mode: 'no-cors'`・`text/plain` で自動通知。ユーザーにはエラーメッセージ抜粋と「もう一度読み込む（`reset()`）」ボタンを表示。
  - ※ `src/app/not-found.tsx` は2026-12-24に追加済み（辞典・ブリーフ・コーチへの戻り導線付き）。`src/app/global-error.tsx` は未配置。

### 2.5 レスポンシブ基準 ＆ sticky / z-index 階層

#### ブレイクポイント基準（Tailwind CSS 4 準拠）

| ブレイクポイント | 画面幅 | 主なレイアウト・UI切替基準（実コード準拠） |
| :--- | :--- | :--- |
| **標準（モバイル）** | `< 640px` | 1カラム基本、`RootLayout` に下部ナビ余白 `pb-16`。`GlobalNavbar` はスマホ下部固定ボトムバー（5列）＋ロゴ横「その他」滞在バッジ表示。`/` 一覧は2列グリッド。 |
| **`sm`** | `≥ 640px` | 余白拡張（`p-3 sm:p-4` / `px-3 sm:px-4`）、`/pregame`「手動設定」ラベル・`AdminNavHeader`「辞典へ」ラベル・`/coach` サブ注記を表示。2〜3列グリッド展開。 |
| **`md`** | `≥ 768px` | **PC/スマホ ナビ切替境界**。`GlobalNavbar` が下部ボトムバー＆全画面ドロワーを隠し、上部固定ナビ（日常4画面 `shortName`＋「その他」ドロップダウン）を表示。`RootLayout` 余白 `md:pb-0`。`AdminNavHeader` 横並び化、`/admin/dict-maintenance` 左サイドバー2カラム化、`/` 4列グリッド。 |
| **`lg`** | `≥ 1024px` | **サイドバー・補助ラベル切替境界**。`GlobalNavbar` 右端の `Ctrl+K` 表記と「記事・動画を取り込む」フルラベルを表示。`/lane-guides` で左TOCサイドバー表示（4列グリッド）、`/note` でスマホ上部コントロールバー（`lg:hidden`）から PC 左サイドバー＋PC 上部アクションバー（`hidden lg:flex`）へ切替。`/` 5列グリッド。 |
| **`xl`** | `≥ 1280px` | **上部ナビ名称フル表示境界**。`GlobalNavbar` 日常4画面を短縮名からフル名称へ展開、`SystemStatusBadge` の「HUD接続中/待機中」ラベル表示、`/` 検索・フィルターバー横1行化＋6列カードグリッド。 |

- **スマホ幅（375px）でページ全体の横スクロールを出さない（2026-12-25）**: 上部ヘッダー右端アクション（ログイン状態・検索・HUD/解析バッジ・通知・取り込む）は合計幅が375pxを超えるため、`< sm` では検索・HUD/解析・取り込むの文字ラベルを隠してアイコン＋`aria-label`/`title` にし、アクション群自体も折り返し可能（`flex-wrap`・`min-w-0`）にする。あわせて `globals.css` で `html, body` に `overflow-x: clip` を付け、個別要素のはみ出しがページ全体の横スクロールに波及しないようにする（表・ヒートマップ等の意図的な内部横スクロール `overflow-x-auto` は従来どおり）。

#### sticky / fixed / モーダル `z-index` 階層

| 層（`z-index`） | 配置・位置指定 | 対象コンポーネント・画面 | 備考 |
| :--- | :--- | :--- | :--- |
| **`z-[110]`** | `fixed inset-0` | `OnboardingWizardModal`（初回1分ウィザード） | 最前面モーダル |
| **`z-[100]`** | `fixed inset-0` | `QuickJumpPalette`（`Ctrl+K` パレット） | ナビ・一般モーダルより前面 |
| **`z-[60]`** | `fixed` | `/library` 削除・復元通知トースト（`fixed bottom-4 left-1/2 -translate-x-1/2`） | `ArticleDetailModal`・`GlobalNavbar`（`z-50`）およびスマホ下部ナビ（`z-40`）より前面に表示 |
| **`z-50`** | `sticky top-0` | `GlobalNavbar` 上部固定ヘッダー | 全画面基準（実測高さ約52〜56px。`/overlay`・`/login` は非表示） |
| **`z-50`** | `absolute` / `fixed` | `GlobalNavbar`「その他」ドロップダウン、`SystemStatusBadge`・`NotificationBell` ポップオーバー、一般モーダル群（`KnowledgeIngestModal`・`RevisionHistoryModal`・`ItemDictionaryModal`・`LaneGuideOptimizeModal` 等）、`/` 取込完了トースト（`fixed top-16 right-4`） | ヘッダーと同層（DOM後置で前面表示） |
| **`z-40`** | `fixed` / `sticky` | スマホ下部固定ボトムナビ（`md:hidden fixed bottom-0`）、スマホ「その他」全画面ドロワー（`md:hidden fixed inset-0 pt-16 pb-24`）、`/note` スマホ上部コントロールバー（`lg:hidden sticky top-0`） | `/note` スマホバーは `top-0` のためスクロール時に `GlobalNavbar`（`z-50`）直下に潜り込む |
| **`z-30`** | `sticky` | `/pregame` 上部操作バー（`sticky top-0`）、`/note` PC上部固定アクションバー（`hidden lg:flex sticky top-20`） | `/pregame` は `top-0` のためスクロール時に `GlobalNavbar`（`z-50`）直下に潜り込む |
| **`z-20`** | `sticky` | `/mypool` クイックジャンプバー（`sticky top-14`、各節 `scroll-mt-16`）、`/coach?tab=analyzer` `ReportTabNav`（`sticky top-20`） | `GlobalNavbar` 直下に余白付きで追従 |
| **`z-auto`**（指定なし） | `sticky` | `/lane-guides` 左TOCサイドバー（`sticky top-16`、各章 `scroll-mt-20`）、`/note` PC左サイドバー（`sticky top-20`）、`/admin/dict-maintenance` 左チャンプ一覧（`sticky top-16`） | スクロール追従カラム（ヘッダー下オフセット確保） |

### 2.6 UX改善方針（2026-12-24 実画面棚卸し指摘・優先6件＋画面別指摘11件実装済み）

本番実画面の棚卸しで確認した使いやすさ・見やすさの指摘。設計書先行のため、ここに方針を先に記録し、実装はこの節を正として行う。優先6件と画面別指摘11件は2026-12-24に実装済み（本番表示確認はプッシュ・デプロイ後）。

1. **404画面の追加**：存在しないURLで空白の黒画面になる（`src/app/not-found.tsx` 未配置）。戻り導線（辞典・ブリーフ等へのリンク）を持つ専用404画面を追加し、空白表示を解消する。
2. **数字の母数・期間・算出根拠の明記と矛盾解消**：表示数値には母数・対象期間・算出根拠を添える。実画面で確認した矛盾は次の3件で、定義を統一してから表示する。
   - スタッツ「直近20戦65%」と週間サマリー「0試合」が食い違う（対象期間・母集団の定義差を明記するか、同一定義に揃える）。
   - 攻略ライブラリの件数が「2,685件」と「4,841件」で食い違う（総件数・表示対象件数など定義を分けて明記する）。
   - 健全性スコア「85」の根拠が画面から分からない（内訳・満点・算出式への導線を添える。運用ダッシュボードの総合ヘルススコア内訳と表記を揃える）。
3. **管理系の底上げ**：管理系画面（記事承認・note下書き・運用ダッシュボード・YouTube解析・健全性監査・教本の編集）は文字サイズ・余白・ボタンサイズを日常画面水準へ底上げし、内部用語は利用者向けの言葉に言い換える。生のエラーメッセージや内部パスをそのまま出さない。
4. **「その他」の日常／管理分離と導線統一**：「その他」配下で日常利用（ライブラリ・バイブル・HUD・初期設定）と管理系を視覚的に分離する。教本の編集（`/admin/dict-maintenance`）はナビ非掲載で導線が複数に分かれているため入口を統一する。ヘッダーのアイコンだけの操作には文字ラベル（または常時表示の短縮ラベル）を付ける。
5. **空表示に「次にすること」を添える**：0件・該当なしの表示は、理由だけでなく次に取る行動（絞り込み解除、取り込み、設定など）への導線を添える。
6. **ログイン状態の明示と管理画面の認証要否確認**：ヘッダーに「ログイン中（合言葉セッション）」と表示プロフィール（Riot ID）を区別して明示する。認証要否の判定（2026-12-24コード確認）：管理画面も含め全ページ・全APIが `src/proxy.ts` の `pilot_session` Cookie検証で認証必須であり、日常／管理の権限分離はない。除外は `/login`・`/tools/`・`/api/auth/`・静的ファイル等のみで、`/admin/*`・`/api/admin/*` は保護対象。セッションは個人名を持たない単一合言葉方式のため、表示プロフィールとログインアカウントを同一視しない。認証方式の変更は行わない。

#### 画面別指摘（2026-12-24実画面確認・同日実装済み）

| 画面 | 指摘 | 改善方針 |
| :--- | :--- | :--- |
| 辞典（`/`） | 絞り込みチップが多数で選びにくい。統計の出典が不明 | チップを用途別に整理・折りたたみし、統計には出典・母数・期間を添える |
| ブリーフ（`/pregame`） | 入力欄が多く「30秒で確認」と矛盾する | 必須入力を最小化し、自動検出・前回値で埋められる項目は入力不要にする。30秒版の情報密度を守る |
| コーチ（`/coach`） | ブリーフとの役割分担が画面から分からない | 冒頭に「試合前30秒はブリーフ、詳細対策・振り返りはコーチ」と役割を明記し相互リンクする |
| プール（`/mypool`） | 用語説明が不足している | 初出用語に短い説明・ツールチップを付ける |
| 攻略ライブラリ（`/library`） | 件数定義が不統一（2,685件／4,841件） | 件数の定義を分けて明記し、画面内で統一する |
| レーン攻略バイブル（`/lane-guides`） | 章番号の重複、「該当なし」181件 | 章番号を一意に振り直し、該当なしは理由と次にすること（絞り込み解除等）を添える |
| インゲームHUD（`/overlay`） | 前提説明（接続方法・表示条件）が不足している | 待機画面に前提条件と設定手順を明記する |
| 記事承認（`/admin/review`） | 未承認580件、情報密度が高い | 件数の内訳・優先順位を示し、密度を下げて1件ずつ判断できる表示にする |
| note下書き（`/note`） | 0件でも操作が有効、内部パスへの案内がある | 0件時は対象操作を無効化し、内部パス案内を利用者向け文言に置き換える |
| YouTube解析（`/admin/youtube`） | 生エラー表示、内部用語が多い | エラーは対処方法付きの文言に変換し、内部用語を言い換える |
| 健全性監査（`/admin/dict-health`） | 色の意味が他画面と逆転している箇所、英語表記が不統一 | 色の意味（正常・注意・異常）を全画面で統一し、表記言語を揃える |
| 共通 | 404が空白黒画面、空表示に次の行動がない、ログイン状態が分からない | 優先改善1・5・6のとおり |

### 2.7 初めての人向けの言葉とページ案内（2026-12-26、SPEC 64）

本人指摘「カタカナなどの専門用語が多い。ページのどこに何があるか初めての人には分からない」への対応。詳細は [`specs/64-plain-language-page-guide.md`](./specs/64-plain-language-page-guide.md)。

- 共通部品 `PageGuide`（`src/components/PageGuide.tsx`）で、各画面の冒頭に「この画面でできること」「どこに何があるか（読む順）」「用語メモ（折りたたみ）」を表示する。対象は辞典・試合前の要点・コーチ・よく使うキャラ・攻略メモの保管庫・レーン別の基本・note下書き。管理5画面は `AdminNavHeader` がパスごとに自動表示する。試合前の要点は折りたたみ式で本文を邪魔しない。
- ナビ名称を平易化: 試合前ブリーフ→試合前の要点、マイプール→よく使うキャラ、攻略ライブラリ→攻略メモの保管庫、レーン攻略バイブル→レーン別の基本、インゲームHUD→試合中の小窓、運用ダッシュボード→運用の状態、健全性監査→辞典の点検、教本の編集→教本の編集、スタッツ分析→成績の分析。スマホ下部バーの短縮名は 試合前／コーチ／よく使う。
- 管理画面の内部用語を置き換え: dryRun→事前確認（まだ実行しない）、オートパス→自動承認、アーカイブ→保管へ移す、ナレッジ→攻略メモ、エッジワーカー→解析プログラム。
- LoL用語（レーン、ガンク、オブジェクト、ビルド、ルーン、マクロ、テンポ等）は置き換えず、用語メモで短い意味を添える。内部の変数名・API・タグは変更しない。

---

## 3. 画面ごとの設計

### 3.1 一般・ツール系画面（10画面）

---

#### #1 トップ（チャンピオン辞典） — `/`

- **実装ファイル**: `src/app/page.tsx`（補助: `src/app/_champions/*`）
- **目的**: 全173体チャンピオンの基本データ・ビルド・対面相性・実戦バイブル・ライブラリ知見を高速検索・参照する日常拠点。
- **権限**: `pilot_session` Cookie 必須（未認証時は `/login?next=/...`）。
- **URLクエリ契約**:
  - `?c=<ChampId>`: 選択中チャンピオン（大文字小文字無視で `champions_detail_map.json` 照合）。選択時は `router.push` で遷移し画面最上部へスクロール、解除時は `?c`・`?t` を削除。
  - `?t=build|matchup|bible|library`: 詳細ビューの4タブ切替（既定 `build`）。`router.replace(..., { scroll: false })` で履歴を積まずに同期（`build` 時は `?t` 削除）。
  - ※ 他画面（`/pregame`, `/coach`）から `?enemy=` 付きリンクで遷移する場合があるが、`/` 側では `?enemy=` を未参照（第4章）。
- **主要要素**:
  - **一覧モード（`?c=` 未指定時 / `ChampionListView`）**: エイリアス対応検索バー（`CHAMP_ALIASES`）、ロールフィルタ（初期値 `JG`、`profile.mainRole` があれば同期し `ADC→BOT` 変換）、お気に入り限定トグル、ソート切替（`tier` / 名前 / 勝率 / ナレッジ数）、対面チェッカー展開ボタン、レーン所属メンテナンス起動ボタン、チャンピオンカードグリッド。
  - **詳細モード（`?c=` 指定時）**: 戻るサブバー（一覧へ戻る・🎯対面チェッカー・選択チャンプ名）、`ChampionHeroBanner`（お気に入り★・ロール切替・CD表・VS比較トグル・改定履歴モーダル）、`VsComparePanel`（Split View直接比較）、`LaneTempoHud`（レーン別実戦指標・パワースパイク）、`PickGuideCard`（先出し/後出し判断）、`DetailTabsNav`（4大タブ：`BuildTab` / `MatchupTab` / `BibleTab`〔`KnowledgeCard` 含む〕 / `LibraryTab`）。
  - **モーダル群**: `MatchupPicker`（相手JGから最適ピック逆引き）、`LaneMaintenanceModal`、`ItemDictionaryModal`、`KnowledgeIngestModal`（対象チャンプ初期入力付き）、`KnowledgeDetailModal`、`RevisionHistoryModal`。
- **操作**: 検索・ロール/お気に入り絞り込み・ソート、チャンピオン選択（同時に `saveActiveMatchup({ my: id })`）、詳細4タブ切替、ビルドプリセット切替（`standard` 等）、VS敵選択、お気に入りトグル（DB即時同期）、レーン所属・アイテム翻訳辞書編集、戦術取込・知見詳細閲覧。
- **表示データ**: 静的コンパイル JSON（`src/data/champions_summary.json`, `champions_detail_map.json`, `lolalytics_lane_meta.json`）＋ `GET / PUT /api/pilot/settings`（個人設定・最新メタ）＋ `GET /api/coach/rank-benchmark`（目標CSベンチマーク）＋ オンデマンド補助API（知見詳細: `POST /api/library`〔`{ id }`〕、改定履歴: `GET /api/admin/revisions?champion=`、レーン所属一括保存: `POST /api/champions/roles`〔`{ bulk }`〕、アイテム翻訳辞書保存: `POST /api/items/dictionary`〔`{ bulk }`〕、戦術取込: `POST /api/knowledge/ingest`・`GET/POST/DELETE /api/youtube/queue`）。全表示テキストは `localizeDetailTree` で英語チャンプ名を日本語化。
- **状態管理**: URL（`c`, `t`）、`usePilotSettings`（`localStorage` ⇔ `/api/pilot/settings` 双方向同期）、`usePilotProfile`（初期ロール同期）、`useChampionDetailData`（派生計算・`currentRole`・`roleBench`）、画面内 state（`search`, `roleFilter`, `showFavoritesOnly`, `champSort`, `buildPreset`, `vsMode`, `vsEnemyId`, 各モーダル開閉）。
- **エラー / 空表示**:
  - `Suspense` フォールバック: アンバー色スピナー。
  - 存在しない `?c=` 指定時: 上部に警告バナー「指定されたチャンピオン『○○』は見つかりませんでした」＋「URLパラメータをクリア」ボタンを表示し一覧へフォールバック。
  - 通信障害（`/api/pilot/settings`・`/api/coach/rank-benchmark`）: 静的 JSON・`localStorage` キャッシュで継続表示（コンソール警告のみ）。
  - 戦術取込完了時: 右上に3.5秒間トースト通知＋`router.refresh()`。

---

#### #2 試合前ブリーフ — `/pregame`

- **実装ファイル**: `src/app/pregame/page.tsx`, `src/app/pregame/_pregame/PregameBriefClient.tsx`（補助: `pregameHelpers.ts`）
- **目的**: ローディング中の30秒で JG 対面要点・序盤クリア方針・3レーンガンク判断・今の課題を確認する JG 専用ブリーフ画面。
- **権限**: `pilot_session` Cookie 必須。
- **URLクエリ契約**:
  - `?my=<ChampId>&enemy=<ChampId>`: 対面ペアを即時反映（`useEffect` 追従）。URL未指定時は `loadActiveMatchup()`（`localStorage`）→ 既定サンプル（`JarvanIV` vs `LeeSin`）。URL書き換え同期はなし。
- **主要要素**:
  - **上部固定操作バー**: ライブ状態ドット＆ステータスバッジ（`ライブ検出済` / `対面指定表示中` / `Riot ID未登録（サンプル）` / `サンプル表示中`）、「再検出」ボタン、「手動設定」ドロワー開閉ボタン、自動検出ポーリング状態バー（30秒間隔・最終確認時刻・「自動検出を止める/再開」トグル）。
  - **役割分担＆読む順ガイド**: 30秒版と `/coach` 詳細版の切替リンク＋サンプル表示注記。
  - **今の課題**: Riot ID 登録済み時は `MissionCard`、未登録時は `InsightTipBanner`。
  - **手動設定パネル（折りたたみ）**: 自JG・敵JG `ChampSelect`＋TOP/MID/BOT（ADC+SUP）の敵味方顔ぶれ手動入力。
  - **7段ブリーフ本文**: ① 自分JG vs 敵JG ヘッダー → ② 対面の要点（最重要3点）＋「📝 あなたのメモ」（最新2件・無ければ非表示） → ③ 序盤プラン（クリア方針＋手順3つ） → ④ 3レーンガンク判断パネル（高〔狙い目〕/中〔状況次第〕/低〔危険〕/未判定） → ⑤ 敵JG警戒タイミング（インベード警戒・スパイク・主要スキル） → ⑥ 自分のビルド・ルーン要点 → ⑦ 攻略ライブラリの関連資料（最大3件・`pair`/`enemy`/`my` 段階バッジ）。
  - **最下部折りたたみ `<details>`**: ライブ自動検出用 Riot ID 設定フォーム（未登録時のみ初期展開）。
- **操作**: ライブ試合手動再検出、30秒自動ポーリング停止/再開、手動対面・レーン顔ぶれ編集、Riot ID 登録・変更、詳細コーチ・辞典・ライブラリ・外部動画への遷移。
- **表示データ**: `POST /api/admin/live-match`（Spectator-V5 ライブ試合・参加者）、`GET /api/champions/primary-roles?champions=`（ライブ参加者レーン自動割当）、`GET /api/lol/matchup-blueprint?my=&enemy=&lane=JUNGLE`（`matchup_sentinel` 対面メモ・JGクリア速度）、`GET / POST /api/coach/mission`（`MissionCard`）、`GET / PUT /api/pilot/settings`（`usePilotProfile`）、および静的辞典データ（`pregameHelpers` 純粋関数群）。
- **状態管理**: `usePilotProfile` ＋ `localStorage['coach_riot_id']`（旧キー `scout_own_riot_id` / `soloq_riot_id` フォールバック）、`saveActiveMatchup` / `loadActiveMatchup`、`loadNextMatchRule`（※`nextMatchRule` state は読込のみで未描画・`clearNextMatchRule` も未使用、第4章参照）、画面内 state（`isLiveActive`, `detectMessage`〔※未描画、第4章参照〕, `pollingEnabled`, `isTabHidden`, `myChamp`, `enemyChamp`, `laners`, `participantsMap`, `sentinelStrategy`, `clearTimes`）。
  - 自動ポーリング制御（`shouldRunPregamePolling`）: `riotIdLoaded && riotId && !isLiveActive && pollingEnabled && !isTabHidden` の間のみ 30秒間隔で `runLiveMatchScan` を実行。
- **エラー / 空表示**:
  - Riot ID 形式不正（`#` なし）: 赤字インラインエラー表示＋入力欄フォーカス。
  - 試合外 / 未検出 / API エラー: `isLiveActive = false` でサンプルまたはURL指定対面を維持し、ステータスチップ・注記を表示（※`detectMessage` に格納した詳細理由・取得エラー文言はJSX未描画、第4章参照）。
  - 関連資料0件時: 「この対面の攻略ライブラリ記事・動画は未登録です。」表示。ガンク判断データ不足時は「優先度：未判定」＋未整備データ一覧を明示し推測しない。

---

#### #3 AIコーチ・コックピット — `/coach`（タブ構成詳細）

- **実装ファイル**: `src/app/coach/page.tsx`（共通コンテキスト: `src/app/coach/riotIdContext.tsx`、3大タブ: `MatchupBlueprintCard.tsx`, `PostGameTab.tsx`, `StatsAnalyzerTab.tsx`）
- **目的**: 試合前の詳細対策・試合後の自動振り返り＆深層分析・直近成績のスタッツ分析を1画面3タブで統合する個人コーチング中枢。全機能無料・LLM処理は明示的ボタン実行。
- **権限**: `pilot_session` Cookie 必須。
- **URLクエリ契約**:
  - `?tab=blueprint|postgame|analyzer`: 3大タブ切替（既定 `blueprint`）。`router.push` で同期（`blueprint` 時は `?tab` 削除）。旧互換値 `matchup-memo`・`tempo`・`reflection` はすべて `postgame` として受理。
  - `?my=<ChampId>` / `?champion=<ChampId>`・`?enemy=<ChampId>`・`?lane=<Lane>`: 試合前タブの対面・レーン指定（`normalizeCoachLane` で `TOP/JUNGLE/MID/ADC/SUP` に正規化。未知レーンは `JUNGLE` へフォールバック）。レーン変更時、サンプル表示中であれば `DEFAULT_MATCHUP_BY_LANE` の代表対面へ自動切替。
  - `?matchId=<MatchId>`: 試合後タブ（`PostGameTab`）で初期選択する試合ID。
  - `?riotId=<Name#Tag>`: `CoachRiotIdProvider` が初回読込時に最優先で採用し、`localStorage['coach_riot_id']` へ保存。

##### `/coach` タブ階層構造図（Mermaid）

```mermaid
flowchart TD
    Coach["/coach (CoachPage + CoachRiotIdProvider)"]
    Coach --> Header["上部共通ヘッダー<br/>リンク: /mypool, /pregame, /overlay"]
    Coach --> Tabs["大タブ 3種 (?tab=)"]

    Tabs --> T1["① 試合前 (tab=blueprint / 既定)"]
    Tabs --> T2["② 試合後 (tab=postgame)<br/>※互換: matchup-memo / tempo / reflection"]
    Tabs --> T3["③ スタッツ分析 (tab=analyzer)"]

    %% タブ1: 試合前
    T1 --> T1_Brief["試合前ブリーフィング結論3カード<br/>(オブジェクト / ミッション提案 / 敵JG傾向)"]
    T1 --> T1_KC["KnowledgeCardStrip (試合前30秒・最大3件)"]
    T1 --> T1_Sel["対面セレクター + 5レーン切替 + 定番対面5プリセット"]
    T1 --> T1_Sum["対面対策サマリーカード + 対面スキル一覧"]
    T1 --> T1_Conc["結論3点 (序盤/中盤/終盤) + AIコーチ自由質問"]
    T1 --> T1_Fold["折りたたみ詳細<br/>(行動＋理由詳細 / 初動パス / 弱み・カウンター・対面メモ)"]

    %% タブ2: 試合後
    T2 --> T2_Bar["CoachRiotIdBar (対象ID＋プリセット2アカウント)"]
    T2 --> T2_Nav["読む順ナビ + KnowledgeCard(最大2件) + 30/30/40心構え"]
    T2 --> T2_1["① MissionCard (1試合1課題・次戦KC1件・気づきプール)"]
    T2 --> T2_2["② CoachReviewPanel (傾向分析ボタン・履歴20件・ひとことメモ・再生成・次戦ルールピン留め)"]
    T2 --> T2_3["③ PostGameDeepAnalyticsDashboard (直近6試合選択＋要点カード)"]
    T2 --> T2_4["④ 詳細スコア (初期折りたたみ: 0-14分レーン差 / 定石遵守)"]
    T2 --> T2_Old["⑤ 過去の自己記録履歴 (初期折りたたみ: MySoloQDashboard<br/>※現役の連敗別勝率95%CI・連敗ストッパーを内包)"]

    T2_3 --> Sub2_1["小タブ1: ⚔️ 対面・テンポ・ビルド (core)<br/>ゴールド推移・ビルド順・15分＆全体対面比較<br/>(折りたたみ: 目標ランク比較 / テンポ詳細)"]
    T2_3 --> Sub2_2["小タブ2: 🎬 ファイト・VOD・動線 (vod)<br/>FightVerification / PathMap / JgRelativeTracker / VodReviewPoints"]
    T2_3 --> Sub2_3["小タブ3: 📘 戦術バイブル (bible)<br/>※データ存在時のみ表示"]
    T2_3 --> Sub2_4["小タブ4: 📝 振り返りメモ (note)<br/>PostGameReflectionForm (タブ切替でも入力保持)"]

    %% タブ3: スタッツ分析
    T3 --> T3_Bar["CoachRiotIdBar"]
    T3 --> T3_Search["AnalyzerSearchPanel (目標ランク選択・Riot ID検索・履歴8件)"]
    T3 --> T3_Summary["総合診断サマリー + GrowthAssessmentCard + 4推移グラフ<br/>(デスの質 / オブジェクト接続率 / 対面JG別 / 視界内訳)"]
    T3 --> T3_Sub["ReportTabNav (sticky小タブ 4種)"]
    T3 --> T3_Week["WeeklyReportCard (週間サマリー)"]
    T3 --> T3_Extra["補助分析 (初期折りたたみ)<br/>次戦判定 / 曜日×時間帯ヒートマップ / ランク目標"]

    T3_Sub --> Sub3_1["1. overview: 5大レーダー＆展開4分類"]
    T3_Sub --> Sub3_2["2. champions: 上位チャンプ深掘り＆プール穴診断"]
    T3_Sub --> Sub3_3["3. session: 実測コンディション＆ティルト分析"]
    T3_Sub --> Sub3_4["4. psychology: プレイスタイル特性タイプ診断"]
```

##### 各大タブの要素・操作・表示データ・状態管理・エラー/空表示

| タブ | 主要要素・操作 | 表示データ（API） | 状態管理・エラー / 空表示 |
| :--- | :--- | :--- | :--- |
| **共通ヘッダー ＆ `CoachRiotIdBar`** | `/mypool`・`/pregame`・`/overlay` 直通ボタン。`postgame`/`analyzer` 上部に `CoachRiotIdBar`（現在ID表示・プリセット2件 `Kazurin#4036 (ランク＋ノーマル)` / `Kazu#4036 (ノーマル)`・`ID変更` インライン編集）。 | — | `CoachRiotIdContext`（URL `?riotId=` 優先 → `localStorage['coach_riot_id']` → 旧キーフォールバック）。未登録時は編集欄を自動展開。 |
| **① 試合前 (`blueprint`)** | 結論3カード（※ミッション提案の `recentMetrics` は空配列固定、第4章参照）、Knowledge Card 最大3件（`queryPreGameCards`）、自/敵 `ChampSelect`、5レーン切替（`TOP`/`JUNGLE`/`MID`/`ADC`/`SUP`）、定番対面5プリセット、辞典比較リンク、対面対策サマリー、対面スキル一覧、結論3点、`CoachFreeQuestionCard`（AI自由質問・ボタン実行）、折りたたみ詳細（行動＋理由・`EarlyJunglePathingCard`・弱み/カウンター/対面メモ）。 | `GET /api/lol/matchup-blueprint?my=&enemy=&lane=`、`POST /api/coach/ask`（`CoachFreeQuestionCard`・ボタン押下時のみ）、`localStorage['pilot_knowledge_cards_v1']`。 | 画面内 state（`myChamp`, `enemyChamp`, `lane`, `isSampleView`, `showAllWeakness`）。レースコンディション防止（返却チャンプ一致時のみ反映）。初回読込時はスケルトン表示、データ欠損項目は「データなし」「周回速度データなし」明記。 |
| **② 試合後 (`postgame`)** | **未登録時**: インライン Riot ID 登録フォーム＋「サンプル表示（`SampleSummoner#JP1`）」切替＋機能案内3カード。<br/>**登録済時**: 読む順アンカーナビ、Knowledge Card 最大2件（1クリック評価付き）、30/30/40心構え、**① `MissionCard`**（現課題・達成履歴・前後効果測定・スキップ・次戦KC1件）、**② `CoachReviewPanel`**（傾向分析ボタン・履歴20件〔最新1件初期展開〕・次戦ルール1タップピン留め・動画復習リンク・単試合再生成・ひとことメモ追記）、**③ `PostGameDeepAnalyticsDashboard`**（直近6試合選択・事故マッチ検知・要点カード〔AI振り返り＋What-If最大3分岐点＋キル後オブジェクト接続率＋オブジェクト争奪可否＋15分味方デス〕・**4小タブ `core`/`vod`/`bible`/`note`**）、**④ 折りたたみ詳細スコア**（`LaneDiffCard`/`TacticScoreCard`）、**⑤ 折りたたみ旧自己記録**（`MySoloQDashboard`：連敗別勝率95%CI・連敗ストッパー・過去メモ）。 | `GET / POST /api/coach/mission`、`POST /api/coach/reviews`（`history`/`trends`/`regenerate`）、`GET / POST /api/soloq/reflections`、`GET /api/lol/postgame-deep-analytics`、`GET /api/soloq/loss-streak`、`POST /api/soloq/recent-matches`、および展開時のみ `GET /api/lol/lane-diff?riotId=&matchId=`（`LaneDiffCard`）・`GET /api/lol/tactic-verify?riotId=&matchId=`（`TacticScoreCard`）。 | `key={activeRiotId}` でID変更時に子ツリーを完全再マウント。`note` 小タブは `hidden` クラス制御でタブ切替時の入力消失を防止。自動振り返り行から「深層分析・VOD検証を見る」押下時は `vodFocusToken` で `vod` 小タブへ自動切替＆スクロール。通信失敗・0件時は各カード単位でエラー＋再読み込み／未登録案内を表示。 |
| **③ スタッツ分析 (`analyzer`)** | `AnalyzerSearchPanel`（目標ランク既定 `Emerald IV`・Riot ID検索・直近検索履歴8件）、`WelcomeGuide`（未解析時）、総合診断サマリー（強み・ボトルネック・次にやること・30/30/40心構え）、`GrowthAssessmentCard`（直近10戦 vs 前10戦効果量・オブジェクト接続率）、4推移グラフ（デスの質・オブジェクト接続率・対面JG別勝率・視界内訳）、**sticky `ReportTabNav`（4小タブ `overview`/`champions`/`session`/`psychology`）**、`ReportHeader`・`TargetGapCard`、`WeeklyReportCard`、折りたたみ補助分析（次戦判定・曜日×時間帯ヒートマップ・ランク目標）。 | `POST /api/analyzer/deep-intel`（保存済み Riot ID があれば初期表示時に自動1回実行）、`GET /api/coach/weekly-report?summoner=`（`WeeklyReportCard`）、および補助分析展開時に `GET /api/coach/play-recommendation?riotId=`（`PlayRecommendationCard`）・`GET /api/soloq/heatmap?riotId=`＆`POST /api/soloq/history-sync`（`TimingHeatmapCard`）・`GET / POST /api/coach/target-tier`＆`POST /api/coach/goal`（`RankGoalCard`）。 | `localStorage['lol_analyzer_recent_searches']`、画面内 state（`targetTier`, `activeTab`, `selectedChampId`, `showExtras`、`autoRanForId` ref）。HTTP 504/408・JSONパース失敗時はタイムアウト再試行案内をエラーバナー表示。データ未充足グラフは「データなし」バッジ表示。 |

---

#### #4 マイプール対策 — `/mypool`

- **実装ファイル**: `src/app/mypool/page.tsx`, `src/app/mypool/_mypool/MyPoolCountersClient.tsx`
- **目的**: 自分のメインJGプール（固定6体または辞典お気に入り連動最大12体）の苦手対面トップ3（Lolalytics Emerald+ 勝率50.0%未満・80戦以上）に個人戦績・対面メモ・本人のメモを重ねて対策確認する。
- **権限**: `pilot_session` Cookie 必須。
- **URLクエリ契約**: なし（画面内リンクは `/pregame?my=&enemy=`、`/coach?my=&enemy=&lane=JUNGLE`、`/?c=` を生成）。
- **主要要素**:
  - ヘッダー（プール切替ボタン：`JG 固定6体` vs `⭐ 辞典のお気に入り連動`〔お気に入り1件以上時のみ表示〕、`/pregame`・`/coach` 直通ボタン、「更新」ボタン）。
  - 統計ソース＆現在対象 Riot ID バー。
  - **sticky クイックジャンプバー**（各対象チャンプのアンカー `#pool-<id>` へページ内移動）。
  - チャンピオン別セクション（苦手対面トップ3カード：敵JGアイコン・勝率・試合数・個人戦績〔ソロ/フレックス/ノーマル別〕・対策要点・📝あなたのメモ・`/pregame` および `/coach` 導線）。
  - 最下部: 個人戦績対象 Riot ID 登録・変更フォーム。
- **操作**: プールモード切替、データ手動更新、アンカージャンプ、Riot ID 登録/変更（`localStorage['coach_riot_id']`＋`saveProfile` 共通保存）、各対面からの詳細遷移。
- **表示データ**: `GET /api/mypool/counters?summoner=&champions=`（Lolalytics統計・`matchup_sentinel`・`coach_analyses` 集計）、DataDragon アイコン。
- **状態管理**: `usePilotSettings`（`favorites`）、`usePilotProfile`（`riotId`, `poolMode`, `onboardedAt`）、`localStorage['coach_riot_id']`、画面内 state（`poolMode`〔※条件により `useEffect` で強制上書きされる不具合疑いあり、第4章参照〕, `data`, `loading`, `error`）。
- **エラー / 空表示**:
  - 初回読込中: 中央ローディング文言。API失敗時: 赤枠エラーバナー。
  - Riot ID 未登録/対戦なし: 個人戦績枠を1行コンパクト表示（「ID未登録」/「対戦記録なし」）。
  - 苦手対面0件または Lolalytics データ不足時: 辞典詳細（`/?c=`）への案内バーを表示。3体未満時は該当件数のみ表示する注記を追加。対面メモ未登録時は「データ不足（対面メモ未登録）」。

---

#### #5 レーン攻略バイブル — `/lane-guides`

- **実装ファイル**: `src/app/lane-guides/page.tsx`（補助: `src/app/lane-guides/_parts/LaneGuideOptimizeModal.tsx`）
- **目的**: 6区分（`COMMON`/`TOP`/`JG`/`MID`/`ADC`/`SUP`）のロール別原則・マクロ攻略書を章別アコーディオンで閲覧・検索し、必要に応じてAI最適化・再構築を実行する。
- **権限**: `pilot_session` Cookie 必須。
- **URLクエリ契約**:
  - `?lane=<COMMON|TOP|JG|MID|ADC|SUP>`: 初期表示レーン（大文字正規化、未指定時は `JG` 既定）。レーン切替時は `window.history.replaceState` で `?lane=` を双方向同期。
- **主要要素**:
  - 上部レーンセレクターバー（各ロールボタン＋正本173体基準の対象チャンピオン数バッジ＋全章数・統合ソース件数）。
  - 左カラム（PC `lg` 以上 sticky）：章ナビゲーション（TOC・単章フィルタ切替）、関連リソースリンク（`/library?tab=all&lane=...`, `/coach?lane=...`）。
  - 右カラム：ガイドヘッダー（更新日・全章展開/第1章のみ戻すトグル・章内キーワード検索バー）、章別アコーディオンカード一覧（同一章番号/タイトル重複統合、`※該当言及なし`/`情報不足` 行の自動省略＆省略件数バッジ、初期は第1章のみ展開）、最下部折りたたみ管理操作（`LaneGuideOptimizeModal` 起動）、末尾の深掘りフッター。
- **操作**: レーン切替、目次クリック・章フィルタ、章内検索、個別/一括アコーディオン開閉、AIガイド最適化モーダル実行、ライブラリ・AIコーチ遷移。
- **表示データ**: `GET /api/lane-guides`（`lane_guides` テーブル6区分・対象チャンプ数）、最適化モーダル時は `POST /api/lane-guides/optimize`（`action: "preview" | "apply"`）。
- **状態管理**: URL `?lane=`、画面内 state（`guides`, `lanes`, `activeLane`, `activeSectionFilter`, `chapterQuery`, `openChapterIds`, `isOptimizeModalOpen`）。検索語入力中は一致章を自動展開。
- **エラー / 空表示**:
  - 読込中: スピナー＋「レーン攻略バイブルを読み込み中...」。
  - API取得失敗時: 赤枠エラーカード＋「再試行」ボタン。
  - ガイド未作成時: 「このレーンの攻略バイブルはまだ作成されていません。」。
  - 章内検索0件時: 一致なし案内＋「検索をリセット」ボタン。章本文が該当なしのみの場合は省略件数付きで未蓄積案内。

---

#### #6 攻略ライブラリ — `/library`

- **実装ファイル**: `src/app/library/page.tsx`（補助: `DailyDigestCard.tsx`, `src/app/library/_library/*`）
- **目的**: YouTube・X・コーチングノートから収集・構造化した戦術知見アーカイブをカテゴリ・レーン・対面・チャンネル・キーワードで検索・閲覧・論理削除管理する。
- **権限**: `pilot_session` Cookie 必須。
- **URLクエリ契約**:
  - `?q=<キーワード>`: 検索欄初期値＆初回検索。
  - `?id=<記事ID>` / `?article=<記事ID>`: 記事詳細モーダルを自動表示。
  - `?src=<元動画URL>`: `GET /api/library?source=...&category=all&limit=1` で該当記事を検索し詳細モーダルを自動表示。
  - `?lane=<ALL|TOP|JG|MID|ADC|SUP|COMMON>`: 初期レーン（既定 `JG`）。
  - `?matchup=1|true`: 対面(VS)記事のみトグル初期ON。
  - `?channel=<チャンネル名>`: state 初期値にはセットされるが初回 `fetchArticles` 呼び出しに空文字が渡される実装（※第4章）。URL書き換え同期なし。
- **主要要素**:
  - `DailyDigestCard`（前日JST既定の解析ダイジェスト。未生成時は `null` で非表示、日付変更で過去分閲覧可）。
  - `LibraryControls`（カテゴリタブ `🎮 LoL戦術アーカイブ` / `💡 AI・一般ナレッジ`、検索フォーム、LoL時のみレーン7区分ピル＋`対面(VS)記事のみ` トグル、チャンネル選択、並び替え5種〔取り込み順・動画公開順・文字数順・古い順・五十音順〕）。
  - 記事カードグリッド（1〜3列、初期20件＋「さらに読み込む」ボタン）＋全件表示完了フッター。
  - `ArticleDetailModal`（本文表示・全文コピー・論理削除 `confirm` 付き）＋下部固定トースト（「元に戻す」復元ボタン付き）。
- **操作**: カテゴリ/レーン/対面/チャンネル/ソート切替、キーワード検索、追加読み込み、記事詳細閲覧・コピー・論理削除・復元、ダイジェスト日付切替＆開閉。
- **表示データ**: `GET /api/library`（最大3回リトライ付き一覧取得、`limit=20`）、`POST /api/library`（単一詳細）、`DELETE /api/library`（論理削除）、`PATCH /api/library`（復元）、`GET /api/digest?date=`。
- **状態管理**: 画面内 state（フィルタ群・`articles`・`totalCount`・`counts`・`laneCounts`・`selectedId`・`detailArticle`・`notice`）。カテゴリ切替時はチャンネル・レーン(`ALL`)・対面トグルを自動リセット。
- **エラー / 空表示**:
  - 一覧読込中: スピナー。取得失敗時（3回リトライ後）: 赤枠エラーカード＋「再試行」ボタン。
  - 該当0件時: 「条件に一致する攻略知見が見つかりませんでした（0件）」＋「絞り込み条件をリセット」ボタン。
  - 記事詳細取得失敗時: モーダル内エラー＋リトライボタン。削除・復元失敗時は下部トーストに赤色表示。

---

#### #7 note下書きファクトリー — `/note`

- **実装ファイル**: `src/app/note/page.tsx`
- **目的**: 実戦データ・解析知見から作成した note 記事下書きと X 拡散スレッドをプレビュー・ワンタップコピーし、公開前チェックリストと公開ステータスを管理する。
- **権限**: `pilot_session` Cookie 必須。
- **URLクエリ契約**: なし。
- **主要要素**:
  - **スマホ上部コントロールバー（`lg` 未満 sticky）**: カテゴリ4ピル（すべて / 自己紹介 / 無料攻略 / 有料マクロ）、Xスレッドタブ時はスレッド切替ピル、記事ドロップダウン選択、全文コピーボタン。
  - **PC左サイドバー（`lg` 以上 sticky）**: カテゴリ4ボタン＋下書きカード一覧（文字数・有料/公開済/Xスレッドバッジ）。
  - **右メインエリア**: PC上部固定アクションバー（選択中タイトル・全文コピー）、`note本文` / `X拡散スレッド` 切替タブ。
    - **`note本文` タブ**: メタ情報カード（公開/下書きバッジ・文字数・タイトル32文字チェック・パッチ・対象ランク・有料価格・公開URL直リンク）、折りたたみ2パネル（① **公開前チェックリスト**〔32文字検証・王道/読者層別ハッシュタグ個別/一括コピー・サムネ/ペースト確認チェック〕、② **公開ステータス・データ記録**〔公開トグル・公開URL・スキ数・PV数・所感メモ〕）、目次アコーディオン、独自 Markdown リーダー（`<!-- PAID_BOUNDARY_HERE -->` 有料境界線ボックス対応）、下部コピーバー。
    - **`X拡散スレッド` タブ**: 全ポスト一括コピー、スレッド切替バー、運用注意カード（4ポスト目にURL配置案内）、ポスト別カード（140文字判定・CTAハイライト・個別コピー・添付推奨画像プレビュー）。
- **操作**: カテゴリ絞り込み、記事選択、`note本文`/`X拡散スレッド` 切替、全文/単ポスト/全スレッド/タグコピー、公開前チェック、公開ステータス・実績メモ入力。
- **表示データ**: 静的バンドル JSON（`src/data/note_drafts.json`, `src/data/note_threads.json`）を即時描画し、マウント後に `GET /api/note` で SWR 差分更新。
- **状態管理**: `localStorage['sovereign_note_publish_status']`（フロントマター `status: published` を自動補完しつつ旧ダミー既定値を自動クリア）、画面内 state（`drafts`, `selectedId`, `selectedCategory`, `viewTab`, `showChecklist`, `showPublishPanel`, `checklistChecks`）。
- **エラー / 空表示**:
  - `/api/note` 取得失敗時: 静的JSONフォールバックで透過的に継続表示（警告ログのみ）。
  - ドラフト0件時: `02_FACTORY/01_DRAFTS/note/` 配置案内の空カード。
  - 選択中ドラフトにXスレッド未作成時: 空カード＋作成済みスレッド一覧への切替ボタン群。

---

#### #8 インゲームHUD（オーバーレイ） — `/overlay`

- **実装ファイル**: `src/app/overlay/page.tsx`（補助: `src/app/overlay/_overlay/EnemyJgTrackerCard.tsx`）
- **目的**: LoL 試合中に OBS / Overwolf / サブモニタ等へ透過表示するリアルタイム戦術HUD。`GlobalNavbar` は非表示。
- **権限**: `pilot_session` Cookie 必須。
- **URLクエリ契約**: なし。
- **主要要素**:
  - **試合外（`!data.inGame`）待機画面**: `/coach`・`/` 戻りリンク、接続状態インジケータ（試合中/試合待機/未接続の色点凡例）、「試合中の表示プレビュー（サンプル）を見る」トグル、辞典トップへ戻るボタン。
  - **試合中（`data.inGame`）透過HUD**:
    - **上部中央タクティカルバー**: 自チャンプ・Lv・KDA、試合時間、CS/分、視界/分、対面CS差、所持G＆1コア残額（3,100G基準）、**今日の1行ミッション**（`buildOverlayMissionLine`：優先順位 `pinnedCard.actionTrigger > coach_missions.action_rule > nextRule.actionRule`・最大60文字・空時非表示）、位置/文字サイズ切替ボタン（※反映未実装、第4章参照）。
    - **上部補助バッジ**: 次戦ルール（緑バッジ）、戦況RAGヒント（`getLiveTacticalInsight`）、リアルタイムペース1行バー。
    - **左上パネル**: 全レーン主導権＆パワースパイク HUD（`calculateLanePriority`・全体方針1行）。
    - **右上パネル**: 対面の傾向（`HabitRadar` 実測カウントダウン＆プログレスバー、実測なし時は10分未満定石タイマーのみ表示）、`M` キー／ボタンで極小ピル型ミニモード（`compact`）切替、オブジェクト（ドラゴン/バロン）カウントダウン・自分F（300秒手動）・ワード最短（90秒手動）・ミッション達成率バー、`EnemyJgTrackerCard`（敵JG手動CD・目撃ログ）。
- **操作**: `M` キーまたはアイコンでミニモード切替、自分F/ワード最短手動タイマー開始・リセット、敵JGトラッカー操作、試合外時のサンプルプレビュー開閉・戻り遷移。
- **表示データ**: `GET /api/overlay/live-client-data`（1秒ポーリング・`document.hidden` 時停止、可視復帰時即取得）、`POST /api/overlay/heartbeat`（10秒間隔送信）、試合中初回のみ `GET /api/coach/mission?riotId=`・`GET /api/lol/habit-radar?riotId=&count=5`、および `localStorage`＋クラウド同期（`nextMatchRule`, `pilot_knowledge_cards_v1`）。
- **状態管理**: 画面内 state（`data`, `compact`, `showSamplePreview`, `nextRule`, `missionLedger`, `pinnedMissionCard`, `habit`, `connError`, `flashEndGameTimeSec`, `wardEndGameTimeSec`, `hudPosition`, `hudScale`）＋ `dataRef` / `missionFetchedForRef`。
- **エラー / 空表示**:
  - サーバー接続不可 / HTTPエラー時: 待機画面で赤点「接続エラー」と自動再接続試行中メッセージを表示。
  - 対面癖データなし時: 推測数値を出さず定石タイマー（10分以降は視界スコア＋マクロ案内）のみ表示。オブジェクト/ミッションデータなし時は「データなし」または「手動計測」表示。

---

#### #9 クイック投函（Share Target） — `/share-target`

- **実装ファイル**: `src/app/share-target/page.tsx`
- **目的**: スマホ PWA の `share_target` および PC ブックマークレットから YouTube 動画URL・プレイリスト動画ID群を受信し、ワンアクションで解析キューへ登録する受け口画面。
- **権限**: `pilot_session` Cookie 必須。
- **URLクエリ契約**:
  - 一括モード: `?ids=<id1,id2,...>&title=<プレイリスト名>&popup=1`（`ids` が存在すれば単体より優先）。
  - 単体モード: `?url=<URL>&text=<共有本文>&title=<タイトル>&popup=1`（`url`＋`text` から最初の `https?://` を正規表現抽出）。
  - `?popup=1`: PCブックマークレット小窓モード。成功後に自動クローズ（単体1.5秒・一括3秒）。未指定時は単体成功後のみ2.2秒で `/library` へ自動遷移（一括登録時は文言に反して自動遷移しない※第4章）。
- **主要要素**: ヘッダー、状態別ビュー（`processing` ローダー / `success` 完了表示＋今すぐ `/library` リンク / `idle`・`error` 手動URL入力フォーム＋エラー枠＋`/` 戻るリンク）。
- **操作**: 画面表示時の自動POST登録、URL未検出/エラー時の手動URL入力＆再送信、`/library`・`/` 遷移。
- **表示データ**: `POST /api/youtube/queue`（単体 `{ url, title }` / 一括 `{ videoIds, source }`）の応答メッセージ。
- **状態管理**: 画面内 state（`status: 'idle'|'processing'|'success'|'error'`, `message`, `manualUrl`, `detectedTitle`）。
- **エラー / 空表示**: URL抽出失敗時は `idle` で手動入力フォームを表示。API失敗・通信エラー時は赤枠エラー表示＋失敗URLを入力欄に復元して再試行可能。

---

#### #10 ログイン — `/login`

- **実装ファイル**: `src/app/login/page.tsx`
- **目的**: 合言葉によるオーナー認証を行い、30日有効の署名付きセッションCookie（`pilot_session`）を発行して元の画面へ遷移させる。`GlobalNavbar` は非表示。
- **権限**: 公開（`src/proxy.ts` の `matcher` 除外対象）。ただし `POST /api/auth/login` は IP 単位15分10回のレート制限・フェイルクローズ（DB障害時503）・失敗時800ms遅延を適用。
- **URLクエリ契約**:
  - `?next=<相対パス>`: ログイン成功後の遷移先。`safeNext()` で `/` 始まりかつ `//`・`/\` で始まらない同一サイト相対パスのみ許可し、不正値・未指定時は `/` へフォールバック。
- **主要要素**: 合言葉パスワード入力欄（`autoFocus`, `autoComplete="current-password"`）、エラー枠、ログイン送信ボタン、コミュニティ案内注記。
- **操作**: 合言葉入力・送信。成功時は Cookie 確実反映のため `window.location.href` でフルリロード遷移。
- **表示データ**: `POST /api/auth/login` の結果（エラー時のみメッセージ表示）。
- **状態管理**: 画面内 state（`token`, `loading`, `error`）。
- **エラー / 空表示**: 空入力時は送信ボタン無効化。認証失敗（401）・レート超過（429）・DB障害（503）・通信エラー時は赤枠エラーバナーを表示し再入力可能。

---

### 3.2 管理系画面（5画面）

全5画面とも共通の `AdminNavHeader` を上部に配置し、`src/proxy.ts` により `pilot_session` Cookie 必須で保護される。

---

#### #11 運用ダッシュボード — `/admin/dashboard`

- **実装ファイル**: `src/app/admin/dashboard/page.tsx`（共通部品: `AdminNavHeader.tsx`, `../youtube/WorkerStatusPanel.tsx`）
- **目的**: PCワーカー・クラウドワーカー・完全自動化3ループ・辞典鮮度・ロール別カバー率・要対応タスクをDB実測値のみで監視し、障害からの即時復旧を行う運用コックピット。
- **権限**: `pilot_session` Cookie 必須。
- **URLクエリ契約**: なし。
- **主要要素**:
  - `AdminNavHeader`＋手動「更新（最終取得からの経過時間表示）」ボタン（※サブタイトル・折りたたみ見出しに旧ポータル文言が残存、第4章参照）。
  - **システム総合ヘルススコア（100点満点）**: 4項目（タスク実績25＋要対応アラート25＋辞典の鮮度25＋戦術ライブラリ25）の厳密合計、4段階判定（OPTIMAL 90+ / HEALTHY 70+ / ATTENTION 50+ / CRITICAL <50）、内訳プログレスバー、重要3ショートカット（`/admin/review` 未承認件数バッジ・`/admin/youtube` エラー件数バッジ・`/admin/dict-maintenance` 要更新件数バッジ）。
  - **要対応カード**: 失敗タスク一覧（タスク種別日本語名・エラー要約バッジ・詳細160字）＋「失敗タスクを再実行（N件）」一括リトライボタン、YouTubeエラー・未承認記事・辞典要更新への直行リンク。
  - **運用詳細（初期折りたたみ `<details>`）**: `WorkerStatusPanel`（PCワーカー死活・処理中ライブ監視・手動タスク起動。※HTML `<details>` 配下のため折りたたみ開閉に関係なく初期表示時から常時マウント）、クラウドワーカー＆24hタスク実績（`hud_heartbeat` は2分以内LIVE・他は48h以内判定）、完全自動化3ループ監視（Loop A 優先度別キュー / Loop B 敗因自動スカウト / Loop C 自己修復）、ナレッジ＆辞典件数（異常行警告含む）＋ロール別戦術カバー率（TOP/JG/MID/BOT/SUP 5列）。
- **操作**: 手動更新、失敗タスク一括再起票（`confirm` 確認付き）、PCワーカーパネルからの個別タスク起動/リトライ、詳細折りたたみ開閉、各管理画面への直行遷移。
- **表示データ**: `GET /api/admin/ops-dashboard`（60秒可視時ポーリング `useVisiblePolling`）、`POST /api/admin/tasks/retry-all`、および `<details>` 内の `WorkerStatusPanel` 経由で `GET /api/youtube/worker-status`（初期表示時から常時マウントされ、折りたたみ開閉に関係なく初回読込＋30秒可視時ポーリングを実行）。
- **状態管理**: 画面内 state（`stats`, `error`, `loading`, `retrying`, `retryMessage`）。
- **エラー / 空表示**:
  - API取得失敗時: 上部に赤枠エラーバナー。
  - 要対応0件時: 緑枠「要対応のタスクはありません（Gemini利用枠切れ等、時間で解消する失敗は除外しています）」。
  - クラウドワーカー記録なし時は案内テキスト、Loop B 直近スカウトなし時は待機中表示。

---

#### #12 辞典ヘルス監査センター — `/admin/dict-health`

- **実装ファイル**: `src/app/admin/dict-health/page.tsx`
- **目的**: 正本173体基準で全チャンピオン辞典の鮮度（現行パッチ・内容充足・人間検証状態）を監査し、優先確認・確認済みトグル・AI再リサーチ起票・編集画面遷移を行う。
- **権限**: `pilot_session` Cookie 必須。
- **URLクエリ契約**:
  - `?q=<検索語>`, `?status=ALL|verified|ai_generated|stale`, `?open=<ChampId>`: 初回読込で復元し、変更時は `router.replace` で双方向同期（通知からの直行リンクやリロード復元に対応）。
- **主要要素**:
  - `AdminNavHeader`＋「最新化」ボタン、4秒自動消滅トースト。
  - **状態サマリー4カード**: 現行パッチ、🟢 実戦・確認済み、🟡 AI最新生成（未確認）、🔴 要対応（旧パッチ/空）。後ろ3カードはクリックでフィルタトグル。
  - **DB不整合・異常レコード警告バナー**: 正本173体外の行が存在する場合のみ赤枠で異常レコード名・DB生総数を警告表示。
  - **最優先確認・更新推奨トップ10**: チップクリックで対象チャンプに絞り込み＋行アコーディオン展開＋テーブルへ自動スクロール、チェックボタンで即時確認済み化。
  - **検索＆ステータスフィルタバー**＋**全チャンピオン一覧テーブル**: 行クリックで行内アコーディオン `ChampDetailPanel` を展開（8項目＋出典を別画面移動なしで閲覧）、アクション列（確認済み/取消トグル・AI再リサーチ起票・`/admin/dict-maintenance?c=` 編集・`/?c=` 辞典確認）。
- **操作**: 検索・状態フィルタ、行内アコーディオン展開、確認済み/取消（オプティミスティック更新＋`confirm` 確認）、AI再リサーチ起票（`confirm` 確認）、編集・辞典詳細遷移。
- **表示データ**: `GET /api/admin/dict-health`、行展開時に `GET /api/admin/dict-health/detail?champion=`、操作時に `POST /api/admin/dict-health/verify`（`verify`/`unverify`/`enqueue_update`）。
- **状態管理**: URL双方向同期（`search`, `statusFilter`, `openChamp`）、画面内 state（`data`, `loading`, `actionLoading`, `message`）。
- **エラー / 空表示**:
  - 読込中: テーブル内スピナー。該当0件時: 「該当するチャンピオンが見つかりません」。
  - `ChampDetailPanel` で全項目空時: 「⚠️ 中身が空です。『AI再リサーチ』か『編集』で埋めてください。」。
  - API失敗時: トースト赤色通知（オプティミスティック更新後はサーバー再取得でロールバック整合）。

---

#### #13 チャンピオン教本の編集 — `/admin/dict-maintenance`

- **実装ファイル**: `src/app/admin/dict-maintenance/page.tsx`
- **目的**: 全173体の統合マスター教本（`enemy=GLOBAL`）・所属レーン/メインロール・基本戦術事実（強み/弱み/カウンター/BAN）の直接編集と、`knowledge_revisions` による改定履歴ロールバックを行う。
- **権限**: `pilot_session` Cookie 必須。
- **URLクエリ契約**:
  - `?c=<ChampId>`: 選択チャンピオン（既定 `Viego`）。サイドバー選択時に `router.push('/admin/dict-maintenance?c=...')` で更新。内部4タブはURL非同期。
- **主要要素**:
  - `AdminNavHeader`＋「辞典メインへ戻る（未保存確認付き）」。
  - **左サイドバー（sticky）**: チャンプ検索バー＋全173体スクロールリスト。
  - **右メイン編集エリア**: 選択チャンプヘッダー（`● 未保存の変更あり` バッジ・`辞典で開く` リンク）、読み込み中/読込失敗/保存成功/保存エラーバナー、**編集4タブ**:
    1. `👑 統合マスター教本` (`global`): タイトル＋Markdown全文テキストエリア（文字数表示）＋DB保存。
    2. `🛠️ 所属レーン設定` (`roles`): 5ロール（`TOP`/`JG`/`MID`/`ADC`/`SUP`）トグル（最低1ロール維持）＋「メイン化」先頭移動＋DB保存。
    3. `📋 強み・弱み・BAN` (`facts`): 4テキストエリア（改行区切りパース）＋保存。
    4. `📜 改定履歴` (`history`): 過去リビジョン一覧＋「復元する」ボタン。
- **操作**: チャンピオン切替（未保存時は `confirm` 警告）、各タブの編集・保存、ロールバック実行（`confirm` 確認）、ブラウザ離脱時 `beforeunload` 保護。
- **表示データ**: 静的 `champions_summary.json`（一覧）、`GET /api/admin/dict-maintenance?champion=`（読込）、`POST /api/admin/dict-maintenance`（`save_global` / `save_facts` / `rollback`）、**`POST /api/champions/roles`**（ロールタブ専用保存）。
- **状態管理**: `savedSnapshot` vs `currentSnapshot` による `isDirty` 判定、`canSave = !loading && loadSuccess && !loadError`（読込失敗時の誤上書き保存ロック）、画面内 state（`activeTab`, 各フォーム値, `revisions`, `saveSuccess`, `saveError`）。
- **エラー / 空表示**:
  - 読込失敗時: 赤枠バナー＋「再試行」ボタンを表示し、全保存ボタンを無効化（既存データ破壊防止）。
  - 保存・復元エラー時: 5秒間赤枠エラーバナー表示。
  - 改定履歴0件時: 「まだ改定履歴がありません」空カード表示。

---

#### #14 生成記事の承認 ＆ 教本統合 — `/admin/review`

- **実装ファイル**: `src/app/admin/review/page.tsx`（補助: `src/app/admin/review/_review/*`）
- **目的**: YouTube解析等で生成された未承認知見を審査・修正・分解・再解析比較し、チャンピオン辞典・レーン攻略バイブル・対面DBへ安全に統合する審査ワークベンチ。
- **権限**: `pilot_session` Cookie 必須。
- **URLクエリ契約**: なし（全フィルタ・ソート・表示件数は画面内 state 管理）。
- **主要要素**:
  - `AdminNavHeader`（右上に `/lane-guides` 別タブリンク）。
  - 滞留サマリー・3区分内訳（初期折りたたみ `<details>`・`ReviewBacklogSummary`：チャンプ別グルーピングトグル付き）。
  - `RecentAutoApprovedPanel`（最近の自動承認履歴と1クリック取消ロールバック）。
  - `ReviewControlBar`（種別・チャンネル・レーン・品質/チャンプ確定状態フィルタ、300msデバウンス検索、ソート、再読込、⚡オートパス一括自動承認ボタン）。
  - **一括操作バー＆操作ガイドポップアップ**: 表示中全選択（最大200件・重複除外注記）、🎯チャンプ確定のみ全選択、カード一括開閉トグル、操作ガイド＆凡例ポップアップ、選択中アクション（一括承認〔複数チャンプ自動分解連動〕・一括再解析・一括却下）。
  - **記事カード一覧（`ReviewItemCard`）**: デフォルト詳細展開、`FOCUS` 枠によるキーボード操作対応、50件ずつの「さらに50件読み込む」フッター。
  - **4つのモーダル**: `PreviewModal`（4タブ `facts`/`strategy`/`lane`/`matchup`＋文単位の宛先振分 `champion`/`lane`/`skip`）、`DecomposeModal`（複数チャンプ分解）、`ReanalyzeModal`（再解析依頼）、`CompareModal`（新旧再解析比較）。
- **操作**:
  - マウス操作: 個別承認・プレビュー確認承認・却下・分解・再解析・新旧比較/破棄・一括操作・オートパス（事前 `dryRun` 確認→30件バッチ実行）。
  - **キーボード操作（フォーム入力外で有効）**: `J`/`K`（上下移動）、`Space`（選択トグル）、`P`/`Enter`（プレビュー）、`A`（確認付き承認）、`X`（却下）、`D`（分解）、`E`（詳細開閉）、`Esc`（モーダル閉じる）。
- **表示データ**: `GET /api/knowledge/review`（一覧・件数集計・チャンプ名簿）、`POST /api/knowledge/review`（`approve` / `reject` / `preview` / `auto_pass` / `rollback_auto` / `decompose_preview` / `decompose_save` / `decompose_auto` / `reanalyze` / `discard_reanalysis`）。
- **状態管理**: 画面内 state（フィルタ群・`items`・`edits`・`selected`・`collapsedDetails`・`focusedIndex`・各モーダル状態）。承認/却下/再解析は楽観的消去＋失敗時自動リロードで復元。再解析タスク進行中（`pending`/`running`）がある場合のみ60秒可視時ポーリング（`useVisiblePolling`）でサイレント更新（編集中テキストは保持）。
- **エラー / 空表示**:
  - 読込中: アンバー枠パルス表示。フィルタ一致0件時: 「現在のフィルター条件に一致する記事はありません」。
  - `401` セッション切れ検知時: エラー表示後1.2秒で `/login?next=/admin/review` へ自動リダイレクト。
  - API失敗時は上部赤枠メッセージ（7秒自動消滅）およびモーダル内エラー表示。

---

#### #15 YouTube動画解析センター — `/admin/youtube`

- **実装ファイル**: `src/app/admin/youtube/page.tsx`（補助: `WorkerStatusPanel.tsx`, `ChampionScoutPanel.tsx`, `DeepDivePanel.tsx`, `BookmarkletPanel.tsx`, `QueueTab.tsx`, `WatchTab.tsx`）
- **目的**: 知識吸収の本命である VOD 解析の運用ハブ。PCエッジワーカーの監視、未開拓チャンピオン動画の優先スカウト、3観点深掘り解析、および解析キュー・監視チャンネル・監視プレイリストの一元管理を行う。
- **権限**: `pilot_session` Cookie 必須。
- **URLクエリ契約**:
  - `?tab=queue|channel|playlist`: 初期・変更追従タブ選択（既定 `queue`）。タブボタン押下によるURL書き換え同期は未実装（※第4章）。
- **主要要素**:
  - `AdminNavHeader`。
  - **上部3常設パネル**:
    1. `WorkerStatusPanel`: PCワーカー死活・現在処理中動画/タスク・24h完了/失敗件数・失敗一括リトライ・手動タスク起動（YouTube巡回 / 辞典合成）。
    2. `ChampionScoutPanel`: 記事0本チャンピオンのロール別統計＆折りたたみ展開、個別2本スカウト（`priority: high`）・ロール別一括補給。
    3. `DeepDivePanel`: 1本動画の対面/マクロ/ビルド3観点深掘り解析リクエストフォーム＋直近5件ステータス一覧。
  - **下部3タブ**:
    1. **解析キュー (`queue`)**: `BookmarkletPanel`（PCワンクリック投函ガイド）＋ `QueueTab`（URL手動追加、6状態フィルタ〔全件/解析待ち/エラー/保留/完了/クローズ済み〕、チャンネル絞込、ソート2種〔追加順/公開順〕、キーワード検索、優先度高/中/低サイクル、個別再試行/保留/解除、エラー一括再試行、選択クローズ、OAuthプレイリスト送致＆クローズ〔URLクリップボードコピー＋プレイリスト直リンク付き〕、50件ページング追加読込）。
    2. **監視チャンネル (`channel`)**: `WatchTab(kind="channel")`（URL登録依頼・最近の登録依頼タスク状況・登録済み一覧・今すぐ巡回・有効/停止・削除）。
    3. **監視プレイリスト (`playlist`)**: `WatchTab(kind="playlist")`（受け箱プレイリスト使い方ガイド＋同上の監視管理機能）。
- **操作**: ワーカー更新・タスク起動・失敗リトライ、未開拓スカウト実行、深掘り解析送信、キュー追加/状態・優先度変更/一括操作、監視チャンネル/プレイリスト登録・巡回・ON/OFF・削除。
- **表示データ**: `GET /api/youtube/worker-status`（30秒可視時ポーリング）、`GET / POST /api/youtube/scout-champion`、`GET / POST /api/admin/video-analysis/deep-dive`（進行中あり時10秒ポーリング）、`GET / POST / PATCH / DELETE /api/youtube/queue`、`GET / POST / PATCH / DELETE /api/youtube/watch?kind=`、`POST /api/admin/tasks/retry-all`、`POST /api/admin/tasks/trigger`。
- **状態管理**: 各パネル・タブ内で独立した state 管理。`QueueTab` は `PAGE_SIZE = 50` でオフセット追加取得。
- **エラー / 空表示**:
  - 各パネル・タブごとに成功（緑）/エラー（赤）メッセージ枠（6〜8秒自動消滅）を表示。
  - 動画失敗理由はタイトル末尾の `[エラー: ...]` を多重剥がし（`parseTitleAndError`）して表示し、8ステータスごとの対処ヒント（PC未起動・Gemini制限・字幕なし等）を併記。
  - キュー/監視0件・通信エラー時は各タブ内に明示表示。

---

## 4. 未決事項・不整合一覧（実コード突合による検知事項）

実コード確認の過程で検知した未実装・仕様不整合・不具合疑いおよび確認待ち事項を優先度別に整理する（推測による補完は行わず、次回保守の判断材料として記録）。

| 優先度 | 対象画面・ファイル | 内容（実コード確認事実） | 対応・確認方針 |
| :--- | :--- | :--- | :--- |
| **高** | 共通（404）<br/>`src/app/not-found.tsx` 未配置 | **404が空白の黒画面**（2026-12-24実画面確認）：存在しないURLで戻り導線のない空白表示になる。 | 2026-12-24実装済み（第2.6節 優先改善1）。本番表示確認はデプロイ後。 |
| **高** | `/coach` スタッツ／週間サマリー、`/library`、健全性スコア | **数字の矛盾・根拠不明**（2026-12-24実画面確認）：スタッツ「直近20戦65%」対週間「0試合」、ライブラリ「2,685件」対「4,841件」、健全性スコア「85」の根拠不明。母数・期間・算出根拠の明記がない。 | 定義を統一し、母数・期間・算出根拠を明記する（第2.6節 優先改善2）。 |
| **中** | 管理系全般（`/admin/*`、`/note`） | **文字・余白・ボタンが小さく内部用語・生エラー・内部パス表示が残る**（2026-12-24実画面確認）。記事承認は未承認580件で密度が高く、note下書きは0件でも操作有効。 | 日常画面水準へ底上げし、内部用語を言い換え、0件時は操作を無効化する（第2.6節 優先改善3・画面別指摘）。 |
| **中** | 共通ナビ（「その他」・ヘッダー）<br/>`src/components/GlobalNavbar.tsx` | **日常／管理が「その他」内で未分離、教本の編集導線が分散、ヘッダーアイコンにラベルなし**（2026-12-24実画面確認）。 | 日常／管理を視覚分離し、教本の編集入口を統一、アイコンに文字ラベルを付ける（第2.6節 優先改善4）。 |
| **中** | 共通（空表示・ログイン状態） | **空表示に「次にすること」がない、ログイン状態が画面から分からない、管理画面の認証要否が未確認**（2026-12-24実画面確認）。バイブルの「該当なし」181件・章番号重複も含む。 | 空表示に次の行動への導線を添え、ログイン状態を明示し、管理画面ごとに認証要否を確認する（第2.6節 優先改善5・6）。 |
| **高** | `/overlay`<br/>`src/app/overlay/page.tsx` | **HUD位置・文字サイズ切替ボタンの未反映 ＆ クリック不能疑い**: 上部バーに `hudPosition`・`hudScale` を更新するボタンがあるが、各HUDパネルの座標（`top-4 left-4` / `top-4 right-4`）や拡大率スタイルへ state が一切適用されていない。また親コンテナ `pointer-events-none` の配下で上部タクティカルバー本体に `pointer-events-auto` が未指定のため、ボタンがクリックできない可能性がある。 | 実機（LoL試合中）での動作確認と合わせ、`pointer-events-auto` 付与および `hudPosition`/`hudScale` のスタイル適用（または不要ならボタン撤去）を判断する。 |
| **高** | `/mypool`<br/>`src/app/mypool/_mypool/MyPoolCountersClient.tsx` | **`poolMode` の強制上書き（不具合疑い）**: `useEffect`（L94〜105）の依存配列に `poolMode` が含まれ、内部で `favorites.length > 0 && (profile.poolMode === 'favorites' || profile.onboardedAt)` の場合に `setPoolMode('favorites')` を実行しているため、該当状態ではユーザーが「JG 固定6体（`setPoolMode('default')`）」ボタンをクリックしても直後に `'favorites'` へ上書きされ固定6体へ切り替えられない。 | 初期モード同期を初回読込時のみ（`ref` ガード等）に限定し、手動切替時はユーザー選択を優先するよう修正する（必要に応じて `saveProfile({ poolMode })` とも連動）。 |
| **高** | `/overlay`（実機未確認） | **実試合中での透過HUD実機描画・`127.0.0.1:2999` 疎通が未確認**（`PILOT_DESIGN.md` 第9章と共通）。 | 実試合またはプラクティスで描画・ミニモード・タイマー・1行ミッションの表示確認を実施する。 |
| **中** | `/pregame`<br/>`src/app/pregame/_pregame/PregameBriefClient.tsx` | **`detectMessage` の未描画（不具合疑い）**: `runLiveMatchScan` 内でライブ検出成功・試合外未検出・取得エラーのフィードバック文言を `setDetectMessage(...)` へ格納しているが、JSX 内で `detectMessage` を一切参照・描画しておらず、API取得エラーや未検出理由がユーザーへ伝わらない。 | 操作バー直下またはステータス表示欄へ `detectMessage` を描画するか、不要なら状態変数を整理する。 |
| **中** | `/coach?tab=blueprint`<br/>`src/app/coach/MatchupBlueprintCard.tsx` | **`suggestPregameMissionFromWeaknesses` の `recentMetrics` 未接続**: 試合前ブリーフィング結論カード内の「今戦のミッション提案」で `recentMetrics: []` が固定渡しされており、実試合メトリクスと未接続のため常にデータなしの既定文言のみが表示される。 | 直近試合メトリクス（または `coach_missions`）を接続して実戦ベースのミッション提案を機能させるか、役割を `MissionCard` へ一本化する。 |
| **中** | `/share-target`<br/>`src/app/share-target/page.tsx` | **一括登録（`?ids=`）・非popup時に `/library` へ自動遷移しない**: 単体登録（`handleAutoSubmit`）は非popup時に2.2秒後 `router.push('/library')` を実行するが、一括登録（`handleBulkSubmit`）は `if (isPopup) setTimeout(() => window.close(), 3000)` のみで非popup時の遷移処理が欠落している。一方、完了画面JSXは非popup時に「間もなくライブラリへ自動移動します...」と表示し挙動と矛盾する。 | `handleBulkSubmit` の `else` 分岐に `/library` 自動遷移（3秒後等）を追加するか、完了文言を実挙動へ合わせる。 |
| **中** | 共通ナビ・パレット<br/>`src/components/GlobalNavbar.tsx`<br/>`src/components/QuickJumpPalette.tsx` | **`Ctrl+K` キーダウンハンドラの重複競合**: `GlobalNavbar`（`setIsQuickJumpOpen(v => !v)`）と常時マウントの `QuickJumpPalette`（`if (isOpen) onClose()`）が双方とも `window` に `keydown` リスナーを登録しており、パレット表示中に `Ctrl+K` を押すと同一イベントで両ハンドラが二重発火する。 | `Ctrl+K` の開閉トグルを `GlobalNavbar` 側へ一本化し、`QuickJumpPalette` 側は `Escape` 閉じのみ担当させる。 |
| **中** | `/library`<br/>`src/app/library/page.tsx` | **URLクエリ `?channel=` の初回未反映 ＆ ボタン文言ズレ ＆ `?tab=all` 未参照**: ① `initialChannel` を state に設定しているが、初回 `useEffect` が `fetchArticles(..., "", ...)` で空文字を渡しており `?channel=` が効かない。② 追加読込ボタン表示は `(+60件)` だが実APIリクエストは `limit=20`。③ `/lane-guides` から `/library?tab=all&lane=...` へリンクしているが `/library` 側は `tab` クエリを読んでいない。 | ① 初回 `fetchArticles` に `initialChannel` を渡すよう修正、② ボタン文言を `(+20件)` へ統一、③ `/lane-guides` のリンクから不要な `tab=all` を削除（または `category` 仕様へ整合）。 |
| **中** | `/`（トップ）<br/>`src/app/page.tsx` | **他画面からの `?enemy=` クエリ未参照**: `/pregame`（「対面の詳しい対策を読む ↗」→ `/?c=...&enemy=...&t=matchup`）と `/coach`（「チャンピオン辞典で比較」→ `/?c=...&enemy=...`）が `?enemy=` を付与して `/` へ遷移するが、`src/app/page.tsx` は `?c=` と `?t=` のみ参照し `vsEnemyId` 等へ連動していない。 | `/` 側で `?enemy=` 受信時に VS 比較モードまたは対面タブ絞り込みへ自動反映するか、送信側のリンク仕様を見直す。 |
| **中** | `/coach?tab=postgame`<br/>`src/app/coach/PostGameTab.tsx` | **現役の連敗集計UI（`MySoloQDashboard.tsx`）の埋没**: 現役の「同一セッション内連敗別勝率（95%信頼区間）」および連敗ストッパー警告が、最下部の初期折りたたみ「過去の自己記録履歴（2026-08-25以前）」内に収容されている（`PILOT_DESIGN.md` 第9章と共通）。 | 連敗集計・ストッパーカードを `/coach?tab=postgame` 常時表示または `/coach?tab=analyzer` へ独立移設するか判断する。 |
| **中** | 共通通知ベル<br/>`src/components/NotificationBell.tsx` | **`PILOT_PATHS` の一部画面漏れ**: 内部遷移ホワイトリスト `PILOT_PATHS` に `/pregame`・`/mypool`・`/note`・`/overlay` が未登録のため、これら相対パスの通知が届いた場合は旧ポータル（`https://my-work-8jbd.vercel.app`）へ外部リンク化される。 | `PILOT_PATHS` へ上記4パスを追加すべきか確認する。 |
| **中** | 共通エラー境界<br/>`src/app/error.tsx` | **`not-found.tsx` / `global-error.tsx` 未配置 ＆ エラー送信先の `04_PORTAL` 依存**: `src/app/error.tsx` のクライアントエラー通知先既定URLが `04_PORTAL`（`https://my-work-8jbd.vercel.app/api/logs/error`）を向いている。また専用 404 画面は未配置。 | 専用 `not-found.tsx` は第2.6節 優先改善1として追加する。エラー受付APIの `05_PILOT` 完結化は裏方移設に合わせて検討する。 |
| **中** | 稼働バッジAPI / 認証除外<br/>`PILOT_DESIGN.md` 第9章継承 | ① `/api/system/status` の `hud.lastSeenIso` が `workerRow?.updated_at` を誤参照（UI は `lastSeenSec` のみ使用のため現状未顕在化）、② `src/proxy.ts` の `/tools/*` 認証除外パスの実体棚卸し、③ `prebuild` 時の `note_drafts.json` 未生成問題。 | `PILOT_DESIGN.md` 第9章の管理項目としてシェル解禁後に順次是正する。 |
| **低** | `/pregame`<br/>`src/app/pregame/_pregame/PregameBriefClient.tsx` | **`nextMatchRule` の読込のみ・未描画（未使用コード残存）**: `useEffect`（L157〜160）で `loadNextMatchRule()` を読み込み `nextMatchRule` state へ格納し、`clearNextMatchRule` もインポートしているが、試合前表示を `MissionCard`（`coach_missions`）へ一本化した名残で JSX 内に一切描画・参照されていない（次戦ルールの実描画先は `/overlay` のみ）。 | 現行の `MissionCard` 一本化を維持するなら `nextMatchRule` 読込・未使用 import を削除し、表示復活させるなら `MissionCard` との棲み分けを決めて描画する。 |
| **低** | `/admin/dashboard`<br/>`src/app/admin/dashboard/page.tsx` | **旧ポータル（`04_PORTAL`）移植時の文言残存**: サブタイトルに「PCワーカー・クラウドワーカー・**KTM Bot**の稼働〜」、折りたたみ見出しに「運用詳細を開く（PC・クラウドワーカー / **定期カスタム・カジノ** / 辞典カバー率）」と、現行 `05_PILOT` ダッシュボードに存在しない要素の文言が残存している（併せて未使用の `LEGACY_PORTAL_URL`・`RecruitmentActivity` 型も残存）。 | サブタイトル・折りたたみ見出しを現行実態（PC/クラウドワーカー・3ループ監視・辞典カバー率）へ修正し、未使用シンボルを整理する。 |
| **低** | `/admin/youtube`, `/admin/dict-maintenance`, `GlobalNavbar` | **URL同期・リフレッシュの微細差**: ① `/admin/youtube` のタブ切替はURL `?tab=` へ書き戻さない、② `/admin/dict-maintenance` の4タブはURL非同期、③ `GlobalNavbar` から `KnowledgeIngestModal` で保存した際は `router.refresh()` が走らない（`/` 画面内から開いた時のみ `router.refresh()` 実行）。 | 運用上の不便が生じたタイミングで URL 同期・更新挙動を統一する。 |

---

> 💡 **思考トリガー**: `/overlay` の実機確認に着手する際、`hudPosition`・`hudScale` の未反映修正と上部バーの `pointer-events-auto` 付与を先に直してからテストするか、それとも現行の固定四隅レイアウトで実戦視認性を確認して不要な切替ボタンごと削るか、どちらが最小コストで試合中の邪魔にならないか？
