---
title: "KTM Portal 設計書（正本）"
status: experimenting
source_type: empirical
published_at: 2026-12-23
captured_at: 2026-12-23
verified_at: 2026-12-23
tags: [KTM, Portal, Design, SSoT]
---

# KTM Portal 設計書（正本）

本書は、人間にもAIにも分かりやすい KTM Portal の設計正本である。今後の設計判断および実装は本書を元に行う。
推測による記載は避け、本文には実コード・確定資料から確認できた仕様のみを記載する。未確認・未確定の項目は「8. 未決事項」に集約する。

---

## 更新ルール

1. **画面追加・仕様変更時の同期**: Portal に画面・タブ・主要機能・決定事項を追加または変更した際は、本設計書を同時に更新する。
2. **コードとの乖離時の優先順位**: 本設計書の記載と実コードが食い違っている場合は、**必ず実コードを確認した上で設計書側を修正する**（設計書の推測修正は禁止）。

---

## 1. 全体像（Portal / Pilot / Bot / Discord の役割と連携）

コミュニティ規模は Discord 98名（うちゴールド以下 55名＝約56%）。最上位KPIは「中初級者（ゴールド以下）の離脱防止・定着」であり、コアコンテンツは土日 21:00 の定期カスタムである。

```mermaid
flowchart LR
    Discord["Discord サーバー<br/>(コミュニティ基盤・98名)"]
    Bot["Bot (03_SYSTEMS/ktm_bot)<br/>Cloudflare Workers / 9コマンド"]
    Portal["Portal (04_PORTAL)<br/>Next.js / Vercel"]
    Pilot["Pilot (05_PILOT)<br/>Next.js / Vercel"]
    Supabase[("Supabase<br/>(DB / 認証基盤)")]

    Discord <-->|"募集・点呼・/welcome登録"| Bot
    Bot -->|"/api/player/update-puuid"| Portal
    Discord -->|"Discordログイン"| Portal
    Portal <-->|"名簿・戦績・師弟・カジノ"| Supabase
    Pilot <-->|"試合解析・個人コーチング"| Supabase
    Portal -.->|"管理画面から外部リンク<br/>(パイロット管制塔)"| Pilot
```

| システム | 技術基盤 | 主な役割 | 連携・備考 |
| :--- | :--- | :--- | :--- |
| **Discord** | Discord サーバー | コミュニティ基盤（雑談、定期カスタム募集・実施、師弟・質問文化） | オンボーディングや通知の受け皿。 |
| **Bot** (`03_SYSTEMS/ktm_bot`) | Cloudflare Workers（Cron Triggers 上限5本） | 定期カスタム募集・点呼・リマインド、`/welcome` での参加登録（ボタン＋Modal）、ロール連携 | コマンドは増やさず現行9コマンドを維持。 |
| **Pilot** (`05_PILOT`) | Next.js / Vercel / Supabase | 試合解析・VOD解析・個人コーチング、オーバーレイ連携（再設計中） | Portal管理画面から「パイロット管制塔」へ外部リンクあり。 |
| **Portal** (`04_PORTAL`) | Next.js / Vercel / Supabase | **コミュニティのWeb基盤**（MMRバランサー、名簿・戦績管理、師弟掲示板、カジノ等） | 本設計書の対象。Bot・Supabaseと連携し、一般向け機能と管理機能を提供する。 |

---

## 2. Portal 画面一覧と共通機能

`04_PORTAL/src/components/Sidebar.tsx` および `04_PORTAL/src/app` 配下の画面構成に基づく。

### 共通機能（全画面共通レイアウト・ナビゲーション）

`04_PORTAL/src/components/Sidebar.tsx` にて提供される共通UI機能。

