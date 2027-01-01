#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""2027年シーズン（Season 17 / Patch 27.x）仕様での辞典・レーン攻略一括再構築スクリプト。

機能:
  --mode champions : matchup_sentinel(enemy=GLOBAL) を7章構成・文字数固定なしで再構築し、
                     champion_facts 7項目（core_combos / behind_playbook 含む）と
                     note_draft のAIお断り文を整理する。
  --mode lanes     : lane_guides を重複アーカイブ章1本化・文字数固定なしで再構築する。

安全原則:
  - 本番DB更新前に必ず knowledge_revisions へ before_text を退避する。
  - bibleOptimizeGuard.ts と同等の品質検証（文字数・URL温存95%・主要章3章以上）に
    不合格の場合は絶対にDBを上書きしない。
  - 全Geminiモデルで429/クォータ枯渇が発生した場合は安全に中断する。
"""
import argparse
import json
import os
import re
import socket
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

try:
    sys.stdout.reconfigure(encoding="utf-8")
    sys.stderr.reconfigure(encoding="utf-8")
except Exception:
    pass

REPO_ROOT = Path(__file__).resolve().parent.parent
SCRIPTS_DIR = REPO_ROOT / "scripts"
if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))

from article_pipeline import (
    GEMINI_HTTP_TIMEOUT_SEC,
    _is_quota_error,
    is_daily_quota_error,
    safe_json_loads,
)

BIBLE_MODELS = (
    "gemini-3.8-flash",
    "gemini-3-flash-preview",
    "gemini-3.7-flash",
    "gemini-3.5-flash",
)
FACTS_MODELS = (
    "gemini-3.5-flash-lite",
    "gemini-3-flash-preview",
    "gemini-3.8-flash",
)
DEFAULT_FALLBACK_MODELS = BIBLE_MODELS
_DAILY_EXHAUSTED_MODELS = set()

LANE_NAMES = {
    "JG": "ジャングル",
    "TOP": "トップ",
    "MID": "ミッド",
    "ADC": "ボット(ADC)",
    "SUP": "サポート",
    "COMMON": "共通マクロ",
}

INDEX_HEADING_RE = re.compile(
    r"^##\s*(?:\d+\.\s*)?実戦動画・プロ(?:解説|解析)マクロインデックス[^\n]*$",
    re.MULTILINE,
)
ARCHIVE_HEADING_RE = re.compile(
    r"^##\s*(?:\d+\.\s*)?実戦動画・プロ(?:解説|解析)からの最新マクロ知見[^\n]*$"
)
HARVEST_SECTION_RE = re.compile(
    r"\n*#{2,3}\s*🌾?\s*拾い上げ(?:\s*[（(]Harvest[）)])?[^\n]*[\s\S]*?(?=\n#{1,2}\s+|$)",
    re.IGNORECASE,
)
NEXT_H2_RE = re.compile(r"^##\s+", re.MULTILINE)
URL_RE = re.compile(r"https?://[^\s)>\]\"']+")
TIMESTAMP_RE = re.compile(r"\b\d{1,2}:\d{2}\b")
ARTICLE_SPLIT_RE = re.compile(r"\n(?=##\s*【記事】|###\s*📺)")
ARTICLE_HEADER_RE = re.compile(r"^(?:##\s*【記事】|###\s*📺)\s*(.+)$", re.MULTILINE)
META_HEADER_RE = re.compile(r">\s*📺\s*\*\*元動画情報\*\*[\s\S]*?---\n+")
TOP_H2_NUM_RE = re.compile(r"^##\s+\d+\.", re.MULTILINE)

AI_REFUSAL_PATTERNS = (
    "ご指定のシステムコンテキスト",
    "指定されたシステムコンテキスト",
    "システムコンテキストには",
    "提供されたコンテキストには",
    "提供された情報には",
    "コンテキストに含まれていない",
    "情報が提供されていないため",
    "AIアシスタントとして",
    "私はAI",
    "お答えすることができません",
    "回答することができません",
)

CORE_FACT_FIELDS = (
    ("strengths", "強み"),
    ("weaknesses", "弱み"),
    ("power_spikes", "パワースパイク"),
    ("build_runes", "ビルド分岐判断軸（Why & When）"),
    ("pick_recommendation", "ピック判断"),
)
CUSTOM_FACT_FIELDS = (
    ("core_combos", "コアコンボ＆操作の極意"),
    ("behind_playbook", "劣勢時の立て直し"),
)


class AllModelsQuotaExhaustedError(RuntimeError):
    """全Geminiモデルがクォータ枯渇・継続不可状態になった際の安全中断例外。"""


def _load_env():
    try:
        from dotenv import load_dotenv

        for env_path in (
            REPO_ROOT / "04_PORTAL" / ".env.local",
            REPO_ROOT / "04_PORTAL" / ".env",
            REPO_ROOT / "05_PILOT" / ".env.local",
            REPO_ROOT / ".env",
        ):
            if env_path.exists():
                load_dotenv(env_path)
    except ImportError:
        pass


def _extract_unique_urls(text):
    seen = set()
    out = []
    for u in URL_RE.findall(str(text or "")):
        if u not in seen:
            seen.add(u)
            out.append(u)
    return out


def dedupe_archive_headings(markdown):
    """重複したアーカイブ見出しを1本化し、Harvestセクションを機械除去する。"""
    text = HARVEST_SECTION_RE.sub("", str(markdown or "")).strip()
    lines = text.splitlines()
    out = []
    seen_archive = False
    for line in lines:
        if ARCHIVE_HEADING_RE.match(line.strip()):
            if seen_archive:
                continue
            seen_archive = True
            out.append("## 実戦動画・プロ解説からの最新マクロ知見（Why & When アーカイブ）")
            continue
        out.append(line)
    return re.sub(r"\n{3,}", "\n\n", "\n".join(out)).strip()


def split_video_index_section(markdown):
    """動画インデックス領域を切り離し、本文中の新規記事動画エントリも抽出する。"""
    src = str(markdown or "").strip()
    match = INDEX_HEADING_RE.search(src)

    body_for_optimize = src
    preserved_index = ""

    if match:
        start_idx = match.start()
        after_heading_idx = match.end()
        rest = src[after_heading_idx:]
        next_h2 = NEXT_H2_RE.search(rest)
        end_idx = after_heading_idx + next_h2.start() if next_h2 else len(src)
        preserved_index = src[start_idx:end_idx].strip()
        before_part = src[:start_idx].rstrip()
        after_part = src[end_idx:].lstrip()
        body_for_optimize = "\n\n".join(p for p in (before_part, after_part) if p)

    seen_urls = set(_extract_unique_urls(preserved_index))
    new_article_videos = []
    for block in ARTICLE_SPLIT_RE.split(body_for_optimize):
        hm = ARTICLE_HEADER_RE.search(block)
        if not hm:
            continue
        title = hm.group(1).strip()
        urls = _extract_unique_urls(block)
        yt_url = next((u for u in urls if "youtube.com/watch" in u or "youtu.be/" in u), urls[0] if urls else None)
        if yt_url and yt_url not in seen_urls:
            seen_urls.add(yt_url)
            new_article_videos.append({"title": title, "url": yt_url})

    return {
        "body_for_optimize": body_for_optimize,
        "preserved_index_section": preserved_index,
        "new_article_videos": new_article_videos,
    }


def reattach_video_index_section(optimized_body, preserved_index_section, new_article_videos):
    """最適化済み本文に、退避した動画インデックスと新規動画URLを機械結合する。"""
    body = str(optimized_body or "").strip()

    if preserved_index_section:
        llm_match = INDEX_HEADING_RE.search(body)
        if llm_match:
            after_idx = llm_match.end()
            rest = body[after_idx:]
            next_h2 = NEXT_H2_RE.search(rest)
            end_idx = after_idx + next_h2.start() if next_h2 else len(body)
            before_part = body[: llm_match.start()].rstrip()
            after_part = body[end_idx:].lstrip()
            body = "\n\n".join(p for p in (before_part, after_part) if p)

    index_block = preserved_index_section
    if index_block:
        # 退避インデックス先頭の古い章番号（例: ## 7. ）を除去して章番号重複を防ぐ
        index_block = re.sub(
            r"^##\s*\d+\.\s*(実戦動画・プロ(?:解説|解析)マクロインデックス)",
            r"## \1",
            index_block,
            flags=re.MULTILINE,
        )
    if new_article_videos:
        appended = "\n".join(f"- **[{v['title']}]({v['url']})**" for v in new_article_videos)
        if index_block:
            index_block = f"{index_block}\n{appended}"
        else:
            index_block = f"## 実戦動画・プロ解説マクロインデックス\n\n{appended}"

    return "\n\n".join(p for p in (body, index_block) if p)


def split_oversized_body(markdown, max_chunk_chars=26000):
    """超肥大本文を「本体」と「未統合記事チャンク配列」へ分割する。"""
    src = str(markdown or "").strip()
    if len(src) <= max_chunk_chars:
        return {"base_body": src, "article_chunks": []}

    parts = ARTICLE_SPLIT_RE.split(src)
    if len(parts) <= 1:
        paragraphs = re.split(r"\n\n+", src)
        base_lines = []
        chunks = []
        cur = ""
        base_done = False
        for p in paragraphs:
            joined_len = len("\n\n".join(base_lines))
            if not base_done and joined_len + len(p) <= max_chunk_chars:
                base_lines.append(p)
                continue
            base_done = True
            if cur and len(cur) + len(p) + 2 > max_chunk_chars:
                chunks.append(cur)
                cur = p
            else:
                cur = f"{cur}\n\n{p}" if cur else p
        if cur:
            chunks.append(cur)
        return {"base_body": "\n\n".join(base_lines).strip(), "article_chunks": chunks}

    base_body = parts[0].strip()
    article_blocks = [b.strip() for b in parts[1:] if b.strip()]
    article_chunks = []
    current = ""
    for block in article_blocks:
        safe_block = block[:max_chunk_chars] if len(block) > max_chunk_chars else block
        if current and len(current) + len(safe_block) + 2 > max_chunk_chars:
            article_chunks.append(current)
            current = safe_block
        else:
            current = f"{current}\n\n{safe_block}" if current else safe_block
    if current:
        article_chunks.append(current)

    return {"base_body": base_body, "article_chunks": article_chunks}


def validate_optimization(
    before,
    after,
    min_chars=1200,
    min_length_ratio=0.25,
    min_url_ratio=0.95,
    min_timestamp_ratio=0.3,
):
    """bibleOptimizeGuard.ts と同一基準で最適化前後の欠損を検証する。"""
    b = str(before or "").strip()
    a = str(after or "").strip()

    before_urls = _extract_unique_urls(b)
    after_urls = _extract_unique_urls(a)
    before_ts_all = TIMESTAMP_RE.findall(b)
    after_ts_all = TIMESTAMP_RE.findall(a)
    before_ts = len(before_ts_all)
    after_ts = len(after_ts_all)
    before_ts_unique = len(set(before_ts_all))
    after_ts_unique = len(set(after_ts_all))
    before_h2 = len(TOP_H2_NUM_RE.findall(b))
    after_h2 = len(TOP_H2_NUM_RE.findall(a))

    char_ratio = (len(a) / len(b)) if b else 1.0
    url_ratio = (len(after_urls) / len(before_urls)) if before_urls else 1.0
    ts_ratio = (after_ts / before_ts) if before_ts else 1.0
    unique_ts_ratio = (after_ts_unique / before_ts_unique) if before_ts_unique else 1.0

    # Harvestセクションと元動画情報ヘッダーのノイズを除いた正味文字数で過圧縮を判定する
    effective_before = META_HEADER_RE.sub("", HARVEST_SECTION_RE.sub("", b)).strip()
    effective_before_chars = len(effective_before)

    reasons = []
    required_min_chars = (
        max(min_chars, 4000)
        if effective_before_chars >= 40000
        else max(min_chars, min(4000, int(effective_before_chars * min_length_ratio)))
    )
    if not a or len(a) < required_min_chars:
        reasons.append(
            f"文字数不足 (生{len(b)}/正味{effective_before_chars} -> {len(a)}, 必要>={required_min_chars})"
        )
    if before_urls and url_ratio < min_url_ratio:
        reasons.append(f"URL欠損 ({len(before_urls)} -> {len(after_urls)}, {url_ratio * 100:.1f}%)")
    if effective_before_chars >= 30000:
        if before_ts_unique >= 15 and after_ts_unique < 15 and unique_ts_ratio < 0.15:
            reasons.append(
                f"実演時刻大幅欠損 (ユニーク {before_ts_unique} -> {after_ts_unique}, {unique_ts_ratio * 100:.1f}%)"
            )
    elif before_ts >= 5 and ts_ratio < min_timestamp_ratio:
        reasons.append(f"時刻リンク大幅減少 ({before_ts} -> {after_ts})")
    if before_h2 >= 3 and after_h2 < min(3, before_h2):
        reasons.append(f"主要章立て欠落 ({before_h2} -> {after_h2})")

    return {
        "ok": len(reasons) == 0,
        "reasons": reasons,
        "metrics": {
            "before_chars": len(b),
            "effective_before_chars": effective_before_chars,
            "after_chars": len(a),
            "char_ratio": char_ratio,
            "before_urls": len(before_urls),
            "after_urls": len(after_urls),
            "url_ratio": url_ratio,
            "before_timestamps": before_ts,
            "after_timestamps": after_ts,
            "timestamp_ratio": ts_ratio,
            "before_unique_timestamps": before_ts_unique,
            "after_unique_timestamps": after_ts_unique,
            "unique_timestamp_ratio": unique_ts_ratio,
            "before_top_headings": before_h2,
            "after_top_headings": after_h2,
        },
    }


def preserve_missing_urls_appendix(before_text, candidate_text):
    """元本文に含まれていたURLのうち候補本文から脱落したURLを安全に補完リスト化する。"""
    before_urls = _extract_unique_urls(before_text)
    after_set = set(_extract_unique_urls(candidate_text))
    missing = [u for u in before_urls if u not in after_set]
    if not missing:
        return candidate_text, 0
    lines = "\n".join(f"- {u}" for u in missing)
    suffix = f"\n\n### 関連リンク・出典補完（自動温存）\n{lines}"
    return f"{str(candidate_text).rstrip()}{suffix}", len(missing)


def is_ai_refusal_text(text):
    """note_draft などに混入したAIお断りエラー文を検知する。"""
    t = str(text or "").strip()
    if not t:
        return False
    return any(pat in t for pat in AI_REFUSAL_PATTERNS)


def count_noise_markers(text):
    s = str(text or "")
    return {
        "harvest": len(re.findall(r"Harvest|拾い上げ", s, re.IGNORECASE)),
        "atakan": len(re.findall(r"アタカン|Atakhan", s, re.IGNORECASE)),
        "y2026": len(re.findall(r"2026", s)),
        "urls": len(_extract_unique_urls(s)),
        "timestamps": len(TIMESTAMP_RE.findall(s)),
        "unmerged_articles": len(re.findall(r"^##\s*【記事】", s, re.MULTILINE)),
    }


def strip_markdown_fence(text):
    s = str(text or "").strip()
    s = re.sub(r"^```[a-zA-Z]*\n?", "", s)
    s = re.sub(r"\n?```$", "", s)
    return s.strip()


def call_gemini_with_fallback(
    prompt,
    api_key,
    *,
    models=BIBLE_MODELS,
    temperature=0.2,
    max_output_tokens=32768,
    response_mime_type=None,
    timeout_sec=None,
):
    """多段モデル切替付きGemini REST呼び出し。戻り値: (text, used_model)。"""
    if not api_key:
        raise RuntimeError("GEMINI_API_KEY が設定されていません")

    req_timeout = int(timeout_sec or GEMINI_HTTP_TIMEOUT_SEC or 90)
    last_err = None
    quota_errors = 0

    for model in models:
        if model in _DAILY_EXHAUSTED_MODELS:
            quota_errors += 1
            continue
        url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key={api_key}"
        gen_cfg = {
            "temperature": temperature,
            "maxOutputTokens": max_output_tokens,
        }
        if response_mime_type:
            gen_cfg["responseMimeType"] = response_mime_type
        payload = json.dumps(
            {"contents": [{"parts": [{"text": prompt}]}], "generationConfig": gen_cfg}
        ).encode("utf-8")

        consecutive_transient = 0
        for attempt in range(2):
            try:
                req = urllib.request.Request(
                    url,
                    data=payload,
                    headers={"Content-Type": "application/json"},
                    method="POST",
                )
                with urllib.request.urlopen(req, timeout=req_timeout) as resp:
                    raw = resp.read().decode("utf-8")
                data = json.loads(raw)
                cand = (data.get("candidates") or [{}])[0]
                parts = ((cand.get("content") or {}).get("parts") or [])
                text = "".join(
                    p.get("text", "")
                    for p in parts
                    if isinstance(p, dict) and isinstance(p.get("text"), str) and not p.get("thought")
                ).strip()
                finish_reason = cand.get("finishReason")
                if finish_reason and finish_reason != "STOP":
                    print(f"    ⚠️ [{model}] finishReason={finish_reason} ({len(text)}字)", flush=True)
                if text:
                    return text, model
                last_err = RuntimeError(f"[{model}] 空レスポンス")
                break
            except urllib.error.HTTPError as e:
                err_body = ""
                try:
                    err_body = e.read().decode("utf-8", errors="replace")
                except Exception:
                    pass
                msg = f"HTTP {e.code}: {err_body[:240]}"
                last_err = RuntimeError(f"[{model}] {msg}")
                if e.code == 429 and is_daily_quota_error(err_body):
                    print(f"    ⏭ [{model}] 日次クォータ上限(429) -> 以後スキップ・次モデルへ切替", flush=True)
                    _DAILY_EXHAUSTED_MODELS.add(model)
                    quota_errors += 1
                    break
                if e.code == 429 or e.code == 503 or _is_quota_error(msg):
                    if e.code == 429:
                        quota_errors += 1
                    consecutive_transient += 1
                    if attempt == 0 and e.code == 503:
                        print(f"    ⏳ [{model}] 503混雑、5秒待って再試行...", flush=True)
                        time.sleep(5)
                        continue
                    print(f"    ⏭ [{model}] 制限/混雑({e.code}) -> 次モデルへ切替", flush=True)
                    break
                print(f"    ⏭ [{model}] HTTPエラー({e.code}) -> 次モデルへ切替: {err_body[:120]}", flush=True)
                break
            except (urllib.error.URLError, socket.timeout, TimeoutError) as e:
                consecutive_transient += 1
                last_err = RuntimeError(f"[{model}] タイムアウト/通信エラー: {e}")
                print(f"    ⏭ [{model}] タイムアウト/通信エラー -> 次モデルへ切替: {e}", flush=True)
                break
            except Exception as e:
                last_err = RuntimeError(f"[{model}] 予期せぬエラー: {e}")
                print(f"    ⏭ [{model}] エラー -> 次モデルへ切替: {e}", flush=True)
                break

    if quota_errors >= len(models):
        raise AllModelsQuotaExhaustedError(f"全Geminiモデルがクォータ上限に到達しました: {last_err}")
    raise last_err or RuntimeError("全Geminiモデルの呼び出しに失敗しました")


class SupabaseRest:
    def __init__(self, url, key):
        self.url = url.rstrip("/")
        self.key = key

    def _request(self, method, path, body=None, prefer=None):
        headers = {
            "apikey": self.key,
            "Authorization": f"Bearer {self.key}",
            "Content-Type": "application/json",
        }
        if prefer:
            headers["Prefer"] = prefer
        data = json.dumps(body, ensure_ascii=False).encode("utf-8") if body is not None else None
        req = urllib.request.Request(f"{self.url}/rest/v1/{path}", data=data, headers=headers, method=method)
        with urllib.request.urlopen(req, timeout=45) as resp:
            raw = resp.read().decode("utf-8")
            return json.loads(raw) if raw else None

    def get(self, path):
        return self._request("GET", path)

    def patch(self, path, body):
        return self._request("PATCH", path, body=body, prefer="return=minimal")

    def post(self, path, body, prefer="return=minimal"):
        return self._request("POST", path, body=body, prefer=prefer)

    def upsert(self, table, body, on_conflict):
        return self._request(
            "POST",
            f"{table}?on_conflict={urllib.parse.quote(on_conflict)}",
            body=body,
            prefer="resolution=merge-duplicates,return=minimal",
        )

    def insert_revision(self, target_type, target_key, field, before_text, after_text, source_title):
        self.post(
            "knowledge_revisions",
            {
                "target_type": target_type,
                "target_key": target_key,
                "field": field,
                "before_text": before_text,
                "after_text": after_text,
                "source_title": source_title,
                "source_id": None,
            },
        )


def _compress_oversized_body(name, label, cleaned_body, api_key, timeout_sec):
    """120,000字超の未統合記事チャンクを固有知見リストへ圧縮する2段パス（通常はローカル1発統合）。"""
    used_models = []
    if len(cleaned_body) <= 120000:
        return cleaned_body, used_models

    oversized = split_oversized_body(cleaned_body, max_chunk_chars=26000)
    chunks = oversized["article_chunks"]
    if not chunks:
        return cleaned_body, used_models

    print(f"  📦 2段分割圧縮: base={len(oversized['base_body'])}字 / chunks={len(chunks)}個", flush=True)
    compressed_chunks = []
    for i, chunk in enumerate(chunks, start=1):
        chunk_prompt = f"""あなたはLoLのトッププロアナリストです。以下は【{name}】の{label}（パート {i}/{len(chunks)}）です。
