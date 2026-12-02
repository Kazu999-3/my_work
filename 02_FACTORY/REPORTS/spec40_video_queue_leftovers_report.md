---
title: "動画解析キュー残件3点の調査レポート（Pilot 指示文40）"
status: verified
source_type: empirical
published_at: 2026-12-02
captured_at: 2026-12-02
verified_at: 2026-12-02
tags: [Operations, YouTubeQueue, EdgeTasks, Investigation, SPEC40]
---

# 🔍 動画解析キュー残件3点の調査レポート（Pilot 指示文40）

- **根拠**: Pilot 指示文40（`05_PILOT/docs/specs/40-video-queue-leftovers-investigation.md`）
- **調査日時**: 2026-12-02 14:34 JST
- **前提**: 本レポートは **読み取り専用調査のみ** の結果であり、DBデータの削除・再実行・クローズ等の処置は一切行っていません。

---

## 1. エラー6件の詳細と再試行の見込み

### 【確認済み事実（`youtube_queue` 実測：計6件）】

| 種別 | 動画ID | チャンネル | タイトル | 追加日 (UTC) | status / retry | エラー内容 |
|---|---|---|---|---|---|---|
| ① Gemini 403 | `GPTZzZFuNhI` | hybradge | LEARN JUNGLE - 6 Season Challenger Jungle Coach \| Rank 70 Peak | 2026-11-29 | `error_generation` / 5 | `403 PERMISSION_DENIED ('The caller does not have permission')` |
| ① Gemini 403 | `T0VpCp3yfmQ` | Agurin | NA RANK 1 CLIMB STARTS NOW NOT SHAVING UNTIL I GET IT | 2026-11-27 | `error_generation` / 5 | `403 PERMISSION_DENIED ('The caller does not have permission')` |
| ② 字幕+Whisper失敗 | `SckMDiJpYi4` | hybradge | Educational Jungle Commentary - 6 Games off Challenger \| 2450 LP CHALL EUW | 2026-11-09 | `failed` / 3 | 字幕・Whisper文字起こしともに失敗 |
| ② 字幕+Whisper失敗 | `_hW46yZhueY` | hybradge | CHALLENGER JUNGLER EXPLAINS JUNGLE \| 2450 LP CHALL EUW | 2026-11-08 | `failed` / 3 | 字幕・Whisper文字起こしともに失敗 |
| ② 字幕+Whisper失敗 | `z5bI386DSxo` | hybradge | CHALLENGER JUNGLER TEACHES YOU JUNGLE \| 2450 LP CHALL EUW | 2026-10-29 | `failed` / 3 | 字幕・Whisper文字起こしともに失敗 |
| ③ 字幕取得不可 | `tSoHiiU5nD8` | hybradge | CHALLENGER JUNGLER TEACHES YOU JUNGLE \| 2450 LP CHALL EUW | 2026-10-30 | `error_no_transcript` / 3 | 字幕を取得できませんでした（字幕なし or IP制限の可能性） |

- URL一覧：
  - `https://www.youtube.com/watch?v=GPTZzZFuNhI`
  - `https://www.youtube.com/watch?v=T0VpCp3yfmQ`
  - `https://www.youtube.com/watch?v=SckMDiJpYi4`
  - `https://www.youtube.com/watch?v=_hW46yZhueY`
  - `https://www.youtube.com/watch?v=z5bI386DSxo`
  - `https://www.youtube.com/watch?v=tSoHiiU5nD8`

### 【原因の見立て（推測）】
- **① 403 PERMISSION_DENIED ×2件**: どちらも長時間ライブ配信アーカイブとみられ、配信直後の未公開/処理中状態、またはメンバー限定・埋め込み制限により、Gemini の YouTube URL 直接読み込み（`FileData`）がアクセス拒否された可能性が高いです。
- **②③ hybradge の4件**: いずれも `hybradge` の長時間ライブ配信アーカイブで、字幕未生成かつ長尺のため `WHISPER_MAX_SEC`（20分）超過や音声取得失敗でリトライ上限（3回）に達したものとみられます。

### 【再試行の見込み ＆ 処遇の選択肢】
- **① 2件**: 配信直後の一時的なアクセス不可だった場合は **1回だけ再試行で回復する可能性あり**（ただしメンバー限定・埋め込み禁止なら再失敗）。
  - 選択肢: **再試行（1回確認）** または **クローズ（`manually_closed`）**
- **②③ 4件**: 長時間配信アーカイブで既に3回失敗しており、同一条件での **再試行回復見込みは低い**。
  - 選択肢: **クローズ（`manually_closed`・推奨）** または **放置**

---

