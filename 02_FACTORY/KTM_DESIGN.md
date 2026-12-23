---
title: "KTM プロジェクト全体設計書（正本）"
status: experimenting
source_type: empirical
published_at: 2026-12-23
captured_at: 2026-12-23
verified_at: 2026-12-23
tags: [KTM, Architecture, Portal, Pilot, Bot, Design, SSoT]
---

# KTM プロジェクト全体設計書（正本）

本書は、人間にもAIにも分かりやすい **KTM（League of Legends コミュニティ＆収益化エコシステム）全体の設計正本** である。今後の設計判断および実装は本書を元に行う。
推測による記載は避け、本文には実コード・確定資料から確認できた仕様のみを記載する。未確認・未確定の項目は「6. 未決事項」に集約する。
なお、**DBスキーマ・API仕様の詳細は、③④⑤の個別設計書（各システムの個別設計書）で扱う**ものとし、本書では全体構成・役割分担・主要フローに留める。

---

## 更新ルール

1. **構成変更・仕様変更時の同期**: 各システム（Portal / Pilot / Bot / 知識基盤 / 自動化）に画面・機能・主要フロー・決定事項を追加または変更した際は、本設計書を同時に更新する。
2. **コードとの乖離時の優先順位**: 本設計書の記載と実コードが食い違っている場合は、**必ず実コードを確認した上で設計書側を修正する**（設計書の推測修正は禁止）。

---

## 1. 全体像（何のためのプロジェクトか、構成要素と関係図）

### プロジェクトの目的と最上位KPI

- **コミュニティ基盤**: Discord 98名（うちゴールド以下 55名＝約56%）。
- **最上位KPI**: **中初級者（ゴールド以下）の離脱防止・定着**。
- **コアコンテンツ**: 土日 21:00 の定期カスタム、および「教えて先輩」による師弟・質問文化。
- **7大コアプロダクト**: ①バランサー、②MMR、③動画解析、④記事作成、⑤自作オーバーレイ、⑥noteでの実戦データ直販収益化、⑦AIコーチ機能。

### 7大コアプロダクトとシステムの対応表

| # | コアプロダクト | 主担当システム | 補助・連携基盤 | 主な実現場所・備考 |
| :--- | :--- | :--- | :--- | :--- |
| ① | **バランサー** | Portal (`04_PORTAL`) | Supabase | `/balancer`（チーム分け・結果記録同居） |
| ② | **MMR** | Portal (`04_PORTAL`) | Supabase / Riot API | `/leaderboard`, `/ktm-admin`（`IntegrityStatus` 再計算・`/ktm-admin/weekly-stats`） |
| ③ | **動画解析** | Pilot (`05_PILOT`) | Supabase | 試合解析・VOD解析機能 |
| ④ | **記事作成** | 工場 (`02_FACTORY`) | 知識基盤 (`01_INTEL`) / `03_SYSTEMS` | `01_DRAFTS/note/` 等でのnote記事・SNSドラフト制作 |
| ⑤ | **自作オーバーレイ** | Pilot (`05_PILOT`) | — | オーバーレイ連携機能 |
| ⑥ | **noteでの実戦データ直販収益化** | 工場 (`02_FACTORY`) | note / X / Discord | 実戦データ・戦術記事の制作と販売導線 |
| ⑦ | **AIコーチ機能** | Pilot (`05_PILOT`) | Supabase / Riot API | SoloQ連敗分析・個人コーチング機能 |

### 構成要素と全体関係図

