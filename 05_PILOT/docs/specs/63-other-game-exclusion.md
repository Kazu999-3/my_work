# SPEC 63: 別ゲーム（TFT等）の解析・統合防止と誤統合の取り消し到達性

- 日付: 2026-12-26
- 状態: 実装済み（未プッシュ。本番確認と #40489 取り消し実行はプッシュ後）
- 対象: `scripts/video_filter.py`、`scripts/youtube_worker.py`、
  `05_PILOT/src/lib/otherGameFilter.ts`（新設）、`autoApproveFilter.ts`、
  `reviewBacklogPolicy.ts`、`src/app/api/knowledge/review/route.ts`、
  `src/app/api/youtube/queue/route.ts`、`src/app/api/youtube/scout-champion/route.ts`、
  `src/app/admin/review/_review/RecentAutoApprovedPanel.tsx`、`BacklogActionPanels.tsx`

## 1. 目的

2026-12-26 の自動分解一括実行で、#40489「【TFT Season 18】全シナジー・特性完全網羅！
最強戦術バイブル」の子知見6件が LoL のチャンピオン教本・対面DBへ統合された。
TFT はチャンピオン名・アイテム名が LoL と共通するため、チャンプ検出・分解先特定を
そのまま通過してしまう。本人の指示は2点:

1. #40489 の統合を取り消せること。
2. そもそも別ゲームの記事を解析しない防止策。既存記事にも効くこと。

## 2. 現状（2026-12-26 調査）

- 動画入口の選別は `scripts/video_filter.py` の `is_blacklisted_title` が担い、
  登録チャンネル巡回（`cloud_youtube_monitor.py`）と自動発掘（`prospector.py`）が使う。
  別ゲーム除外は Wild Rift のみ（2026-10-04 判断）。TFT・Valorant 等は素通りする。
- 解析ワーカー `scripts/youtube_worker.py` はキュー投入済み動画を無条件に解析する
  （Shorts 判定のみ）。入口をすり抜けた動画・手動投入・旧キュー残りは止まらない。
- 記事側（承認・自動分解）に別ゲーム判定はない。タイトルに TFT と明記されていても
  オートパス／自動分解の対象になる。
- 取り消し自体は既存 `rollback_auto` で可能（親＋分割子知見を一括無効化、
  `knowledge_revisions` から教本・辞典の変更前テキストを復元、`champion_notes` 削除）。
  ただし画面の「最近の自動承認」一覧は直近30件（ID降順）だけで、
  一括分解180件の後では #40489 が一覧に載らず、画面から到達できない。
  API は ID 指定で効くが、本人操作の経路がない。

## 3. やること

### 3.1 別ゲーム判定（決定的・タイトル／タグのみ）

判定はタイトルとタグだけを見る。本文は見ない（LoL 記事が比較で TFT に触れる程度で
弾かないため）。対象は「チャンピオン名・チャンネルが LoL と重なり混入しやすいもの」に絞る:

- TFT: 単語境界つき `tft`、`teamfight tactics`、チームファイトタクティクス、
  オートチェス / `auto chess`
- Wild Rift（既存）: `wild rift` / `wildrift` / ワイルドリフト / ワイリフ
- Valorant: `valorant` / ヴァロラント / バロラント
- Legends of Runeterra: `legends of runeterra` / ルーンテラ
- 2XKO: `2xko`
- Dota: 単語境界つき `dota`
- Mobile Legends: `mobile legends` / モバイルレジェンド / モバレジェ
- Honor of Kings: `honor of kings` / オナーオブキングス
- Pokémon Unite: `pokemon unite` / ポケモンユナイト / ポケユナ
- Arena of Valor: `arena of valor` / 伝説対決

誤判定ガード:

- `teamfight` 単体は LoL の集団戦用語なので弾かない（`teamfight tactics` のみ）。
- `smite` は LoL のサモナースペル名と同名のため対象に入れない。
- `tft` / `dota` は単語境界必須（別単語の一部では弾かない。`【TFT Season 18】`、
  `TFT攻略`、`#TFT` は境界が成立し弾く）。
- タイトルに LoL 表記が併記されていても弾く（混在記事は自動経路に載せない。
  本人が手動承認する経路は残す。§4）。

実装は2箇所（Python 入口と TS 記事側）で同じ判定表を持つ。
片方だけ直すと食い違うため、両ファイルに相互参照コメントを置き、テストで代表例を固定する。

- Python: `video_filter.detect_other_game_title(title) -> キーワード or ''` を新設し、
  `is_blacklisted_title` の別ゲーム判定をこれに寄せる（Wild Rift の既存挙動は維持）。
- TS: `src/lib/otherGameFilter.ts` の `detectOtherGameArticle({title, tags})`
  が `{ game, keyword } | null` を返す純粋関数。

### 3.2 解析の入口で弾く（新規混入の防止）

1. **巡回・発掘**: `is_blacklisted_title` 経由で自動的に効く（§3.1）。
2. **解析ワーカー**: `youtube_worker.py` が解析開始前にタイトル判定し、
   別ゲームなら解析せず `manually_closed` ＋タイトル注記
   `[スキップ: 別ゲーム（<キーワード>）]` で閉じる（長尺・字幕なしガードと同じ形。
   行を消さないので再検出で再投入されない）。既にキューにある分にも効く。
   手動投入された動画もここで止まる（ノイズキーワード全般は止めない。
   本人が意図して入れた解説動画まで止めないため、別ゲーム判定だけを適用する）。
