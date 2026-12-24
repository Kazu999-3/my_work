---
title: "Antigravity Remote Agents / /swarm 運用ガイド"
status: experimenting
source_type: official
published_at: 2026-12-25
captured_at: 2026-12-25
verified_at: unverified
tags: [Antigravity, RemoteAgents, Swarm, Workflow, QuotaDefense]
---

# Antigravity Remote Agents / `/swarm` 運用ガイド

- **出典**: Google Antigravity 公式ドキュメント（`antigravity.google/docs/`）
- **目的**: Google AI Pro 環境において、`Remote Agents` と `/swarm` を **既存の3者分担** と **週間枠防衛ルール** を崩さずに使うための判断基準を定める。

---

## 1. 絶対前提（既存ルール・分担の維持）

1. **既存の3者分担は変更しない**:
   - **みゅーさん**: 軸・設計・memory の管理
   - **あんちゃん**: 実装
   - **Gemini**: 調べ物・校訂・相互監視
2. **週間枠ルール（最優先）**:
   - **agy の週間枠が 30% 以下では使わない。**
   - **大きな作業は順次実行** を基本とし、並列消費を乱発しない。

---

## 2. Remote Agents（クラウドVMでの独立実行 ＆ PR作成）

- **対応状況**: Google AI Pro で利用可能（Web `antigravity.google` / Antigravity App / Mobile / CLI）。GitHub リポジトリ連携および定期実行（Cloud Automations）にも対応。
- **現在のPC環境での注意**:
  - ローカルの `agy` CLI は未導入（PATH 未登録）であり、ローカル会話内から直接クラウドVMを起動することはできない。
  - 利用時は **Antigravity App** または `https://antigravity.google` から新規 Remote Project を開いて GitHub リポジトリを接続する。
- **向いている場面（週間枠 30% 超のとき）**:
  - 手元のPCを閉じても進めたい独立タスク（バグ修正＋テスト通過＋PR作成まで）。
  - リポジトリ内の `AGENTS.md` / `ANTIGRAVITY.md` の規約に沿って完結させたい単発実装。
- **向いていない場面**:
  - ローカル専用ファイル（`.gitignore` 対象の `02_FACTORY/note_drafts/` やローカルDB・PCデーモン）に依存する作業。

---

## 3. `/swarm`（分離ワークスペースでの並列調整）

- **対応状況**: Antigravity 環境で利用可能（**ユーザーが明示的に `/swarm` を起動した場合のみ**作動）。
- **ワークスペース使い分け**:
  - `share` / `branch`: コード編集やビルドを同時に行う作業員向け。
  - `inherit`（既定）: 読み取り・検証・レビュー担当向け。
- **向いている場面（週間枠に十分な余裕がある大型改修のみ）**:
  - `04_PORTAL`・`05_PILOT`・`03_SYSTEMS/ktm_bot` にまたがる横断改修を、明確な境界で分けて並列実装し、検証役を添える場合。
- **避けるべき場面**:
  - 週間枠が 30% 以下、または余裕が少ない時（複数ワーカー分が同時に消費されるため）。
  - 1〜2ファイルで終わる修正や単発調査（通常の単体セッション＋順次作業の方が低コスト）。

---

## 捨てた案（没理由）
- **通常の実装タスクを常に `/swarm` で並列化する案**: 週間枠30%ルールおよび「大きな作業は順次」の方針と真っ向から衝突し、コンテキスト・クォータ消費が跳ね上がるため不採用。

---

**実戦への思考トリガー**: 次に週間枠が30%を大きく上回っている状態で、ローカル環境に依存しない独立した修正（例：GitHub 上の小さなリファクタ＋テスト＋PR作成）が出たとき、まずは Remote Agents で1本だけPRを出させてみると、ローカル作業との切り分け感覚がつかめます。