```mermaid
flowchart TB
    subgraph Community["コミュニティ・入口"]
        Discord["Discord サーバー<br/>(98名 / 土日21:00定期カスタム)"]
    end

    subgraph Runtime["オンライン稼働システム"]
        Bot["Bot (03_SYSTEMS/ktm_bot)<br/>Cloudflare Workers / 9コマンド"]
        Portal["Portal (04_PORTAL)<br/>Next.js / Vercel"]
        Pilot["Pilot (05_PILOT)<br/>Next.js / Vercel"]
        Supabase[("Supabase<br/>(DB / 認証基盤)")]
    end

    subgraph LocalWorkspace["ローカル知識・工場・基盤 (ktm-clean)"]
        Intel["知識基盤 (01_INTEL)<br/>戦術バイブル / SSoT / NEXUS_INDEX"]
        Factory["工場 (02_FACTORY)<br/>TODO / DAILY_LOG / 記事・SNS生成"]
        Systems["システム群 (03_SYSTEMS)<br/>v2_CORE / TOOLS / INFRA(sentinel)"]
    end

    Discord <-->|"募集・点呼・/welcome登録"| Bot
    Bot -->|"/api/player/update-puuid"| Portal
    Discord -->|"Discordログイン"| Portal
    Portal <-->|"名簿・戦績・師弟・カジノ"| Supabase
    Pilot <-->|"試合解析・個人コーチング"| Supabase
    Portal -.->|"管理画面から外部リンク<br/>(パイロット管制塔)"| Pilot

    Systems -->|"収集・整形・監視"| Intel
    Intel -->|"一次情報・戦術知識"| Factory
    Factory -->|"note記事・SNS発信"| Discord
```

---

## 2. 各システムの役割

| システム / 領域 | パス / 技術基盤 | 主な役割 | 連携・備考 |
| :--- | :--- | :--- | :--- |
| **Discord** | Discord サーバー | コミュニティ基盤（雑談、定期カスタム募集・実施、師弟・質問文化） | オンボーディングや通知の受け皿。 |
| **Bot** | `03_SYSTEMS/ktm_bot`<br/>Cloudflare Workers（Cron Triggers 上限5本） | 定期カスタム募集・点呼・リマインド、`/welcome` での参加登録（ボタン＋Modal）、ロール連携 | コマンドは増やさず現行9コマンドを維持。 |
| **Portal** | `04_PORTAL`<br/>Next.js / Vercel / Supabase | **コミュニティのWeb基盤**（MMRバランサー、名簿・戦績管理、師弟掲示板、カジノ、管理画面） | Bot・Supabaseと連携し、一般向け機能と管理機能を提供する。 |
| **Pilot** | `05_PILOT`<br/>Next.js / Vercel / Supabase | **個人向け解析・コーチング基盤**（試合解析・VOD解析・SoloQ連敗分析・オーバーレイ連携） | Portal管理画面から「パイロット管制塔」へ外部リンクあり。 |
| **Supabase** | Supabase (PostgreSQL / Auth) | **統合データ基盤**（名簿・MMR、試合履歴、師弟マッチング、カジノ、解析データ） | Portal と Pilot が共通で参照・更新する。 |
| **知識基盤** | `01_INTEL` | **SSoTナレッジベース**（`NEXUS_INDEX.md`、戦術バイブル、リファレンス情報） | 原本非破壊・出典リンク・イミュータブルフロントマター規約で管理。 |
| **工場** | `02_FACTORY` | **制作・運用ハブ**（`TODO.md`、`DAILY_LOG.md`、設計書、note記事・SNSドラフト制作） | `01_INTEL` の知識を元にアウトプット（note収益化等）を生産。 |
| **システム群** | `03_SYSTEMS` | **ローカル自動化・運用CLI**（`v2_CORE` 98件、`TOOLS` Discord管理CLI、`INFRA/sentinel.py`） | `Sovereign_Launcher.bat` / `deploy.bat` 等から起動・運用。 |

---

### 2.1 Portal（`04_PORTAL`）詳細構成

`04_PORTAL/src/components/Sidebar.tsx` および `04_PORTAL/src/app` 配下の画面構成に基づく。

#### 共通機能（全画面共通レイアウト・ナビゲーション）