- **テーマ切替**: `ThemeToggle`（`04_PORTAL/src/components/ThemeToggle.tsx`）によりライト／ダークテーマを切り替え。
- **プッシュ通知**: `PushOptIn`（`04_PORTAL/src/components/PushOptIn.tsx`）を管理者ログイン時のみサイドバー下部に表示。
- **サイドバー折りたたみ**: デスクトップ版サイドバーは折りたたみ可能（`localStorage` キー `sovereign_sidebar_collapsed` で状態保持）。
- **ログイン・デイリーボーナス**: `UserAuthWidget` にて Discord ログイン、保有コイン表示、デイリーボーナス（`+100` コイン）のワンタップ受取（`/api/bet` `PUT`）を提供。
- **モバイルボトムバー**: スマホ表示時は画面下部に4項目（ホーム `/`, カスタム `/balancer`, 教えて先輩 `/mentorship`, マイページ `/mypage`）＋「メニュー」ボタンを固定表示。下スクロールで退避・上スクロールで復帰するスマート退避機能を持ち、「メニュー」押下で全機能ボトムシートドロワーを展開する。
- **カスタム内サブナビ**: 「カスタムで遊ぶ」配下の画面（`/balancer`, `/history`, `/festival/pick`）では、画面上部の `CustomSubNav` からも相互に切り替え可能。

### メニューグループと画面マップ

```mermaid
flowchart TD
    Root["KTM Portal (Sidebar.tsx)"]
    Root --> Main["基本 (main)"]
    Root --> Play["カスタムで遊ぶ (play / CustomSubNav)"]
    Root --> Records["みんなの記録 (records)"]
    Root --> Social["交流 (social)"]
    Root --> Help["困ったとき (help)"]
    Root --> Admin["管理者 (admin)"]

    Main --> Home["ホーム (/)"]
    Main --> Mypage["マイページ (/mypage)<br/>本人設定 (/player/[name]?tab=settings)"]

    Play --> Balancer["チーム分け (/balancer)"]
    Play --> History["過去の試合 (/history)"]
    Play --> Festival["お祭りピック (/festival/pick)"]

    Records --> Leaderboard["順位表 ＆ 名簿 (/leaderboard)"]
    Records --> Casino["カジノ・勝敗予想 (/casino)"]

    Social --> Mentorship["教えて先輩 (/mentorship)"]
    Help --> Guide["使い方ガイド (/guide)"]

    Admin --> KtmAdmin["管理画面 (/ktm-admin, /admin)"]
    Admin --> ReplayPaths["リプレイ道筋マップ (/replay-paths) [削除候補]"]
    Admin --> Analyzer["LoLディープアナライザー (/analyzer)"]
```

### 一般ユーザー向け画面

| グループ | 画面名 | URL | 対象ユーザー | 主な役割・確定仕様 |
| :--- | :--- | :--- | :--- | :--- |
| `main` | **ホーム** | `/` | 全員 | ポータルの玄関口 |
| `main` | **マイページ（本人設定）** | `/mypage` | ログインユーザー | 本人用マイページ導線。ログイン済みでプレイヤー名がある場合は `/player/[name]?tab=settings` へ遷移し、個人プロフィール・設定・コイン残高・デイリーボーナス受取を行う |
| `main` | **プレイヤー詳細（他者閲覧）** | `/player/[name]` | 全員 | 他プレイヤーを含む戦績・プロフィールの閲覧画面（本人設定タブと区別） |
| `play` | **チーム分け** | `/balancer` | 全員 | MMRに基づくカスタム試合のチーム編成および結果記録（※チーム分けと結果記録は同居） |
| `play` | **過去の試合** | `/history` | 全員 | 過去のカスタム試合結果の閲覧（※一般参照・管理者編集の共用部品） |
| `play` | **お祭りピック** | `/festival/pick` | 全員 | お祭りカスタム向けのピック機能 |
| `records` | **順位表 ＆ 名簿** | `/leaderboard` | 全員 | MMR・戦績ランキング、メンバー名簿の閲覧 |
| `records` | **カジノ（勝敗予想）** | `/casino` | ログインユーザー | カスタム試合の勝敗予想ベット、デイリーボーナス（`+100コイン`） |
| `social` | **教えて先輩** | `/mentorship` | 全員（特に中初級者・先輩） | 相談待ちの後輩（`PUPIL`）と先輩のマッチング掲示板。サイドバーに未マッチ後輩数バッジを表示 |
| `help` | **使い方ガイド** | `/guide` | 全員 | ポータル・カスタムのガイド閲覧 |

