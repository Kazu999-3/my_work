# Bot 指示文45：シークレット棚卸し・命名統一・残骸掃除（＋CRON_SECRET ローテーション）

- 起案：2026-12-08（Muse、ユーザー指示「整理したあと今の書き換えを行いたい」）
- 対象：Vercel 2プロジェクト（my-work-8jbd / ktm-pilot）、Cloudflare Worker「ktm-os-worker」、GitHub Actions Repository secrets、およびそれらを参照するコード（04_PORTAL / 05_PILOT / 03_SYSTEMS/ktm_bot / .github/workflows / scripts）
- 前段：Bot 指示文44（dispatch 移行）。本指示文の Phase 2 で CRON_SECRET のローテーション（値の書き換え）を実施する

## 目的

4か所に散らばったシークレット／環境変数について、名前と使用箇所を棚卸しし、同一の鍵は全箇所で同じ名前になるよう命名を統一し、未使用の残骸を削除する。あわせて、現在値がずれている CRON_SECRET のローテーション（新しい値を3か所へ設定＋Portal再デプロイ）を行う。

**シークレットの値は一切扱わない。** 調査・台帳・報告はすべて「名前・置き場所・用途・参照箇所」のみ。値の設定・削除のうちダッシュボード操作が必要なものはユーザーが行い、エージェントは手順書を用意する。

## 現状の問題（2026-12-08 実測）

- Bot の coach_daily が 2026-12-08 05:20 に HTTP 401 で失敗した。Cloudflare 側 `PORTAL_CRON_SECRET` の値が Portal 本番の `CRON_SECRET` と不一致。Vercel 側は書き込み専用Secretで値をコピーできず、ローカル .env の値も本番と不一致だったため、ローテーション（新しい値を全箇所へ設定）が必要になった。
- 名前の棚卸し結果（2026-12-08、ブラウザで名前のみ取得。値は未確認）：

### Vercel my-work-8jbd（Portal、27件）
BOT_TRIGGER_KEY / BOT_WORKER_URL / ADMIN_PASSWORD / ADMIN_SESSION_SECRET / DISCORD_CLIENT_SECRET / CRON_SECRET / PORTAL_BOT_SECRET / YOUTUBE_OAUTH_REFRESH_TOKEN / YOUTUBE_MANUAL_REVIEW_PLAYLIST_ID / YOUTUBE_OAUTH_CLIENT_SECRET / YOUTUBE_OAUTH_CLIENT_ID / VAPID_SUBJECT / VAPID_PRIVATE_KEY / NEXT_PUBLIC_VAPID_PUBLIC_KEY / GH_ACTIONS_TOKEN / RIOT_TAG_LINE / RIOT_GAME_NAME / DISCORD_KTM_WEBHOOK_URL（Production と Preview で別項目）/ GEMINI_API_KEY / SUPABASE_KEY / DISCORD_KTM_CHANNEL_ID / RIOT_API_KEY / DISCORD_GUILD_ID / DISCORD_BOT_TOKEN / NEXT_PUBLIC_SUPABASE_ANON_KEY / NEXT_PUBLIC_SUPABASE_URL

### Vercel ktm-pilot（Pilot、13件）
PILOT_DIGEST_SECRET / PILOT_SESSION_SECRET / YOUTUBE_OAUTH_REFRESH_TOKEN / YOUTUBE_OAUTH_CLIENT_SECRET / YOUTUBE_OAUTH_CLIENT_ID / RIOT_TAG_LINE / RIOT_GAME_NAME / GEMINI_API_KEY / SUPABASE_SERVICE_ROLE_KEY / PILOT_SECRET_TOKEN / NEXT_PUBLIC_SUPABASE_URL / RIOT_API_KEY / NEXT_PUBLIC_SUPABASE_ANON_KEY

### Cloudflare ktm-os-worker（9件、全てSecret）
BOT_TRIGGER_KEY / DISCORD_TOKEN / GITHUB_ACTIONS_TOKEN / INTERNAL_GAS_SECRET / PILOT_DIGEST_SECRET / PORTAL_BOT_SECRET / PORTAL_CRON_SECRET / SUPABASE_KEY / SUPABASE_URL

### GitHub Actions Repository secrets（15件）
BACKUP_PASSPHRASE / CLOUDFLARE_API_TOKEN / CRON_SECRET / DATABASE_URL / GEMINI_API_KEY / GROQ_API_KEY / KTM_TRIGGER_KEY / KTM_WORKER_URL / PILOT_SECRET_TOKEN / PORTAL_BOT_SECRET / RIOT_API_KEY / SUPABASE_SERVICE_ROLE_KEY / SUPABASE_URL / VERCEL_CRON_SECRET / YOUTUBE_COOKIES_TXT