- **テーマ切替**: `ThemeToggle`（`04_PORTAL/src/components/ThemeToggle.tsx`）によりライト／ダークテーマを切り替え。
- **プッシュ通知**: `PushOptIn`（`04_PORTAL/src/components/PushOptIn.tsx`）を管理者ログイン時のみサイドバー下部に表示。
- **サイドバー折りたたみ**: デスクトップ版サイドバーは折りたたみ可能（`localStorage` キー `sovereign_sidebar_collapsed` で状態保持）。
- **ログイン・デイリーボーナス**: `UserAuthWidget` にて Discord ログイン、保有コイン表示、デイリーボーナス（`+100` コイン）のワンタップ受取（`/api/bet` `PUT`）を提供。
- **モバイルボトムバー**: スマホ表示時は画面下部に4項目（ホーム `/`, カスタム `/balancer`, 教えて先輩 `/mentorship`, マイページ `/mypage`）＋「メニュー」ボタンを固定表示。下スクロールで退避・上スクロールで復帰するスマート退避機能を持ち、「メニュー」押下で全機能ボトムシートドロワーを展開する。
- **カスタム内サブナビ**: 「カスタムで遊ぶ」配下の画面（`/balancer`, `/history`, `/festival/pick`）では、画面上部の `CustomSubNav` からも相互に切り替え可能。

#### メニューグループと画面マップ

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

#### 一般ユーザー向け・管理者向け画面一覧

| グループ | 画面名 | URL | 対象 | 主な役割・確定仕様 |
| :--- | :--- | :--- | :--- | :--- |
| `main` | **ホーム** | `/` | 全員 | ポータルの玄関口 |
| `main` | **マイページ（本人設定）** | `/mypage` | ログイン | ログイン済みでプレイヤー名がある場合は `/player/[name]?tab=settings` へ遷移し、設定・コイン残高・デイリーボーナス受取を行う |
| `main` | **プレイヤー詳細（他者閲覧）** | `/player/[name]` | 全員 | 他プレイヤーを含む戦績・プロフィールの閲覧画面 |
| `play` | **チーム分け** | `/balancer` | 全員 | MMRに基づくカスタム試合のチーム編成および結果記録（※チーム分けと結果記録は同居） |
| `play` | **過去の試合** | `/history` | 全員 | 過去のカスタム試合結果の閲覧（※一般参照・管理者編集の共用部品） |
| `play` | **お祭りピック** | `/festival/pick` | 全員 | お祭りカスタム向けのピック機能 |
| `records` | **順位表 ＆ 名簿** | `/leaderboard` | 全員 | MMR・戦績ランキング、メンバー名簿の閲覧 |
| `records` | **カジノ（勝敗予想）** | `/casino` | ログイン | カスタム試合の勝敗予想ベット、デイリーボーナス（`+100コイン`） |
| `social` | **教えて先輩** | `/mentorship` | 全員 | 相談待ちの後輩（`PUPIL`）と先輩のマッチング掲示板。サイドバーに未マッチ後輩数バッジを表示 |
| `help` | **使い方ガイド** | `/guide` | 全員 | ポータル・カスタムのガイド閲覧 |
| `admin` | **管理画面** | `/ktm-admin`（`/admin`） | 管理者 | コミュニティ・名簿・戦績の統合管理（下記階層図参照） |
| `admin` | **週間成績・MMR増減** | `/ktm-admin/weekly-stats` | 管理者 | 期間選択（1週間 / 2週間 / 1ヶ月 / 3ヶ月）による全メンバーの成績・MMR増減一覧 |
| — | **ログイン** | `/login` | 管理者 | パスワード認証（HttpOnly Cookie: `admin_session`） |
| `admin` | **リプレイ道筋マップ** | `/replay-paths` | 管理者 | 試作機能（**不要・削除候補**） |
| `admin` | **LoLディープアナライザー** | `/analyzer` | 管理者 | 個人向け分析画面 |

#### Portal 管理画面（`/ktm-admin`）の階層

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

---

## 3. データの流れ（試合データ、MMR、知識、募集）