重複する記述・挨拶・前置き・Harvest節・旧仕様ノイズ（アタカン・Faelights・リーシュ・14:00プレート消滅等）を除去し、固有の実戦判断ルール（Why & When・コンボ順・数値・時刻 MM:SS・対面対策・劣勢リカバリー・NG行動）だけを箇条書きで重複なく抽出してください。
本文中の出典URLやタイムスタンプ付きURLがあれば落とさずに箇条書き内に残してください。
文字数の下限・固定上限はありません。固有情報だけを落とさずに整理してください。

{chunk}"""
        compressed, model = call_gemini_with_fallback(
            chunk_prompt,
            api_key,
            temperature=0.15,
            max_output_tokens=8192,
            timeout_sec=timeout_sec,
        )
        used_models.append(model)
        if compressed.strip():
            compressed_chunks.append(compressed.strip())
            print(f"    - chunk {i}/{len(chunks)}: {len(chunk)}字 -> {len(compressed)}字 ({model})", flush=True)

    prepared = "\n\n".join(
        p
        for p in (
            oversized["base_body"],
            f"## 統合対象の固有知見リスト（記事チャンク重複排除済み）\n\n" + "\n\n".join(compressed_chunks)
            if compressed_chunks
            else "",
        )
        if p
    )
    return prepared, used_models


def build_champion_bible_prompt(champion_id, prepared_body):
    return f"""あなたはLeague of Legendsのトッププロアナリスト兼エグゼクティブコーチです。
