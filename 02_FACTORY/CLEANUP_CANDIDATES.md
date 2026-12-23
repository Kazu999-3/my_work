# 🗑️ 削除候補ファイル一覧（棚卸し結果）

作成日: 2026-12-23
最終更新: 2026-12-23（実行経路ベースでの再判定を実施）
方針: **本ファイルは棚卸しによる候補リスト化のみを目的とし、実際の削除は行わない。**
判定基準: 参照の有無だけでなく、**実行経路（ワークフロー、bat、常駐デーモン、import先の実行）が存在しないこと**を基準とする。

## 削除候補一覧（実行経路なし）

| ファイルパス | 削除候補の理由 | 実行経路・参照有無 | 備考 |
| :--- | :--- | :--- | :--- |
| （現在、実行経路なしと確定した削除候補はありません） | — | — | シェル禁止制約下のため、全ファイルの網羅スキャン（`find` / `rg`）は未実施。 |

## 要確認（判定に迷うもの）

| ファイルパス | 状況・迷う理由 | 実行経路・参照有無 | 判断ポイント |
| :--- | :--- | :--- | :--- |
| `scripts/ops_health_check.py` | 定期実行（GitHub Actions / Cron / `package.json` / デーモン）に未登録だが、手動の総合ヘルスチェッカーとして設計されている。 | 自動実行経路なし（`AUTOMATION_MAP.md` でも未登録と明記）。 | 手動点検用として残すか、`health-report.yml`（`scripts/production_health_report.py`）へ一本化して削除するか要判断。 |

## 削除対象外（現状維持・現役稼働中と確定したもの）
- `03_SYSTEMS/v2_CORE/sovereign_sync.py`: **現役稼働中**。実行経路は `edge_worker_daemon.py`（`schedulers.py` で15分おきに `youtube_absorb` 起票 → `task_dispatch.py`）および `.github/workflows/absorber.yml` → `03_SYSTEMS/v2_CORE/_LOL/youtube_absorber.py`（L816-818）からの `SovereignSync().run_sync()` 呼び出し。
- `shared/` および `**/src/shared/*.json`: Vercel / Bot ビルド時の `Module not found` 回避および `.gitignore` 例外設定保護のため維持。
- `03_SYSTEMS/v2_CORE/edge_worker_daemon.py` / `03_SYSTEMS/v2_CORE/overlay/`: 稼働中のため維持。
- `scripts/analyze_mmr_health.mjs` / `scripts/check_youtube_queue.mjs`: 手動分析・点検用として `NEXUS_INDEX.md` 登録済みのため維持。