主要4領域のデータフローを以下に示す。

```mermaid
flowchart LR
    subgraph Recruitment["1. 募集・参加登録フロー"]
        D1["Discord (/welcome)"] -->|"ボタン+Modal"| B1["ktm_bot"]
        B1 -->|"/api/player/update-puuid"| P1["Portal API"]
        P1 -->|"Riot ID/PUUID登録"| S1[("Supabase: 名簿")]
    end

    subgraph MatchAndMMR["2. 試合データ・MMR・Riot連携フロー"]
        P2["Portal (/balancer)"] -->|"チーム分け・勝敗記録"| S2[("Supabase: 試合履歴")]
        S2 -->|"MMR再計算 (IntegrityStatus)"| S1
        S2 -->|"集計 (/api/admin/weekly-stats)"| P3["週間成績画面"]
        RiotP["Riot API"] <-->|"PUUID更新・個別同期・エラー修正"| P1
    end

    subgraph PilotData["3. 個人解析データフロー"]
        Riot["Riot API / 試合データ"] --> Pilot1["Pilot (05_PILOT)"]
        Pilot1 <-->|"SoloQ連敗分析等"| S3[("Supabase: 解析データ")]
    end

    subgraph KnowledgeFlow["4. 知識・記事生成フロー"]
        K1["01_INTEL (一次情報・バイブル)"] -->|"参照・構造化"| F1["02_FACTORY (note/SNS生成)"]
        F1 -->|"公開・告知"| D2["note / X / Discord"]
    end
```

### 認証フロー（Discord OAuth / 管理者パスワード / Bot→Portal API）

| 認証種別 | 対象 | フロー概要 | 備考 |
| :--- | :--- | :--- | :--- |
| **Discord OAuth** | 一般ユーザー（Portal） | `UserAuthWidget` から Discord ログインを実行し、ユーザーセッション（マイページ `/mypage`、カジノ `/casino` 等）を確立する | デイリーボーナス受取・ベット等に利用 |
| **管理者パスワード認証** | 管理者（Portal） | `/login` でパスワード認証 → HttpOnly Cookie（`admin_session`）を発行。`/api/auth/verify` で検証、`/api/auth/logout` で破棄 | `/ktm-admin` 等の管理機能および `PushOptIn` 表示条件に利用 |
| **Bot → Portal API** | `ktm_bot` → Portal | `/welcome` 登録等から `/api/player/update-puuid` へリクエストを送信 | API認証方式の詳細は個別設計書・未決事項にて確認 |

### プッシュ通知（管理者向け）

- Portal のサイドバー下部にある `PushOptIn`（`04_PORTAL/src/components/PushOptIn.tsx`）は、**管理者ログイン時のみ**表示される。
- プッシュ通知の具体的な送信トリガー・送信元・配信基盤は本設計書時点で未確認のため、「6. 未決事項」に集約する。

### Supabase 上の主要データ領域（Portal関連）

| データ領域 | 主な役割 | 関連API / 備考 |
| :--- | :--- | :--- |
| **プレイヤー名簿・MMR** | Discord ID、Riot ID / PUUID、ランク、MMR、希望ロール、アクティブ状態の保持 | `/api/player/update-puuid` 等 |
| **カスタム試合履歴** | 定期カスタム等のチーム編成・勝敗結果・MMR変動履歴の保持 | `MatchHistoryPanel` 等 |
| **教えて先輩（メンターシップ）** | 先輩・後輩のプロフィール、募集ステータス（`OPEN` 等）、マッチング状態の保持 | `/api/mentorship/profiles` で参照 |
| **カジノ・コイン** | ユーザーの保有コイン数、デイリーボーナス受取状態、勝敗予想ベットの保持 | `/api/bet` で更新 |
| **管理者セッション** | 管理者ログイン状態（HttpOnly Cookie: `admin_session`）の検証 | `/api/auth/verify`, `/api/auth/logout` |

