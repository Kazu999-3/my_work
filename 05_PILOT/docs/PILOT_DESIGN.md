---
title: "KTM PILOT（05_PILOT）詳細設計書"
status: experimenting
source_type: empirical
published_at: 2026-12-23
captured_at: 2026-12-23
verified_at: 2026-12-26
tags: [KTM, Pilot, 05_PILOT, Architecture, VOD, Coach, Overlay, Design, SSoT]
---

# KTM PILOT（`05_PILOT`）詳細設計書

本書は、KTM プロジェクト全体設計書（[`02_FACTORY/KTM_DESIGN.md`](file:///home/hatch/workspace/ktm-clean/02_FACTORY/KTM_DESIGN.md)）の個別設計書（④パイロット）である。
`05_PILOT` の実コード・確定仕様（`VOD_ANALYSIS_REDESIGN_SPEC.md`、`secrets-ledger.md` 等）から直接確認できた事実のみを本文に記載し、未実装・未検証・未確認事項は「9. 未決事項」へ集約する。

---

## 更新ルール

1. **構成変更・仕様変更時の同期**: `05_PILOT` の画面・判定閾値・API・認証・DBテーブルを変更した際は、本書および [`02_FACTORY/KTM_DESIGN.md`](file:///home/hatch/workspace/ktm-clean/02_FACTORY/KTM_DESIGN.md) を同時に更新する。
2. **コード優先原則**: 本書と実コードに食い違いが生じた場合は、必ず実コードを確認した上で設計書側を修正する（推測修正は禁止）。
3. **設計書先行（2026-12-24確定）**: 実装の前に設計書を先に直し、設計書から実装に写る順序で進める。変更したら同日中に設計書へ反映し、食い違いを残さない。
4. **閾値変更の記録**: 「4. 解析の判定原則」に記載の数値閾値を変更する際は、単体テストの期待値更新と変更理由を `02_FACTORY/DAILY_LOG.md` へ残すこと。

---

## 1. 概要（役割、技術構成、デプロイ）

### 1.1 プロジェクト内の位置づけと役割

- **本番URL**: `https://ktm-pilot.vercel.app`
- **優先度**: KTM プロジェクトにおける**最優先領域**。
- **役割**: 個人向け LoL 戦術・解析・コーチングコックピット。Riot 公式データ（Match-V5 / Timeline / Live Client Data / DataDragon）、YouTube 解説動画から抽出した戦術知識、および本人の実戦メモを単一サイクル（**試合前 → 試合中 → 試合後 → 知識蓄積**）で循環させる。
- **7大コアプロダクトにおける主担当**:
  - **③ 動画解析（知識マイニング）**: 本命領域。管理画面 YouTube 解析（`/admin/youtube`）・承認統合（`/admin/review`）による知識吸収パイプライン。
  - **⑤ 自作オーバーレイ（試合中の小窓）**: `/overlay` による試合中透過HUD。
  - **⑦ AIコーチ機能**: 試合前の要点（`/pregame`）、詳しい対面対策・試合後深層分析・自動振り返り・1試合1課題ミッション（`/coach`）、よく使うキャラ（`/mypool`）、連敗分析。
  - **④ 記事作成の支援**: `/note` による note 下書き・X 拡散スレッドの確認・コピー・公開管理。
- **知識吸収ツールとの役割分担**:
  - **VOD解析（管理画面 YouTube 解析）が知識吸収の本命**であり、構造化された判断軸・教本・Knowledge Card を生成してプレイ改善・試合解析へ還元する。
  - **翻訳ツール**（`03_SYSTEMS/v2_CORE/live_subtitle_translator/` 等）は、海外配信・動画をその場で見るための**視聴補助**に留め、知識の永続蓄積・構造化は VOD 解析側へ一本化する。

### 1.2 技術構成

`05_PILOT/package.json`・`next.config.mjs`・`vercel.json` の実コードに基づく構成。

| 項目 | 構成・バージョン | 備考 |
| :--- | :--- | :--- |
| **フレームワーク** | Next.js `16.4.6`（App Router / Turbopack） | `experimental.agentUpgrade: 'security'` |
| **UI / スタイル** | React `19.2.8` / TypeScript `5` / Tailwind CSS `4` / `lucide-react` `^1.28.0` | **明るいライトモード基調（白カード×淡いグレー背景）**＋ヘッダーのワンタップでソフトダーク切替（`localStorage['pilot_theme']` 保存）。文字サイズは最低12px以上に底上げ。`/overlay` のみ透過ダーク固定 |
| **データ基盤** | `@supabase/supabase-js` `^2.111.0` | サーバー側で `SUPABASE_SERVICE_ROLE_KEY` を使用 |
| **外部API連携** | Riot Games API（Account-V1 / Match-V5 / Spectator-V5 / DataDragon）、Live Client Data API（`127.0.0.1:2999`）、Lolalytics、Gemini API、YouTube oEmbed / Data API v3 | 既存 Gemini 無料枠内での運用を前提 |
| **テスト / 型チェック** | テスト: `npx tsx --test src/lib/__tests__/*.test.ts`<br/>型チェック: `npx tsc --noEmit` | `node:test` + `node:assert/strict` 形式（Vitest 不使用）。`package.json` に `typecheck` スクリプトは未定義のため `npx tsc --noEmit` を直接実行 |
| **PWA対応** | `src/app/manifest.ts`（`display: standalone`、`share_target: /share-target`） | スマホの YouTube 共有メニューから直接キュー投入可 |
| **開発・起動ポート** | ローカル `3005`（`next dev -p 3005` / `next start -p 3005`） | `dev` / `prebuild` 時に `scripts/compile_champions.mjs` 実行 |

### 1.3 デプロイ・セキュリティヘッダ・必須環境変数

- **デプロイ基盤**: Vercel プロジェクト `ktm-pilot`（Root Directory: `05_PILOT`、リージョン: `hnd1`、`05_PILOT/vercel.json`）。
- **ビルド時前処理**: `prebuild` で `node scripts/compile_champions.mjs` を実行し、ローカルの `01_INTEL/tactics/` やマスター辞書から `src/data/champions_summary.json` 等を生成（**Supabase Egress 0MB 原則**によりビルド時の全件ダウンロードを禁止）。2026-12-24 修正により、`main()` 冒頭（Zero Egress ガードの早期 `return` より前）でローカル完結の `compileNoteDrafts()` を毎回実行するため、事前生成済みキャッシュ存在時でも `src/data/note_drafts.json`・`public/data/note_drafts.json` が Egress 0MB のまま自動更新される。
- **セキュリティヘッダ（`05_PILOT/next.config.mjs`）**: 全パス（`/:path*`）に `X-Frame-Options: SAMEORIGIN`、`Content-Security-Policy: frame-ancestors 'self'`、`X-Content-Type-Options: nosniff`、`Referrer-Policy: strict-origin-when-cross-origin` を付与（`/overlay` は OBS ブラウザソース等で直接開くため影響なし）。
- **主要環境変数（`03_SYSTEMS/docs/secrets-ledger.md` および実コード確認・値は非記載）**:
  - **認証・内部連携**: `PILOT_SECRET_TOKEN`（ログイン合言葉・Bearer認証）、`PILOT_SESSION_SECRET`（セッションCookie署名鍵）、`PILOT_DIGEST_SECRET`（`/api/digest` 生成トリガー認証）
  - **Supabase**: `NEXT_PUBLIC_SUPABASE_URL`、`NEXT_PUBLIC_SUPABASE_ANON_KEY`、`SUPABASE_SERVICE_ROLE_KEY`
  - **外部API・オーナー設定**: `RIOT_API_KEY`、`RIOT_GAME_NAME`、`RIOT_TAG_LINE`、`GEMINI_API_KEY`、`COACH_NORMAL_RIOT_IDS`（任意：サブ垢ノーマル監視用。メイン垢ノーマルは常時対象・SPEC 65）
  - **YouTube・通知・連携**: `YOUTUBE_OAUTH_CLIENT_ID`、`YOUTUBE_OAUTH_CLIENT_SECRET`、`YOUTUBE_OAUTH_REFRESH_TOKEN`、`YOUTUBE_MANUAL_REVIEW_PLAYLIST_ID`、`DISCORD_PILOT_WEBHOOK_URL`、`GITHUB_ACTIONS_TOKEN`（任意：タスク再実行ディスパッチ用）

### 1.4 システム全体アーキテクチャ図

```mermaid
flowchart TB
    subgraph Client["ブラウザ / ローカル環境"]
        Browser["PC / スマホ ブラウザ (PWA)"]
        LoLClient["LoL クライアント<br/>(Live Client Data 127.0.0.1:2999)"]
        EdgeDaemon["PC エッジワーカー<br/>(edge_worker_daemon.py / …0005)"]
        Translator["翻訳ツール (視聴補助)<br/>live_subtitle_translator"]
    end

    subgraph PilotApp["05_PILOT (Next.js / Vercel hnd1: ktm-pilot.vercel.app)"]
        Proxy["src/proxy.ts<br/>(全画面・全API保護 / Cookie & Bearer)"]
        UI["15画面 App Router UI<br/>(src/components/GlobalNavbar.tsx / コーチ / 辞典 / 管理 / HUD)"]
        API["Route Handlers (/api/*)"]
        StaticJSON["静的コンパイルJSON<br/>(champions_summary / note_drafts)"]
    end

    subgraph External["外部基盤・データ"]
        Supabase[("Supabase (PostgreSQL)<br/>辞典 / キュー / 振り返り / ミッション")]
        RiotAPI["Riot API<br/>(Match-V5 / Spectator / DDragon)"]
        Gemini["Gemini API (既存枠)"]
        YouTube["YouTube (oEmbed / Data API)"]
        GHActions["GitHub Actions / pg_cron<br/>(定期振り返り・最適化・同期)"]
    end

    Browser -->|"HTTPS + pilot_session Cookie"| Proxy
    Proxy --> UI
    Proxy --> API
    UI --> StaticJSON
    UI --> API
    LoLClient -.->|"1秒ポーリング (/api/overlay/live-client-data)"| API
    API <-->|"service_role"| Supabase
    API <--> RiotAPI
    API <--> Gemini
    API <--> YouTube
    EdgeDaemon <-->|"キュー消化・ハートビート(…0005)"| Supabase
    GHActions -->|"Bearer Token / x-digest-secret"| Proxy
    Translator -.->|"海外配信視聴時の補助のみ<br/>(DB知識蓄積はVOD解析が担当)"| Browser
```

---

## 2. 画面一覧と役割

### 2.1 共通レイアウトとナビゲーション構造

`src/app/layout.tsx` および `src/components/GlobalNavbar.tsx` に基づく構成。

- **日常4画面の固定ナビ（`lg` 以上は上部バー / `lg` 未満は下部ボトムバー。2027-01-01 オーナー利用実態に合わせて A/B/C へ再編）**:
  1. `チャンピオン辞典`（`/`、短縮名「辞典」）
  2. `YouTube解析`（`/admin/youtube`、短縮名「YouTube」）
  3. `記事の承認`（`/admin/review`、短縮名「承認」）
  4. `試合の対策と振り返り`（`/coach`、短縮名「コーチ」。タブは「詳しい対面対策／試合後／成績の分析」）
- **「その他」メニュー（PCドロップダウン / スマホ全画面ドロワー）**:
  - **試合・知識（6画面）**: `試合前の要点`（`/pregame`）、`試合中の小窓`（`/overlay`）、`よく使うキャラ`（`/mypool`）、`攻略メモの保管庫`（`/library`）、`レーン別の基本`（`/lane-guides`）、`note下書き`（`/note`）、初期設定・Riot ID設定ウィザード（`src/components/OnboardingWizardModal.tsx`）
  - **メンテナンス（3画面・折りたたみ）**: `運用の状態`（`/admin/dashboard`）、`辞典の点検`（`/admin/dict-health`）、`教本の編集`（`/admin/dict-maintenance`）
  - ※ `/share-target` は PWA 共有・ブックマークレット起点、`/login` は未認証リダイレクト先。
- **右端共通アクション**: テーマ切替（☀️ ライト / 🌙 ダーク）、検索（`Ctrl+K` クイックジャンプ）、状態バッジ、通知ベル、取り込みモーダル、プロフィール設定（コンパクト表示・冗長な「ログイン中」文言を撤去）。
- **ナビ非表示画面**: `/overlay`（透過HUD）および `/login`（認証画面）では `src/components/GlobalNavbar.tsx` を非表示にする。
- **共通フッター**: `src/components/SiteFooter.tsx`（1行の極薄フッターへスリム化）。`/overlay`・`/login`・`/share-target` では非表示。
- **ページ案内 ＆ 管理ヘッダー**: `PageGuide` は既定折りたたみとし、メイン昇格した `/admin/youtube`・`/admin/review` では二重ナビ・現在地説明・長い補足・`PageGuide` を撤去してタイトル1行構成へスリム化（`/admin/youtube` のURL追加フォームはタブ直下の最上部へ移動、`/admin/review` の内訳ボード・自動承認履歴は既定折りたたみ、`/coach` はタイトル＋最小限リンク＋3タブ直結、`/` 一覧上部の `PageGuide` も撤去）。

```mermaid
flowchart TD
    Root["KTM PILOT (src/components/GlobalNavbar.tsx)"]
    Root --> Core["日常4画面 (PC上部 / スマホ下部固定)"]
    Root --> OtherContent["その他: ナレッジ ＆ 記事"]
    Root --> OtherAdmin["その他: 運用・管理"]
    Root --> Direct["直通・特殊画面 (ナビ外)"]

    Core --> Top["チャンピオン辞典 (/)"]
    Core --> Pregame["試合前の要点 (/pregame)"]
    Core --> Coach["試合の対策と振り返り (/coach)<br/>詳しい対面対策 / 試合後 / 成績の分析"]
    Core --> MyPool["よく使うキャラ (/mypool)"]

    OtherContent --> Library["攻略メモの保管庫 (/library)"]
    OtherContent --> LaneGuides["レーン別の基本 (/lane-guides)"]
    OtherContent --> Overlay["試合中の小窓 (/overlay)<br/>※ナビ・フッター非表示"]

    OtherAdmin --> Review["記事の承認 (/admin/review)"]
    OtherAdmin --> Note["note下書き (/note)"]
    OtherAdmin --> Dashboard["運用の状態 (/admin/dashboard)"]
    OtherAdmin --> Youtube["YouTube解析 (/admin/youtube)"]
    OtherAdmin --> DictHealth["辞典の点検 (/admin/dict-health)"]
    DictHealth -->|"編集リンク"| DictMaint["教本エディタ (/admin/dict-maintenance)"]
    Dashboard -->|"ショートカット"| DictMaint

    Direct --> Login["ログイン (/login)<br/>※ナビ非表示"]
    Direct --> ShareTarget["共有受け取り (/share-target)<br/>PWA共有 / ブックマークレット・確認付き登録"]
```

### 2.2 全15画面一覧

| # | 画面名 | URL | 実装ファイル（`05_PILOT` 基準） | 主な役割・機能・主要クエリ |
| :--- | :--- | :--- | :--- | :--- |
| 1 | **トップ（チャンピオン辞典）** | `/` | `src/app/page.tsx` | 全173体チャンピオン一覧（初期ロール `JG`・お気に入り優先・エイリアス／ひらがな検索・ソート。フィルター2段・カード2段・レーン札に主／サブ常時表示・凡例はスマホでも全表示）と詳細4タブ（`🛠️ ビルド・ルーン`＝実測統計＋ビルド分岐判断軸、`⚔️ 対面・ピック`＝ピック判断＋対面統計＆メモ、`📖 戦術バイブル`＝要点5枠カード＋Knowledge Card＋文字数固定なし7章統合バイブル、`🎬 元記事・動画`＝根拠動画・記事保管庫。タブナビ上部固定、ヒーロー直下は極薄`⚡0秒チートシート`）、VS直接比較、対面相性チェッカー（初期サンプルなし未選択スタート）。クエリ: `?c=<ChampId>&t=build\|matchup\|bible\|library`（後方互換） |
| 2 | **試合前の要点** | `/pregame` | `src/app/pregame/page.tsx`<br/>`src/app/pregame/_pregame/PregameBriefClient.tsx` | JG専用設計の**試合前30秒版**。複数Riot ID（メイン＋サブ垢）登録対応で、ライブ試合の自動検出（30秒間隔ポーリング・全登録IDを順次確認・タブ非表示時停止。失敗時は理由と次にやることを表示）から、読む順「対面確認→手動設定→今の課題→①要点→②序盤→③ガンク→④詳しく」で対面要点3点・あなたのメモ・序盤プラン（「目安」と根拠1行）・3レーンガンク判断（高/中/低）を1画面集約。初期サンプルは出さず、未選択時は試合検出待ち／手動選択案内のみ表示。要点の出典を表示し、手動設定の保存先・優先順位（URL＞前回保存、ライブ検出で上書き）を明記。クエリ: `?my=&enemy=` |
| 3 | **試合の対策と振り返り（コーチ）** | `/coach` | `src/app/coach/page.tsx` | 3タブ構成（**①詳しい対面対策** `blueprint`＝結論1か所集約＆AI質問。URL指定がない場合は初期サンプルを出さず未選択状態で待機し、自キャラ／相手を選ぶか「定番対面」ボタンで表示。自キャラ／相手は色分け2パネル、JG以外のレーンでは敵JG系パネルを固定表示しない、**②試合後** `postgame`＝今の課題を先頭に、自動振り返り・深層分析・詳細スコア。分類と弱点集計重みの正本は分類バー、**③成績の分析** `analyzer`＝総合診断サマリーが結論の正本、推移グラフは軸・凡例・色の意味明記、指標は意味・母数・期間・根拠表示、目標ランク設定は補助分析が正本、連敗別勝率＆連敗ストッパー・週間サマリー）。取得失敗時はエラー帯＋再試行を出し「データなし」と区別し、データ不足時は定型文を結論として出さない。割合は整数%表示。全機能無料・LLMボタン実行。クエリ: `?tab=blueprint\|postgame\|analyzer&my=&enemy=&lane=&matchId=`（旧 `matchup-memo`/`tempo`/`reflection` は `postgame` 互換） |
| 4 | **よく使うキャラ** | `/mypool` | `src/app/mypool/page.tsx`<br/>`src/app/mypool/_mypool/MyPoolCountersClient.tsx` | メインJG固定6体（ザイラ・ウーコン・ジャーヴァンⅣ・リリア・シヴァーナ・ヴァイ）または辞典お気に入り連動（最大12体）の苦手対面トップ3（Lolalytics Emerald+ 勝率50.0%未満・80戦以上。出し方・根拠を明記）に個人戦績・対面メモ・あなたのメモを重ね表示。並び順の決まり方と追加・削除の操作方法・保存先、★の意味を案内。`/pregame`・`/coach` へ直通 |
| 5 | **攻略メモの保管庫** | `/library` | `src/app/library/page.tsx` | YouTube・X・コーチングノートから収集・構造化した知見アーカイブ検索（初期レーン `JG`、20件＋もっと見る、カテゴリ・レーン・対面・チャンネル・ソート絞り込み。検索対象はタイトル・本文の部分一致と案内し、タグの意味・絞り込みへの効き方、0件時の次の一手、各メモの出典・日付・状態を表示。前日ダイジェスト `src/app/library/DailyDigestCard.tsx`、論理削除＆元に戻す）。クエリ: `?q=&id=&src=&lane=&channel=&matchup=` |
| 6 | **レーン別の基本** | `/lane-guides` | `src/app/lane-guides/page.tsx` | 6区分（`COMMON`/`TOP`/`JG`/`MID`/`ADC`/`SUP`）の章別アコーディオン攻略書（ライトモード完全対応、二重章番号の自動除去、初期は第1章のみ展開、章内検索、重複アーカイブ章統合、2027年基準の凝縮追記＆超肥大ガイド35,000字超の分割最適化対応、下部折りたたみにAI最適化モーダル）。クエリ: `?lane=` |
| 7 | **note下書きファクトリー** | `/note` | `src/app/note/page.tsx` | `note_drafts.json` / `note_threads.json` を静的バンドル＋`/api/note` SWR更新で表示。カテゴリ絞込（空カテゴリは「このカテゴリの下書きはありません」と表示し前の下書きを残さない）、note本文・X拡散スレッド切替、コピーの成功・失敗表示（失敗時は手動コピー代替を案内）、32文字タイトル長チェック、有料境界線プレビュー、公開前チェックリスト・公開ステータス（`localStorage`）管理 |
| 8 | **試合中の小窓（オーバーレイ）** | `/overlay` | `src/app/overlay/page.tsx` | 試合中透過HUD。`/api/overlay/live-client-data` を1秒ポーリング（裏タブ停止）＋`/api/overlay/heartbeat` を10秒送信。CS/分・視界/分・対面CS差・1コア残額・1行ミッション・次戦ルール・戦況RAGヒント・全レーン主導権・対面癖（Habit Radar実測）・オブジェクトカウントダウン・`M` キーミニモード切替。位置・大きさ切替は実際に反映され選択を記憶し、設定項目の説明と保存先（端末内）を表示。敵JGタイマー未記録時は「未記録」と表示。接続断時は試合中表示を残して「更新停止○秒前」を出し、待機画面へ戻すのは `inGame: false` 5回連続（約5秒）時のみ。試合外は待機画面＋サンプルプレビュー |
| 9 | **共有受け取り（Share Target）** | `/share-target` | `src/app/share-target/page.tsx` | PWA `share_target` および PC ブックマークレットの受け口。単体URL（`?url=&text=&title=`）またはプレイリスト一括（`?ids=&title=`）を受信し、開いただけでは登録せずタイトル・URLを見せて確認してから `/api/youtube/queue` へ登録。単体登録後は取消できる成功画面（一括は取消なし・確認画面はあり）。`?popup=1` でも自動では閉じない |
| 10 | **ログイン** | `/login` | `src/app/login/page.tsx` | 合言葉入力フォーム（`POST /api/auth/login`）。成功時に `pilot_session` Cookie（30日・自動延長）を発行し同一サイト内 `?next=` へ遷移（オープンリダイレクト防止 `safeNext`） |
| 11 | **運用の状態** | `/admin/dashboard` | `src/app/admin/dashboard/page.tsx` | 実測値ベースの総合ヘルススコア（100点満点＝タスク実績25＋要対応アラート25＋辞典鮮度25＋ライブラリ25の厳密合計）。「要対応」の数え方はヘルススコア側と1つの定義に統一し画面に定義を明記（失敗タスクは1件ずつ、YouTubeエラー・未承認は各1件、辞典は要更新率50%以上で1件。配点・閾値は不変）。要対応タスク一覧＆一括再実行（結果バナーはカード外に残し成功7秒・失敗は閉じるまで）、PC/クラウドワーカー死活、完全自動化3ループ監視（Loop A/B/C）、ロール別戦術カバー率（60秒可視時ポーリング） |
| 12 | **YouTube動画解析センター** | `/admin/youtube` | `src/app/admin/youtube/page.tsx` | VOD解析の運用ハブ。解析待ちキュー（タブ＋一覧）を先頭に置きタブ内も一覧を先頭、「通常解析」は一覧の下。動画探し・深掘り・ブックマークレットは既定で閉じた折りたたみ。入口は「通常解析／深掘り（教本へ直接追記）／自動で集める（監視登録）」の3分類。稼働状況は要約＋異常警告の常時表示で実測表記のみ（リプレイ取り込み・HUDは「状態はこの画面では確認できません」）。未開拓一括追加は本数・優先度明記＋実行前確認（最大3体×最大2本・優先度低）、深掘りは実行前確認（教本へ直接追記・取り消し不可）＋チャンピオン候補。3タブ（解析キュー `src/app/admin/youtube/QueueTab.tsx` / 監視チャンネル / 監視プレイリスト `src/app/admin/youtube/WatchTab.tsx`）。クエリ: `?tab=queue\|channel\|playlist` |
| 13 | **生成記事の承認 ＆ 教本統合** | `/admin/review` | `src/app/admin/review/page.tsx` | 解析済み未承認知見の審査・教本/レーンガイド/対面DB統合画面。既定は一覧モード、ボタン1つで「1枚ずつ回す（サクサク1枚モード）」へ切替可（`S`キーで後回し対応）。上部は1段目「モード切替＋おまかせ一括処理（自動承認／自動分解／見送り候補一括却下／古い記事保管）」、2段目「絞り込みフィルター（見送り候補含む）」に整理。編集欄で対象チャンピオンを適用した直後に即時承認でき、表示中全件をさばいて残りがある場合は次バッチを自動補充。「表示中N件」は実際の描画件数と一致させ一部表示時は全M件中N件等を明示。キーボードHUD（`J/K` 移動、`Space` 選択、`P/Enter` プレビュー、`A` 承認、`X` 却下、`S` 後回し、`D` 分解、`E` 開閉）、チャンプ確定一括選択、通常の1件承認にも直後の取消（直後の1件のみ、追記は戻らない旨を明記）、プレビュー条件変更後は再計算完了まで承認無効化、分解の直接統合前に件数・統合先・戻せるかどうかを確認、新旧再解析比較（`src/app/admin/review/_review/CompareModal.tsx`）、文単位の宛先振り分けプレビュー |
| 14 | **辞典の点検** | `/admin/dict-health` | `src/app/admin/dict-health/page.tsx` | 正本173体基準で辞典の鮮度3区分（🟢確認済 / 🟡AI最新生成 / 🔴要対応〔旧パッチ・空〕）を一覧・優先トップ10表示。優先ランキングの主操作は「中身を見る」で確認済み化は詳細確認後。一括確認は状態別内訳＋対象一覧の確認モーダル、「確認済みにして次へ」は中身表示後＋実行前確認。スマホ幅はカード形式。取得失敗と0件を分けて表示。正本外の異常レコード警告、行内アコーディオンで辞典全文確認、確認済み切替・AI再リサーチ起票・編集画面直通。クエリ: `?q=&status=&open=` |
| 15 | **チャンピオン教本エディタ** | `/admin/dict-maintenance` | `src/app/admin/dict-maintenance/page.tsx` | 全173体の直接メンテナンス画面。4タブ構成（👑統合マスター教本 `enemy=GLOBAL` Markdown編集 / 🛠️所属レーン・メインロール設定〔保存は `POST /api/champions/roles`〕 / 📋強み・弱み・カウンター・BAN編集 / 📜`knowledge_revisions` 改定履歴＆ロールバック）。タブごとに未保存状態を持ち印を表示。空の教本保存は消える文字数等を明記した強い確認＋逃げ道、復元確認は名前・日時・保存元・文字数と冒頭・未保存の扱いを含む。スマホ幅はチャンピオン選択を開閉式にして編集欄を先行。管理ナビ経由の移動でも未保存確認（共通ヘッダー経由は対象外）。未保存離脱防止・読込失敗時保存ロック搭載。クエリ: `?c=<ChampId>` |

### 2.3 UX改善方針（2026-12-24 実画面棚卸し／2026-12-26 使い勝手改善第1〜10弾 SPEC 66〜73 実装済み）

本番実画面の棚卸し（メイン画面は辞典・ブリーフ・コーチ・プールの日常4画面、その他に攻略ライブラリ、レーン攻略バイブル、インゲームHUD、初期設定モーダル、管理系＝記事承認・note下書き・運用ダッシュボード・YouTube解析・健全性監査・教本エディタ）で確認した指摘。画面構成は第2.2節の全15画面と一致する。詳細は [`PILOT_SCREENS.md`](./PILOT_SCREENS.md) 第2.6節が正で、優先順位は次の6件。

1. 404画面追加（空白黒画面の解消、戻り導線付き）。
2. 数字の母数・期間・算出根拠の明記と矛盾解消（スタッツ直近20戦65%対週間0試合、ライブラリ2,685件対4,841件、健全性スコア85の根拠）。
3. 管理系の文字サイズ・余白・ボタン底上げ、内部用語の言い換え（生エラー・内部パスを出さない）。
4. 「その他」の日常／管理分離、教本エディタ導線統一、ヘッダーアイコンへのラベル。
5. 空表示に「次にすること」を添える。
6. ログイン状態の明示、管理画面の認証要否確認。

画面別指摘（辞典の絞り込みチップ多数・統計出典不明、ブリーフの入力欄多く30秒と矛盾、コーチとブリーフの役割分担不明、プールの用語説明不足、ライブラリ件数定義不統一、バイブルの章番号重複・該当なし181件、HUDの前提説明不足、記事承認580件・密度高い、note下書き0件でも操作有効・内部パス案内、YouTube解析の生エラー・内部用語、健全性監査の色の意味逆転・英語表記不統一）は [`PILOT_SCREENS.md`](./PILOT_SCREENS.md) 第2.6節の画面別表に記録した。

2026-12-26に全ページ巡回候補286件から優先分100件を第1〜10弾（SPEC 66〜73）として実装した。共通方針は、①成功・失敗通知を操作場所の近くに残し失敗は閉じるまで表示、②取得失敗と「データなし」を分け生の例外文を出さない、③結論・分類・設定入口の正本を1か所に集約、④割合は整数%・指標には意味・母数・期間・根拠を添える、⑤登録・承認・一括操作に確認か取消を付ける、⑥状態表示は実測表記のみ、⑦375px幅で横スクロールを出さない。判定ロジック・統計計算・保存先・保存値は変えていない（例外は各SPEC状態欄に明記）。弾ごとの反映内容は [`PILOT_SCREENS.md`](./PILOT_SCREENS.md) 第2.8節が正で、SPEC自体は残す。本番表示確認はプッシュ・デプロイ後に行う。

---

## 3. 主要機能

### 3.1 勝利サイクル＆知識循環フロー図

```mermaid
flowchart LR
    subgraph VOD["知識吸収の本命 (VOD解析)"]
        YT["YouTube動画<br/>(/admin/youtube, /share-target)"] --> Worker["PCエッジワーカー /<br/>vodPipeline (Phase 1-2)"]
        Worker --> Review["承認・教本統合<br/>(/admin/review)"]
        Review --> DB[("辞典 / レーンガイド /<br/>対面DB / Knowledge Card")]
    end

    subgraph Loop["プレイ改善サイクル"]
        Pre["① 試合前<br/>(/pregame 30秒 / /coach 詳細 / /mypool)"]
        InGame["② 試合中<br/>(/overlay 透過HUD)"]
        Post["③ 試合後<br/>(/coach?tab=postgame 深層分析・自動振り返り)"]
        Mission["④ 1試合1課題ミッション<br/>(coach_missions / nextMatchRule)"]
    end

    DB -->|"対面要点・バイブル・Knowledge Card"| Pre
    DB -->|"actionTrigger 1行"| InGame
    DB -->|"Knowledge Card 関連提示"| Post
    Pre -->|"対面・次戦ルール引継"| InGame
    InGame -->|"試合終了検知"| Post
    Post -->|"ひとことメモ追記 / 評価逆流"| DB
    Post -->|"次戦ルール / 課題設定"| Mission
    Mission -->|"次戦ブリーフ＆HUD表示"| Pre
    Mission -->|"1行ミッション表示"| InGame
```

### 3.2 試合後レビュー（`/coach?tab=postgame`）

- **読む順の標準化（SPEC 54・67-104）**: `src/app/coach/PostGameTab.tsx` 冒頭ナビで「① 今の課題 → ② 自動振り返り（結論・メモ） → ③ 試合を選んで深掘り分析 → ④ 詳細スコア」の順に導線を統一し、「今の課題」を実際に先頭位置へ置く。メモ3種類は統合せず保存先と役割を明記する（SPEC 67-107）。`ProcessGrowthCard` は読む順固定の明示と①②番号付き（SPEC 72-109。候補原文が別カードを指していた場合は要再確認）。
- **自動振り返り（`src/app/coach/CoachReviewPanel.tsx` + `/api/cron/soloq-coach` + `/api/coach/reviews`）**:
  - 定期ジョブがソロQ（420）・フレックス（440）・メイン垢＋対象サブ垢のノーマル（400/430/480/490、SPEC 65）の新着試合を検知し、`coach_analyses` へ保存＋`admin_notifications` へベル通知を起票。
  - 一覧取得（`mode: 'history'`）はDB読みのみ（LLM不使用）で試合日時降順ソート・最新1件のみ初期展開。傾向分析（`mode: 'trends'`・`queueScope` でランク／ノーマル別枠、未指定時はソロQ優先）および単試合再生成（`mode: 'regenerate'`）はボタン押下時のみ Gemini を実行。
  - 各行から「📌 次戦のルールにセット（`nextMatchRule`）」「📝 ひとことメモ（`memoOnly: true` → `matchup_sentinel` へ追記し次回 `/pregame` に表示）」「🎬 深層分析・VOD検証へジャンプ」を提供。
  - 履歴取得（読み取りのみ）は通信失敗時に1回だけ自動再試行し、それでも失敗したら平易な日本語のエラー帯＋「再試行」ボタンを出す。生の例外文（`Load failed` 等）は画面に出さず、サーバー側も生の例外文を返さない（詳細はサーバーログ、Riot APIの利用上限はその旨を伝える）。書き込み・AI実行を伴う操作は自動再試行しない（SPEC 67追補）。
  - **レーン別ゴールド差の内訳（SPEC 75）**: 振り返り本文の末尾に、15分時点（15分前に終わった試合は最終フレーム）のレーン別対面ゴールド差（TOP/JG/MID/ADC/SUP、自分のレーン明示）をプログラム側で決定的に追記する。AIが集計値だけ書いて内訳を省略しても本文に残る形にする。タイムライン未取得等で取れない場合は推測で埋めず「データなし」と明記し、一部欠損は欠けたレーン名を併記する。KP40%以下（既存の低関与閾値）で自分以外のレーン側（TOP側／MID側／BOT側＝ADC+SUP合算）にリードがある場合は、最もリードしていた側への合流を根拠数値付きで次戦アクションへ決定的に追加する。KP不明・リードなしの場合は断定せず追加しない。既存の振り返りは再生成せず新規生成分から適用する。
  - **診断結論のロール適合（SPEC 80）**: 総合診断の結論組み立てで、SUPでは分間CSをボトルネック候補から外し、僅差（KP±2%・視界±0.1・デス±0.3・CS±0.3以内）は「平均並み」として断定しない（2026-12-28 yukizo実測で、SUPに「分間CS 7.0+・サイドレーン2ウェーブ回収」と表示される誤判定を修正）。比較表の数値・判定閾値は無変更。
  - **dict-sync再試行（SPEC 81）**: 辞典統合のSupabase操作は、fetchタイムアウト等の接続系エラー時に最大2回再試行する（2026-12-28、Graves/Shyvanaのfetch timeoutでdict-syncが2日連続失敗したため）。
  - **試合後表示の不整合修正（SPEC 82、2026-12-30）**: ①再生時刻付きミス集の日付は振り返り生成日（`created_at`）ではなく試合日時で表示し、自動振り返り一覧と一致させる。試合日時の解決は一覧（`/api/coach/reviews`）と共通化し、`soloq_match_history.game_start_timestamp` を優先、不足分だけ Riot 試合詳細で補完する（同時取得は5件ずつに抑え、補完失敗は表示全体を落とさない）。試合日時が取れない場合は生成日を試合日として表示しない。②「孤立デス」の表示はデスの質集計（`summarizeDeathQuality`）と同じ判定（`evaluateDeathIsolationFromFrame`、最寄り味方距離3,000以上）の結果だけに使う。振り返り生成時に判定結果（`isIsolated`・最寄り味方距離）を `death_timeline` へ保存し、ミス集・次戦HUDの抽出はそれを使う。判定結果が無い既存データは「前後20秒に他キルなし」を孤立と断定せず「単独デス」と表示し、交戦圏内と判定済みのデスは孤立・単独のどちらにも数えない。③自動振り返り一覧の取得は、再試行で成功したらエラー帯を消す（1回目の失敗表示を残さない）。エラー帯は最終的に失敗した時だけ出す。④自動振り返り一覧・傾向・次戦HUDブリッジの取得では、DBに存在しない列（`match_classification`・`timing_comparison`）をselectしない。試合分類は `death_timeline` 等からのフォールバック判定で解決する。列をDBへ追加する場合はマイグレーションと書き込みをセットで行うまでselectに含めない。
  - **アナライザー取得失敗の低減（SPEC 79）**: 100戦取得時の解析失敗（2026-12-28実測5名中3名）を受け、詳細取得のチャンク間待機を600ms→1200ms、429再試行を最大3回→5回（待機は指数的、retryAfter優先）に変更した。取得できた試合数が母数表示で正直に出るため、部分成功でも診断を返す。非同期生成化は購入フロー設計時に別途判断する。
  - **診断品質（SPEC 78）**: 成績の分析に誤差表示（全体・チャンピオン別勝率のWilson 95%区間、50%を跨ぐ場合は「断定できない」）、母数不足表示（全体50戦未満は参考値＋あと何戦で診断成立、チャンピオン別20戦未満は参考値）、スナップショット保存（診断実行時の集計値を `ktm_settings['diagnosis_snapshots']` に直近200件、再測定の比較基準）を追加した（2026-12-28）。判定は `src/lib/diagnosisQuality.ts` の決定的関数。購入フロー・価格は別途。
  - **アナライザー取得上限100戦（SPEC 77）**: 成績の分析（総合診断）の取得上限を直近最大35戦から100戦へ引き上げた（2026-12-28）。カジノコイン実用系「戦績・プール診断」の母数成立が目的で、全体診断の下限50戦・100戦で勝率誤差±10ポイント程度（計算上）。ソロ履歴が無い場合の全キューフォールバックは最大30戦のまま。取得は5件ずつ＋600ms待機で、100戦時は待機だけで約12秒（計算上）。非同期生成化は購入フロー設計時に別途判断する。
  - **同期の最新優先・手動同期・取得エラー可視化（SPEC 76）**: 自動振り返りの取得は日次1回（`/api/cron/soloq-coach`、時間予算240秒）で、画面の履歴は解析済みだけを表示する。処理順はソロQ→ノーマル→フレックスとし、各対象の最新1件を先に処理してから残りを古い順に処理する（打ち切りでも最新試合はその日に解析される。弱点再発集計の時系列逆転を最新1件分に限定するための折衷）。マーカーは古い側から連続完了した範囲の末尾だけを指し、解析済みは `coach_analyses` の存在確認で対象から外すため、途中の失敗で後続へ飛び越えたり最新先行分を再解析したりしない。コーチ画面「試合後」の自動振り返り欄に「今すぐ同期」ボタンを置き、セッション認証のまま同じ取得を実行して結果をその場に表示する。ノーマル取得エラーは応答JSONの `normalFetchErrors` と `ktm_settings['soloq_coach_last_run']` に残し、健康診断はノーマル最新分析の経過日数を表示したうえで、直近実行の取得エラー・ノーマル残りありの打ち切りをWARNにする。
- **1試合深層分析（`src/app/coach/PostGameDeepAnalyticsDashboard.tsx` + `/api/lol/postgame-deep-analytics`）**:
  - Match-V5 詳細＋タイムライン実測値のみを使用。直近6試合から選択可能。
  - **常時表示の要点カード**: 味方トロール・事故マッチ検知（`src/lib/trollDetector.ts`）、AI自動振り返り、What-If 敗因分岐点（最大3件・20秒/近距離戦闘集約＋直後75秒オブジェクト紐づけ＋重み付け根拠）、キル後オブジェクト接続率（`src/lib/objectiveConversion.ts`）、オブジェクト争奪可否の決定的判定＋15分味方デス集計（`src/lib/coachReviewGrounding.ts`）。
  - **小タブ4種（SPEC 53集約）**: `⚔️ 対面・テンポ・ビルド`（15分対面比較・ゴールド推移・ビルド順・目標ランク比較・15分テンポ逆再生）、`🎬 ファイト・VOD・動線`（`src/app/coach/FightVerificationCard.tsx`・`src/app/coach/PathMapCard.tsx`・`src/app/coach/JgRelativeTrackerCard.tsx`・`src/app/coach/VodReviewPointsCard.tsx`）、`📘 戦術バイブル`（`src/lib/postgameBibleAudit.ts`）、`📝 振り返りメモ`。
  - **心構え表示・試合分類（SPEC 55・61）**: 30/30/40の心構えに加え、数値根拠（15分チームG差・他レーンG差・自分対面G差・事故検知）併記の決定的分類（拾い勝ち／不可抗力負け／勝負試合）のみ可。閾値は `src/lib/matchClassification.ts` の `MATCH_CLASSIFICATION_THRESHOLDS`（チーム±3,500G・他レーン±3,000G・自分ガード-1,500G・他味方デス8・弱点重み0.35）。分類と弱点集計重みの説明の正本は試合後タブの分類バーで、重みが何に効くかを1行で説明し、各カードは分類名バッジのみ残して重みの反復表示を落とす（SPEC 68-105。判定・重みの数値は不変）。
- **詳細スコア（初期折りたたみ）**: 0〜14分レーン差（`src/app/coach/LaneDiffCard.tsx`）・定石遵守スコア（`src/app/coach/TacticScoreCard.tsx`）。

### 3.3 試合前（`/pregame`・`/coach?tab=blueprint`・`/mypool`）

- **30秒版（`/pregame`）と詳細版（`/coach?tab=blueprint`）の役割分担**:
  - `/pregame`: ローディング中に30秒で要点確認する JG 専用設計。Riot ID はメインIDに加えてサブID（`pilotProfile.subRiotIds`）も複数登録でき、未検出の間は **30秒間隔** で登録済み全IDに対して `/api/admin/live-match` を順次自動ポーリング（検出成功・タブ非表示・停止操作で自動停止）。検出失敗時は理由（未登録／試合が見つからない／取得エラー等、区別できる範囲）と次にやることへの導線を表示する（SPEC 66-68）。初期サンプル（仮対面・仮レーン顔ぶれ）は表示せず、URL指定・前回保存・ライブ検出のいずれも無い場合は未選択の待機案内のみ表示する。並びは読む順「対面確認→手動設定→今の課題→①要点→②序盤→③ガンク→④詳しく」（SPEC 72-81）。ライブ試合検出時は敵味方10人をレーン自動割当し、対面要点3点＋あなたのメモ（最新2件）、序盤プラン（「目安」と根拠1行。SPEC 67-69）、3レーンガンク判断（ハードCC有無×敵移動手段有無による 高/中/低 3段階・客観事実のみ）、敵JG警戒タイミング、ビルド要点、関連知見リンク、および `src/app/coach/MissionCard.tsx` を表示。要点の出典を表示する（SPEC 73-21）。手動設定は端末内 `localStorage` へ自動保存し、優先順位はURL＞前回保存、ライブ検出成功時は上書きする（SPEC 72-77）。
  - `/coach?tab=blueprint`（タブ名「詳しい対面対策」。SPEC 66-1）: 試合前にじっくり対面設計図（序盤/中盤/終盤の3段階アクション＋理由）、スキル・パス、AIコーチ自由質問、Knowledge Card 30秒チェック（最大3件）を確認する詳細版。読む順と配置を一致させ結論は対面選択の直後に1か所へ集約し根拠を表示する（SPEC 67-91・92、73-22）。URLで対面指定が無い場合は初期サンプル（見本対面）を自動表示せず未選択状態で待機し、自分と相手を選ぶか下部の「定番対面」ボタンを押したタイミングで表示する。対面選択は自キャラ（琥珀・左）／相手（赤・右）の2パネル＋VSバッジ（SPEC 72-98）、レーン未指定時の初期値は対象チャンピオンの本職レーン（SPEC 72-78）、JG以外のレーンでは敵JG系パネルを固定表示しない（SPEC 67-93）。取得失敗時はエラー帯＋再試行（SPEC 67-95）。詳細タブの順序は読む順に合わせ重複結論は再掲明記＋折りたたみ（SPEC 73-116）。
  - `/mypool`: 固定JG6体または辞典お気に入り（最大12体）の Lolalytics Emerald+ 苦手対面トップ3（勝率50.0%未満・80戦以上）に個人戦績・`matchup_sentinel` 対策・あなたのメモを重ね、`/pregame` や `/coach` へ直通遷移。並び順の決まり方と追加・削除の操作方法・保存先、苦手対面の出し方・根拠、★の意味を案内する（SPEC 73-133・134・25）。
- **画面間対面共有**: `src/lib/activeMatchup.ts`（`saveActiveMatchup` / `loadActiveMatchup`）で選択中の自分・対面チャンプを辞典・試合前の要点間で連携。対面チェッカーでは相手を実際に選んだ場合のみ保存して引き継ぎ、相手未明示の選択では保存済みの相手・レーンを残して自分だけ更新する（SPEC 71-62、72-72）。キャラ検索はひらがな照合・候補0件表示・入力途中では確定しない（SPEC 66-97）。

### 3.4 ミッション（1試合1課題ループ）

- **実装**: `src/lib/missionLoop.ts`・`src/app/api/coach/mission/route.ts`・`src/app/coach/MissionCard.tsx`。
- **設計思想**: AI不使用。Match-V5 の試合詳細のみで測れる **6指標**（`deaths`, `cs_per_min`, `vision_per_min`, `control_wards_bought`, `kill_participation`, `damage_share`）を対象に、同ロールの直近平均と目標ランク平均（Supabase RPC `rank_benchmark_averages`）の**中間値（段階ステップ目標）**を1件だけ設定。
- **サイクル仕様**:
  - `REMAKE_SEC = 300`（5分＝300秒未満の試合をリメイク・極端な早期終了として判定除外。2026-12-24 仕様確定・コメント統一済み）。同ロールの直近試合が `MIN_MATCHES = 3` 未満の場合は作成しない。
  - `MASTERY_STREAK = 2`（同じ指標を2回連続達成で次の指標へ進む）、`GIVE_UP_STREAK = 3`（3回連続未達で別指標へ退避）。手動スキップ（`POST { action: 'skip' }`）や振り返り根拠紐づけ（`POST { action: 'attach_evidence' }`）にも対応。
  - 効果測定: 課題設定時 `baseline` と実測 `actual` の改善幅 `effect_delta` および `evaluateMissionBeforeAfter`（意識前後の平均比較）を算出・表示。
  - `src/lib/nextMatchRule.ts`: 試合後処方箋・振り返りからピン留めした1行ルールを `localStorage['pilot_next_match_rule_v1']` とクラウド `ktm_settings['pilot_next_match_rule']` に同期し、`/pregame`・`/overlay` へ引き継ぐ。

### 3.5 VOD解析（知識吸収の本命）

- **既存稼働パイプライン（`/admin/youtube` ＋ `/admin/review`）**:
  - **投入経路**: ① `/admin/youtube` の手動URL追加・監視チャンネル/プレイリスト自動巡回、② `src/app/admin/youtube/ChampionScoutPanel.tsx`（`/api/youtube/scout-champion` で記事0件チャンプを `yt-dlp` 検索し `priority: 'high'` 投入。一括追加は本数・優先度明記＋実行前確認、実態は最大3体×最大2本・優先度低。SPEC 69-230）、③ `src/app/admin/youtube/DeepDivePanel.tsx`（`/api/admin/video-analysis/deep-dive` → `edge_tasks` `video_deep_dive` で対面・マクロ・ビルド3観点深掘り。実行前に教本へ直接追記・取り消し不可の確認＋チャンピオン候補。SPEC 69-233）、④ PWA `/share-target` ＆ PCブックマークレット（単体／プレイリスト最大200本一括。開いただけでは登録せず確認してから登録し、単体は登録後に取消可・一括は取消なし。SPEC 66-183）。
  - **実行基盤**: PC エッジワーカー（`edge_worker_daemon.py`、ハートビート `…0005` を5秒おき更新・120秒途絶で停止判定）が `youtube_queue`（`pending` を `high → medium → low` 順）を処理し、`personal_knowledge` に未承認記事（`review_status: 'pending'`）を生成。解析不可動画は OAuth 経由で手動確認プレイリストへ送致し `manually_closed` 隔離。
  - **運用画面の並びと入口（SPEC 69）**: `/admin/youtube` は解析待ちキューを先頭に置き（タブ内も一覧先頭、「通常解析」は一覧の下）、動画探し・深掘り・ブックマークレットは既定で閉じた折りたたみ。入口は「通常解析／深掘り／自動で集める」の3分類。稼働状況は要約＋異常警告の常時表示で実測表記のみ。
  - **審査・統合（`/admin/review` ＋ `/api/knowledge/review`）**: 「表示中N件」は実際の描画件数と一致させ（SPEC 68-191）、通常の1件承認にも直後の取消を付け（直後の1件のみ、追記は戻らない旨を明記。SPEC 68-198）、プレビュー条件変更後は再計算完了まで承認を無効化し（SPEC 68-211）、分解の直接統合前に件数・統合先・戻せるかどうかを確認する（SPEC 68-216）。 単一チャンプ記事のオートパス一括自動承認（SPEC 58: triage=skip除外、第二パス400字以上＋事実8件以上、検出1体の救済、dryRun内訳表示、90日超の自動アーカイブ仕組み、優先度ソート）、複数チャンプ記事の分解（`decompose_preview` / `decompose_save` / `decompose_auto`、自動分解パス `auto_decompose` はSPEC 58 §3.6: dryRunで分解案全件表示、実行は確認済みids必須・最大5件、未特定は推定分類の表示のみ）、プレビューでの文単位宛先振分（辞典 / レーンガイド / スキップ）、再解析依頼（`article_reanalyze`）と新旧ハイブリッド比較（`src/app/admin/review/_review/CompareModal.tsx`）、自動承認1クリックロールバック。
- **再設計パイプライン（`VOD_ANALYSIS_REDESIGN_SPEC.md`・実装済み純粋関数基盤）**:
  - **Phase 1（`src/lib/vodChunker.ts`）**: 1時間未満は単一チャンク互換、1時間以上は **30分（1,800秒）チャンク＋前後2分（120秒）オーバーラップ** で分割。ローカル複合シグナル（因果・条件構文、15字以上発話密度、序盤/終盤ベースライン）で無言・キュー待ち等を足切り（理由コード・スコア内訳・先頭140字スニペットの監査ログ付き）。1動画1実行あたりの消費上限 **Budget Cap = 最大4チャンク（2時間分相当）**（超過分は `budget_paused` 保持）。
  - **Phase 2（`src/lib/vodPhase2.ts`）**: 原文字幕＋翻訳字幕の併記プロンプトで誤訳を補正し、3カテゴリ（`build` / `matchup` / `decision_reason`）＋固定10語彙 `situation_tag`（新概念は `proposed_tag` へ分離）を抽出。隣接チャンク境界（120秒以内・同カテゴリ・同 `situation_tag`・`target_entities` 重複、空時は60秒以内）を追加APIコスト0で決定論的に統合（情報量が濃い方を正とし補足条件をマージ）。承認・却下ログ集計（30件以上で閾値調整準備完了）を装備。
  - **実行オーケストレータ（`src/lib/vodPipeline.ts`）**: 純粋関数＋テスト基盤のみで本番経路未接続（SPEC 57でPython一本化決定・意図的）。本番は `scripts/article_pipeline.py` → `personal_knowledge` → `scripts/ingest_knowledge_cards.py`。2026-12-24に `analysis_meta.role/champion` 保存漏れ（カード0件の原因）を修正（SPEC 59）。既存記事への遡及はSPEC 59 §7で判定済み（2026-12-24）: championは補完可能、roleは一括補完不可（タグ候補提示のみ）。補完スクリプト `scripts/backfill_article_role_champion.py`（dryRun既定）を実装。2026-12-25 本人決定: 既存記事の再解析はせず**新規記事から Knowledge Card を積む**（SPEC 59 §7.4）。既存記事の role不明スキップは許容し、補完スクリプトは実行しない。

### 3.6 Knowledge Card（知識活用の単一共通スキーマ）

- **実装**: `src/lib/knowledgeCard.ts`・`src/components/KnowledgeCardStrip.tsx`。
- **構造**: `category`（`build` / `matchup` / `decision_reason`）、`championId`、`enemyChampionId`、`role`、`situationTag`（固定10語彙）、`targetEntities`、`timePhase`（`early` / `mid` / `late` / `all`）、`ruleSummary`（1行結論）、`condition`（前提条件）、`exception`（例外）、`actionTrigger`（思考トリガー1行）、`source`（`videoId`, `timestampSec`, `timestampLabel`, 引用）、`metrics`、`status`（`active` / `demoted` / `archived`）。
- **5接続先の厳格ルール（「出さない勇気」＝0件時は `null` で非表示）**:

| 接続先 | 実装関数 / コンポーネント | 表示条件（AND条件・優先順位） | 最大件数・重複制御 |
| :--- | :--- | :--- | :--- |
| **① 試合後** | `queryPostGameCards` / `src/app/coach/PostGameTab.tsx` | `active` AND `championId` 一致 AND `situationTag` 一致 AND `timePhase` 一致（または `all`） | 最大2件（同一 `situationTag` は1件） |
| **② ミッション** | `selectMissionKnowledgeCard` / `src/app/coach/MissionCard.tsx` | `active` AND（任意指定の `championId` 一致）AND（任意指定の `situationTag` 一致）から `effectiveScore` 最高値を選定（現行UI `MissionCard.tsx` は引数未指定で `active` 全体から選定、該当0件は `null`） | 最大1件（0件時は非表示） |
| **③ 試合前** | `queryPreGameCards` / `src/app/coach/MatchupBlueprintCard.tsx` | `active` AND `championId` 一致 AND (`enemyChampionId` 一致 OR `null`) | 最大3件（`matchup`/`build`/`decision_reason` 各1枠・対面一致優先） |
| **④ チャンピオン辞典** | `queryBibleCards` / `src/app/_champions/BibleTab.tsx` | `championId` 一致 AND `status !== 'archived'`（`active` と `demoted` を分離返却） | `active` 表示・`demoted` 折りたたみ |
| **⑤ オーバーレイ** | `src/lib/overlayMission.ts` `buildOverlayMissionLine`（カード選定: `selectMissionKnowledgeCard`） / `src/app/overlay/page.tsx` | 優先順位 `pinnedCard.actionTrigger`（現行UIは `selectMissionKnowledgeCard` で選定）`>` `missionActionRule`（`coach_missions.action_rule`）`>` `nextRule.actionRule` のうち最初の非空文字列（すべて空なら `null`） | 最大1行（空白正規化・60文字超は59文字＋`…`、空時は非表示） |

- **逆流スコア算出と自動降格**:
  - 1クリック評価（`feedbackScore`、ベイズ平滑化・初期値 `0.50`）:
    `clamp((helpful*1.0 + known*0.3 - miss*1.5 + 2.0) / (helpful + known + miss + 4.0), 0, 1)`
  - 再発率改善デルタ（`normalizedImprovement`、データ不足時は中立 `0.50`）:
    `((clamp((beforeRate - afterRate) / max(beforeRate, 0.1), -1.0, 1.0)) + 1.0) / 2.0`
  - 逆流統合スコア: `effectiveScore = 0.25 * confidenceScore + 0.50 * feedbackScore + 0.25 * normalizedImprovement`
  - **自動降格**: `missCount >= 3` かつ `helpfulCount / (helpfulCount + missCount) < 0.2` で `status = 'demoted'` へ自動降格。
- **現状の永続化**: Phase 3a-2まで実装済み（2026-12-24）。`knowledge_cards`/`knowledge_card_feedback`（migration 151、RLS有効化・service_roleのみ）へDB永続化し、`scripts/ingest_knowledge_cards.py` が日次バッチでfacts→カード変換・upsert（uncertainはdemoted開始、role不明は取り込まない）。Pilot API取得＋localStorageフォールバック、評価POST配線済み。表示フィルタは厳格AND検索（`queryPostGameCards`）を試合後タブ・ミッション・オーバーレイへ配線済み。3a-3実装済み（2026-12-24、SPEC 60: 試合前チェック本番接続・辞典表示時集約・demoted折りたたみ）。3a-4実装済み（2026-12-24、SPEC 62: 昇格ゲート厳格化・集計是正バッチdryRun既定・オーバーレイ軽量取得。閾値逆流は評価ログ30件到達後）。

### 3.7 辞典・レーン別の基本（`/`・`/lane-guides`・`/admin/dict-*`）

- **正本基準**: `src/data/champions_summary.json`（DataDragon 準拠・全173体）を分母の正本とし、`dict-health` や `ops-dashboard` では正本外の異常レコードを分離警告。
- **チャンピオン辞典（`/`）**: 一覧フィルター2段・カード2段・レーン札に主レーン太字／サブ薄字を常時表示（BOTはADCと表示）・★／レーン札／🤖のタップ領域確保・凡例（★の意味、ティアの意味と判定根拠、勝率の色分け基準50.0%以上＝緑／未満＝赤／データなし＝灰）はスマホでも全表示（SPEC 71-40・42、72-65〜67、73-18・19・25）。4大タブ（ビルド・対面相性＆キルライン・実戦メモ＆統合マスター教本・攻略メモ知見。タブナビ上部固定、レーン指標・ピック判断は折りたたみ、攻略メモと時間帯別立ち回りは正本タブ以外は再掲明記＋折りたたみ、実戦メモは「やってはいけない絶対地雷行動」が最上部、対面タブのレーン選択は基準レーン切替の副作用明記＋一括クリア、表示ADC統一・照合時のみBOT＝ADC。SPEC 71-45・46・56・59・追補）、VS直接比較（Split View）、対面相性チェッカー（`src/app/_champions/MatchupPicker.tsx`。一覧にも入口・閉じるボタン、初期値はサンプル明記、選択方式と判定根拠を表示、候補は決定ボタン方式、保存済み対面の維持。SPEC 71-39・62、72-72）、ビルド統計の取得失敗は理由＋再試行で表示（SPEC 71-51）、お気に入り・カスタムロール・アイテム翻訳辞書の `ktm_settings` / `champion_lane_roles` クラウド同期（アイテム辞書・レーン所属モーダルは手動保存で未保存警告付き。SPEC 71-64）、改定履歴モーダル。
- **レーン別の基本（`/lane-guides`）**: `lane_guides` テーブルの6区分を章別アコーディオン表示（初期は第1章のみ展開）、章内検索、目次（PC常設＋スマホ用折りたたみ目次）と読み進め案内（SPEC 73-141）、AIガイド最適化・再構築モーダル。
- **攻略メモの保管庫（`/library`）**: 検索対象（タイトル・本文の部分一致）と絞り込みの効き方、0件時の次の一手、タグの意味、各メモの出典・日付・状態を表示する（SPEC 73-142・26・145）。
- **辞典の点検・教本の編集（`/admin/dict-health`・`/admin/dict-maintenance`）**: 点検は優先ランキングの主操作「中身を見る」、一括確認の内訳モーダル、「確認済みにして次へ」の条件、スマホ幅カード形式、取得失敗と0件の分離（SPEC 69-262・263、70-264・266・270）。編集はタブ別未保存状態、空保存の強い確認、復元確認の詳細、スマホ幅の開閉式選択＋編集欄先行、管理ナビ経由の未保存確認（SPEC 66-273、70-274・276・277・279）。管理画面共通ヘッダーに現在画面と使い方の案内を付ける（SPEC 73-28）。
- **鮮度管理と週次最適化**: `/admin/dict-health` で現行西暦パッチ未満または本文空を 🔴 要対応（`stale`）として可視化。運用の状態（`/admin/dashboard`）の「要対応」はヘルススコアと数え方を統一し定義を明記する（SPEC 69-248）。`/api/champions/optimize`・`/api/lane-guides/optimize` で長文教本・第8章蓄積知見の整理（`preview` / 実行）と `src/lib/bibleOptimizeGuard.ts` による品質検証を実施。

### 3.8 オーバーレイ（`/overlay`）

- **データ取得**: サーバー側 Route Handler（`GET /api/overlay/live-client-data`）がローカル LoL クライアントの `https://127.0.0.1:2999/liveclientdata/allgamedata`（自己署名証明書許容・1.5秒タイムアウト）へアクセスし、UI側で1秒間隔ポーリング（`document.hidden` 時は自動停止）。同時に10秒おきに `POST /api/overlay/heartbeat` で `edge_tasks`（`…0006`）へ生存シグナル送信（2分以内を LIVE 判定）。
- **表示要素**:
  - 上部タクティカルバー: 自チャンプ/Lv/KDA、試合時間、CS/分、視界/分、対面CS差、所持ゴールド＆1コア目残額（3,100G基準）、**今日の1行ミッション**（`buildOverlayMissionLine`：優先順位 `KnowledgeCard.actionTrigger > coach_missions.action_rule > nextMatchRule.actionRule`、無ければ非表示、最大60文字）、位置（四隅）＆文字サイズ（0.85/1.0/1.15）切替（実際に反映され選択を記憶する。SPEC 66-150。設定項目の説明と保存先〔端末内〕を表示。SPEC 73-147）。
  - 補助バッジ: 次戦ルール、戦況RAGヒント（`getLiveTacticalInsight`）。
  - 左上: 全レーン主導権＆パワースパイク HUD（`calculateLanePriority`）。
  - 右上: 対面の傾向（試合開始時に `/api/lol/habit-radar` から直近5試合実測の初手ワード・1stリコールを1回のみ取得。実測なしの時は定石タイマーのみ表示し推測はしない）、`M` キーで極小ミニモード切替、オブジェクト（ドラゴン/バロン）カウントダウン・フラッシュ/ワード手動タイマー・敵JGトラッカー（タイマー未記録時は「未記録」と表示し、記録済みで時間が経過した「使用可能」と区別する。SPEC 67-152）。
  - 試合外待機画面: 状態色点凡例（試合中/待機/未接続）とサンプルHUDプレビュー表示トグル。接続断時は直前の試合中表示を残したまま「更新停止○秒前（接続が切れています）」を表示し再接続で自動復帰、待機画面へ戻すのは `inGame: false` が5回連続（約5秒）した場合のみ（SPEC 68-151）。

### 3.9 連敗集計（`src/lib/lossStreakStats.ts`・`/api/soloq/loss-streak`・`src/app/coach/LossStreakStatsCard.tsx`）

- **集計ロジック（`src/lib/lossStreakStats.ts`）**:
  - `soloq_match_history` から対象 PUUID の試合履歴を最大5,000件ページング取得。
  - **同一セッション定義**: 純粋関数 `src/lib/lossStreakStats.ts` は前試合終了（`game_end_timestamp` または `start + game_duration`、無ければ `start`）から次試合開始までが **3時間以内（`DEFAULT_MAX_GAP_HOURS = 3`）** を同一セッションとみなす。間隔を超えると連敗数・セッション敗数・直近3試合履歴をリセット。
    - ※ **現行APIの実挙動注記**: `GET /api/soloq/loss-streak`（`src/app/api/soloq/loss-streak/route.ts`）は `soloq_match_history` から `game_start_timestamp, win` のみを取得して `calculateLossStreakStats` へ渡しているため、**現行APIのセッション判定は実質 `start` 基準（前試合開始〜次試合開始が3時間以内）**となっている。
  - **算出条件（全8条件）**: `after1Loss`（1敗直後）、`after2Losses`（2連敗直後）、`after3PlusLosses`（3連敗以上直後）、`notAfter2Losses`（2連敗直後以外）、`sessionAfter1Loss` / `sessionAfter2Losses` / `sessionAfter3Losses`（セッション内通算1〜3敗直後・連敗不問）、`afterLWL`（負け→勝ち→負け直後）。
- **UI表示（`src/app/coach/LossStreakStatsCard.tsx` → `StatsAnalyzerTab.tsx` 常設）**:
  - 2026-12-24 に旧自己記録折りたたみ（`MySoloQDashboard.tsx`）から独立切り出しし、**`/coach?tab=analyzer`（成績の分析タブ）へ常時表示で移設完了**。
  - 「同一セッション内の連敗別勝率（95%信頼区間）」カードに、実測試合数と Wilson 95%信頼区間を `勝率43%（76試合、幅33〜55%）` 形式（整数%丸め。SPEC 67-111・追補）で表示（0試合時は「データなし（0試合）」）。
  - 併せて Riot API 直近20戦から実連敗数を検出し、2連敗で15分／3連敗以上で30分のクールダウンタイマー付き連敗ストッパー警告を表示。

---

## 4. 解析の判定原則（デスは総数でなく質、数値閾値、信頼区間表示）

### 4.1 グラウンディング大原則（SPEC 57：`src/lib/coachReviewGrounding.ts`）

1. **決定論的判定先行**: 勝敗要因・オブジェクト争奪可否・デスの質・立ち位置はすべて TypeScript の純粋関数と固定閾値で決定的に計算し、LLM には「計算済み判定と根拠数値の文章化」のみを担わせる。
2. **根拠数値の強制と「データなし」明記**: 評価語（「テンポ」「最適」「効率」「重要」「慎重」等）には定量数値または時刻の併記を必須とし、データ欠損時は推測せず「データなし」と明記する。
3. **事後自動バリデーション（`validateAndCleanPostGameReview`）**: LLM 出力（`advice` / `rootCauses` / `actionItems` / `weaknesses`）から、以下の5種違反コードを正規表現検査で検出し文単位で自動除去する：
   - `UNCONTESTABLE_BLAME`: 「争えなかった」確定オブジェクトへの視界不足・位置取り・寄り遅れ等の責任転嫁
   - `UNGROUNDED_HP_ADVICE`: 高HP（70%以上）または帰還後HP不明デスに対するHP管理助言
   - `SOLO_AS_MULTI`: 関与1人のソロキルに対する「複数人」「囲まれ」「ガンクを受けた」等の表現
   - `DEATH_COUNT_ONLY_BLAME`: デス総数だけを根拠にした「デス数○（要改善）」等の断定
   - `UNGROUNDED_EVALUATION`: 根拠数値のない抽象評価語

### 4.2 デスは総数でなく「質」で判定する原則

- **総数単独断定の禁止**: 「デス数10（要改善）」のように総数だけで弱点断定することをプロンプト・事後バリデーション双方で禁止。
- **5つの質的軸による決定的分類（`summarizeDeathQuality` / `evaluateConsecutiveDeathChains`）**:
  1. **孤立デス vs 交戦圏内デス**: デス時刻最寄りフレーム（最大30秒差）で最寄り味方距離 `>= 3,000` かつ半径 `2,500` 内に他味方0人を「孤立デス」、それ以外を「交戦圏内デス」と分類。
  2. **150秒以内の連続デスチェーン（3段階深刻度）**: 150秒以内の短間隔デスを1組（チェーン）に束ね、以下の基準で深刻度を分類（**弱点・減点対象は「深刻」「中」のみ**、「参考」は除外）：
     - **深刻（`severe`）**: （孤立または前後15秒以内味方交換キルなし）**AND** デス直後90秒以内に敵オブジェクト/自軍建造物喪失
     - **中（`moderate`）**: 上記2条件の **いずれか一方** に該当
     - **参考（`reference`）**: 両方非該当（交戦圏内での交換あり・オブジェクト喪失なし）
  3. **デス直後90秒以内のオブジェクト／建造物喪失**: 同一喪失イベントが複数デスに二重計上されないよう1対1管理。
  4. **ソロキル vs 複数人関与**: `killerId > 0 && assistingParticipantIds.length === 0` をソロキルとして厳密区別。
  5. **直前HP%（鮮度付き）と帰還購入考慮**: 直前90秒以内にスナップショット後の `ITEM_PURCHASED`（`ITEM_UNDO` 反映済）がある場合は `UNKNOWN_RECALLED` としてHP管理助言を禁止。`>= 70%` は `HIGH` として同じく禁止。

### 4.3 実コード確定の主要数値閾値一覧

| 領域・モジュール | 定数 / 条件名 | 確定数値 | 判定内容・備考 |
| :--- | :--- | :--- | :--- |
| **オブジェクト争奪可否**<br/>`src/lib/coachReviewGrounding.ts` | `OBJECTIVE_PRE_WINDOW_MS` | `60,000 ms`（60秒） | 発生前味方デス確認窓 |
| | `OBJECTIVE_TRADE_WINDOW_MS` | `90,000 ms`（90秒） | 反対側での別オブジェクト/敵タワー獲得を「交換妥当」とする窓（1対1割当） |
| | `OBJECTIVE_GROUP_WINDOW_MS` | `60,000 ms`（60秒） | 同種モンスター（グラブ複数体等）を1争奪に束ねる窓 |
| | `PIT_NEARBY_RADIUS` / `RECENT_DEATH_EXCLUDE_MS` | `3,000 units` / `35,000 ms` | ピット周辺人数カウント半径／直前死亡除外窓 |
| | `UNCONTESTABLE_PRIOR_ALLY_DEATHS` | `>= 2人` | 直前60秒味方デス2人以上で単独「争えなかった」 |
| | `SEVERE_NEARBY_GOLD_DIFF` | `<= -2,500G` | 近接レーン合計ゴールド差で単独「争えなかった」 |
| | `UNCONTESTABLE_NEARBY_GOLD_DIFF` | `<= -1,500G` | 全近接レーン不利／直前1デス以上／人数-1以下のいずれか併発で「争えなかった」 |
| | `PIT_OUTNUMBERED_DIFF` | `<= -2人` | 味方−敵人数差が-2以下＋直前1デス以上で「争えなかった」 |
| **デスの質・HP**<br/>`src/lib/coachReviewGrounding.ts` | `HIGH_HP_PCT` / `RECENT_RECALL_WINDOW_MS` | `70%` / `90,000 ms` | 高HP判定閾値／直前帰還購入検出窓 |
| | `CONSECUTIVE_DEATH_WINDOW_MS` | `150,000 ms`（150秒） | 連続デスチェーン判定窓（交換キル窓は前後 `15,000 ms`） |
| | `DEATH_OBJECTIVE_LOSS_WINDOW_MS` | `90,000 ms`（90秒） | デス直後オブジェクト/建造物喪失窓 |
| | `EARLY_15M_CUTOFF_MS` | `15分`（900,000 ms） | 序盤15分味方レーン別デス集計境界 |
| **立ち位置・バックドア**<br/>`src/lib/fightPositionVerifier.ts` | `FIGHT_PRESENCE_RADIUS` | `2,500 units` | 交戦参加・周囲人数カウント半径（約1画面幅） |
| | `ABSENT_DISTANCE_THRESHOLD` | `4,500 units` | ファイト不在判定距離（未関与時・徒歩12秒以上） |
| | `ISOLATION_ALLY_DISTANCE_THRESHOLD` | `3,000 units` | 孤立デス最寄り味方距離（徒歩8秒以上） |
| | `OBJECTIVE_FIGHT_WINDOW_SEC` / `RADIUS` | `±45秒` / `3,500 units` | オブジェクト戦抽出時間窓・半径 |
| | `BACKDOOR_KILL_SEPARATION_DISTANCE` | `4,000 units` | インヒビター以上喪失時のバックドア分離距離（または防衛味方0人） |
| | `SPLIT_PUSH_MIN_TIME_SEC` / `CS_GAIN` | `840秒 (14:00)` / 確定`6`・推定`3` | 14分以降のスプリットプッシュ検知（距離 `>= 4,500`） |
| **What-If・接続率**<br/>`src/lib/whatIfAnalyzer.ts`<br/>`src/lib/objectiveConversion.ts` | `MULTI_TURNING_POINT_GOLD_DROP_THRESHOLD` | `<= -2,000G`（最大3件） | 5分以降の1分急落抽出（0件時は `-800G` 未満の最大1件フォールバック） |
| | 戦闘集約 / 直後オブジェクト紐づけ | `20秒`・距離 `3,500` / `+75秒` | 近接キルを1戦闘集約し直後75秒の結果を紐づけ |
| | 振り返り優先度重み | 自分デス `×1.35` / 関与 `×1.15` / 不在 `×1.25` / リード未回復 `×1.20` | 分岐点の重要度根拠表示 |
| | `OBJECTIVE_CONVERSION_WINDOW_MS` | `120,000 ms`（2分） | キル/アシスト関与後2分以内の主要オブジェクト接続率（目標既定 `35%`） |
| **JG相対指標・事故検知**<br/>`src/lib/postgameJgMetrics.ts`<br/>`src/lib/trollDetector.ts` | 15分 JG相対指標 勝利ボーダー | 敵JG比 `KP > 0` かつ `Death < 0` | 目安勝率 約74% ボーダー（出典の原典は確認できていないため、画面ではモデル名を一般的な言い換え＋目安表示＋整数%丸めとし、コード内コメント・設計書の記載範囲を併記。SPEC 67-111。10分CS維持目標 `72 CS`、1周目S `<= 2:45`・A `<= 2:55`） |
| | VODピンポイント抽出 | オブジェクト前後 `±4秒` デス / キル後 `30秒` 確保 | Lv9未満キル後60秒で自CS `<= 1` かつ敵CS `>= 4` をファームロス検出 |
| | 味方事故マッチ検知（Severe） | 靴 `>= 2足` / 同素材 `>= 4個` / 15分超Lv `<= 6` / 非SUP与ダメ `< 1200`＆KP `<= 10%` / `>= 10`デス＆`>= 0.55`/分＆KP `<= 20%` / `0-1`キル`>= 12`デス＆KP `<= 15%` | 不可抗力試合としてメンタル保護判定 |
| **ミッション・VOD・連敗**<br/>`src/lib/missionLoop.ts`<br/>`src/lib/vodChunker.ts`<br/>`src/lib/lossStreakStats.ts` | ミッション判定定数 | `MIN_MATCHES=3` / `MASTERY_STREAK=2` / `GIVE_UP_STREAK=3` / `REMAKE_SEC=300` | 目標値は `baseline` と目標ランク平均の中間（`REMAKE_SEC=300`＝5分未満除外を正として確定） |
| | VODチャンク・予算上限 | `30分(1800s)` / 重複 `±2分(120s)` / 上限 `4チャンク` / 短尺閾値 `1時間(3600s)` | 1チャンク上限 `24,000字`、境界重複照合 `120秒`（フォールバック `60秒`） |
| | 連敗セッション間隔 | `DEFAULT_MAX_GAP_HOURS = 3`（3時間） | 純粋関数は前試合終了〜次試合開始3時間以内を同一セッション判定（※現行 `GET /api/soloq/loss-streak` は `game_start_timestamp, win` のみ取得のため `start` 基準で判定） |

### 4.4 信頼区間表示の原則（Wilson Score Interval）

- **採用方式**: 連敗別勝率（`lossStreakStats.ts`）では正規近似ではなく **95%信頼区間（Wilson score interval、$z = 1.96$）** を採用する。
  - 採用理由: サンプル数が少ない条件（数試合〜数十試合）や勝率 0% / 100% の境界でも区間が `[0, 100]` に安全に収まり、母数不足による早計な判断（過剰解釈）を防止できるため。
- **計算・返却仕様**: `ConditionWinRate` は `{ games, wins, winRate, ciLow, ciHigh }` を小数点第1位まで保持し、`games === 0` の場合は `winRate / ciLow / ciHigh` すべて `null` を返す（0%と補完しない）。
- **UI表示形式（`src/app/coach/LossStreakStatsCard.tsx`）**: 勝率・`ciLow` / `ciHigh` を整数%に丸めし、`勝率43%（76試合、幅33〜55%）` の形式で表示（SPEC 67-111・追補。内部保持は小数点第1位のまま）。0試合時は `データなし（0試合）` と明記する。

---

## 5. API一覧（主要なもの）

すべての API は特記なき限り `src/proxy.ts` により保護される。`Bearer可` 列に `✅` がある14パスは `proxy.ts` の `BEARER_ALLOWED_PATHS` に登録されており、`PILOT_SECRET_TOKEN`・`CRON_SECRET`・`SUPABASE_SERVICE_ROLE_KEY` のいずれかの Bearer 認証で自動化（GitHub Actions / Bot / スクリプト）から呼出可能（`/api/push/notify-admin` は移行互換で `x-bot-secret` も許可）。

※ シェル禁止制約により全ディレクトリ機械走査は未実施のため、以下は実コードから直接確認した主要 API である（未確認の細部補助 API は「9. 未決事項」へ記載）。

### 5.1 認証・設定・ダイジェスト

| エンドポイント | メソッド | 認証・Bearer可否 | 主な役割・主要入力パラメータ |
| :--- | :--- | :--- | :--- |
| `/api/auth/login` | `POST` | 公開（レート制限あり） | 合言葉検証 → `pilot_session` Cookie発行（15分10回・フェイルクローズ・失敗時800ms遅延）<br/>入力: JSON `{ token }` |
| `/api/auth/link` | `GET` | 公開（レート制限あり） | ブックマーク `?token=` の受け口 → Cookie発行＆リダイレクト<br/>入力: Query `?t=<合言葉>&next=<同一サイト相対パス>` |
| `/api/auth/logout` | `POST` | 公開（Cookie読取） | セッション失効（メモリ＋`edge_tasks`）＆ Cookie削除<br/>入力: Cookie `pilot_session`（ボディなし） |
| `/api/pilot/settings` | `GET` / `PUT` | セッション必須 | お気に入り、アイテム辞書、カスタムロール、Lolalyticsメタ、次戦ルール、`pilot_profile` の取得・保存<br/>入力: GET=なし / PUT=JSON `{ key: 'favorites'\|'itemDict'\|'laneRoles'\|'nextMatchRule'\|'highResHistory'\|'profile', value }` |
| `/api/digest` | `GET` | **独自制御**（`proxy.ts` 除外） | 保存済み前日ダイジェストはシークレットなしで返却。未生成時は `x-digest-secret: PILOT_DIGEST_SECRET` または Bearer 一致時のみ生成・保存<br/>入力: Query `?date=YYYY-MM-DD`（任意・既定JST前日）、未生成時は Header `x-digest-secret` または `Authorization: Bearer` |

### 5.2 コーチ・試合前・試合後・連敗分析

| エンドポイント | メソッド | 認証・Bearer可否 | 主な役割・主要入力パラメータ |
| :--- | :--- | :--- | :--- |
| `/api/lol/postgame-deep-analytics` | `GET` | セッション必須 | 直近6試合一覧＋選択1試合の深層分析（15分対面比較、テンポ、JG相対指標、What-If、ファイト検証、事故マッチ検知、接続率、オブジェクト争奪可否）<br/>入力: Query `?summoner=<名前#タグ>`（または `?puuid=`）`&matchId=`（任意） |
| `/api/coach/reviews` | `POST` | セッション必須 | 自動振り返りの履歴取得（`mode: 'history'`・DB読込のみ。通信失敗時はクライアントが1回だけ自動再試行）、傾向分析（`mode: 'trends'`・Gemini実行）、単試合再生成（`mode: 'regenerate'`）。エラー応答は生の例外文を返さず平易な文言を返す（SPEC 67追補）<br/>入力: JSON `{ mode: 'history'\|'trends'\|'regenerate', summoner, limit?, matchId? }` |
| `/api/coach/mission` | `GET` / `POST` | セッション必須 | 1試合1課題の自動判定・次課題生成（`GET`）、スキップ・根拠紐づけ（`POST`）<br/>入力: GET=Query `?riotId=`（省略時環境変数） / POST=JSON `{ action: 'skip'\|'attach_evidence', riotId?, sourceType?, evidenceSummary?, evidenceRef?, actionRule? }` |
| `/api/cron/soloq-coach` | `GET` | セッション / **Bearer可 ✅** | ソロQ・ノーマル・フレックスの新着試合自動振り返り生成＋ベル通知起票（時間予算240秒、各対象の最新1件を先行処理、ノーマル取得エラーは応答 `normalFetchErrors` と `soloq_coach_last_run` に記録。Bot `runCoachDailyJob`・`soloq-coach-poll.yml`・コーチ画面「今すぐ同期」ボタンから呼出、SPEC 76）<br/>入力: なし（`ktm_settings['pilot_profile']` 優先、未設定時は環境変数 `RIOT_GAME_NAME`/`RIOT_TAG_LINE`・`COACH_NORMAL_RIOT_IDS` 参照） |
| `/api/cron/soloq-trends` | `GET` | セッション / **Bearer可 ✅** | 週次ソロQ傾向集計（2026-12-24 04_PORTAL から移設、`coachTrends.ts`＋`geminiClient.ts` 利用、`portal-weekly-crons.yml` から呼出）<br/>入力: なし |
| `/api/cron/freshness-check` | `GET` | セッション / **Bearer可 ✅** | ナレッジ7テーブル鮮度監視＆`dict_fact_check_queue` 滞留検知アラート（2026-12-24 04_PORTAL から移設、`portal-weekly-crons.yml` から呼出）<br/>入力: なし |
| `/api/soloq/history-sync` | `POST` | セッション / **Bearer可 ✅** | `soloq_match_history` への遡及バックフィル（20件チャンク・最大300件・429中断再開対応）<br/>入力: JSON `{ offset?, riotId? }`（省略時は Query `?riotId=` → `pilot_profile` → 環境変数） |
| `/api/soloq/loss-streak` | `GET` | セッション必須 | `soloq_match_history`（最大5,000件）から同一セッション連敗別勝率＋95%信頼区間（Wilson）を算出（※現行実装は `game_start_timestamp, win` のみ取得のためセッション判定は `start` 基準）<br/>入力: Query `?riotId=<名前#タグ>`（省略時環境変数） |
| `/api/soloq/reflections` | `GET` / `POST` | セッション必須 | 振り返り記録の取得・保存、および自動振り返りからの「ひとことメモ」専用追記（`memoOnly: true` → `matchup_sentinel` 同期）<br/>入力: GET=Query `?matchId=` または `?limit=` / POST=JSON `{ champion, memoOnly?, enemyChampion?, matchupMemo?, matchId?, win?, laneResult?, mentalRating?, reflectionNote?, nextFocusPoint? }` |
| `/api/lol/matchup-blueprint` | `GET` | セッション必須 | 試合前詳細・ブリーフ向け対面設計図、弱み・カウンター・対面メモ・クリア速度返却<br/>入力: Query `?my=<ChampId>&enemy=<ChampId>&lane=`（既定 `JarvanIV` / `LeeSin` / `JUNGLE`） |
| `/api/admin/live-match` | `POST` | セッション必須 | Spectator-V5 による進行中ライブ試合検出・参加者分析（`maxDuration: 120`）<br/>入力: JSON `{ riotId: "<名前#タグ>" }` |
| `/api/lol/habit-radar` | `GET` | セッション必須 | 対面プレイヤーの直近試合タイムラインから初手ワード・1stリコール等の癖を実測集計（10分メモリキャッシュ）<br/>入力: Query `?puuid=` または `?riotId=<名前#タグ>`、`&count=1..10`（既定5） |
| `/api/coach/feedback-scout` | `GET` / `POST` | セッション / **Bearer可 ✅** | Loop B 実戦フィードバック：直近7日敗戦から知識不足対面を最大2体抽出（`GET`）、スカウト済み記録で14日間重複抑制（`POST`）<br/>入力: GET=なし / POST=JSON `{ scoutedChampions: string[] }` |

### 5.3 VOD解析・YouTube・知識承認・ライブラリ

| エンドポイント | メソッド | 認証・Bearer可否 | 主な役割・主要入力パラメータ |
| :--- | :--- | :--- | :--- |
| `/api/youtube/queue` | `GET` / `POST` / `PATCH` / `DELETE` | セッション必須 | 解析キュー一覧（記事紐づけ・ステータス別件数）・単体/一括登録（oEmbed補完）・状態変更・OAuthプレイリスト送致＆クローズ<br/>入力: GET=Query `?limit=&offset=&status=&channel=&sort=&q=&meta=1` / POST=JSON `{ url, title?, priority?, source? }` または `{ videoIds[], priority?, source? }` / PATCH=JSON `{ action: 'retry_all_errors'\|'set_priority'\|'close'\|'close_to_playlist', id?, ids?, priority? }` または `{ id, status, resetRetries? }` / DELETE=Query `?id=<11桁動画ID>` |
| `/api/youtube/worker-status` | `GET` | セッション必須 | PCエッジワーカー死活（`…0005` 120秒判定）・現在処理中動画・24h完了/失敗件数<br/>入力: なし |
| `/api/youtube/scout-champion` | `GET` / `POST` | セッション / **Bearer可 ✅** | 未開拓（記事0件）チャンピオン一覧取得、`yt-dlp` 検索によるキュー投入<br/>入力: GET=なし / POST=JSON `{ championId, limit?, priority? }` または `{ action: 'batch', role?, priority? }` |
| `/api/youtube/playlist/add` | `POST` | セッション / **Bearer可 ✅** | OAuth 経由で指定動画を YouTube プレイリストへ追加（`BEARER_ALLOWED_PATHS` 登録済）<br/>入力: JSON `{ videoId, playlistId? }` |
| `/api/admin/video-analysis/deep-dive` | `GET` / `POST` | セッション必須 | 動画深掘り解析タスク（`edge_tasks: video_deep_dive`）の起票・直近状況取得<br/>入力: GET=なし / POST=JSON `{ videoUrl, champion? }` |
| `/api/knowledge/review` | `GET` / `POST` | セッション / **Bearer可 ✅** | 未承認知見一覧（3秒キャッシュ・再解析タスク自動復旧）・プレビュー・承認統合・却下・オートパス・分解・再解析依頼・自動承認一覧/ロールバック<br/>入力: GET=Query `?mode=recent_auto&limit=` または `?offset=&limit=&champion=&type=&channel=&lane=&q=&sort=&quality=` / POST=JSON `{ action: 'approve'\|'reject'\|'preview'\|'auto_pass'\|'rollback_auto'\|'decompose_preview'\|'decompose_save'\|'decompose_auto'\|'reanalyze'\|'discard_reanalysis', id?, ids?, ... }` |
| `/api/knowledge/integrate` | `POST` | セッション / **Bearer可 ✅** | 指定記事または `id` 昇順バッチで未統合記事をチャンピオン辞典へ統合（`BEARER_ALLOWED_PATHS` 登録済）<br/>入力: JSON `{ ids[] }` または `{ mode: 'batch', afterId?, limit?, onlyPending?, onlyApproved? }` |
| `/api/library` | `GET` / `POST` / `PATCH` / `DELETE` | セッション必須 | 攻略メモの保管庫一覧（60秒キャッシュ・レーン/チャンネル/対面/検索）・単一本文取得（`POST`）・論理削除（`DELETE`）・復元（`PATCH`）<br/>入力: GET=Query `?q=&champion=&category=&channel=&lane=&matchupOnly=&sort=&limit=&offset=&source=` / POST=JSON `{ id }` / PATCH=JSON `{ id, restore: true }` / DELETE=JSON `{ id }` |

### 5.4 辞典・レーンガイド・マイプール・note・オーバーレイ・運用管理

| エンドポイント | メソッド | 認証・Bearer可否 | 主な役割・主要入力パラメータ |
| :--- | :--- | :--- | :--- |
| `/api/lane-guides` | `GET` | セッション必須 | 全6区分のレーン別の基本取得＋正本173体基準ロール別対象数<br/>入力: なし |
| `/api/lane-guides/optimize` | `GET` / `POST` | セッション / **Bearer可 ✅** | 週次レーンガイド最適化の対象取得・`preview`・実行（`src/lib/bibleOptimizeGuard.ts` 検証）<br/>入力: GET=Query `?minChars=&limit=` / POST=JSON `{ action: 'preview'\|'apply', lane, optimizedBody?, force?, sourceTitle? }` |
| `/api/champions/optimize` | `GET` / `POST` | セッション / **Bearer可 ✅** | 週次チャンピオン教本最適化の対象取得・`preview`・実行<br/>入力: GET=Query `?minChars=&limit=` / POST=JSON `{ action: 'preview'\|'apply', championId, optimizedStrategy?, force?, sourceTitle? }` |
| `/api/mypool/counters` | `GET` | セッション必須 | 固定JG6体または指定最大12体の Lolalytics 敵JG苦手対面＋`matchup_sentinel`＋個人戦績取得（1時間キャッシュ）<br/>入力: Query `?summoner=<名前#タグ>&champions=<カンマ区切り最大12体>`（いずれも任意） |
| `/api/note` | `GET` | セッション必須 | `public/data/note_drafts.json` からの note 下書き一覧返却<br/>入力: なし |
| `/api/overlay/live-client-data` | `GET` | セッション必須 | ローカル LoL クライアント（`127.0.0.1:2999`）の実況データ取得・整形<br/>入力: なし（サーバーがローカルクライアントへ直接問合せ） |
| `/api/overlay/heartbeat` | `POST` | セッション必須 | HUD稼働中ハートビートを `edge_tasks`（`…0006`）へ upsert<br/>入力: JSON `{ version?, inGame?, ... }`（任意） |
| `/api/system/status` | `GET` | セッション必須 | 状態バッジ用：PCワーカー（`…0005`）＆HUD（`…0006`）の死活・`lastSeenIso` 返却（2026-12-24 `hud.lastSeenIso` の `workerRow` 誤参照を `hudRow` へ修正済み）。`status` 文字列は実測表記（応答あり／なし・最終応答）に揃える（SPEC 69-225追補。`active`・`lastSeenSec` 等の判定・数値は不変）<br/>入力: なし |
| `/api/admin/ops-dashboard` | `GET` | セッション必須 | 運用の状態画面用の実測統計一括集計（ワーカー・タスク・辞典鮮度・ロールカバー率・未承認件数・Loop監視）<br/>入力: なし |
| `/api/admin/dict-health` | `GET` | セッション必須 | 正本173体基準の辞典鮮度集計・異常行検出・優先確認トップ10（補助ルート `/detail`・`/verify` あり）<br/>入力: なし |
| `/api/admin/dict-maintenance` | `GET` / `POST` | セッション必須 | 単一チャンピオンの教本・基本戦術・ロール・改定履歴の取得（`GET`）、および教本/基本戦術保存・ロールバック（`POST`）。※ロール保存は `/api/champions/roles` を使用<br/>入力: GET=Query `?champion=<ChampId>` / POST=JSON `{ action: 'save_global'\|'save_facts'\|'rollback', champion, title?, strategy?, strengths?, ..., revision_id? }` |
| `/api/champions/detail` | `GET` | セッション必須 | 単一SSoT `src/data/champions_detail_map.json`（49.88MB）をサーバーメモリに1回だけ読み込み、指定ID（最大10件）分だけ返すAPI。クライアントJSからの直接バンドル回避用（Egress 0MB）<br/>入力: Query `?id=<ChampId>` または `?ids=<A,B>` |
| `/api/champions/roles` | `GET` / `POST` | セッション必須 | チャンピオン所属ロール（`champion_lane_roles` 優先＋`src/data/custom_roles.json` 同期）の取得・保存。`/admin/dict-maintenance` のロール保存タブおよび辞典ロール更新で使用（`BOT → ADC` 正規化）<br/>入力: GET=なし / POST=JSON `{ champion, roles[] }` または `{ bulk: Record<string, string[]> }` |
| `/api/admin/tasks/auto-retry` / `retry-all` | `POST` | `auto-retry` は **Bearer可 ✅** | 失敗タスクの自動/一括再起票<br/>入力: `auto-retry`=JSON `{ limit? }` / `retry-all`=JSON `{ ids[] }` |
| `/api/admin/notify` | `POST` | セッション / **Bearer可 ✅** | 管理者通知送信（Discord Webhook 直結、未設定時は旧04フォールバック）<br/>入力: JSON `{ body`（または `message`）`, app?, title?, worst?, color?, counts? }` |
| `/api/push/notify-admin` | `POST` | セッション / **Bearer可 ✅** / `x-bot-secret` | 外部ワーカー（`edge_cloud_worker.py` / `herald.py`）からの管理者通知登録（`admin_notifications`＋エラー時 `DISCORD_PILOT_WEBHOOK_URL` 転送。2026-12-24 04_PORTAL から移設）<br/>入力: JSON `{ type, title, body?, url?, data?, level? }` |

---

## 6. データ（Supabase主要テーブル、知識基盤との関係）

### 6.1 Supabase 主要テーブル一覧（実コード `.from(...)` 確認済み）

| カテゴリ | テーブル名 / RPC | 主な用途・保持内容 | 主な読み書き元（`05_PILOT`） |
| :--- | :--- | :--- | :--- |
| **知識・辞典** | `personal_knowledge` | YouTube解析・取込で生成された個別知見記事（`review_status`, `reanalysis_of`, `is_atomic`, `tags`〔`__DELETED__`, `__SUPERSEDED__`, `__DECOMPOSED__`, `AUTO_APPROVED_TAG` 等〕） | `/api/library`, `/api/knowledge/review`, `/api/digest`, `/api/youtube/queue`, `/api/youtube/scout-champion`, `/api/admin/ops-dashboard` |
| | `matchup_sentinel` | チャンピオン統合マスター教本（`enemy='GLOBAL'`）、個別対面メモ（`enemy!=GLOBAL`・本人のメモ追記含む）、および `matchup_id='SYSTEM_METRICS'` のクラウドワーカー実行記録 | `/api/admin/dict-maintenance`, `/api/lol/matchup-blueprint`, `/api/mypool/counters`, `/api/champions/optimize`, `/api/soloq/reflections`, `/api/admin/ops-dashboard` |
| | `champion_facts` | 全173体の基本戦術事実（`strengths`, `weaknesses`, `counter_champions`, `must_ban_champions`, `patch`, `confidence`, `last_verified_at`） | `/api/admin/dict-health`, `/api/admin/dict-maintenance`, `/api/lol/matchup-blueprint`, `/api/admin/ops-dashboard` |
| | `lane_guides` | 6区分（`COMMON`/`TOP`/`JG`/`MID`/`ADC`/`SUP`）のレーン別の基本本文（`body`, `source_count`, `updated_at`） | `/api/lane-guides`, `/api/lane-guides/optimize`, `/api/knowledge/review`, `/api/admin/ops-dashboard` |
| | `knowledge_revisions` | 教本・辞典の更新前後スナップショット（`before_text`, `after_text`, `target_key`, `source_id`）。手動編集・自動承認のロールバック原資 | `/api/admin/dict-maintenance`, `/api/knowledge/review` |
| | `champion_lane_roles` | チャンピオンごとの所属レーン・優先順位（`champion`, `role`, `rank`） | `/api/champions/roles`（読取・書込）、`/api/pilot/settings`（読取・書込）、`/api/admin/dict-maintenance`（読取のみ） |
| | `daily_digests` | 前日解析ダイジェストの永続キャッシュ（`date`, `payload`, `generated_at`） | `/api/digest` |
| **VOD・ワーカー** | `youtube_queue` | YouTube解析キュー（`id`〔11文字動画ID〕, `url`, `title`, `channel_name`, `status`〔8状態〕, `priority`〔high/medium/low〕, `retry_count`, `date_added`, `published_at`） | `/api/youtube/queue`, `/api/youtube/worker-status`, `/api/knowledge/review`, `/api/library`, `/api/admin/ops-dashboard` |
| | `edge_tasks` | 非同期タスクキュー＆汎用ストア。`video_deep_dive`・`article_reanalyze` 等に加え、固定UUIDハートビート（`…0000` 共有、`…0005` ローカルPCデーモン、`…0006` HUDハートビート）、認証ログ（`login_failure`, `pilot_session_revocation`）も格納 | `/api/youtube/worker-status`, `/api/overlay/heartbeat`, `/api/system/status`, `/api/admin/video-analysis/deep-dive`, `/api/knowledge/review`, `/api/admin/ops-dashboard`, `src/lib/tokenAuth.ts`, `src/lib/loginRateLimit.ts` |
| **コーチ・戦績** | `coach_analyses` | 試合ごとのAI自動振り返り（`puuid`, `match_id`, `queue_id`, `win`, `champion`, `enemy_champion`, `weaknesses`, `advice`, `focus`, `focus_achieved`） | `/api/cron/soloq-coach`, `/api/coach/reviews`, `/api/lol/postgame-deep-analytics`, `/api/mypool/counters` |
| | `coach_missions` | 1試合1課題ミッション台帳（`puuid`, `role`, `metric`, `target`, `baseline`, `benchmark`, `target_tier`, `status`, `actual`, `effect_delta`, `action_rule`, `evidence_summary`, `last_checked_match_id`）。`status='active'` は PUUID あたり1件の一意制約 | `/api/coach/mission` |
| | `soloq_match_history` | ソロQ戦績履歴（`puuid`, `match_id`, `game_start_timestamp`, `win`, `champion`, `role`, KDA）。連敗集計・曜日時間帯ヒートマップ・キュー種別補正の原資 | `/api/soloq/history-sync`, `/api/soloq/loss-streak`, `/api/coach/reviews` |
| | `soloq_reflections` | 2026-08-25以前の自己振り返り記録（`match_id`, `mental_rating`, `win_lose_reason_tags`, `reflection_note`, `matchup_memo`, `next_focus_point`） | `/api/soloq/reflections` |
| | `rank_benchmark_averages` *(RPC)* | 目標ランク帯・ロール別のベンチマーク平均を返すDB関数（`p_tier`, `p_division`, `p_days`） | `/api/coach/mission` |
| **設定・通知** | `ktm_settings` | KVS設定テーブル（`pilot_fav_champions`, `pilot_item_dict`, `lolalytics_lane_meta_stats`, `pilot_next_match_rule`, `pilot_profile`, `soloq_owner_puuid`, `soloq_last_analyzed_match`, `flex_last_analyzed_match`, `loopb_recent_scouts` 等） | `/api/pilot/settings`, `/api/cron/soloq-coach`, `/api/soloq/history-sync`, `/api/admin/ops-dashboard` |
| | `admin_notifications` | ベル通知一覧（`coach_review` 等のタイトル・本文500字・遷移URL・既読フラグ） | `/api/cron/soloq-coach`, `src/components/NotificationBell.tsx` |
| **Portal共有参照** | `ktm_players`, `ktm_matches`, `recruitments`, `recruitment_activity_logs`, `matchup_log` | 運用の状態（`/api/admin/ops-dashboard`）がKTM全体の稼働状況・件数集計のために読み取り専用で参照 | `/api/admin/ops-dashboard` |

※ 監視チャンネル・監視プレイリスト用テーブル（`youtube_channels` 等）の正確なスキーマおよび全テーブルの RLS ポリシー一覧はシェル解禁後に棚卸し予定（「9. 未決事項」）。

### 6.2 ローカル知識基盤（`01_INTEL/`・`02_FACTORY/`）および Egress 防衛との関係

```mermaid
flowchart LR
    subgraph LocalRepo["ローカル知識・工場 (Git管理)"]
        Intel["01_INTEL/<br/>tactics/*.md (戦術バイブル)<br/>_LOL/ddragon_master_dict.json"]
        Factory["02_FACTORY/<br/>_LOL/note_stocks/<br/>01_DRAFTS/note/*.md"]
    end

    subgraph BuildStep["ビルド前コンパイル (prebuild)"]
        CompChamp["compile_champions.mjs"]
        CompNote["compile_note_drafts.mjs"]
    end

    subgraph PilotRuntime["05_PILOT 稼働層 (Vercel)"]
        StaticData["src/data/*.json<br/>(champions_summary / detail_map / note_drafts)"]
        PublicData["public/data/note_drafts.json<br/>(/api/note 参照用)"]
        MemCache["サーバーメモリキャッシュ<br/>(review 3秒 / library 60秒 /<br/>queueMap 15分 / mypool 1時間)"]
        PilotUI["05_PILOT 画面・API"]
    end

    subgraph CloudDB["Supabase (実行時SSoT)"]
        SupaDB[("matchup_sentinel / champion_facts /<br/>personal_knowledge / lane_guides")]
    end

    Intel --> CompChamp --> StaticData
    Factory --> CompNote --> StaticData
    CompNote --> PublicData
    StaticData -->|"0MB Egress で即時参照"| PilotUI
    PublicData -->|"0MB Egress (/api/note SWR参照)"| PilotUI
    SupaDB <-->|"オンデマンド差分取得・書込"| MemCache <--> PilotUI
```

- **Supabase Egress 0MB 原則の実装**:
  - ビルド（`prebuild`）ではローカルの `01_INTEL/`・`02_FACTORY/` から静的 JSON（`src/data/*.json` および `public/data/note_drafts.json`）を生成し、Supabase からの巨大データ全件ダウンロードを禁止（`compile_champions.mjs` は Zero Egress 早期 `return` 前にローカル完結の `compileNoteDrafts()` を実行するため、`note_drafts.json` は常に最新化される）。
  - 一覧API（`/api/library`, `/api/knowledge/review`, `/api/youtube/queue`）では本文全列取得を避け、オンデマンド詳細取得＋サーバーメモリキャッシュ（3秒〜1時間）＋PostgREST 1,000件上限回避ページングを徹底。
  - 画面側の定期ポーリングは `src/lib/useVisiblePolling.ts`（タブ表示中のみ実行）を使用し、Vercel Fluid Active CPU と Supabase ログ消費を抑制。

### 6.3 ロール識別子対応表（レイヤー別表記と正規化ルール）

`05_PILOT` 内では外部API（Riot Match-V5）由来の正式名と、UI・DB・集計側の短縮名が併存している。新規実装・API連携時は下表の変換ルールに従って正規化すること。

| 概念 | Riot API / `src/lib/riot.ts` / `coach_missions` / `soloq_match_history` | `/coach` 画面・`/api/lol/matchup-blueprint`（`normalizeCoachLane`） | レーンガイド・ライブラリ・承認（`src/lib/laneDetector.ts` `LaneKey` / `lane_guides` / `champion_lane_roles` 書込） | 辞典集計・`scripts/compile_champions.mjs` / `/api/admin/ops-dashboard` | 備考・変換ポイント |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **トップ** | `TOP` | `TOP` | `TOP` | `TOP` | 全レイヤー共通 |
| **ジャングル** | `JUNGLE` | `JUNGLE`（`JG` を吸収） | `JG` | `JG` | `src/lib/riot.ts` では Smite(ID 11) 所持・`JUG`・中立CS>40も `JUNGLE` 化 |
| **ミッド** | `MIDDLE` | `MID`（`MIDDLE` を吸収） | `MID` | `MID` | `src/lib/riot.ts` の判定フォールバック既定値は `MIDDLE` |
| **ボット / ADC** | `BOTTOM` | `ADC`（`BOT` / `BOTTOM` を吸収） | `ADC`（`/api/pilot/settings`・`/api/champions/roles` で `BOT → ADC` 変換） | `BOT`（`compile_champions.mjs` で `ADC → BOT` 変換、カバー率集計も `BOT`） | **最も表記ゆれが多い区分**（`BOTTOM` / `BOT` / `ADC`）。参照元ごとの吸収変換が必須 |
| **サポート** | `UTILITY` | `SUP`（`UTILITY` / `SUPPORT` を吸収） | `SUP` | `SUP` | `src/lib/missionLoop.ts` の `excludeRoles` は Riot 形式の `'UTILITY'` / `'JUNGLE'` を指定 |
| **全レーン共通** | — | — | `COMMON`（フィルタ全件時は `ALL`） | — | `lane_guides` 6区分・`/library`・`/admin/review` で使用 |

---

## 7. 認証

### 7.1 保護境界（`src/proxy.ts`）

- `05_PILOT` は個人用コックピットだが本番URLが公開されており、API が `SUPABASE_SERVICE_ROLE_KEY` で DB を更新できるため、**`src/proxy.ts` が全ページ・全APIを一括保護**する。
- **除外パス（`matcher` 対象外）**: `/login`、`/api/auth/*`、`/_next/static`、`/_next/image`、`favicon.ico`、`icon.png`、`/icons/*`、`manifest.webmanifest`、`robots.txt`（旧 `/tools/*` 除外は 2026-12-31 に `src/proxy.ts` から撤去完了）。
- **ルート側独自制御**: `/api/digest` のみ `proxy.ts` を通過させ、保存済み返却は公開・未生成時の生成トリガーのみ `x-digest-secret: PILOT_DIGEST_SECRET` または Bearer で検証。

### 7.2 認証フロー（Cookieセッション / ブックマークリンク / 自動化Bearer）

```mermaid
sequenceDiagram
    actor User as ユーザー / 自動化
    participant Proxy as src/proxy.ts
    participant AuthAPI as /api/auth/login or link
    participant DB as Supabase (edge_tasks)
    participant App as 05_PILOT 画面・API

    alt 経路1: 画面ログイン (/login)
        User->>AuthAPI: POST /api/auth/login { token }
        AuthAPI->>DB: isLoginBlocked(clientIp) [15分10回]
        alt DB障害時
            AuthAPI-->>User: 503 (フェイルクローズ停止)
        else 上限超過
            AuthAPI-->>User: 429 (15分待機)
        else 合言葉不一致
            AuthAPI->>DB: recordLoginFailure(ip) + 800ms遅延
            AuthAPI-->>User: 401
        else 検証成功 (safeTimingCompare)
            AuthAPI-->>User: 200 + Set-Cookie: pilot_session (HttpOnly/30日/HMAC-SHA256)
        end
    else 経路2: ブックマーク (?token=合言葉)
        User->>Proxy: GET /任意パス?token=xxx
        Proxy-->>User: 307 Redirect -> /api/auth/link?t=xxx&next=/任意パス
        User->>AuthAPI: GET /api/auth/link (同一レート制限適用)
        AuthAPI-->>User: 307 Redirect -> /任意パス + Set-Cookie: pilot_session
    else 経路3: GitHub Actions / 常駐スクリプト
        User->>Proxy: Request (Authorization: Bearer <TOKEN>) [BEARER_ALLOWED_PATHS 11パス限定]
        Proxy->>App: verifyToken または SERVICE_ROLE_KEY 一致で通過
    end

    User->>Proxy: 通常アクセス (Cookie: pilot_session)
    Proxy->>DB: decodeAndVerifySession (署名・期限・失効確認)
    alt 残り有効期限 < 15日
        Proxy->>App: 通過 + slideSessionCookie (30日へ自動延長)
    else 有効
        Proxy->>App: 通過
    else 無効・期限切れ・失効済み
        Proxy-->>User: APIは401 JSON / 画面は /login?next=... へリダイレクト
    end
```

### 7.3 セキュリティ実装詳細（`src/lib/tokenAuth.ts` / `src/lib/loginRateLimit.ts`）

- **Cookie形式（SPEC 02）**: 合言葉そのものは保存せず、`${sessionId}.${createdAt}.${expiresAt}.${HMAC-SHA256}` 形式のランダム署名付きセッションCookie（`pilot_session`、`HttpOnly`、`SameSite=Lax`、本番 `Secure`、有効期限30日、残り15日未満でスライディング自動延長）を発行。旧 Cookie `pilot_auth_token` は廃止・ログアウト時に併せて破棄。
- **タイミング攻撃対策 ＆ ブロックリスト**: `crypto.timingSafeEqual` を用いた `safeTimingCompare` で比較。過去に公開されていた開発用合言葉の SHA-256 ハッシュ（`BLOCKED_DEV_TOKEN_HASH`）に一致する値が環境変数に設定されている場合は未設定扱い（全拒否）にする。
- **署名鍵**: 専用 `PILOT_SESSION_SECRET` を優先使用。本番未設定時は警告ログを出しつつ `PILOT_SECRET_TOKEN` へフォールバック。
- **サーバー側セッション失効**: `POST /api/auth/logout` 時にメモリ失効キャッシュ（`memoryRevokedSessions`）と `edge_tasks`（`task_type: 'pilot_session_revocation'`）の双方へ記録し、Cookie 再利用を遮断。
- **レート制限（フェイルクローズ）**: `x-forwarded-for` 先頭IP単位で15分間10回まで。失敗履歴は `edge_tasks`（`task_type: 'login_failure'`, `payload.app: '05'`）に記録し、DB障害時は無制限通過させず **HTTP 503 で安全にログイン停止**する。

---

## 8. 決定事項

実コードおよび設計経緯から確定しており、今後の実装で覆さない決定事項（捨てた案・没理由を含む）。

1. **VOD解析が知識吸収の本命、翻訳ツールは視聴補助**
   - 理由：視聴中の字幕翻訳だけでは判断理由・条件分岐が資産化されないため、知識の抽出・重複統合・活用ループは管理画面 YouTube 解析へ一本化する。
2. **デスは総数ではなく「質」で評価する（SPEC 57）**
   - 捨てた案：「デス数○（要改善）」のような総数単独での弱点断定。
   - 理由：交戦圏内での価値ある交換デスと、孤立・150秒連続・直後オブジェクト喪失デスを混同すると誤指導になるため。
3. **根拠なき固定数値・推定ダミー表示の完全廃止**
   - 捨てた案：① 試合前の「Lv6 推定致死量バースト（手書き係数＋固定HP1150）」（2026-10-08削除）、② オーバーレイの固定対面の癖（2:48・5:15・4:10）（2026-10-16廃止）、③ リコール損失 `回数×30G` 等の根拠なき採点、④ note 公開実績の固定ダミー値。
   - 理由：実測でない数値を実測のように出すとシステム全体の信頼を損なうため。実測がない時は「データなし」または非表示とする。
4. **Knowledge Card の「出さない勇気」（厳格AND条件・0件非表示）**
   - 理由：的外れな知見を無理に提示するとユーザーが機能を見なくなるため、曖昧時は0件（`null`）とする。
5. **VOD解析の長時間対応パラメータ確定（`VOD_ANALYSIS_REDESIGN_SPEC.md`）**
   - 30分チャンク＋前後2分オーバーラップ、1動画1実行の Budget Cap は **最大4チャンク（2時間分相当）**、1時間未満は単一チャンク互換、境界重複は追加APIコスト0の決定論的ルール、タグは `situation_tag` 固定10語彙＋`proposed_tag` 昇格型。
   - 捨てた案：新規有料API導入、自由タグ生成、全チャンク薄く要約。
   - 理由：既存 Gemini 無料枠内で「浅く広く」ではなく「狭く深く」吸収するため。
6. **全機能無料・LLMの明示的ボタン実行とコスト防衛**
   - 理由：Gemini 日次クォータ枯渇と Supabase Egress 超過を防ぐため、一覧画面では DB 読取のみ行い、傾向分析・再生成・最適化等の LLM 処理はボタン操作や制御された定期ジョブに限定する。
7. **15分10回のフェイルクローズ認証 ＆ 署名付きランダムセッションCookie（SPEC 02）**
   - 捨てた案：合言葉そのものを Cookie に保存する旧 `pilot_auth_token` 方式、DB障害時にログインを通すフェイルオープン方式。
8. **試合前30秒版（`/pregame`）と詳細版（`/coach?tab=blueprint`）の分離、および旧自己記録の自動振り返りへの一本化**
   - 理由：ローディング中の30秒確認と試合前のじっくり研究では求められる情報密度が異なるため。また手動自己記録は記録漏れで実戦績とズレるため、自動振り返り＋ひとことメモへ一本化した（2026-08-25以前のデータは折りたたみ履歴として保持）。
9. **日常4画面の固定ナビ集約（SPEC 53 / 54）**
   - 日常導線は「辞典・ブリーフ・コーチ・マイプール」の4画面に絞り、ライブラリ・レーンガイド・管理系は「その他」配下へ集約する。
10. **`REMAKE_SEC` は 5分（300秒）を正とし、連敗集計UIは成績の分析タブ（`/coach?tab=analyzer`）に常設する（2026-12-24 確定）**
    - 理由：極端な早期終了を含めて300秒未満をミッション判定から除外する実装を正としてコメントを統一。また現役の連敗別勝率（95%信頼区間）と連敗ストッパーは旧自己記録折りたたみから `LossStreakStatsCard.tsx` として分離・移設し、分析時にすぐ参照可能にした。
11. **ポータル側裏方ジョブ（`soloq-coach` / `soloq-history-sync` / `soloq-trends` / `freshness-check` / ワーカー通知 `/api/push/notify-admin`）を `05_PILOT` へ完全移設（2026-12-24 確定）**
    - 理由：個人分析・知識鮮度・ワーカー通知を `05_PILOT` 完結に集約し、`04_PORTAL` との責務境界を明確化。
12. **表示数値には母数・期間・算出根拠を添え、空表示には「次にすること」を添える（2026-12-24 実画面棚卸しで確定、SPEC 66〜73で実装）**
    - 理由：スタッツ・ライブラリ件数・健全性スコアで定義不明の矛盾が実画面で確認されたため（第2.3節）。根拠なき数値の廃止（決定3）を、定義明記まで含めて運用する。
13. **使い勝手改善の共通方針（2026-12-26、SPEC 66〜73で確定）**
   - 失敗通知は操作場所の近くに残し閉じるまで消さない。取得失敗と「データなし」を分け、生の例外文を画面に出さない。結論・分類・設定入口の正本は1か所に集約し、他は再掲明記・折りたたみ・表示のみにする。割合は整数%表示、出典不明のモデル名は目安表示にする。登録・承認・一括操作には実行前確認か直後の取消を付ける。状態表示は実測表記のみとし、実測できないものは「確認できません」と書く。
   - 理由：誤認・誤操作・データ消失と、初めての人の迷いを減らすため（第2.8節＝`PILOT_SCREENS.md` 第2.8節）。
14. **2027年パイロット再設計方針（2026-12-31確定：柱2 HUD × 柱3 試合後ループ統合 ＋ 保守性5点）**
   - **対象外（現状維持／見送り）**：柱1（YouTube解析・全173体辞典インプット基盤）は現状維持。JGトラッキング詰将棋・3秒ドリルは見送り（`DECISIONS_DEFERRED.md` 記録済）。
   - **Phase A（保守基盤＋HUD行動トリガー＆音）**：① 2027年シーズン環境定数を `src/lib/seasonConstants.ts` へ集約、② ロール表記ゆれを `src/lib/roleNormalizer.ts` へ統一、③ リコールタイミング通知（ドラ/バロン出現60〜75秒前かつ所持700G以上またはピンク未所持／通常時1,200G以上）、④ オブジェクト「ギブ推奨」ブレーキ（出現60秒前〜湧き中：ドラ1〜2本目＆チーム総アイテムG `-2,000G` 以下、自分1,000G以上未消費、敵JGとLv差、対象サイドレーン劣勢の4条件。2つ以上または①単独でギブ推奨、1つで注意、ソウル・エルダー・バロン時は劣勢警告へトーン調整）、⑤ 通知音設定（`OFF / SEのみ / 音声あり`＋クールダウン制御）。
   - **Phase B（1秒粒度ログ＋自動ブリーフ＋試合後答え合わせ）**：WebView2 HUD（`run_webview_hud.py` ＋ `/overlay`）を唯一の正本とし、試合中の1秒粒度ログ（デス直前HP%・未消費G、リコール/ギブ通知の遵守・無視）を専用構造へ保存して `/coach?tab=postgame` で答え合わせ。さらにロード画面〜開幕90秒の自動ブリーフ表示（LCK式自動格納）を統合。
   - **Phase C（試合後出口統一＋連戦ブレーキ＋効果測定＋掃除）**：不可抗力負けの初期折りたたみ、出口の2本化（今の1課題＋対面メモへスリム化）、試合後1タップ状態チェック×連敗ストッパー連動、5試合ビフォーアフター効果測定のHUD還流、`src/proxy.ts` の `/tools/*` 残骸撤去。

15. **使いやすさレビュー新規5件の修正（2027-01-02、AI相互レビュー→本人「全部直す」決定）**
   - ①ライト基調の薄見出し不可視：原因は `--color-stone-100` が淡色（#e2e8f0）のままだったこと。濃色へ修正し `--color-stone-600` を補完。同一要素の濃色背景＋`text-zinc-950`/`text-black` ボタンは白文字を維持（無効時含む）。overlay除外は維持。
   - ②承認画面の読み込み中0件誤認：初回読み込み中は件数を「—」表示＋スケルトンカード、下部ナビ分の下余白を確保。一括ボタンの無効見た目を明確化。
   - ③下部ナビ：5番目は常に「その他」表示（現在画面はドット＋ハイライトで示す）、背景を不透明化して本文の透けを解消。
   - ④承認画面の一括操作（自動承認・自動分解・一括却下・保管）は既定で折り畳み、開いてから押す形に変更（実行前の確認ダイアログは従来どおり）。運用クリック数は1回増える。
   - ⑤試合前の説明文は1行要約＋折り畳み（「使い方・表示の説明を開く」）にし、対面カード・今の課題を初画面へ寄せる。
16. **使いやすさ次点10件の修正（2027-01-02、本人「10件全部直す」決定）**
   - 候補一覧286件の原文はリポジトリ内に残っておらず、次点は同日の実画面レビューで見えた問題から選定。①記号凡例を折り畳み＋ティア対応の言い換え ②コーチタブをスマホ幅で3つ収める ③試合後「読む順」を①〜⑤に振り直し ④試合前チャンピオン名の切れ解消＋検索プレースホルダ短縮 ⑤レーン絞り込みの間隔 ⑥ライト基調のカード境界を一段濃く ⑦ヘッダーアイコンに常時ラベル ⑧非操作の見出しからオレンジを外し操作・選択に限定 ⑨overlayトグルをグループごとに折り畳み（ポップオーバー時は開いた状態） ⑩overlay状態凡例で現在状態を明示＋位置/大きさボタンの折り返し防止。
17. **他画面巡回の上位10件修正（2027-01-02、本人「上位10件全部直す」決定）**
   - 一般6画面＋管理4画面をスマホ幅巡回。①読めない見出し・ボタン（zinc/slate/stone-50のライト再マッピング追加、note・教本編集の固定黒背景をbg-zinc-950へ、辞典点検「中身を見る」を橙地白文字へ） ②読み込み中0件誤認を「—」表示へ（ライブラリ・YouTube・教本） ③週間レポート0件に集計期間違いの注記 ④成績分析の集計範囲説明を折り畳み ⑤横スクロール列の右端フェード ⑥プレースホルダ短縮3件 ⑦無効ボタンを一律に薄く ⑧ヘッダー不透明化 ⑨教本タブの潰れ防止＋下部余白 ⑩案内文の位置・折り畳みラベルの一致。
18. **巡回の残り8件修正（2027-01-02、本人「巡回の残りも直す」決定）**
   - レーン選択の折り返し防止、変更リンクのボタン化、レーン切替の枠付け＋序章案内の言い換え、カテゴリ切替の折れ防止、マイプールボタンの拡大、更新ボタンの説明・実行待ちの定義明記、一括再試行の配置分離＋確認明記、確認済みボタンの弱め表示＋アイコンボタンへのラベル追加。
19. **パイロット基盤・品質・性能の8項目横断改善（2027-01-02、本人「1〜8まで対応して」決定）**
   - ① 本番Cron移設漏れ（`/api/cron/freshness-check`・`/api/push/notify-admin` を `05_PILOT` に配備、廃止済み `soloq-trends` をワークフロー・`proxy.ts` から除去）。
   - ② Geminiモデル直指定5箇所を撤去し `geminiClient.ts` の `FALLBACK_MODELS` 優先順へ一本化。
   - ③ `champions_detail_map.json`（49.88MB・単一SSoT維持）のクライアント直接 `import` を解消し、`/api/champions/detail` 経由のオンデマンド取得＋キャッシュへ移行（`MatchupTab.tsx` は軽量 `champions_summary.json` へ切替）。
   - ④ `src/lib/apiError.ts` を新設し、APIルート（57ファイル・89箇所＋`?.message` 8箇所）の生エラーメッセージ返却をログ記録＋安全な日本語レスポンスへ統一。
   - ⑤ `knowledgeDecomposeHybrid.test.ts` の実Gemini API接続テストを `RUN_LIVE_GEMINI_TESTS=1` オプトインに隔離し、`npm test` の高速安定化・無料枠保護を実現。
   - ⑥ `GlobalNavbar.tsx`（PCドロップダウン／スマホドロワー）にログアウトボタンを追加。
   - ⑦ `ops-dashboard` / `scout-champion` の上限未指定クエリへ `.limit(5000)` を付与し、5ファイルの外部/内部 `fetch` に `AbortSignal.timeout` を追加。
   - ⑧ `coachPostGame.ts` の `getPlayerStylePromptContext()` 注入を `Kazurin` アカウント時限定へ修正、`/tools/*` 未決項目の解消同期（`/api/knowledge/focus-champions` は翻訳ツール用フックとして安全維持）。

---


> **2026-12-24変更**: `scripts/article_pipeline.py` のfactsに `situation_tag`（固定10語彙）・`action_trigger` を追加し、30,000字超字幕はチャンク分割（約24,000字・1,500字オーバーラップ）＋境界重複統合に変更（実データ確認合格：2項目100%、長尺後半抽出、時刻リンク100%、逃げ言葉0%）。`scripts/reanalyze_article.py` は30,000字ちょうどの保存字幕を切り詰めとみなし再取得する。裏方API（freshness-check・soloq-trends・soloq-coach・notify-admin）はPortalからPilotへ移管済み。

## 9. 未決事項

本設計書更新時点（2026-12-26）で未実施・未検証・未確定の項目。推測で埋めず優先度付きで管理する（2026-12-24 解消済み：`/api/system/status` の `hud.lastSeenIso` 誤参照修正、`prebuild` 時 `compile_champions.mjs` の `note_drafts.json` 未生成修正、`/tools/*` 由来特定と棚卸し、`REMAKE_SEC = 300`（5分）確定、連敗集計UIの成績の分析タブ移設、ポータル側裏方ジョブの `05_PILOT` 移設）。

| 優先度 | 未決事項 | 現状・確認・対応内容 |
| :--- | :--- | :--- |
| **中** | **UX改善の本番表示確認と残件** | 2026-12-24実画面棚卸しの優先6件・画面別指摘は実装済みで、2026-12-26に使い勝手改善第1〜10弾（SPEC 66〜73、優先分100件）を実装した（第2.3節・`PILOT_SCREENS.md` 第2.8節）。残件は本番表示確認（375px実機収まり含む）、候補一覧の残り186件の判断、SPEC 72-109の候補原文が別カードを指していた場合の再確認。 | プッシュ・デプロイ後に本番表示を確認し、残り候補は本人が判断する。 |
| **高** | **長尺動画（1時間以上）のVOD解析実戦試行** | `src/lib/vodChunker.ts`（Phase 1）・`src/lib/vodPhase2.ts`（Phase 2）・`src/lib/vodPipeline.ts` の純粋関数・テスト基盤は実装済みだが、実際の1時間超配信アーカイブに対するエンドツーエンド試行（チャンク分割→Budget Cap 4チャンク停止→`budget_paused` 再開→足切り監査ログ確認＆1クリック救済）が未実施。 |
| **高** | **Phase 3a-2〜3a-4 の本接続・実装完了** | Phase 3a-1（`KnowledgeCard` 型・スコア関数・`localStorage` 基盤・4画面＋オーバーレイUI配線）まで完了。以下が未完：<br/>・**3a-2**: 実装済み（2026-12-24、DB永続化・厳格AND突合・評価POST）。ピン留め連動は残件<br/>・**3a-3**: 実装済み（2026-12-24、SPEC 60）<br/>・**3a-4**: 実装済み（2026-12-24、SPEC 62）。残件は評価ログ30件到達後の閾値逆流判断のみ |
| **高** | **効果測定（先行指標・遅行指標）の運用検証** | 1クリック評価（`helpful` / `known` / `miss`）のDB永続化と、ピン留め前後5〜10試合の同 `situation_tag` 再発率比較、および `evaluateMissionBeforeAfter` による実戦改善効果の計測・検証が未完了。 |
| **高** | **オーバーレイ（`/overlay`）の試合中実機表示確認** | 透過HUD画面・`/api/overlay/live-client-data`・`/api/overlay/heartbeat`・1行ミッション表示（`src/lib/overlayMission.ts`）のコードは実装済みだが、**実際の LoL 試合中における実機描画・`127.0.0.1:2999` 接続・透過/最前面表示・視認性の動作確認が未確認**。 |
| **高** | **単体テスト・型チェックの実行検証（シェル解禁後）** | シェル禁止制約下で追加・修正された `src/lib/lossStreakStats.ts`（Wilson信頼区間）、`src/app/coach/LossStreakStatsCard.tsx`、`src/app/coach/StatsAnalyzerTab.tsx`、`src/app/coach/MySoloQDashboard.tsx`、`src/lib/vodPipeline.ts`、`src/lib/vodPhase2.ts`、`src/lib/knowledgeCard.ts`、`src/lib/overlayMission.ts`、`src/app/api/cron/freshness-check/route.ts`、`src/app/api/cron/soloq-trends/route.ts`、`src/app/api/push/notify-admin/route.ts` について `cd 05_PILOT && npm test && npx tsc --noEmit` の実測確認が必要。 |
| **解消** | **`src/proxy.ts` の `/tools/*` 認証除外撤去（2027-01-02確認）** | `src/proxy.ts` の `matcher` から `/tools/*` は撤去済みであることを確認。 |
| **解消** | **YouTube OAuth 認証設定 ＆ 終端エラー自動クローズ（2026-12-24）** | 設定完了・自動クローズ検証済み。終端エラー13件→4件（残り4件は動画削除・非公開等で残置、本人の判断）。 |
| **中** | **週次自動最適化（`lane-guides` / `champions`）の `preview` 事前検証** | JG・MID レーンガイド復元後の長文に対し、本番書換え前に `action: "preview"` で動画ID維持率95%以上・`MM:SS`・2026仕様整合を確認する必要あり（`TODO.md` 継続項目）。 |
| **中** | **全APIルート・Supabase RLS・監視テーブルの全量棚卸し** | シェル禁止制約により未確認の細部補助API（監視チャンネル/プレイリストAPI、`/api/admin/dict-health/detail`・`/verify` 等）および全テーブルの RLS ポリシー一覧をシェル解禁後に突合・補完する。 |
| **低** | **翻訳ツール（視聴補助）との将来連携有無** | 現状、翻訳ツール（`03_SYSTEMS/v2_CORE/live_subtitle_translator/`）は視聴補助として独立運用。将来的に視聴中の気になった時刻だけをワンクリックで VOD 解析キューへ送る等の軽量導線を追加するかは未定。 |

---

> 💡 **思考トリガー**: 次に 1時間以上のJG解説アーカイブを1本選んで Phase 1〜2 を通すとき、どの動画IDを最初の検証サンプルにすれば「足切り監査ログ」「Budget Cap 4チャンク一時停止」「境界±2分の重複統合」の3つを1回で実測確認できるか？
