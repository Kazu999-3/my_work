---
title: "対象4体の最強格JGリプレイ動画 登録一覧レポート（Pilot 指示文37）"
status: verified
source_type: empirical
published_at: 2026-12-02
captured_at: 2026-12-02
verified_at: 2026-12-02
tags: [LoL, JG, Replay, Zyra, JarvanIV, MonkeyKing, Lillia, SPEC37]
---

# 🎯 対象4体の最強格JGリプレイ動画 登録一覧レポート（Pilot 指示文37）

- **根拠**: Pilot 指示文37（`05_PILOT/docs/specs/37-top-player-replay-analysis.md`）、ロードマップ項目14のユーザー決定（対象は上位4体）、および 2026-12-02 ユーザー判断（負荷控えめで各1本・ザイラ／ジャーヴァンIV優先）
- **登録先**: 既存 `youtube_queue` テーブル（新規解析パイプラインは未作成）
- **解析方式**: 実況・字幕なしリプレイのため、既存 `scripts/youtube_worker.py` の Gemini 映像直接解析（`gemini-3.5-flash`）へ自動フォールバックして処理される見込み（1本あたり約15〜18万トークン、ワーカー定期実行で順次処理）

## 📋 登録動画一覧（2026-12-02 登録）

| 優先 | チャンピオン | タイトル（キュー登録名） | URL | チャンネル名 | ランク帯 | パッチ | キュー優先度 | ステータス |
|---|---|---|---|---|---|---|---|---|
| 高 | ザイラ (Zyra) | `[最強格リプレイ] Zyra Jungle vs Kindred - KR Challenger Patch 26.23` | https://www.youtube.com/watch?v=kTjeaOE8Tu8 | Challenger Replays | KR Challenger | 26.23 | `medium` | `pending` |
| 高 | ジャーヴァンIV (JarvanIV) | `[最強格リプレイ] Jarvan IV Jungle vs Sylas - EUW Challenger Patch 26.23` | https://www.youtube.com/watch?v=SupxTG6K7VI | Jarvan IV Challenger Replays | EUW Challenger | 26.23 | `medium` | `pending` |
| 通常 | ウーコン (MonkeyKing) | `[最強格リプレイ] Wukong Jungle vs Vi - EUW Challenger Patch 26.23` | https://www.youtube.com/watch?v=NofGiPKl67Q | Wukong Challenger | EUW Challenger | 26.23 | `low` | `pending` |
| 通常 | リリア (Lillia) | `[最強格リプレイ] Lillia Jungle vs Naafiri - NA Challenger Patch 26.23` | https://www.youtube.com/watch?v=B6LE2VCrQZ8 | Lillia Challenger Replays | NA Challenger | 26.23 | `low` | `pending` |

## 🏷️ ライブラリ蓄積時の「最強格リプレイ由来」の区別方法

- **現行フィールドでの区別**:
  - キュー登録時のタイトル先頭に **`[最強格リプレイ]`** を付与し、さらに元動画のランク帯（`KR Challenger` / `EUW Challenger` / `NA Challenger`）とパッチ（`Patch 26.23`）、およびリプレイ専門チャンネル名を保持しています。
  - `youtube_worker.py` は `youtube_queue.title` と `channel_name` をプロンプト・記事メタ情報へ引き継ぐため、ライブラリ（`personal_knowledge`）およびコーチ自由質問の出典表示上も、通常の教育系解説動画とタイトル／チャンネル名で判別可能です。
- **今後の代替案（より厳密なフィルタが必要になった場合）**:
  - 既存の `personal_knowledge.tags` 配列に `youtube_worker.py` 側で `top_player_replay` タグを自動付与する小改修を行えば、ライブラリ画面で専用絞り込みも可能になります（今回は指示文37の「新しい解析パイプラインは作らない」に従いワーカー本体は未変更）。

## ⏳ 解析完了の見込み

- 登録時点で4本とも `status: pending`（登録完了）。
- 既存ワーカー（`MAX_ITEMS=3` / 1回実行）により、優先度 `medium` の **ザイラ・ジャーヴァンIV** から先に処理され、その後余力で **ウーコン・リリア** が順次 `completed` へ移行します。

---
**思考トリガー**: ザイラ（vs キンドレッド）とジャーヴァンIV（vs サイラス）の解析記事がライブラリに届いた際、序盤3分の周回ルートと1stリコール後の動きで自分の普段の判断と最も大きく違う点はどこか？
