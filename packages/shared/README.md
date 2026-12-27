# `@ktm/shared`（`04_PORTAL` ⇔ `05_PILOT` 共通ライブラリ正本）

本ディレクトリは、`04_PORTAL`（KTM ポータル）と `05_PILOT`（KTM パイロット）で共通利用する純粋ロジック・型・定数・汎用 Hook の **唯一の編集場所（SSoT）** です。

## なぜ直接 import ではなく「正本＋決定論的同期＋CI検知」方式なのか

- `04_PORTAL`（Vercel: `my-work-8jbd`）と `05_PILOT`（Vercel: `ktm-pilot`）は、それぞれ独立した **Vercel Root Directory**・`package-lock.json`・`turbopack.root`（Next.js 16 Turbopack）でビルドされます。
- ルート外への直接 import や npm workspaces 化は、`turbopack.root` のリポジトリルート拡大（`01_INTEL/`・`02_FACTORY/`・`.venv/` 等の巻き込み）や Vercel ビルド時の `Module not found` リスクを伴います。
- そのため、**編集は `packages/shared/src/lib/` に一本化**し、`npm run sync:shared` で両アプリの `src/lib/` へ決定論的に同期、さらに GitHub Actions（`.github/workflows/ci.yml`）の `shared-sync-check`（`npm run check:shared`）で1バイトのドリフトも許さない構成を採用しています。

## 運用手順

1. 共通ロジックを修正する場合は、必ず `packages/shared/src/lib/` 配下のファイルを編集する（`04_PORTAL/src/lib/` や `05_PILOT/src/lib/` の自動生成ファイルは直接編集しない）。
2. リポジトリルート（`d:\my_work`）で同期を実行する:
   ```powershell
   npm run sync:shared
   ```
3. ドリフトがないことを検証する:
   ```powershell
   npm run check:shared
   ```
4. 両アプリの型チェック・テストを実行する:
   - `04_PORTAL`: `npx tsc --noEmit` / `npx eslint src` / `npm test`
   - `05_PILOT`: `npx tsc --noEmit` / `npm test`

## 共通化の境界ルール

- **共通化する層**: 外部 DB クライアント（`supabaseAdmin` / `supabaseClient`）に直接依存しない純粋関数・型・定数・汎用 React Hook・DI（依存性注入）対応モジュール。
- **共通化しない層**: アプリ固有の認証・DB クライアント初期化・巨大オーケストレータ（`supabaseClient.ts`, `coachPostGame.ts`, `geminiClient.ts` 等）。

## 移行ロードマップ

- **Wave 1（導入済み）**: `coachBuildContext.ts`, `knowledgeFreshness.ts`, `mapCoordinates.ts`, `notificationScope.ts`, `playerStyleProfile.ts`, `sessionAnalyticsCalculator.ts`, `useVisiblePolling.ts` ＋ 単体テスト2件
- **Wave 2a（導入済み）**: `championKnowledge.ts`, `championNames.ts`, `coachQueueHelper.ts`, `ddragonClient.ts`, `playstyle.ts` ＋ 単体テスト1件
- **Wave 2b（導入済み）**: `championKitTactics.ts`, `riot.ts` ＋ 単体テスト1件（累計：正本18ファイル × 2アプリ＝36ファイル同期）
- **対象外・原則分離（維持）**:
  - `coachTrends.ts`（Pilot 版が `matchClassification.ts` 972行 → `trollDetector.ts` / `coachReviewGrounding.ts` に連鎖依存する Pilot 固有拡張のため分離維持）
  - `supabaseClient.ts`, `coachSettings.ts`, `rankBenchmarks.ts`, `championFactClaims.ts`, `geminiClient.ts`, `coachPostGame.ts`（DB依存・アプリ固有責務のため分離維持）