## 2. 「現在処理中」表示のまま約27日経過している `article_reanalyze` タスクの実体

### 【確認済み事実（`edge_tasks` 実測：2件）】
- `status = 'running'` のまま残留している `article_reanalyze` タスクが **2件** 存在します：
  1. `b893e5f4-a027-43d0-862e-7a06c2fc3f8c`（`article_id: 37558` / 動画 `Ady5cQ_csvk` / `_retry_count: 5` / 作成: `2026-11-04T03:02Z` / 最終更新: `2026-11-07T18:31Z` / `executor: null`）
  2. `4ff5e42c-b0aa-4297-bb03-ed899503bea4`（`article_id: 37215` / 作成: `2026-11-04T03:02Z` / 最終更新: `2026-11-07T05:06Z` / `executor: local`）
- 2件とも `result` カラムにはすでに終了結果（`{"success": false, "skipped": true, "is_quota": true, "message": "Gemini の利用上限/一時過負荷のため一時見送り..."}`、当時の `gemini-3.6-flash` の 429 RPD=20 制限）が記録されており、**2026-11-07 を最後に25日以上更新が完全に止まっています**。

### 【実体判定（確認済み事実に基づく結論）】
- **実際に動いているジョブではなく、DB上の `status = 'running'` だけが残った表示残骸（ゾンビレコード）です。**

### 【原因の見立て（推測）】
- 2026-11-07 当時、429 クォータ超過時に「解析キューへ自動復帰中」として処理を抜けた際、`status` を `pending` または `failed` へ戻す更新が抜け落ちたか競合して `running` のまま固定されたとみられます。

### 【処遇の選択肢】
- **クローズ（`failed` または `cancelled` へ手動更新・推奨）**: 画面の「処理中」表示を正常化できます。
- **再試行（`pending` へ戻す）**: 記事 37558・37215 の再解析を現行モデルでやり直したい場合。
- **放置**: 実プロセスは無いため負荷はゼロですが、管理画面に「処理中」が出続けます。

---

## 3. 直近24時間の `youtube_queue_process` 2400秒タイムアウト強制終了

### 【確認済み事実（`edge_tasks` 実測）】
- **直近24時間の該当タスク**:
  - タスク ID: `d72d777c-c62b-42bf-8a06-3a644e6b1f44`
  - 実行期間: `2026-12-01T15:44:23Z` 〜 `2026-12-01T16:24:41Z`（**JST 2026-12-02 00:44〜01:24**、約2418秒で強制終了）
  - エラー内容: `タスク実行時間制限（2400秒）を超過したため強制終了されました。`
  - `result` は `{}`（強制終了のため標準出力がDBに書き戻される前にプロセスが kill されており、タスク行単体には処理対象動画IDが残っていない）。
- **過去の発生頻度（確認済み事実）**:
  - `edge_tasks` の `youtube_queue_process` 失敗ログ最新50件中、**33件がタイムアウト強制終了**（2026-10-25〜2026-12-01 の約37日間）。
  - 直近の日別件数: 11/26 に6件、11/27 に4件、11/28 に3件、11/30 に4件、12/01 に1件。

### 【対象動画と原因の見立て（推測）】
- 強制終了の約10分後（`16:34:49Z` 〜 `16:35:22Z`）に `youtube_queue` 上で更新されたのは `PVr5_do7O6s`（`retry_count: 1`, `pending`）と `wIYc9ByfCk4`（`NA RANK 1 CLIMB STARTS NOW NOT SHAVING UNTIL I GET IT`, `completed`）の2本でした。
- **見立て（推測）**: `youtube_worker.py` の時間予算チェック（`RUN_TIME_BUDGET_SEC = 1500秒`）は「次の動画に着手する前」に判定されるため、`wIYc9ByfCk4` のような長時間ライブ配信アーカイブ1本（または429待機を挟む映像解析）の処理自体が2400秒を超過すると、時間予算チェックに戻る前に PC デーモン側で強制終了されます。

### 【処遇の選択肢】
- **放置（経過観察）**: 次回実行で残った動画は自動再試行され、実際に `wIYc9ByfCk4` は直後の回で `completed` になっている。
- **別途改修を検討する場合**: 単一動画の映像解析チャンク数やタイムアウト上限を見直す／長時間配信アーカイブを自動スキップ対象にする（本指示のスコープ外のため別途ご判断ください）。

---
**思考トリガー**: エラー6件のうち `hybradge` の長時間配信4件とゾンビ `article_reanalyze` 2件を今回クローズ対象として整理するか、それとも `403` の2件だけ1回再試行して様子を見るか、どちらの処遇を優先すべきか？
