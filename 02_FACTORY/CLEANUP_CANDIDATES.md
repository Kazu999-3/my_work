# 🗑️ 削除候補ファイル一覧（棚卸し結果）

作成日: 2026-12-23
方針: **本ファイルは棚卸しによる候補リスト化のみを目的とし、実際の削除は行わない。**

## 削除候補一覧

| ファイルパス | 削除候補の理由 | 参照有無 | 備考 |
| :--- | :--- | :--- | :--- |
| `03_SYSTEMS/v2_CORE/sovereign_sync.py` | 旧同期処理であり、現行の自動パイプライン（`edge_worker_daemon.py` 等）へ移行済みで廃止状態のため。 | なし（現行ワークフロー・`NEXUS_INDEX.md` から未参照） | 念のため最終コミット履歴確認後に削除検討。 |
| `scripts/ops_health_check.py` | GitHub Actions や `package.json` 等の定期実行に未登録の補助スクリプトであるため。 | `NEXUS_INDEX.md` / 定期ジョブから未参照 | 手動ヘルスチェック用途として残すか、不要なら削除。 |

## 削除対象外（現状維持と確定したもの）
- `shared/` および `**/src/shared/*.json`: Vercel / Bot ビルド時の `Module not found` 回避および `.gitignore` 例外設定保護のため維持。
- `03_SYSTEMS/v2_CORE/edge_worker_daemon.py` / `03_SYSTEMS/v2_CORE/overlay/`: 稼働中のため維持。
- `scripts/analyze_mmr_health.mjs` / `scripts/check_youtube_queue.mjs`: 手動分析・点検用として `NEXUS_INDEX.md` 登録済みのため維持。
