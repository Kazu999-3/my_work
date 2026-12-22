# VOD解析・字幕翻訳ツール ナレッジ抽出再設計 SPEC

## 1. 背景と目的
- **大本の需要**: VOD視聴やライブ字幕から、**ビルドの話**、**マッチアップの話**、**プレイヤーの考えや判断（判断理由）**を体系的に吸収し、実戦で使えるナレッジとして残したい。
- **現状の問題**:
  1. `knowledgeCollector.mjs` が単発字幕のキーワード点数選別（`scoreSubtitle`）に依存しており、「なぜその選択をしたのか」という**判断理由**が抽出できていない。
  2. 機械翻訳・辞書翻訳の**翻訳誤り**がそのままナレッジに混入する。

## 2. 設計方針（API有料枠・無料キー不使用）
外部の有料APIや新規の無料APIキーは使用せず、以下の **2段階ハイブリッド構成** とする。

### Stage 1: ローカル決定論的処理（`live_subtitle_translator` 側）
コストゼロ・高速・決定論的に「AIが読みやすく誤訳を直せる素材」を束ねる。
1. **トピック分類（`classifyKnowledgeTopic`）**:
   - 字幕テキスト（翻訳文＋原文）から以下の3トピックを判定する：
     - `build`: アイテム、ルーン、スキルオーダー、パワースパイク、購入判断
     - `matchup`: 対面チャンピオン、レーン相性、有利/不利、スキル交換、Lv先行
     - `decision_reason`: 判断理由・思考プロセス（「〜から」「〜ので」「〜ため」「なぜなら」「because」「so」「if」等の因果・条件シグナル）
2. **文脈ブロック化（`buildContextBlocks`）**:
   - 重要判定された字幕、または上記トピックに該当する字幕を中心に、前後文脈（`CONTEXT_WINDOW`）を統合し、重なりを排除した「文脈ブロック（Context Block）」を生成する。
   - **原文（`originalText`）と翻訳文（`translatedText`）を両方保持**し、翻訳誤りがあっても後段のAIが原文から意味を復元できるようにする。
3. **AI要約用ダイジェスト生成（`buildAiDigestPayload`）**:
   - 試合単位に束ねた文脈ブロックを、そのまま `agy/Gemini枠` または `05_PILOT` の既存AIレビュー枠に投入できる `knowledge-digest/v1` 形式（JSON + 構造化プロンプト）で出力する。

### Stage 2: AI分類・翻訳補正・要約（`agy / Gemini枠` または `05_PILOT` AIレビュー枠）
Stage 1 の出力（`GET /api/subtitles/ai-digest`）を受け取り、以下を実行する：
1. **翻訳誤りの補正**: 原文（英語等）と前後文脈を照合し、誤訳を自然なLoL日本語に補正する。
2. **3カテゴリ分類**: `ビルド` / `マッチアップ` / `判断理由` に振り分ける（雑談や無関係な発話は除外）。
3. **判断理由付き要約**: 「【状況・対象】→【判断・行動】→【理由・根拠】」の形式で1〜2文に要約し、ナレッジとして保存する。

## 3. インターフェース仕様
- **関数追加（`knowledgeCollector.mjs`）**:
  - `classifyKnowledgeTopic(translatedText, originalText)` -> `{ topics: string[], hasReasonSignal: boolean }`
  - `buildContextBlocks(annotatedLogs, options)` -> `Array<ContextBlock>`
  - `buildAiDigestPayload(matches, options)` -> `{ schema: 'knowledge-digest/v1', ... }`
  - `segmentTimeChunks(annotatedLogs, { chunkMinutes, processedChunkIds })` -> `Array<TimeChunk>`（長時間動画用・デフォルト30分単位分割）
  - `buildChunkedAiDigestPayload(chunks, { generatedAt, window, includeProcessed })` -> `{ schema: 'knowledge-digest-chunked/v1', ... }`
- **HTTPエンドポイント追加（`server.mjs`）**:
  - `GET /api/subtitles/ai-digest` : `knowledge-digest/v1` のJSONを返す。`?mode=chunked&chunkMinutes=30` 指定時は時間チャンク分割（`knowledge-digest-chunked/v1`）で未処理チャンクのみを返す（`&includeProcessed=1` で処理済みも取得可能）。
  - `POST /api/subtitles/chunks/mark-processed` : `{ chunkIds: string[] }` を `data/chunk_progress.json` に記録し、途中再開時に処理済みチャンクをスキップできるようにする。
  - `DELETE /api/subtitles/chunks/progress` : 処理済みチャンク記録をリセットする。

## 4. 長時間動画（配信アーカイブ等）の分割収集・途中再開
- 数時間の配信アーカイブ等では1ファイル・1セッションの字幕が膨大になるため、開始時刻から一定時間（デフォルト30分）ごとのチャンク（`chunk-1`, `chunk-2`, ...）に分割して文脈ブロックとAIダイジェストを生成する。
- 各チャンクの処理完了後に `POST /api/subtitles/chunks/mark-processed` で `chunkId` を永続化（`data/chunk_progress.json`）することで、中断しても未処理チャンクから再開できる。

## 4. 非採用とした選択肢と理由
- **外部LLM API（OpenAI/Gemini APIキー）の直接呼び出し**: ユーザー制約（API有料枠・無料キー不使用）に反するため不採用。
- **単発字幕ごとのAI要約**: 文脈が切れて判断理由が復元できず、トークン効率も悪いため、文脈ブロック単位でのまとめ渡しを採用。
