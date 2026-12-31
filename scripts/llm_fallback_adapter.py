"""
LLM Fallback Adapter: Gemini API ➔ Ollama Local Fallback
Gemini APIが429/503等で利用できない場合、または先行事実抽出において
ローカルのOllamaへ自動切り替えする安全アダプター。
"""

import os
import json
import urllib.request
import urllib.error
from typing import Optional

OLLAMA_BASE_URL = os.environ.get("OLLAMA_BASE_URL", "http://localhost:11434").rstrip("/")
OLLAMA_MODEL = os.environ.get("OLLAMA_MODEL", "qwen2.5:7b")
ENABLE_LOCAL_EXTRACT = os.environ.get("ENABLE_LOCAL_EXTRACT", "1") not in ("0", "false", "False")
OLLAMA_KEEP_ALIVE = os.environ.get("OLLAMA_KEEP_ALIVE", "45s")

try:
    from resource_guard import get_default_worker_threads
except ImportError:
    def get_default_worker_threads() -> int:
        cores = os.cpu_count() or 8
        return min(4, max(2, cores // 4))

OLLAMA_NUM_THREAD = get_default_worker_threads()


def is_ollama_available() -> bool:
    """ローカルの Ollama が起動しているかヘルスチェック（タイムアウト2秒）"""
    if not ENABLE_LOCAL_EXTRACT:
        return False
    try:
        req = urllib.request.Request(f"{OLLAMA_BASE_URL}/api/tags", method="GET")
        with urllib.request.urlopen(req, timeout=2) as r:
            if r.status == 200:
                return True
    except Exception:
        return False
    return False


def build_ollama_chat_payload(prompt: str, model: Optional[str] = None, temperature: float = 0.2) -> dict:
    """Ollama ネイティブ /api/chat 向けペイロードを構築（num_thread と keep_alive を確実に適用）。"""
    target_model = model or OLLAMA_MODEL
    # 長尺字幕による指示埋没（Lost in the middle）を防ぐサンドイッチガード
    suffix = (
        "\n\n------------------------\n"
        "【最重要: 出力指示】\n"
        "上の字幕から抽出した事実を、必ず以下のJSON形式のみで出力してください。\n"
        "挨拶、解説、考察文などの前置き・後書きは一切禁止です。直ちに { から始まる純粋なJSONのみを出力してください。\n"
        "situation_tag は必ず article_pipeline.SITUATION_TAGS の固定10語彙キー"
        "（early_death / rapid_death / gank_response / wave_management / object_setup / "
        "tempo_conversion / teamfight_positioning / build_choice / matchup_trade / macro_rotation）から1つ選ぶこと。\n"
        "{\"video_type\": \"...\", \"champion\": \"...\", \"role\": \"...\", \"is_multi_champion\": false, "
        "\"enemy\": null, \"combos\": [], \"first_timing\": null, \"behind_recovery\": null, "
        "\"facts\": [{\"category\": \"...\", \"situation_tag\": \"macro_rotation\", \"action_trigger\": \"...\", "
        "\"subject_champion\": null, \"enemy_champion\": null, "
        "\"claim\": \"...\", \"condition\": null, \"reason\": null, \"numbers\": null, \"ts\": null, \"uncertain\": false}], "
        "\"not_covered\": []}"
    )
    user_prompt = prompt if "【最重要: 出力指示】" in prompt else (prompt + suffix)

    return {
        "model": target_model,
        "messages": [
            {
                "role": "system",
                "content": "You are a professional League of Legends tactical analyst. Output only a pure, valid JSON object strictly matching the schema requested. Every string in 'facts' must be in natural Japanese even if transcript is English. Do not output any conversational talk, intro, or markdown fences."
            },
            {"role": "user", "content": user_prompt}
        ],
        "format": "json",
        "stream": False,
        "keep_alive": OLLAMA_KEEP_ALIVE,
        "options": {
            "temperature": temperature,
            "num_thread": OLLAMA_NUM_THREAD,
        },
    }


def call_ollama_json(prompt: str, model: Optional[str] = None, temperature: float = 0.2) -> dict:
    """Ollama のネイティブ /api/chat エンドポイントを叩いて JSON を取得（CPUスレッド制限・短時間VRAM解放対応）"""
    url = f"{OLLAMA_BASE_URL}/api/chat"
    payload = build_ollama_chat_payload(prompt, model=model, temperature=temperature)

    req = urllib.request.Request(
        url,
        data=json.dumps(payload).encode("utf-8"),
        headers={"Content-Type": "application/json"},
        method="POST"
    )

    with urllib.request.urlopen(req, timeout=180) as r:
        res = json.loads(r.read().decode("utf-8"))
        if "message" in res and isinstance(res["message"], dict):
            content = res["message"].get("content", "")
        else:
            content = res["choices"][0]["message"]["content"]
        # Markdownの ```json ... ``` が混ざっていた場合の防御
        clean = content.strip()
        if clean.startswith("```"):
            lines = clean.split("\n")
            if lines[0].startswith("```"):
                lines = lines[1:]
            if lines and lines[-1].startswith("```"):
                lines = lines[:-1]
            clean = "\n".join(lines).strip()
        return json.loads(clean)


def call_extract_facts_hybrid(prompt: str, api_key: str, model: str, temperature: float = 0.2, log_prefix: str = "抽出", ignore_quota_pause: bool = False) -> dict:
    """事実抽出（ステップ①）:
    ローカルOllamaが稼働していれば先行実行してGeminiトークン消費をゼロにし、
    未起動またはエラー時は自動で Gemini API へ安全フォールバックする。
    """
    if is_ollama_available():
        try:
            print(f"[{log_prefix}] 🏠 ローカルLLM (Ollama: {OLLAMA_MODEL}) で先行事実抽出中（Geminiトークン消費0）...")
            return call_ollama_json(prompt, temperature=temperature)
        except Exception as e:
            print(f"[{log_prefix}] ⚠️ ローカルLLM抽出失敗 ({e})。Gemini APIへ自動フォールバックします。")
    
    # 通常の Gemini API 呼び出し
    from article_pipeline import call_gemini_json
    return call_gemini_json(
        prompt,
        api_key,
        model,
        max_tokens=8192,
        temperature=temperature,
        log_prefix=log_prefix,
        ignore_quota_pause=ignore_quota_pause,
    )


if __name__ == "__main__":
    print(f"Checking Ollama at {OLLAMA_BASE_URL}...")
    if is_ollama_available():
        print(f"✅ Ollama is online! Active model: {OLLAMA_MODEL}")
    else:
        print("ℹ️ Ollama is currently offline (will safely fallback to Gemini API).")
