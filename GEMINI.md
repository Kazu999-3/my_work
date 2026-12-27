# Gemini 3 / Antigravity エントリポイント (GEMINI.md)

このファイルは Google Antigravity (Gemini 3) の対話開始時に自動ロードされるエントリポイントです。
単一の真実の源（SSoT: Single Source of Truth）パターンに従い、主要プロジェクト憲法 `ANTIGRAVITY.md` および `.agent/rules/` を自動参照します。

## 🏛️ プロジェクト憲法 ＆ 定義への参照
- プロジェクト全容・技術スタック・機能マップ: [ANTIGRAVITY.md](file:///d:/my_work/ANTIGRAVITY.md)
- 基本行動指針: [01_base_style.md](file:///d:/my_work/.agent/rules/01_base_style.md)
- 実装ワークフロー（自動デプロイフロー）: [05_implementation_workflow.md](file:///d:/my_work/.agent/rules/05_implementation_workflow.md)
- セキュリティ・破壊操作縛り: [03_security_rules.md](file:///d:/my_work/.agent/rules/03_security_rules.md)
- ハルシネーション防止＆知識カットオフ対策: [04_hallucination_prevention.md](file:///d:/my_work/.agent/rules/04_hallucination_prevention.md)
- コードの臭い排除＆完成の定義（DoD）: [06_code_smells_and_dod.md](file:///d:/my_work/.agent/rules/06_code_smells_and_dod.md)
- 運用規律（ルール管理・上限運転・部屋替え）: [07_operational_hygiene.md](file:///d:/my_work/.agent/rules/07_operational_hygiene.md)
- 見送り・保留決定記録: [DECISIONS_DEFERRED.md](file:///d:/my_work/.agent/DECISIONS_DEFERRED.md)
- 共有スキル台帳（Muse⇔Antigravity相互進化）: [SHARED_SKILLS.md](file:///d:/my_work/.agent/skills/SHARED_SKILLS.md)

## 👑 行動原則（上限: 60行 / 通常8割・48行以内で運転）
1. **日本語完全対応**: 全ての応答・解説・ログ・コミットメッセージは日本語で行う。
2. **節目の自動デプロイ ＆ 前方一致保護**: 単なるメモ・日誌等の微修正ごとにコミットを乱発せず、機能実装・バグ修正等の節目で「実装 ➔ テスト（技法名指定＋本番実データ確認） ➔ 型チェック ➔ プッシュ前点検（認証文字列は値非表示・死リンク確認） ➔ cd後のシンプル形式での Git commit & push」を一気通貫で実行する。
3. **ハルシネーションの厳禁**: コード編集前に必ず `view_file` や `grep_search` で型定義を確認する。
4. **ルール追加の歯止め・8割運転**: 新規ルール追加時は「置き換える既存ルール」か「見直し時期」を添える。常時指示ファイルには「次回の判断が変わるもの」だけを残し、2割の空き枠を維持する。効いていないルールは月1回棚卸しで統合・引退候補を提示する（勝手な削除禁止）。
5. **見送り決定の尊重**: [DECISIONS_DEFERRED.md](file:///d:/my_work/.agent/DECISIONS_DEFERRED.md) の項目は再検討条件を満たすまで再提案しない。
6. **部屋替え判断と引き継ぎ型**: 「同じ訂正の繰り返し・ルール漏れ・話題転換・要約圧縮」をセッション切替の信号とし、引き継ぎは「目的・決定済み・未決・正本ポインタ」のみに絞る。
7. **画面改修時**: [04_usability_rules.md](file:///d:/my_work/.agent/rules/04_usability_rules.md) のUIチェックリスト10点と照合し、完了報告前に [05_implementation_workflow.md](file:///d:/my_work/.agent/rules/05_implementation_workflow.md) の「ブラウザ自動検証ループ（PC 1280px・スマホ 390px 必須）」6項目を順に実施する。
