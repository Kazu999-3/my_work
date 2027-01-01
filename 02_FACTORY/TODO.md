# 📌 Sovereign OS 業務ダッシュボード (TODO)

本ファイルは、日々の作業タスクを管理するためのダッシュボードです。
会話開始時に AI が自動的にこのファイルを読み込み、文脈を復元して本日のタスクに直ちに追従します。

> 📦 **完了済みの記録・調査経緯は [`TODO_ARCHIVE.md`](file:///d:/my_work/02_FACTORY/TODO_ARCHIVE.md) に全文退避済み**（2026-09-21・2026-10-04・2026-10-27・2026-11-21実施）。
> 本ファイルには**未完了の項目だけ**を置く。完了したら `[x]` にしてその日のうちにアーカイブへ移すこと。

---

## 🚀 進行中・次期タスク

- [ ] **【2027-01-02 17:05 JST 自動実行予定】肥大チャンピオン辞典 上位12体 ＋ 未承認旧記事5件 ＋ 静的キャッシュ同期**:
  - **対象チャンプ（12体）**: `Graves, MasterYi, LeeSin, Talon, Viego, Chogath, Shaco, Kindred, Ekko, Nocturne, Volibear, Aphelios`
  - **実行コマンド**:
    - `py scripts/rebuild_guides_2027.py --mode champions --targets Graves,MasterYi,LeeSin,Talon,Viego,Chogath,Shaco,Kindred,Ekko,Nocturne,Volibear,Aphelios --timeout 150`
    - `py scripts/batch_reanalyze_old_articles.py --status pending --days 60 --limit 5`
    - `cd d:\my_work\05_PILOT; node scripts/compile_champions.mjs --force-sync --force-supabase`
  - **完了条件**: 全件 `knowledge_revisions` 退避＆品質検証合格（429時は安全中断）、`champions_detail_map.json` 50MB未満確認、`05_PILOT` の `tsc`/`npm test`/`npm run build` 全パス、日誌・TODO更新＆明示ファイルのみコミット＆プッシュ。

- [x] **【2027-01-01 17:05 JST 完了】第2フェーズ残り再構築（Zyra・Elise・Khazix正規行 ＋ 全6レーン攻略 ＋ 静的キャッシュ同期・49.34MB達成）**: 全件 `knowledge_revisions` 退避＆品質検証合格、`tsc`/`npm test`(448/448)/`npm run build`(30/30)/Python(45/45)全パス。
- [x] **【2027-01-01 完了】`matchup_sentinel(GLOBAL)` 重複ゴミ行3件の退避・削除整理**（`knowledge_revisions` 退避済み、176→**173件**・重複 **0件**・正規3行残存確認）:
  - 削除済み: `Sion` (`id=238412`, 596字) / `Graves` (`id=222866`, 1,795字) / `Khazix` (`id=221138`, 2,947字)
  - 残存確認（正規行）: `id=62249` (`champ_Sion_global`) / `id=3382` (`champ_Graves_global`) / `id=224564` (`champ_Khazix_global`)

- [ ] **Sovereign HUD v3.0 実機味見 ＆ 引き算UIチューニング（LCK / WeakAuras / F1式）**（2026-12-28追加）:
  - **味見手順**: [`run_webview_hud.bat`](file:///d:/my_work/03_SYSTEMS/v2_CORE/_LOL/overlay/run_webview_hud.bat)（試合外は `--mock`）でガラス透過・最前面・`F8`表示切替・`F9`マウス貫通を実機確認。
  - **次段の磨き込み方針（引き算デザイン）**: ①普段は上端の極細テレメトリ1行＋色付きマイクロバー3本（CS/視界/デス）だけに絞る（F1周辺視野UI）、②文章アラートを条件発火時のみ光る短バッジ（`[BUY]`/`[👁️ 0/1]` 等）へ圧縮（WeakAuras式）、③オブジェクト60秒前・リコール中・開幕90秒のみカードがスライド展開して終わったら格納（LCK式コンテクスト・モジュラリティ）。

- [ ] **【2027年1月から】初中級チャット（`1486310115110912060`）の日程仮押さえアンケートの稼働確認**（2026-12-29実態同期）:
  - **実態**: [`config.js`](file:///d:/my_work/03_SYSTEMS/ktm_bot/src/config.js) に `LOWBAND_CHAT_CHANNEL_ID: "1486310115110912060"` が既に設定済みで、週次募集（`periodicCards.js`）から `ensureAndSyncLowbandPollOnWeeklyRecruit()` が自動実行される全自動運用構成になっている。
  - **残確認**: 1月初回に狙い通りのチャンネル・文面で自動投稿されたか実機確認するだけ。

- [ ] **note有料記事のX拡散・導線構築**: `jg_tempo_carry_bible.md` の拡散文案（[`jg_tempo_carry_bible_promo.md`](file:///d:/my_work/02_FACTORY/PROMO/THREADS/jg_tempo_carry_bible_promo.md)：Xツリー3本＋Discord告知）は作成済み。note公開後に `[note URL]` を差し替えて投稿する。

---

## ⏳ 次のイベント待ちの確認（コードでは判断できないもの）

- [ ] **04 APIの500が #エラーログ に届くか**（2026-10-15 `after()` 化、本番未検証）: 主要9ルートのどれかで500が出た時に通知が届いているか確認。
- [ ] **【次に04で記事統合した時】対面メモが上書きされず【記事】節として追記されるか**（2026-10-06 `5ae9f585`、本番未検証）: 統合した対面の `matchup_sentinel.strategy` 末尾と `knowledge_revisions` を確認。
- [ ] **PCデーモンの動画解析タイムアウト解消確認**: 1回の実行に時間予算（既定25分）を導入済み。次回以降 `edge_tasks` の `youtube_queue_process` failed が止まったか確認。

---

## 🙋 ユーザー判断・ユーザー作業待ち

- [ ] **記事の承認待ちを進める**（2026-11-04更新）: 未再解析の薄いYouTube記事を一括再解析キューへ収容（タイムアウト・一時過負荷時も裏のキューで自動継続・完了まで維持するよう改善済）。新旧ハイブリッドプロンプト（事実検証性＋濃厚な理由軸・文脈の肉付け）により新版が順次承認画面へ届くため、05 記事承認画面で承認を進める。
- [ ] **試合時間・CS・ゴールドが貯まったらMMR・チーム分けの評価をやり直す**（2026-10-17）: 通算200試合突破時に第2回全量評価を実施するリマインダーとして保持。
- [ ] **DB バックアップの合言葉をパスワード管理アプリに控える**（2026-10-19）: 暗号化の合言葉（`BACKUP_PASSPHRASE`）を控えた後にクローズ。
- [ ] **コインの「貯めた成果（大型ゴール）」導入検討**（低優先・2026-12-29 方針整理）:
  - **本番実測（2026-12-29）**: 総流通 265,121🪙（全97名・中央値1,600／アクティブ29名中央値2,800／上位4名1万〜3.9万🪙／週次純増+11,206🪙）。
  - **不採用済み**: 旧選手トレカ（`/casino?tab=cards`）・お題ルーレット対戦（`/compare`）・着せ替え/称号系・共同ゲージ・利他投げ銭・蛇口締め。
  - **温存中の本命2本柱（着手のタイミングが来たらMVP化）**:
    1. **🎁 季節・月1の少額リアル景品（RP/ギフト券）応募枠**: `/casino` ショップに1口 3,000〜5,000🪙（月3口上限・予算固定の抽選制）。
    2. **📊 特別体験チケット（運営手作業ゼロ）**: 直近20戦フル診断カルテ（5,000〜8,000🪙）や、選んだ神試合の特別ハイライト記事化（3,000〜5,000🪙）。

---

## 意図的に放置しているもの（再調査不要）

- `/api/riot/live-game` 等のオーナー決め打ち（`KAZURIN_PUUID` / `name='かずき'`）: 旧ポータル(04)にのみ残存。05には無いため、旧ポータルの役目終了と一緒に消える。
- DDragonバージョンの決め打ち: `ddragon_resolver.py` に集約済み。残るのは取得失敗時の予備値だけ。

---

## 📊 運用目標 ＆ 前提ルール

- 「正常稼働」と報告する時は、直近の成功ログ1件ではなく `edge_tasks` 等の failed件数・未処理件数・最新エラーを実測して示す（`.claude/rules/llm-health.md`）。
- 完了した項目はその日のうちに `TODO_ARCHIVE.md` へ移し、本ファイルは未完了のみに保つ。