3. **キュー追加API**: `POST /api/youtube/queue` はタイトル確定後に判定し、
   別ゲームなら 400 で理由を返す（入れてから無言で閉じるより、その場で分かる）。
   プレイリスト一括登録（`addMany`）は該当分だけ飛ばし、件数をレスポンスに含める。
   スカウト投入（`scout-champion`）も実タイトルで判定して入れない。

### 3.3 既存記事に効かせる（承認・分解・掃除）

- **オートパス**: `evaluateAutoApproveEligibility` が理由 `other_game` で除外。
- **自動分解**: `planAutoDecompose` が理由 `other_game` で除外
  （dryRun の除外内訳に「別ゲーム（TFT等）」と表示）。
- **単体自動分解**（`decompose_auto`）: 実行前に判定し、別ゲームなら
  分解も通常承認フォールバックもせず、理由を返して pending のまま残す。
- **自動アーカイブ**: 別ゲームを理由 `other_game` として追加し、
  **経過日数を問わず**対象にする（90日待ちにしない。LoL 知見として使えないことが
  確定しているため）。実行は従来どおり dryRun → 本人確認 → rejected＋タグ
  （`__AUTO_ARCHIVED__` ＋ `__ARCHIVE_REASON_OTHER_GAME__`）で、復元も可能。
  これが既存 pending の別ゲーム記事の掃除経路になる。
- 分割知見（`is_atomic`）・削除/旧版/分解済み・アーカイブ済みは従来どおり対象外。

### 3.4 #40489 の取り消し到達性

- `GET /api/knowledge/review?mode=recent_auto&id=<記事ID>` で、直近30件に
  載っていない自動承認記事も ID 指定で1件取得できるようにする
  （approved かつ `__AUTO_APPROVED__` タグ付き、削除・取り消し済みでないものだけ）。
- 「最近の自動承認」パネルに記事ID入力欄を追加し、ID で引いて
  既存の「取り消して不採用／未承認へ戻す」ボタンを出せるようにする。
- #40489 の手順: 記事承認画面 →「最近の自動承認履歴」を開く → ID欄に `40489` →
  「IDで検索」→ 表示された記事の「↩ 取り消して不採用」→ 確認ダイアログ承認。
  子知見6件の無効化・教本復元・辞典復元まで `rollback_auto` が一括で行う。
  取り消し後は親記事が rejected＋`__DELETED__`／`__ROLLED_BACK__` になり、
  再分解・再承認の対象に戻らない。

## 4. やらないこと

- **手動承認の禁止**: 本人が画面で個別に承認する操作は止めない
  （判定の誤りを本人が上書きできる余地を残す。自動経路だけを止める）。
- **本文・字幕の走査による判定**: タイトルに別ゲーム表記がない混入は今回の対象外。
  実例が出たら判定材料を増やす。
- **既存の統合済み別ゲーム記事の一括自動取り消し**: #40489 以外にもあるかは未確認。
  取り消しは教本復元を伴うため、ID 指定で1件ずつ本人が確認して行う。
  候補の洗い出し（approved 記事のタイトル判定）は別途、必要なら行う。
- `PILOT_DESIGN.md` への統合（親担当）。

## 5. 完了条件

- [x] `detect_other_game_title` / `detectOtherGameArticle` が §3.1 の判定表どおり動き、
      `teamfight` 単体・`smite`・単語の一部では弾かないことがテストで固定されている
- [x] 巡回・発掘（`is_blacklisted_title`）で TFT 等が除外される
- [x] 解析ワーカーが別ゲーム動画を解析せず `manually_closed` で閉じる
- [x] キュー追加APIが別ゲームをその場で弾く（一括は該当分のみ除外し件数表示）
- [x] オートパス／自動分解／単体自動分解が理由 `other_game` で除外し、画面に表示される
- [x] 自動アーカイブが別ゲーム記事を日数問わず対象にし、dryRun 内訳・理由ラベルに出る
- [x] 「最近の自動承認」で ID 指定検索ができ、#40489 を画面から取り消せる
- [x] Python テストと TS テスト（対象ファイル）＋ `tsc --noEmit` が通る
- [ ] 本番で #40489 の取り消しを実行し、結果（教本復元・辞典復元件数）を確認する
      （本人の画面操作。実装範囲外・実行フェーズ）

## 6. 未決

1. 判定表の範囲: Riot 系＋MOBA/オートチェス近縁に絞った。別ジャンル
   （FPS・バトロワ等）の混入実例が出たら追加する。
2. approved 済み記事に #40489 以外の別ゲーム混入があるかは未確認（§4）。
   洗い出しスクリプトが要るかは本番の様子を見て決める。
3. `scripts/champion_researcher.py` の動画投入は合成タイトル
   （`[ディープリサーチ] <チャンプ> 解説動画`）で実タイトルを持たないため、
   ワーカーのタイトル判定では止まらない。検索クエリは `LoL <champion> guide` で
   混入確率は低い（推測）が、実タイトル取得への変更は別途判断する。
   記事化された後は §3.3（承認・分解・アーカイブ）の判定が効く。