以下は【{champion_id}】の現在の統合戦術マスター教本（GLOBAL戦略）の本文です（動画インデックス一覧はシステム側で自動温存するため除外済みです）。
蓄積された新規動画記事の知見（プロの判断基準 Why & When、スキル回し・コンボ、パワースパイク、序盤・中盤・集団戦、劣勢時の立て直し、苦手対面対策、NG行動）を、体系的な7章構成へ自然に統合・1本化してください。

【現在の教本本文】
{prepared_body}

【再構築・最適化の指針（絶対遵守・文字数固定なし）】:
1. **文字数は固定しない（下限なし・一律上限なし）**:
   - 情報が少ない場合は短くて構いません（一般論での水増し厳禁）。
   - 固有の判断ルール・数値・条件・コンボ順・時刻リンク（MM:SS）・URLが多い主力チャンピオンは、**固有の具体情報を一切削らず**自然な長さに保ってください。
   - 減らす対象は「同じ意味の重複記述」「挨拶・前置き」「Harvest節」「旧仕様ノイズ」だけです。
   - **元本文に含まれる具体的な動画実演時刻（例: `[実演 12:34]`、`[▶ 03:15]`）および重要なゲーム内時刻（`02:55`, `03:15`, `05:00`, `08:00`, `15:00`, `20:00` 等）は絶対に削除せず、対応する判断ルールの末尾へ必ず残してください（同一ルール内で4行重複していた同じ時刻のみ1回に統合可）。**