### 管理者・特殊画面

| グループ | 画面名 | URL | 対象ユーザー | 主な役割・確定仕様 |
| :--- | :--- | :--- | :--- | :--- |
| `admin` | **管理画面** | `/ktm-admin`（`/admin`） | 管理者 | コミュニティ・名簿・戦績の統合管理（詳細は「3. Portal 管理画面の階層」） |
| `admin` | **週間成績・MMR増減** | `/ktm-admin/weekly-stats` | 管理者 | 期間選択（1週間 / 2週間 / 1ヶ月 / 3ヶ月）による、非アクティブメンバー含む全メンバーの成績・MMR増減一覧 |
| — | **ログイン** | `/login` | 管理者 | パスワード認証（HttpOnly Cookie: `admin_session`） |
| `admin` | **リプレイ道筋マップ** | `/replay-paths` | 管理者 | 試作機能（**不要・削除候補**） |
| `admin` | **LoLディープアナライザー** | `/analyzer` | 管理者 | 個人向け分析画面 |

---

## 3. Portal 管理画面の階層

`/ktm-admin`（`04_PORTAL/src/app/ktm-admin/page.tsx`）のタブ構成、タブ内パネル、別ページ、外部リンクの階層構造。

```mermaid
flowchart TD
    AdminRoot["管理画面 (/ktm-admin)"]
    AdminRoot --> TabPlayers["タブ: 名簿の編集 (players)"]
    AdminRoot --> TabHistory["タブ: 戦績履歴・勝敗登録 (history)"]
    AdminRoot --> TabOnboarding["タブ: 個別案内 (onboarding)"]
    AdminRoot --> TabOps["タブ: 運営 (ops)"]
    AdminRoot --> TabPaths["タブ: 道筋・試作 (paths) [削除候補]"]
    AdminRoot --> SubPage["別ページ: /ktm-admin/weekly-stats"]
    AdminRoot --> ExtLink["外部リンク: パイロット管制塔"]

    TabPlayers --> P1["AdminToolbar (検索・同期・自己紹介取込)"]
    TabPlayers --> P2["RiotErrorPanel (Riotエラー修正)"]
    TabPlayers --> P3["IntegrityStatus (整合性チェック・MMR再計算)"]
    TabPlayers --> P4["AdminExperienceSummary / RosterFilters"]
    TabPlayers --> P5["PlayerTableDesktop / PlayerCardsMobile"]
    TabPlayers --> P6["モーダル: SyncPreview / DiscordRoleSync / MmrInfo / Profile"]

    TabHistory --> H1["MatchHistoryPanel (一般参照・管理者編集共用)"]

    TabOnboarding --> O1["OnboardingChannelsPanel"]
    TabOnboarding --> O2["MatchmakerSection"]
    TabOnboarding --> O3["MentorSettingsSection"]

    TabOps --> Op1["OpsSummaryPanel"]
    TabPaths --> Pa1["ReplayPathsPanel"]
```

