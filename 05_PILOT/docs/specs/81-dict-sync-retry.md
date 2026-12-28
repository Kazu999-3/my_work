# SPEC 81 dict-sync fetchタイムアウト再試行

## 目的
辞典統合（dict-sync）の2日連続失敗を解消する。

## 現状の問題
- 2026-12-28 09:57実行（KTM Cloud Worker #1260）: 統合APIがHTTP 500、内訳はGraves・Shyvana両方で「fetch failed: The operation was aborted due to timeout」。
- Supabaseへのfetchが一時的にタイムアウトすると、チャンピオン単位で失敗し、errorsが返ってジョブ全体が失敗する。再試行がない。
- 失敗した記事は未統合のまま残り、次回も同じ記事から処理するため、同じチャンピオンで繰り返し失敗しうる。

## やること
- `knowledgeIntegrate.ts`: Supabase操作（select/upsert/notes delete・insert/タグ更新）を、タイムアウト・fetch failed系エラーのときに1回再試行するヘルパーで包む（待機0.5秒）。あわせてバッチ上限を5→3件に下げる（再試行込みで60秒上限を超えたため）。
- 再試行しても失敗した場合は従来どおりerrorsに記録する。

## やらないこと
- ワークフロー側の変更（403で書けない）。
- バッチ件数の変更。

## 完了条件
- テスト通過＋型チェック通過。
- プッシュ後、次回dict-sync実行の成否を確認する（3時間おき）。

## 未決事項
- DB容量388MB（78%）の削減策は別途。