2. **現行2027年シーズン仕様（Season 17 / Patch 27.x）との整合性**:
   - 序盤オブジェクト: リフトスカトル（02:55）・第1ドラゴン（05:00）・ヴォイドグラブ（08:00〜14:45、1試合1回）。
   - 中盤以降オブジェクト: リフトヘラルド（15:00〜19:45）・バロン（20:00）。※アタカン削除済み・Faelights廃止・リーシュ不要・14:00プレート消滅等の旧記述・2026年旧パッチ表記は修正・除去してください。
3. **章立ての統一（7章構成・Markdown形式）**:
   - 以下の7章構成で整理してください（動画インデックスはシステム側で自動結合するため出力不要です）：
     - ## 1. ⚡ 0秒チートシート（勝ち筋・初動・絶対NG）
     - ## 2. 🧭 チャンピオンの本質とピック判断
     - ## 3. ⌨️ スキル運用・コンボ・固有メカニクス
     - ## 4. ⏱️ 序盤の立ち回りとテンポ管理
     - ## 5. 🛠️ ビルドパスとパワースパイク分岐
     - ## 6. ⚔️ 中盤・オブジェクト・集団戦と劣勢リカバリー
     - ## 7. 🚨 絶対回避事項（NG行動リスト）
4. **出力形式**:
   - 最適化後の教本本文をMarkdown形式のみで出力してください（```markdown などのコードブロック記法は不要です）。"""


def build_lane_guide_prompt(lane_name, prepared_body):
    return f"""あなたはLeague of Legendsのトッププロアナリスト兼エグゼクティブコーチです。
以下は【{lane_name}】レーンの現在の攻略ガイド本文です（末尾の動画インデックス一覧はシステム側で自動温存するため除外済みです）。
末尾に蓄積された最新動画知見を、ガイド全体の体系的な各章（基本思想・序盤・中盤・終盤/集団戦・マクロ原則等）へ自然に組み込み、重複するアーカイブ章と記述を1本化して、洗練された実戦バイブルへと再構築してください。

【現在のガイド本文】
{prepared_body}

【再構築・最適化の指針（絶対遵守・文字数固定なし）】:
1. **文字数は固定しない（下限なし・一律上限なし）**:
   - 情報が少ない箇所は水増しせず簡潔に保ち、固有の判断ルール・数値・時刻（MM:SS）・URLは**一切切り捨てず**該当する各章へ組み込んでください。
   - 減らす対象は「同じ意味の重複記述」「重複したアーカイブ見出し（解説/解析の表記揺れ）」「Harvest節」「旧仕様ノイズ」だけです。
   - **元本文に含まれる具体的な動画実演時刻（例: `[実演 12:34]`、`[▶ 03:15]`）および重要なゲーム内時刻（`02:55`, `03:15`, `05:00`, `08:00`, `15:00`, `20:00` 等）は絶対に削除せず、対応する判断ルールの末尾へ必ず残してください（同一ルール内で4行重複していた同じ時刻のみ1回に統合可）。**
2. **現行2027年シーズン仕様（Season 17 / Patch 27.x）との整合性**:
   - 序盤オブジェクト: リフトスカトル（02:55）・第1ドラゴン（05:00）・ヴォイドグラブ（08:00〜14:45、1試合1回）。
   - 中盤以降オブジェクト: リフトヘラルド（15:00〜19:45）・バロン（20:00）。※アタカン削除済み・Faelights廃止・リーシュ不要・14:00プレート消滅等の旧仕様・2026年旧パッチ表記は修正・除去してください。
3. **章立ての統一（Markdown形式）**:
   - 既存の章立て（## 1. 〜、## 2. 〜）を尊重し、重複した末尾アーカイブ章は残さず各章へ統合してください（動画インデックスはシステム側で自動結合するため出力不要です）。
4. **出力形式**:
   - 最適化後のガイド本文をMarkdown形式のみで出力してください（```markdown などのコードブロック記法は不要です）。"""


def build_facts_refresh_prompt(champion_id, bible_text, existing_facts, existing_custom):
    sections = []
    for key, label in CORE_FACT_FIELDS:
        sections.append(f"【{label}】\n{str(existing_facts.get(key) or '').strip() or '（未記入）'}")
    for key, label in CUSTOM_FACT_FIELDS:
        val = existing_custom.get(key)
        text = "\n".join(str(x) for x in val) if isinstance(val, list) else str(val or "").strip()
        sections.append(f"【{label}】\n{text or '（未記入）'}")
    current_text = "\n\n".join(sections)

    return f"""あなたはLeague of Legendsのトップアナリストです。「{champion_id}」のチャンピオン辞典の要点項目を、新しく2027年7章構成に再構築された統合バイブルから研ぎ澄ませて更新してください。