| 階層種別 | 名称（識別子 / パス） | 用途 | 要否 | 備考 |
| :--- | :--- | :--- | :--- | :--- |
| **タブ** | **名簿の編集** (`players`) | メンバー名簿・MMR・ロール・アクティブ状態の管理、Discord同期、Riot同期 | **必要** | `?tab=players` と同期 |
| └ タブ内パネル | `AdminToolbar` | 検索、Discord同期、メンテナンス同期、自己紹介取り込み（`handleProcessIntros`）、強制リセット | **必要** | 自己紹介取り込みは整理対象（未決事項） |
| └ タブ内パネル | `RiotErrorPanel` | Riot ID / PUUID 同期エラーの検知と手動解決・再同期 | **必要** | — |
| └ タブ内パネル | `IntegrityStatus` | 名簿・MMRデータの整合性確認とMMR再計算（`handleRebuildMmr`） | **必要** | — |
| └ タブ内パネル | `RosterFilters` / `PlayerTableDesktop` / `PlayerCardsMobile` | 絞り込み・並び替え・名簿一覧表示と編集 | **必要** | — |
| └ タブ内モーダル | `SyncPreviewModal` / `DiscordRoleSyncModal` / `MmrInfoPanel` / `ProfileModal` | Discord同期プレビュー、ロール同期、MMR計算説明、個別プロフィール編集 | **必要** | — |
| **タブ** | **戦績履歴・勝敗登録** (`history`) | 過去の試合履歴の確認および勝敗結果の登録・編集 | **必要** | `MatchHistoryPanel`（`/history` と共用） |
| **タブ** | **個別案内** (`onboarding`) | オンボーディングチャンネル管理、マッチング・メンター設定 | **必要** | `OnboardingChannelsPanel`, `MatchmakerSection`, `MentorSettingsSection` |
| **タブ** | **運営** (`ops`) | 運営サマリーの確認 | **要確認** | `OpsSummaryPanel`（詳細は未決事項） |
| **タブ** | **道筋（試作）** (`paths`) | リプレイ道筋マップの試作表示 | **不要（削除候補）** | `ReplayPathsPanel` |
| **別ページ** | **メンバー成績・MMR増減** (`/ktm-admin/weekly-stats`) | 期間別（7/14/30/90日）の全メンバー成績・MMR増減確認 | **必要** | `04_PORTAL/src/app/ktm-admin/weekly-stats/page.tsx` |
| **外部リンク** | **パイロット管制塔** (`https://ktm-pilot.vercel.app/admin/dashboard`) | Pilot側の管理画面への導線 | **必要** | — |

---

## 4. 機能一覧・主要ファイルパス（画面外処理・API・SPEC）

画面に直接紐づかないバックグラウンド処理・同期処理および主要ファイルパス。

| 機能名 | 種別 | 概要・ファイルパス | 現状・備考 |
| :--- | :--- | :--- | :--- |
| **Discord メンバー / ロール同期** | 手動同期 / API | Discordサーバーのメンバー情報・ロールとPortal名簿の同期（`useRosterSync`, `DiscordRoleSyncModal`） | 管理画面から実行 |
| **Riot API 同期・PUUID更新** | 手動同期 / API | Riot IDからPUUID・ランク情報を取得し名簿・MMRを更新（`04_PORTAL/src/app/api/player/update-puuid`） | Botの `/welcome` 参加登録モーダルからも呼び出される |
| **MMR 再計算** | 手動実行 / API | 戦績・ランクに基づくMMRの整合性チェックと再計算（`IntegrityStatus`） | 管理画面から実行 |
| **週間成績・MMR増減取得** | API | 期間指定（7/14/30/90日）の全メンバー成績集計（`04_PORTAL/src/app/api/admin/weekly-stats/route.ts`） | `/ktm-admin/weekly-stats` から呼び出し |
| **教えて先輩 募集中カウント取得** | ポーリング | 未マッチの後輩（`PUPIL`）数を5分おきに取得しサイドバーにバッジ表示（`/api/mentorship/profiles?status=OPEN&roleType=PUPIL`） | `Sidebar.tsx` にて表示中のみ実行 |
| **自己紹介取り込み** | 手動実行 / API | 自己紹介チャンネルの新着を取り込み、名簿登録・ロール付与・個別案内部屋を開通（`/api/onboarding/process-intro`） | `/welcome` 相乗り移行に伴い整理対象 |
| **管理者認証** | API | パスワード認証の検証・ログアウト（`/api/auth/verify`, `/api/auth/logout`） | HttpOnly Cookie `admin_session` |
| **週間レポート** | 定期実行 | — | **停止済み（復活しない）** |
| **SPEC 01（数字・表記正本）** | ドキュメント | `04_PORTAL/docs/specs/` 配下に格納 | 正確なファイル名・内容は未決事項 |

---

## 5. データ（主要テーブルの役割）

Supabase 上で管理される主要データ群。