---

## 4. 自動化（ワークフロー、cron、常駐）

稼働中および停止済みの自動化・定期処理の棚卸し。

| 処理名 | 実行基盤 / 種別 | タイミング / トリガー | 状態 | 備考 |
| :--- | :--- | :--- | :--- | :--- |
| **定期カスタム募集・点呼・リマインド** | `ktm_bot` (Cloudflare Workers) | Cron Triggers（上限5本枠内） | **稼働中** | 土日 21:00 カスタム向け通知・点呼 |
| **教えて先輩 募集中カウント取得** | Portal (`Sidebar.tsx`) | 表示中5分おきポーリング | **稼働中** | `/api/mentorship/profiles?status=OPEN&roleType=PUPIL` |
| **Discord / Riot 同期・MMR再計算** | Portal (`/ktm-admin`) | 管理者による手動実行 | **稼働中** | 一括オート同期は廃止済み |
| **監視哨（Sentinel）** | `03_SYSTEMS/INFRA/sentinel.py` | 常駐 / ランチャー起動 | **稼働中** | `Sovereign_Launcher.bat` から制御 |
| **週間レポート自動配信** | — | 定期実行 | **停止済み** | **復活しない**（`/ktm-admin/weekly-stats` で代替） |

---

## 5. 決定事項（今日までの確定事項）

今後の設計・実装において覆さない確定事項（やらないこと・止めたもの・捨てた案と理由）。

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

## 6. 未決事項

本設計書作成時点でコード・資料から確定できなかった項目（推測せず記載）。DBスキーマやAPI仕様の詳細は③④⑤の個別設計書で扱う。

| 優先度 | 未決事項 | 確認・対応内容 |
| :--- | :--- | :--- |
| **高** | **プッシュ通知のトリガー・送信元・配信基盤の確認** | `PushOptIn` で購読した管理者向けプッシュ通知が、どのイベント・API・Cronから送信されるかの確認 |
| **高** | **Bot → Portal API 間の認証方式の確認** | `ktm_bot` から `/api/player/update-puuid` 等を呼び出す際のトークン・シークレット検証方式の確認 |
| **高** | **Portal ↔ Riot API 連携のエンドポイント・レート制限対策の確認** | 個別同期・`RiotErrorPanel` 等で使用する Riot API 呼び出し経路とエラーハンドリングの確認 |
| **高** | **Supabase テーブル名・スキーマ定義・RLSポリシーの棚卸し** | Portal・Pilot が参照する正確なテーブル名とRLS設定状況の確認（詳細は個別設計書へ） |
| **中** | **SPEC 01 の正確なファイルパスと記載内容の確認** | `04_PORTAL/docs/specs/` 配下のファイル一覧および SPEC 01 に定義されている具体的な数値・表記ルールの転記・リンク化 |
| **中** | **Pilot（`05_PILOT`）および `03_SYSTEMS/v2_CORE` の詳細仕様・画面一覧の追記** | Pilot 側の画面構成・API一覧、および `v2_CORE` の自動化フロー詳細の確認 |
| **中** | **Portal / Pilot 側の定期実行（Vercel Cron 等）の有無と棚卸し** | 画面に紐づかない定期処理が Vercel 側に存在するかどうかの確認 |
| **低** | **管理画面 `ops` タブ（`OpsSummaryPanel`）および `/analyzer`、`/festival/pick`、`/`（ホーム）の仕様詳細** | 各画面の具体的な目的・表示項目・利用状況の確認と、不要機能の整理 |
| **低** | **自己紹介取り込み（`handleProcessIntros`）の今後の扱い** | `/welcome` 参加登録ボタンへの移行完了後、手動取り込み機能を残すか廃止するかの判断 |
| **低** | **リプレイ道筋（`/replay-paths` / `ReplayPathsPanel`）の削除実施タイミング** | 関連コード・メニュー項目の正式削除をいつ行うかの決定 |