【現在の辞典項目】
{current_text}

【最新の統合バイブル（正本）】
{bible_text[:20000]}

【出力方針（絶対遵守・2027年基準）】:
1. 各項目は**重複を統合し、最大3〜5箇条書き**を目安に、具体的な物理トリガー（秒数・HP%・スキルキー・コア完成）と理由（Why & When）だけを残してください。一般論・抽象論（「意識することが大切」等）は削除してください。
2. `build_runes` は固定アイテム羅列ではなく、「いつ2コア目やブーツを変えるか（対AP/対タンク/優勢時メジャイ等）」の**分岐判断軸（Why & When）**に純化してください。
3. `core_combos`: 代表的なスキル操作順・キャンセル・判定仕様（例: `Flash > AA > E`）。
4. `behind_playbook`: 序盤に崩れた・腐った時の割り切りと立て直し手順。
5. すべての項目をMarkdown箇条書き文字列（`- ...`）で返し、旧仕様（アタカン・2026・リーシュ等）は除去してください。

必ず以下のJSON形式のみを出力してください（コードブロック記法不要）:
{{
  "strengths": "...",
  "weaknesses": "...",
  "power_spikes": "...",
  "build_runes": "...",
  "pick_recommendation": "...",
  "core_combos": "...",
  "behind_playbook": "..."
}}"""


def pick_canonical_global_row(rows, champion_id):
    """重複行がある場合に正規ID（champ_{champion_id}_global）または最長行を返す。"""
    if not rows:
        return None
    canonical_id = f"champ_{champion_id}_global"
    return sorted(
        rows,
        key=lambda r: (
            1 if str(r.get("matchup_id") or "") == canonical_id else 0,
            len(str(r.get("strategy") or "")),
        ),
        reverse=True,
    )[0]


def rebuild_champion(db, api_key, champion_id, *, dry_run=False, timeout_sec=120):
    encoded = urllib.parse.quote(champion_id)
    rows = db.get(
        f"matchup_sentinel?champion=eq.{encoded}&enemy=eq.GLOBAL"
        "&select=matchup_id,champion,strategy,created_at&limit=10"
    )
    if not rows:
        print(f"  ⚠️ {champion_id}: matchup_sentinel(GLOBAL) が存在しません", flush=True)
        return {"target": champion_id, "status": "missing"}
    if len(rows) > 1:
        print(f"  ⚠️ {champion_id}: GLOBAL重複行を{len(rows)}件検出。正規/最長行を優先選択します", flush=True)

    rec = pick_canonical_global_row(rows, champion_id)
    matchup_id = rec["matchup_id"]
    before_strategy = str(rec.get("strategy") or "")
    before_noise = count_noise_markers(before_strategy)
    print(
        f"\n▶ [Champion] {champion_id}: 現在 {len(before_strategy):,}字 "
        f"(URL={before_noise['urls']}, 時刻={before_noise['timestamps']}, "
        f"未統合記事={before_noise['unmerged_articles']}, Harvest={before_noise['harvest']}, "
        f"アタカン={before_noise['atakan']}, 2026={before_noise['y2026']})",
        flush=True,
    )

    if dry_run:
        pre = dedupe_archive_headings(before_strategy)
        sp = split_video_index_section(pre)
        cleaned = META_HEADER_RE.sub("", sp["body_for_optimize"])
        cleaned = re.sub(r"\n{3,}", "\n\n", cleaned).strip()
        ov = split_oversized_body(cleaned, max_chunk_chars=26000)
        print(
            f"  [dry-run] preClean={len(pre):,}字, body={len(cleaned):,}字, "
            f"chunks={len(ov['article_chunks'])}, preservedIdx={len(sp['preserved_index_section']):,}字, "
            f"newVideos={len(sp['new_article_videos'])}本",
            flush=True,
        )
        return {"target": champion_id, "status": "dry_run", "before_chars": len(before_strategy)}

    pre_cleaned = dedupe_archive_headings(before_strategy)
    split = split_video_index_section(pre_cleaned)
    cleaned_for_prompt = META_HEADER_RE.sub("", split["body_for_optimize"])
    cleaned_for_prompt = re.sub(r"\n{3,}", "\n\n", cleaned_for_prompt).strip()

    prepared_body, used_models = _compress_oversized_body(
        champion_id, "未統合記事群", cleaned_for_prompt, api_key, timeout_sec
    )

    bible_prompt = build_champion_bible_prompt(champion_id, prepared_body)
    raw_opt, main_model = call_gemini_with_fallback(
        bible_prompt,
        api_key,
        models=BIBLE_MODELS,
        temperature=0.2,
        max_output_tokens=32768,
        timeout_sec=timeout_sec,
    )
    used_models.append(main_model)
    cleaned_opt = strip_markdown_fence(raw_opt)
    final_opt = reattach_video_index_section(
        cleaned_opt, split["preserved_index_section"], split["new_article_videos"]
    )
    # 記事本文内に複数URLがあった場合の機械温存補完
    final_opt, appended_urls = preserve_missing_urls_appendix(before_strategy, final_opt)
    if appended_urls:
        print(f"  🔗 脱落URL {appended_urls}件を出典補完セクションで機械温存", flush=True)

    validation = validate_optimization(before_strategy, final_opt)
    after_noise = count_noise_markers(final_opt)
    if not validation["ok"]:
        print(f"  ❌ 品質検証不合格のためDB更新を中止: {validation['reasons']}", flush=True)
        return {
            "target": champion_id,
            "status": "validation_failed",
            "before_chars": len(before_strategy),
            "after_chars": len(final_opt),
            "reasons": validation["reasons"],
            "models": list(dict.fromkeys(used_models)),
        }

    # knowledge_revisions に退避してから DB 更新
    db.insert_revision(
        "matchup_sentinel",
        f"champ_{champion_id}_global",
        "strategy",
        before_strategy,
        final_opt,
        "2027年辞典再構築（rebuild_guides_2027）",
    )
    now_iso = datetime.now(timezone.utc).isoformat()
    db.patch(
        f"matchup_sentinel?matchup_id=eq.{urllib.parse.quote(str(matchup_id))}",
        {"strategy": final_opt, "created_at": now_iso},
    )

    # champion_facts 7項目＋note_draft掃除
    facts_rows = db.get(
        f"champion_facts?champion=eq.{encoded}"
        "&select=champion,strengths,weaknesses,power_spikes,build_runes,pick_recommendation,note_draft,custom_fields&limit=1"
    )
    facts_row = facts_rows[0] if facts_rows else {}
    raw_custom = facts_row.get("custom_fields")
    existing_custom = dict(raw_custom) if isinstance(raw_custom, dict) else {}

    facts_prompt = build_facts_refresh_prompt(champion_id, final_opt, facts_row, existing_custom)
    facts_updated = []
    note_cleaned = False
    try:
        raw_facts, facts_model = call_gemini_with_fallback(
            facts_prompt,
            api_key,
            models=FACTS_MODELS,
            temperature=0.15,
            max_output_tokens=4096,
            response_mime_type="application/json",
            timeout_sec=min(timeout_sec, 90),
        )
        used_models.append(facts_model)
        parsed = safe_json_loads(raw_facts) or {}
        if not isinstance(parsed, dict):
            parsed = {}
    except AllModelsQuotaExhaustedError:
        raise
    except Exception as e:
        print(f"  ⚠️ champion_facts 生成失敗（バイブル更新は完了済み）: {e}", flush=True)
        parsed = {}

    patch_payload = {
        "champion": champion_id,
        "updated_at": now_iso,
        "auto_updated_at": now_iso,
        "source_summary": "2027年辞典再構築（rebuild_guides_2027）",
    }
    next_custom = dict(existing_custom)
    custom_changed = False

    if parsed:
        for key, _label in CORE_FACT_FIELDS:
            val = parsed.get(key)
            if isinstance(val, str) and val.strip():
                before_val = str(facts_row.get(key) or "").strip()
                after_val = val.strip()
                if after_val != before_val:
                    db.insert_revision(
                        "champion_fact",
                        champion_id,
                        key,
                        before_val or None,
                        after_val,
                        "2027年辞典再構築（rebuild_guides_2027）",
                    )
                    patch_payload[key] = after_val
                    facts_updated.append(key)
        for key, _label in CUSTOM_FACT_FIELDS:
            val = parsed.get(key)
            if isinstance(val, str) and val.strip():
                before_val = str(existing_custom.get(key) or "").strip()
                after_val = val.strip()
                if after_val != before_val:
                    db.insert_revision(
                        "champion_fact",
                        champion_id,
                        f"custom_fields.{key}",
                        before_val or None,
                        after_val,
                        "2027年辞典再構築（rebuild_guides_2027）",
                    )
                    next_custom[key] = after_val
                    custom_changed = True
                    facts_updated.append(key)
        if custom_changed:
            patch_payload["custom_fields"] = next_custom

    note_draft = str(facts_row.get("note_draft") or "")
    if is_ai_refusal_text(note_draft):
        db.insert_revision(
            "champion_fact",
            champion_id,
            "note_draft",
            note_draft,
            "",
            "2027年辞典再構築（AIお断り文自動掃除）",
        )
        patch_payload["note_draft"] = ""
        note_cleaned = True

    if facts_updated or note_cleaned:
        db.upsert("champion_facts", patch_payload, on_conflict="champion")

    models_unique = list(dict.fromkeys(used_models))
    print(
        f"  ✅ {champion_id}: {len(before_strategy):,}字 -> {len(final_opt):,}字 "
        f"(URL={before_noise['urls']}->{after_noise['urls']}, "
        f"Harvest={before_noise['harvest']}->{after_noise['harvest']}, "
        f"アタカン={before_noise['atakan']}->{after_noise['atakan']}, "
        f"2026={before_noise['y2026']}->{after_noise['y2026']}) "
        f"| facts={len(facts_updated)}項目"
        f"{' + note_draft掃除' if note_cleaned else ''} | model={','.join(models_unique)}",
        flush=True,
    )
    return {
        "target": champion_id,
        "status": "updated",
        "before_chars": len(before_strategy),
        "after_chars": len(final_opt),
        "before_noise": before_noise,
        "after_noise": after_noise,
        "facts_updated": facts_updated,
        "note_cleaned": note_cleaned,
        "models": models_unique,
        "appended_urls": appended_urls,
    }


def rebuild_lane(db, api_key, lane, *, dry_run=False, timeout_sec=120):
    lane_key = lane.upper().strip()
    lane_name = LANE_NAMES.get(lane_key, lane_key)
    encoded = urllib.parse.quote(lane_key)
    rows = db.get(
        f"lane_guides?lane=eq.{encoded}&select=lane,title,body,source_count,updated_at&limit=1"
    )
    if not rows:
        print(f"  ⚠️ {lane_key}: lane_guides が存在しません", flush=True)
        return {"target": lane_key, "status": "missing"}

    rec = rows[0]
    before_body = str(rec.get("body") or "")
    before_noise = count_noise_markers(before_body)
    print(
        f"\n▶ [Lane] {lane_key} ({lane_name}): 現在 {len(before_body):,}字 "
        f"(URL={before_noise['urls']}, 時刻={before_noise['timestamps']}, "
        f"Harvest={before_noise['harvest']}, アタカン={before_noise['atakan']}, 2026={before_noise['y2026']})",
        flush=True,
    )

    if dry_run:
        pre = dedupe_archive_headings(before_body)
        sp = split_video_index_section(pre)
        cleaned = META_HEADER_RE.sub("", sp["body_for_optimize"])
        cleaned = re.sub(r"\n{3,}", "\n\n", cleaned).strip()
        ov = split_oversized_body(cleaned, max_chunk_chars=26000)
        print(
            f"  [dry-run] preClean={len(pre):,}字, body={len(cleaned):,}字, "
            f"chunks={len(ov['article_chunks'])}, preservedIdx={len(sp['preserved_index_section']):,}字",
            flush=True,
        )
        return {"target": lane_key, "status": "dry_run", "before_chars": len(before_body)}

    pre_cleaned = dedupe_archive_headings(before_body)
    split = split_video_index_section(pre_cleaned)
    cleaned_for_prompt = META_HEADER_RE.sub("", split["body_for_optimize"])
    cleaned_for_prompt = re.sub(r"\n{3,}", "\n\n", cleaned_for_prompt).strip()

    prepared_body, used_models = _compress_oversized_body(
        lane_name, "未統合マクロ知見群", cleaned_for_prompt, api_key, timeout_sec
    )

    lane_prompt = build_lane_guide_prompt(lane_name, prepared_body)
    raw_opt, main_model = call_gemini_with_fallback(
        lane_prompt,
        api_key,
        models=BIBLE_MODELS,
        temperature=0.2,
        max_output_tokens=32768,
        timeout_sec=timeout_sec,
    )
    used_models.append(main_model)
    cleaned_opt = strip_markdown_fence(raw_opt)
    final_opt = reattach_video_index_section(
        cleaned_opt, split["preserved_index_section"], split["new_article_videos"]
    )
    final_opt, appended_urls = preserve_missing_urls_appendix(before_body, final_opt)
    if appended_urls:
        print(f"  🔗 脱落URL {appended_urls}件を出典補完セクションで機械温存", flush=True)

    validation = validate_optimization(before_body, final_opt)
    after_noise = count_noise_markers(final_opt)
    if not validation["ok"]:
        print(f"  ❌ 品質検証不合格のためDB更新を中止: {validation['reasons']}", flush=True)
        return {
            "target": lane_key,
            "status": "validation_failed",
            "before_chars": len(before_body),
            "after_chars": len(final_opt),
            "reasons": validation["reasons"],
            "models": list(dict.fromkeys(used_models)),
        }

    db.insert_revision(
        "lane_guide",
        lane_key,
        "body",
        before_body,
        final_opt,
        "2027年レーン攻略再構築（rebuild_guides_2027）",
    )
    now_iso = datetime.now(timezone.utc).isoformat()
    db.upsert(
        "lane_guides",
        {
            "lane": lane_key,
            "title": rec.get("title") or f"{lane_name} レーン攻略ガイド",
            "body": final_opt,
            "source_count": rec.get("source_count") or 1,
            "updated_at": now_iso,
        },
        on_conflict="lane",
    )

    models_unique = list(dict.fromkeys(used_models))
    print(
        f"  ✅ {lane_key}: {len(before_body):,}字 -> {len(final_opt):,}字 "
        f"(URL={before_noise['urls']}->{after_noise['urls']}, "
        f"Harvest={before_noise['harvest']}->{after_noise['harvest']}, "
        f"アタカン={before_noise['atakan']}->{after_noise['atakan']}, "
        f"2026={before_noise['y2026']}->{after_noise['y2026']}) "
        f"| model={','.join(models_unique)}",
        flush=True,
    )
    return {
        "target": lane_key,
        "status": "updated",
        "before_chars": len(before_body),
        "after_chars": len(final_opt),
        "before_noise": before_noise,
        "after_noise": after_noise,
        "models": models_unique,
        "appended_urls": appended_urls,
    }


def main():
    parser = argparse.ArgumentParser(description="2027年仕様でのチャンピオン辞典・レーン攻略再構築")
    parser.add_argument("--mode", choices=("champions", "lanes"), required=True)
    parser.add_argument("--targets", required=True, help="カンマ区切り対象（例: Belveth,Lillia / JG,TOP）")
    parser.add_argument("--dry-run", action="store_true", help="前処理サイズ確認のみ（LLM・DB更新なし）")
    parser.add_argument("--timeout", type=int, default=240, help="1回のGemini HTTPタイムアウト秒数")
    args = parser.parse_args()

    _load_env()
    supa_url = (os.environ.get("SUPABASE_URL") or os.environ.get("NEXT_PUBLIC_SUPABASE_URL") or "").strip()
    supa_key = (
        os.environ.get("SUPABASE_SERVICE_KEY")
        or os.environ.get("SUPABASE_SERVICE_ROLE_KEY")
        or os.environ.get("SUPABASE_KEY")
        or ""
    ).strip()
    api_key = (os.environ.get("GEMINI_API_KEY") or os.environ.get("GEMINI_API_KEY_FREE") or "").strip()

    if not supa_url or not supa_key:
        print("❌ SUPABASE_URL / SUPABASE_KEY が未設定です", file=sys.stderr)
        return 1
    if not args.dry_run and not api_key:
        print("❌ GEMINI_API_KEY が未設定です", file=sys.stderr)
        return 1

    targets = [t.strip() for t in args.targets.split(",") if t.strip()]
    db = SupabaseRest(supa_url, supa_key)
    results = []
    quota_stopped = False

    for t in targets:
        try:
            if args.mode == "champions":
                res = rebuild_champion(db, api_key, t, dry_run=args.dry_run, timeout_sec=args.timeout)
            else:
                res = rebuild_lane(db, api_key, t, dry_run=args.dry_run, timeout_sec=args.timeout)
            results.append(res)
        except AllModelsQuotaExhaustedError as e:
            print(f"\n⏸ 全モデルクォータ枯渇のため安全中断します ({t}): {e}", flush=True)
            results.append({"target": t, "status": "quota_exhausted", "error": str(e)})
            quota_stopped = True
            break
        except Exception as e:
            print(f"\n❌ 対象処理失敗 ({t}): {e}", flush=True)
            results.append({"target": t, "status": "error", "error": str(e)})

    print("\n=== SUMMARY_JSON ===")
    print(json.dumps({"mode": args.mode, "quota_stopped": quota_stopped, "results": results}, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