| データ領域 | 主な役割 | 関連API / 備考 |
| :--- | :--- | :--- |
| **プレイヤー名簿・MMR** | メンバーのDiscord ID、Riot ID / PUUID、ランク、MMR、希望ロール、アクティブ状態の保持 | `/api/player/update-puuid` 等 |
| **カスタム試合履歴** | 定期カスタム等のチーム編成・勝敗結果・MMR変動履歴の保持 | `MatchHistoryPanel` 等 |
| **教えて先輩（メンターシップ）** | 先輩・後輩のプロフィール、募集ステータス（`OPEN` 等）、マッチング状態の保持 | `/api/mentorship/profiles` で参照 |
| **カジノ・コイン** | ユーザーの保有コイン数、デイリーボーナス受取状態、勝敗予想ベットの保持 | `/api/bet` で更新 |
| **管理者セッション** | 管理者ログイン状態（HttpOnly Cookie: `admin_session`）の検証 | `/api/auth/verify`, `/api/auth/logout` |

---

## 6. 決定事項（やらないこと・止めたもの・捨てた案と理由）

今後の設計・実装において覆さない確定事項。

1. **モバイル下部ナビは4項目のまま**（ホーム / カスタム / 教えて先輩 / マイページ ＋ メニューボタン）
   - 理由：画面下部の視認性と操作性を保つため、項目を増やさない。
2. **過去の試合は「一般参照・管理者編集」の共用部品とする**
   - 理由：画面やロジックの重複を避け、保守性を高めるため。
3. **チーム分けと結果記録は同居のままにする**
   - 理由：カスタム実施時の導線を分断せず、一連の流れで完結させるため。
4. **リプレイ道筋（`/replay-paths` および管理画面 `paths` タブ）は不要（削除候補）**
   - 理由：試作機能であり、現行の優先課題（中初級者定着）に直結しないため。
5. **個別案内（`onboarding` タブ）と Riotエラー修正（`RiotErrorPanel`）は必要**
   - 理由：新規メンバーの定着支援と、Riot API連携の運用保守に不可欠なため。
6. **Botコマンドは増やさず、参加登録は `/welcome` に相乗りする**
   - 捨てた案：`/setup-onboarding` コマンドの新設（実装後に撤回）。
   - 理由：コマンド乱立によるユーザーの混乱を防ぎ、既存の `/welcome` 投稿に統合するため。
7. **週間レポートは停止済みで復活しない**
   - 捨てた案：定期配信による自動レポート運用。
   - 理由：運用上の判断により停止済み。代替として管理画面の `/ktm-admin/weekly-stats`（期間選択可能）で随時確認する。
8. **管理画面の一括オート同期・全員Riot同期は行わない**
   - 捨てた案：ボタンが外れていた一括オート同期・全員のRiot同期処理（2026-10-07に削除）。
   - 理由：API負荷やエラー時の切り分けが困難なため、個別同期と `RiotErrorPanel` によるエラー解決に集約。
9. **数字と表記の正本は SPEC 01 とする**
   - 理由：数値や用語の表記揺れ・ハルシネーションを防ぐため（単一の真実の源）。

---

## 7. 未決事項

本設計書作成時点でコード・資料から確定できなかった項目（推測せず記載）。

1. **SPEC 01 の正確なファイルパスと記載内容の確認**
   - `04_PORTAL/docs/specs/` 配下のファイル一覧および SPEC 01 に定義されている具体的な数値・表記ルールの転記・リンク化。
2. **Supabase テーブル名・スキーマ定義・RLSポリシーの棚卸し**
   - プレイヤー名簿、試合履歴、メンターシップ、カジノ等の正確なテーブル名とRLS設定状況の確認。
3. **管理画面 `ops` タブ（`OpsSummaryPanel`）および `/analyzer`、`/festival/pick`、`/`（ホーム）の仕様詳細**
   - 各画面の具体的な目的・表示項目・利用状況の確認と、不要機能の整理。
4. **Portal 側の定期実行（Vercel Cron 等）の有無と棚卸し**
   - 画面に紐づかない定期処理が Portal 側に存在するかどうかの確認。
5. **自己紹介取り込み（`handleProcessIntros`）の今後の扱い**
   - `/welcome` 参加登録ボタンへの移行完了後、手動取り込み機能を残すか廃止するかの判断。
6. **リプレイ道筋（`/replay-paths` / `ReplayPathsPanel`）の削除実施タイミング**
   - 関連コード・メニュー項目の正式削除をいつ行うかの決定。
