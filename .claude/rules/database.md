# データベース (Supabase) 操作ルール

- `ktm_players` などの PostgreSQL Identity 列（`GENERATED ALWAYS AS IDENTITY`）に主キー ID を指定して insert/upsert しないでください（`cannot insert a non-DEFAULT value into column "id"` エラー防止）。更新時は ID を指定した個別 `update` を使用してください。
- 新しいテーブルをAPIルート経由で公開する際は、RLSを`USING (true)`のまま放置しない（`04_PORTAL/CLAUDE.md`のセキュリティチェックリスト参照）。
- `NEXT_PUBLIC_` 等の公開用環境変数に秘密鍵（service role key等）を絶対に載せないこと。