### 既知の重複・別名・残骸候補
- CRON_SECRET 系：Portal `CRON_SECRET`（本体）／ Cloudflare `PORTAL_CRON_SECRET` ／ GitHub `VERCEL_CRON_SECRET`（全ワークフローが使用）／ GitHub `CRON_SECRET`（どのワークフローからも参照なし＝残骸候補。2026-12-08 grep 確認済み）
- `PORTAL_BOT_SECRET`：Portal・Cloudflare・GitHub の3か所（同名）
- `PILOT_DIGEST_SECRET`：Pilot・Cloudflare
- Botトリガー系：`BOT_TRIGGER_KEY`（Portal・Cloudflare）と `KTM_TRIGGER_KEY`（GitHub）、URL は `BOT_WORKER_URL` と `KTM_WORKER_URL`
- GitHubトークン系：`GITHUB_ACTIONS_TOKEN`（Cloudflare）と `GH_ACTIONS_TOKEN`（Portal）。同一トークンか別か未確認
- Discordトークン：`DISCORD_TOKEN`（Cloudflare）と `DISCORD_BOT_TOKEN`（Portal）。同一か未確認
- Supabase系：`SUPABASE_KEY`（Portal・Cloudflare）／ `SUPABASE_SERVICE_ROLE_KEY`（Pilot・GitHub）／ `NEXT_PUBLIC_SUPABASE_ANON_KEY` ／ `SUPABASE_URL`。`SUPABASE_KEY` の実体（service role か anon か）未確認
- `GEMINI_API_KEY`・`RIOT_API_KEY`・YouTube系・`RIOT_GAME_NAME`/`RIOT_TAG_LINE` が複数箇所

## やること

### Phase 1：調査と計画（変更は一切しない）

- [ ] 上記すべての名前について、コード側の参照箇所を洗い出す（04_PORTAL / 05_PILOT / 03_SYSTEMS/ktm_bot / .github/workflows / scripts。`process.env.*`、`env.*`、`secrets.*` 等）。
- [ ] 各シークレットについて次を判定する：用途、置き場所一覧、同一鍵のコピー関係、未使用・残骸かどうか（参照なし＋用途不明なら残骸候補として理由を添える）。
- [ ] 命名規則を提案する。原則は「同一の鍵は全箇所で同じ名前」。例外はプラットフォーム側の標準名が決まっているもの（Vercel の `CRON_SECRET` は変更しない）。接頭辞（PORTAL_ / PILOT_ / KTM_ 等）を付ける基準も含める。
- [ ] 改名・削除の計画を作る：対象ごとに、コード／ワークフロー変更の内容、ユーザーがダッシュボードで行う操作（新規作成→値設定→旧削除の順序）、実施順序と、途中で止まると壊れる箇所（例：CRON_SECRET は3か所＋再デプロイを一気にやる必要がある）。
- [ ] 成果物として台帳ドキュメントを作り、リポジトリに置く（名前・置き場所・用途・対応関係・正式名。**値は書かない**）。置き場所は提案してユーザー確認を取る（例：`docs/secrets-ledger.md`）。
- [ ] Phase 1 の結果と計画をユーザーに提示し、承認を得てから Phase 2 に進む。**承認前に改名・削除・値変更をしない。**

### Phase 2：実施（計画承認後）

- [ ] 改名に伴うコード／ワークフローの参照変更を実装し、CI を通す。
- [ ] ユーザー向けの操作手順書を用意する（場所ごとに、開く画面・作る名前・消す名前を順序つきで。値の生成と貼り付けはユーザー）。
- [ ] **CRON_SECRET ローテーション**をこのタイミングで実施する：ユーザーが新しい値を生成し、Vercel Portal `CRON_SECRET`・Cloudflare（統一後の名前）・GitHub Actions（統一後の名前）の3か所へ設定、Portal を再デプロイする。実施は一気に（途中で止めると今夜20:00のオンボーディング等も401になるため、実施時間帯はユーザーが決める）。
- [ ] ローテーション後、`/trigger-scheduled?mode=coach_daily` の手動実行で401が解消し、未生成の振り返りが生成されることを確認する。
- [ ] 未使用シークレットの削除（ダッシュボード操作はユーザー。CLI で可能なものはコマンドを手順書に含める）。
- [ ] 台帳を最終状態に更新する。

## やらないこと

- シークレットの値を読み出す・記録する・コミットする・チャットに出すこと
- Phase 1 の段階で改名・削除・値変更をすること
- Vercel の `CRON_SECRET` の名前を変えること（Vercel標準名のため）
- 指示文44の残作業（schedule 削除、日曜22:00宝くじ検証）の順序を崩すこと。本指示文の作業がそれらと干渉する場合は、干渉内容を先にユーザーへ報告する

## 完了条件

- [ ] Phase 1：台帳ドキュメント完成、改名・削除・ローテーション計画をユーザーが承認
- [ ] Phase 2：コード／ワークフロー変更が CI green、ユーザーのダッシュボード操作完了
- [ ] CRON_SECRET ローテーション完了＋Portal再デプロイ済み＋coach_daily 手動実行で401解消を確認
- [ ] 未使用シークレット削除済み、台帳が最終状態
- [ ] DAILY_LOG に記録（ユーザーの合意・指示があったこととして書かない。未検証の項目は [要検証] と明記する）

## 未決事項（エージェントが勝手に決めない）

- 命名規則の最終形（接頭辞の付け方、同名統一の範囲）
- 台帳ドキュメントの置き場所
- `GH_ACTIONS_TOKEN`（Portal）と `GITHUB_ACTIONS_TOKEN`（Cloudflare）が同一トークンか、用途が別か
- `DISCORD_TOKEN` と `DISCORD_BOT_TOKEN` が同一か
- `SUPABASE_KEY` の実体と、正式名をどうするか
- ローテーションの実施日時（面接・定期ジョブの時刻と干渉しない時間帯）
