# 🛡️ ローカルLLM（Ollama）自動フォールバック設計仕様書

## 1. 概要と目的
本アーキテクチャは、YouTube動画解析ワーカー（`youtube_worker.py` / `article_pipeline.py`）において、Google Gemini APIの利用上限（429 Too Many Requests / Quota Exceeded）に到達した際、処理を60分間中断（クールダウン）させることなく、ローカルPC上で稼働する **Ollama（ローカルLLM）へ自動フォールバックして解析・記事生成を完全無停止・ノーコストで継続する**ためのハイブリッドAI基盤を定義します。

---

## 2. システム構成フロー

```mermaid
flowchart TD
    A["① 動画キュー着手（字幕取得 or Whisper文字起こし）"] --> B["② 記事生成リクエスト（call_llm_json）"]
    B --> C{"プライマリ: Gemini API"}
    C -->|200 OK（通常稼働）| D["✅ 記事生成完了 ➔ Supabase保存"]
    C -->|429 Quota Exceeded / 503 過負荷| E{"ローカル Ollama 稼働チェック\n(http://localhost:11434)"}
    E -->|Ollama 稼働中| F["🔄 ローカルLLM（Qwen2.5 / Llama3.1）へフォールバック"]
    F -->|JSON出力成功| D
    F -->|失敗 or 未起動| G["⏸ 安全クールダウン（既存の待機機構）"]
```

---

## 3. 推奨ローカルモデル選定

| モデル名 | パラメータ | 必要VRAM / メモリ | 日本語・JSON精度 | 特徴 |
| :--- | :---: | :---: | :---: | :--- |
| **`qwen2.5:7b`** (推奨) | 7B | 約 5.5 GB (4-bit) | ⭐⭐⭐⭐⭐ | アジア言語・プログラミング・JSON構造化出力が極めて優秀。本用途に最適。 |
| **`llama3.1:8b`** | 8B | 約 6.0 GB (4-bit) | ⭐⭐⭐⭐☆ | Meta製の最新標準。長文コンテキスト耐性が高い。 |
| **`gemma2:9b`** | 9B | 約 7.0 GB (4-bit) | ⭐⭐⭐⭐☆ | Google製。Geminiプロンプトとの親和性が高いがやや重い。 |

---

## 4. Ollama 連携インターフェース仕様

Ollama は公式で OpenAI 互換の `/v1/chat/completions` エンドポイントを提供しています。

```python
# リクエスト例 (Python urllib / requests)
payload = {
    "model": "qwen2.5:7b",
    "messages": [
        {"role": "system", "content": "You are a professional LoL analyst. Always respond in valid JSON."},
        {"role": "user", "content": prompt}
    ],
    "response_format": {"type": "json_object"},
    "temperature": 0.2
}
```

---

## 5. 採用のメリットと判断の経緯

- **採用理由**:
  - API代が完全0円、レート制限（429）が物理的に存在しない。
  - PCデーモンが稼働している間、深夜・早朝問わず大量キューを完全無停止で消化可能。
- **不採用とした選択肢**:
  - *Gemini 有料従量課金キーのみへの依存*: コスト青天井リスクと、月次予算管理の手間が発生するため主系にとどめる。
  - *Cloudflare Workers AI*: 1日の無料推論枠（10,000ニューロン）が小さく、長文の動画要約数本ですぐ枯渇するため不採用。
