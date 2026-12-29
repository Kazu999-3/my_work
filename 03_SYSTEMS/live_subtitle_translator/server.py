#!/usr/bin/env python3
"""
LoL海外配信リアルタイム日本語字幕サーバー (完全ローカル・APIトークン不要)

概要:
- Chrome拡張 (tabCapture + Offscreen Web Audio) から WebSocket 経由で 16kHz モノラル PCM 音声を受信
- faster-whisper (既定: small / CPU int8) で英語音声をリアルタイム文字起こし
- glossary.json (LoL用語集) と data/lol_dictionary.json (画面サーバーと共通の辞書1,087件) を
  統合して翻訳前の用語正規化・プレースホルダ保護を実施（同じ英語表記は glossary.json 優先）
- Argos Translate でローカル英→日翻訳を実行し、翻訳後に用語復元・誤訳補正を適用
- 原文 (original) と訳文 (translated) を JSON でクライアントへ返却
"""

from __future__ import annotations

import argparse
import asyncio
import json
import logging
import math
import re
import sys
import time
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional, Tuple

import numpy as np

# PyTorch 2.6+ では torch.load の既定値が weights_only=True に変更されており、
# Argos Translate が内部で使用する stanza の旧形式チェックポイント (combined.pt) が
# UnpicklingError で落ちるため、未指定時は weights_only=False を補完する。
try:
    import torch

    _orig_torch_load = torch.load

    def _patched_torch_load(*args: Any, **kwargs: Any) -> Any:
        # stanza が weights_only=True を明示指定してくるため、常に False に上書きする
        kwargs["weights_only"] = False
        return _orig_torch_load(*args, **kwargs)

    torch.load = _patched_torch_load
except ImportError:
    pass

BASE_DIR = Path(__file__).resolve().parent
DEFAULT_CONFIG_PATH = BASE_DIR / "config.json"

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(message)s",
    datefmt="%H:%M:%S",
)
logger = logging.getLogger("live_subtitle_server")

# BGM・効果音のみの区間で Whisper が出力しやすい定型ハルシネーション（完全一致で除外）
WHISPER_HALLUCINATION_PHRASES = {
    "thank you for watching",
    "thank you for watching.",
    "thank you for watching!",
    "thanks for watching",
    "thanks for watching.",
    "thanks for watching!",
    "please subscribe",
    "like and subscribe",
    "subtitles by the amara.org community",
    "amara.org",
    "you",
    "bye.",
    "vielen dank fürs zuschauen.",
    "danke fürs zuschauen.",
}

# Whisper のリアルタイム音声認識で頻発する LoL 配信用語の定番聞き間違い補正（翻訳前に適用）
WHISPER_TYPO_PATTERNS: List[Tuple[re.Pattern[str], str]] = [
    (re.compile(r"\bbeat here\b", re.IGNORECASE), "B tier"),
    (re.compile(r"\b(?:ct|see)\s*here\b", re.IGNORECASE), "C tier"),
    (re.compile(r"\bsee tier\b", re.IGNORECASE), "C tier"),
    (re.compile(r"\bd tear\b", re.IGNORECASE), "D tier"),
    (re.compile(r"\bsold 1v1\b", re.IGNORECASE), "solid 1v1"),
    (re.compile(r"\blow (?:yellow|arrow)\b", re.IGNORECASE), "low elo"),
    (re.compile(r"\bhygrim\b", re.IGNORECASE), "Hecarim"),
    (re.compile(r"\byumi\b", re.IGNORECASE), "Yuumi"),
    (re.compile(r"\bjace\b", re.IGNORECASE), "Jayce"),
]


def fix_whisper_lol_typos(text: str) -> str:
    """Whisper が聞き間違えやすい LoL 配信用語を翻訳前に補正する純粋関数。"""
    if not text:
        return text
    result = text
    for pattern, repl in WHISPER_TYPO_PATTERNS:
        result = pattern.sub(repl, result)
    return result


def merge_with_overlap_dedup(prev_text: str, new_text: str, max_overlap_words: int = 6) -> str:
    """チャンク境界のオーバーラップで生じた重複単語を除去して結合する純粋関数。"""
    prev = prev_text.strip()
    curr = new_text.strip()
    if not prev:
        return curr
    if not curr:
        return prev

    def _norm_word(w: str) -> str:
        return re.sub(r"[^a-zA-Z0-9\u00c0-\u024f]", "", w).lower()

    prev_words = prev.split()
    curr_words = curr.split()
    limit = min(max_overlap_words, len(prev_words), len(curr_words))

    overlap = 0
    for k in range(limit, 0, -1):
        tail_norm = [_norm_word(w) for w in prev_words[-k:]]
        head_norm = [_norm_word(w) for w in curr_words[:k]]
        if tail_norm == head_norm and any(tail_norm):
            overlap = k
            break

    if overlap > 0:
        merged_words = prev_words + curr_words[overlap:]
        return " ".join(merged_words).strip()
    return f"{prev} {curr}".strip()


def deep_merge_dict(base: Dict[str, Any], override: Dict[str, Any]) -> Dict[str, Any]:
    """デフォルト設定辞書にユーザー設定を再帰マージする。"""
    merged = dict(base)
    for key, value in override.items():
        if isinstance(value, dict) and isinstance(merged.get(key), dict):
            merged[key] = deep_merge_dict(merged[key], value)
        else:
            merged[key] = value
    return merged


def load_config(config_path: Path) -> Dict[str, Any]:
    """設定ファイル (config.json) を読み込む。未指定項目は既定値で補完する。"""
    default_config: Dict[str, Any] = {
        "server": {
            "host": "127.0.0.1",
            "port": 8765,
        },
        "whisper": {
            "model_size": "small",
            "device": "cpu",
            "compute_type": "int8",
            "cpu_threads": 4,
            "language": "en",
            "beam_size": 2,
            "vad_filter": True,
            "min_silence_duration_ms": 350,
            "no_speech_threshold": 0.6,
            "log_prob_threshold": -1.0,
            "compression_ratio_threshold": 2.4,
            "initial_prompt": (
                "League of Legends live stream commentary. "
                "Baron, Elder Dragon, Rift Herald, Voidgrubs, Scuttle, Gank, "
                "Invade, Dive, Split Push, Slow Push, Freeze, Priority, Roam."
            ),
        },
        "audio": {
            "sample_rate": 16000,
            "min_chunk_duration_sec": 1.6,
            "chunk_duration_sec": 3.2,
            "overlap_duration_sec": 0.3,
            "trailing_silence_sec": 0.35,
            "silence_rms_threshold": 0.007,
            "max_pending_chunks": 3,
        },
        "translation": {
            "source_lang": "en",
            "target_lang": "ja",
            "glossary_path": "glossary.json",
            "auto_install_argos_model": False,
        },
    }

    if not config_path.exists():
        logger.warning("設定ファイルが見つからないため既定値を使用します: %s", config_path)
        return default_config

    with config_path.open("r", encoding="utf-8") as f:
        user_config = json.load(f)
    return deep_merge_dict(default_config, user_config)


# 翻訳前にプレースホルダ置換すると Argos Translate の構文解析を壊しやすい一般英単語・ランク名
# （これらは英語のまま Argos に自然な文脈で訳させ、必要に応じて翻訳後 post_replacements で補正する）
PRE_PLACEHOLDER_BLOCKLIST = {
    "game", "games", "play", "plays", "time", "run", "runs", "base", "push",
    "kill", "kills", "win", "lose", "tier", "tiers", "level", "levels",
    "top", "mid", "bot", "low", "high", "free", "clear", "check", "call",
    "map", "lane", "team", "fight", "damage", "health", "gold", "item", "items",
    "build", "patch", "rank", "work", "solid", "phase", "charm", "blaze",
    "sear", "feast", "reap", "lunge", "rend", "zap", "mark", "snap", "dash",
    "platinum", "diamond", "emerald", "master", "challenger", "silver", "bronze", "iron",
}


class GlossaryProcessor:
    """
    LoL用語集 (glossary.json) を読み込み、翻訳前後の置換を担うクラス。

    1. 翻訳前 (preprocess):
       - 略称・口語 (pre_aliases) および正式英語名を長い語句から優先マッチ
       - Argos Translate が固有名詞を直訳（例: Baron -> 男爵）しないよう
         記号を含まないプレースホルダ ZXQ001 に置換（<< >> は Argos が 《 等に壊すため廃止）
       - 一般英単語・ランク名（PRE_PLACEHOLDER_BLOCKLIST）は文構造保護のため置換対象外とする
    2. 翻訳後 (postprocess):
       - プレースホルダ ZXQ001（および互換用の <<G001>> / 《G001》 等）を日本語正式名へ復元
       - 未置換のまま残った英語用語の日本語置換を実行
       - post_replacements による表記揺れ・誤訳補正を適用
    """

    def __init__(
        self, glossary_path: Path, dictionary_path: Optional[Path] = None
    ) -> None:
        self.glossary_path = glossary_path
        # 画面サーバー (server.mjs) と共通の辞書。既定は glossary.json と同じフォルダの data/ 配下。
        self.dictionary_path = (
            dictionary_path
            if dictionary_path is not None
            else glossary_path.parent / "data" / "lol_dictionary.json"
        )
        self.en_to_ja: Dict[str, str] = {}
        self.dictionary_entry_count = 0
        self._case_sensitive_terms: set[str] = set()
        self.pre_aliases: Dict[str, str] = {}
        self.post_replacements: Dict[str, str] = {}
        self._compiled_pre_patterns: List[Tuple[re.Pattern[str], str]] = []
        self._compiled_post_en_patterns: List[Tuple[re.Pattern[str], str]] = []
        self._sorted_post_ja_pairs: List[Tuple[str, str]] = []
        self._load()

    @staticmethod
    def _build_word_pattern(term: str, case_sensitive: bool = False) -> re.Pattern[str]:
        escaped = re.escape(term)
        flags = 0 if case_sensitive else re.IGNORECASE
        return re.compile(rf"(?<![A-Za-z0-9_]){escaped}(?![A-Za-z0-9_])", flags)

    def _load_dictionary_entries(self) -> Dict[str, Tuple[str, str, str]]:
        """data/lol_dictionary.json の entries を {小文字キー: (英語表記, 日本語訳, category)} で返す。

        スキル訳語の末尾補足（例: "茨の絞首台 (ザイラR)"）は字幕表示では落とす。
        ファイルが無い・壊れている場合は警告して空を返し、glossary.json のみで続行する。
        """
        if not self.dictionary_path.exists():
            logger.warning("辞書ファイルが見つかりません: %s", self.dictionary_path)
            return {}
        try:
            with self.dictionary_path.open("r", encoding="utf-8") as f:
                data = json.load(f)
        except (OSError, json.JSONDecodeError) as exc:
            logger.warning("辞書ファイルを読めませんでした: %s (%s)", self.dictionary_path, exc)
            return {}
        result: Dict[str, Tuple[str, str, str]] = {}
        for entry in data.get("entries", []) if isinstance(data, dict) else []:
            if not isinstance(entry, dict):
                continue
            en_term = str(entry.get("term", "")).strip()
            ja_term = re.sub(r"\s*\([^)]*\)\s*$", "", str(entry.get("translation", ""))).strip()
            category = str(entry.get("category", "")).strip().lower()
            if en_term and ja_term:
                result[en_term.lower()] = (en_term, ja_term, category)
        return result

    def _load(self) -> None:
        if not self.glossary_path.exists():
            logger.warning("用語集ファイルが見つかりません: %s", self.glossary_path)
            data: Dict[str, Any] = {}
        else:
            with self.glossary_path.open("r", encoding="utf-8") as f:
                data = json.load(f)

        # 辞書ファイル (1,087件+) を土台にし、同じ英語表記は glossary.json を優先する
        raw_dict = self._load_dictionary_entries()
        self.dictionary_entry_count = len(raw_dict)
        merged: Dict[str, Tuple[str, str]] = {}
        self._case_sensitive_terms = set()

        for key_lower, (en_term, ja_term, category) in raw_dict.items():
            merged[key_lower] = (en_term, ja_term)
            # 単一単語のスキル名（例: Charm, Phase, Feast 等）は通常会話の小文字誤爆を防ぐため大文字始まり限定
            if category == "skill" and " " not in en_term and len(en_term) <= 10:
                self._case_sensitive_terms.add(key_lower)

        for section in ("champions", "items", "terms"):
            entries = data.get(section, {})
            if isinstance(entries, dict):
                for en_term, ja_term in entries.items():
                    en_clean = str(en_term).strip()
                    ja_clean = str(ja_term).strip()
                    if en_clean and ja_clean:
                        merged[en_clean.lower()] = (en_clean, ja_clean)
                        self._case_sensitive_terms.discard(en_clean.lower())
        self.en_to_ja = {en: ja for en, ja in merged.values()}

        raw_aliases = data.get("pre_aliases", {})
        if isinstance(raw_aliases, dict):
            for alias, canonical in raw_aliases.items():
                self.pre_aliases[str(alias).strip()] = str(canonical).strip()

        raw_post = data.get("post_replacements", {})
        if isinstance(raw_post, dict):
            for wrong_ja, correct_ja in raw_post.items():
                self.post_replacements[str(wrong_ja)] = str(correct_ja)

        # 正式用語＋エイリアスを統合し、文字数の長い順にソート（部分一致の二重置換を防止）
        combined_en_to_ja: Dict[str, str] = dict(self.en_to_ja)
        case_lookup = {k.lower(): v for k, v in self.en_to_ja.items()}
        for alias, canonical in self.pre_aliases.items():
            ja_target = case_lookup.get(canonical.lower())
            if ja_target:
                combined_en_to_ja[alias] = ja_target

        sorted_en_items = sorted(
            combined_en_to_ja.items(),
            key=lambda kv: len(kv[0]),
            reverse=True,
        )
        # 翻訳前プレースホルダ置換は一般英単語(PRE_PLACEHOLDER_BLOCKLIST)を除外し、文構造崩壊を防止
        self._compiled_pre_patterns = [
            (
                self._build_word_pattern(en_term, case_sensitive=(en_term.lower() in self._case_sensitive_terms)),
                ja_term,
            )
            for en_term, ja_term in sorted_en_items
            if en_term and en_term.lower() not in PRE_PLACEHOLDER_BLOCKLIST
        ]
        self._compiled_post_en_patterns = list(self._compiled_pre_patterns)
        self._sorted_post_ja_pairs = sorted(
            self.post_replacements.items(),
            key=lambda kv: len(kv[0]),
            reverse=True,
        )

        logger.info(
            "LoL用語集をロードしました: 基本用語 %d件（うち辞書ファイル %d件 / プレースホルダ対象 %d件）"
            " / エイリアス %d件 / 翻訳後補正 %d件",
            len(self.en_to_ja),
            self.dictionary_entry_count,
            len(self._compiled_pre_patterns),
            len(self.pre_aliases),
            len(self.post_replacements),
        )

    def preprocess(self, text: str) -> Tuple[str, Dict[str, str]]:
        """翻訳前に英語固有名詞・LoL用語を記号なしプレースホルダ(ZXQ001)へ退避する。"""
        if not text or not self._compiled_pre_patterns:
            return text, {}

        token_map: Dict[str, str] = {}
        counter = 0
        working = text

        for pattern, ja_term in self._compiled_pre_patterns:
            if not pattern.search(working):
                continue

            def _replacer(_match: re.Match[str], target_ja: str = ja_term) -> str:
                nonlocal counter
                counter += 1
                key = f"ZXQ{counter:03d}"
                token_map[key] = target_ja
                return key

            working = pattern.sub(_replacer, working)

        return working, token_map

    def postprocess(self, translated_text: str, token_map: Dict[str, str]) -> str:
        """翻訳後にプレースホルダ復元・残存英語置換・誤訳補正を適用する。"""
        if not translated_text:
            return translated_text

        result = translated_text

        # 1. プレースホルダ復元（ZXQ001 形式＋旧 <<G001>> / 《G001》 互換も吸収）
        if token_map:
            zxq_re = re.compile(r"Z\s*X\s*Q\s*(\d{3})", re.IGNORECASE)

            def _restore_zxq(match: re.Match[str]) -> str:
                key = f"ZXQ{match.group(1)}"
                return token_map.get(key, match.group(0))

            result = zxq_re.sub(_restore_zxq, result)

            legacy_re = re.compile(
                r"[<＜《\[\(【\{]{0,2}\s*G(\d{3})\s*[>＞》\]\)】\}]{0,2}",
                re.IGNORECASE,
            )

            def _restore_legacy(match: re.Match[str]) -> str:
                key = f"G{match.group(1)}"
                return token_map.get(key, match.group(0))

            result = legacy_re.sub(_restore_legacy, result)

        # 2. 英語のまま残った用語があれば日本語へ置換
        for pattern, ja_term in self._compiled_post_en_patterns:
            if pattern.search(result):
                result = pattern.sub(ja_term, result)

        # 3. 日本語の誤訳・旧名称・表記揺れを正式名称へ補正
        for wrong_ja, correct_ja in self._sorted_post_ja_pairs:
            if wrong_ja in result:
                result = result.replace(wrong_ja, correct_ja)

        # プレースホルダ周囲に不自然な半角スペースが残った場合のみ軽く整形
        result = re.sub(r"\s+([、。！？])", r"\1", result)
        return result.strip()


class LocalTranslatorEngine:
    """faster-whisper と Google翻訳（オフライン時は Argos フォールバック）を保持するエンジン。"""

    def __init__(self, config: Dict[str, Any], glossary: GlossaryProcessor) -> None:
        self.config = config
        self.glossary = glossary
        self.whisper_model: Any = None
        self.argos_translation: Any = None
        self.nllb_model: Any = None
        self.nllb_tokenizer: Any = None
        self.engine_name = str(config["translation"].get("engine", "google")).lower()
        self._pending_text = ""
        self._last_context_tail = ""
        self._locked_language: Optional[str] = None
        self._http_session: Any = None
        self._translation_cache: Dict[str, str] = {}

    def reset_session_state(self) -> None:
        """新規クライアント接続時に文脈バッファと言語ロックをリセットする。"""
        self._pending_text = ""
        self._last_context_tail = ""
        self._locked_language = None

    def initialize(self, force_install_argos: bool = False) -> None:
        """モデルを初期化する（起動時に1回実行）。"""
        if self.engine_name == "nllb":
            self._init_nllb()
        elif self.engine_name == "google":
            import requests

            self._http_session = requests.Session()
            self._http_session.headers.update(
                {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64)"}
            )
            logger.info("翻訳エンジン: Google翻訳 + LoL用語辞書保護（オフライン時は Argos へ自動フォールバック）")
            # フォールバック用に Argos も読み込みを試みる（未導入でも起動は継続）
            try:
                self._init_argos(auto_install=force_install_argos)
            except Exception as exc:
                logger.warning("Argos フォールバックは未利用です: %s", exc)
        else:
            self._init_argos(
                auto_install=force_install_argos
                or bool(self.config["translation"].get("auto_install_argos_model", False))
            )
        self._init_whisper()

    def _translate_google(self, text: str) -> str:
        """Google翻訳の無料エンドポイントで英→日翻訳する（APIキー不要）。"""
        if self._http_session is None:
            import requests

            self._http_session = requests.Session()
        src = self.config["translation"].get("source_lang", "en")
        tgt = self.config["translation"].get("target_lang", "ja")
        resp = self._http_session.get(
            "https://translate.googleapis.com/translate_a/single",
            params={
                "client": "gtx",
                "sl": src,
                "tl": tgt,
                "dt": "t",
                "q": text,
            },
            timeout=2.5,
        )
        resp.raise_for_status()
        data = resp.json()
        if not isinstance(data, list) or not data or not isinstance(data[0], list):
            raise ValueError("Google翻訳の応答形式が不正です")
        parts = [str(seg[0]) for seg in data[0] if isinstance(seg, list) and seg and seg[0]]
        return "".join(parts).strip()

    def _init_nllb(self) -> None:
        """NLLB-200 distilled 600M をロードする（初回はモデルをダウンロード）。"""
        try:
            from transformers import AutoModelForSeq2SeqLM, AutoTokenizer
        except ImportError as exc:
            raise RuntimeError(
                "transformers がインストールされていません。`pip install -r requirements.txt` を実行してください。"
            ) from exc
        model_name = str(
            self.config["translation"].get("nllb_model", "facebook/nllb-200-distilled-600M")
        )
        logger.info("NLLB モデルをロード中... (%s) 初回はダウンロードに時間がかかります", model_name)
        self.nllb_tokenizer = AutoTokenizer.from_pretrained(model_name, src_lang="eng_Latn")
        self.nllb_model = AutoModelForSeq2SeqLM.from_pretrained(model_name)
        self.nllb_model.eval()
        logger.info("NLLB モデルのロードが完了しました。")

    def _translate_nllb(self, text: str) -> str:
        import torch

        tokenizer = self.nllb_tokenizer
        inputs = tokenizer(text, return_tensors="pt", truncation=True, max_length=256)
        with torch.no_grad():
            generated = self.nllb_model.generate(
                **inputs,
                forced_bos_token_id=tokenizer.convert_tokens_to_ids("jpn_Jpan"),
                max_new_tokens=128,
                num_beams=2,
            )
        return tokenizer.batch_decode(generated, skip_special_tokens=True)[0].strip()

    def _init_argos(self, auto_install: bool = False) -> None:
        try:
            import argostranslate.package
            import argostranslate.translate
        except ImportError as exc:
            raise RuntimeError(
                "argostranslate がインストールされていません。`pip install -r requirements.txt` を実行してください。"
            ) from exc

        src_code = self.config["translation"].get("source_lang", "en")
        if not src_code or str(src_code).lower() == "auto":
            src_code = "en"
        tgt_code = self.config["translation"].get("target_lang", "ja")

        def _find_translation() -> Any:
            installed_langs = argostranslate.translate.get_installed_languages()
            from_lang = next((lang for lang in installed_langs if lang.code == src_code), None)
            to_lang = next((lang for lang in installed_langs if lang.code == tgt_code), None)
            if from_lang and to_lang:
                return from_lang.get_translation(to_lang)
            return None

        translation = _find_translation()
        if translation is None and auto_install:
            logger.info("Argos Translate (%s -> %s) モデルをダウンロード・導入しています...", src_code, tgt_code)
            argostranslate.package.update_package_index()
            available_packages = argostranslate.package.get_available_packages()
            pkg = next(
                (
                    p
                    for p in available_packages
                    if p.from_code == src_code and p.to_code == tgt_code
                ),
                None,
            )
            if pkg is None:
                raise RuntimeError(f"Argos Translate のパッケージ ({src_code} -> {tgt_code}) が見つかりません。")
            download_path = pkg.download()
            argostranslate.package.install_from_path(download_path)
            translation = _find_translation()

        if translation is None:
            raise RuntimeError(
                f"Argos Translate の英日モデル ({src_code} -> {tgt_code}) が未導入です。\n"
                "初回のみ `python server.py --install-models` を実行してモデルを導入してください。"
            )

        self.argos_translation = translation
        logger.info("Argos Translate (%s -> %s) の準備が完了しました。", src_code, tgt_code)

    def _init_whisper(self) -> None:
        try:
            from faster_whisper import WhisperModel
        except ImportError as exc:
            raise RuntimeError(
                "faster-whisper がインストールされていません。`pip install -r requirements.txt` を実行してください。"
            ) from exc

        w_cfg = self.config["whisper"]
        model_size = str(w_cfg.get("model_size", "small"))
        device = str(w_cfg.get("device", "cpu"))
        compute_type = str(w_cfg.get("compute_type", "int8"))
        cpu_threads = int(w_cfg.get("cpu_threads", 4))

        logger.info(
            "faster-whisper モデルをロード中... (model=%s, device=%s, compute_type=%s)",
            model_size,
            device,
            compute_type,
        )
        self.whisper_model = WhisperModel(
            model_size,
            device=device,
            compute_type=compute_type,
            cpu_threads=cpu_threads,
        )
        logger.info("faster-whisper モデルのロードが完了しました。")

    def transcribe_and_translate(self, audio_16k_f32: np.ndarray) -> Optional[Dict[str, Any]]:
        """
        16kHz float32 モノラル音声チャンクを文字起こしし、用語置換＋英日翻訳して返す。
        有意な発話がない場合は None を返す。
        """
        if self.whisper_model is None or (
            self.argos_translation is None and self.nllb_model is None
        ):
            raise RuntimeError("推論エンジンが初期化されていません。")

        started_at = time.perf_counter()
        w_cfg = self.config["whisper"]

        raw_lang = w_cfg.get("language", None)
        if raw_lang is None or str(raw_lang).strip().lower() in ("", "auto"):
            # 毎チャンク自動判定すると推論が約2倍遅くなる(5.0s vs 2.5s)ため、初回検知後に言語をロックする
            whisper_lang = self._locked_language
        else:
            whisper_lang = str(raw_lang).strip()

        base_prompt = str(w_cfg.get("initial_prompt") or "").strip()
        dynamic_prompt = (
            f"{base_prompt} {self._last_context_tail}".strip()
            if self._last_context_tail
            else (base_prompt or None)
        )

        segments, _info = self.whisper_model.transcribe(
            audio_16k_f32,
            language=whisper_lang,
            beam_size=int(w_cfg.get("beam_size", 1)),
            vad_filter=bool(w_cfg.get("vad_filter", True)),
            vad_parameters={
                "min_silence_duration_ms": int(w_cfg.get("min_silence_duration_ms", 250)),
            },
            no_speech_threshold=float(w_cfg.get("no_speech_threshold", 0.6)),
            log_prob_threshold=float(w_cfg.get("log_prob_threshold", -1.0)),
            compression_ratio_threshold=float(w_cfg.get("compression_ratio_threshold", 2.4)),
            condition_on_previous_text=False,
            initial_prompt=dynamic_prompt,
        )

        if whisper_lang is None and _info is not None:
            detected_lang = getattr(_info, "language", None)
            detected_prob = float(getattr(_info, "language_probability", 0.0) or 0.0)
            if detected_lang and detected_prob >= 0.7:
                self._locked_language = str(detected_lang)
                logger.info(
                    "配信言語を自動ロックしました: %s (確信度 %.0f%% / 以降推論を約2倍高速化)",
                    self._locked_language,
                    detected_prob * 100,
                )

        no_speech_limit = float(w_cfg.get("no_speech_threshold", 0.6))
        collected_texts: List[str] = []
        for seg in segments:
            seg_text = seg.text.strip()
            if not seg_text:
                continue
            if getattr(seg, "no_speech_prob", 0.0) > no_speech_limit:
                continue
            if seg_text.lower() in WHISPER_HALLUCINATION_PHRASES:
                continue
            collected_texts.append(seg_text)

        original_text = fix_whisper_lol_typos(" ".join(collected_texts).strip())
        if not original_text or original_text.lower() in WHISPER_HALLUCINATION_PHRASES:
            return None

        # アルファベットや数字が1文字も含まれない記号ノイズを除外
        if not re.search(r"[A-Za-z0-9\u00c0-\u024f]", original_text):
            return None

        # オーバーラップ境界の重複単語を除去して文単位バッファと結合
        combined = merge_with_overlap_dedup(self._pending_text, original_text)
        sentence_done = bool(re.search(r"[.!?][\"')\]]?$", original_text))
        if sentence_done or len(combined) > 120:
            self._pending_text = ""
        else:
            self._pending_text = combined
        original_text = combined

        # 次チャンクの文脈引き継ぎ用に末尾8語だけ保持
        tail_words = original_text.split()[-8:]
        self._last_context_tail = " ".join(tail_words)

        translated_text = self.translate_text(original_text)
        elapsed_ms = int((time.perf_counter() - started_at) * 1000)

        return {
            "type": "subtitle",
            "original": original_text,
            "translated": translated_text,
            "timestamp": round(time.time(), 3),
            "latency_ms": elapsed_ms,
        }

    def translate_text(self, english_text: str) -> str:
        """英語テキストへ翻訳前用語集置換 → 翻訳（Google優先・失敗時Argos） → 翻訳後用語集置換を適用する。"""
        cached = self._translation_cache.get(english_text)
        if cached is not None:
            return cached

        pre_text, token_map = self.glossary.preprocess(english_text)
        if self.engine_name == "google":
            try:
                raw_ja = self._translate_google(pre_text)
            except Exception as exc:
                logger.warning("Google翻訳エラーのため Argos へフォールバックします: %s", exc)
                if self.argos_translation is not None:
                    raw_ja = self.argos_translation.translate(pre_text)
                else:
                    raw_ja = pre_text
        elif self.engine_name == "nllb":
            raw_ja = self._translate_nllb(pre_text)
        else:
            raw_ja = self.argos_translation.translate(pre_text)
        final_ja = self.glossary.postprocess(raw_ja, token_map)

        if len(self._translation_cache) >= 256:
            self._translation_cache.clear()
        self._translation_cache[english_text] = final_ja

        log_unknown_terms(english_text, final_ja, self.glossary)
        log_subtitle(english_text, final_ja)
        return final_ja


_UNKNOWN_LOG_PATH = BASE_DIR / "unknown_terms.jsonl"
_SUBTITLE_LOG_PATH = BASE_DIR / "subtitle_logs.jsonl"


def log_subtitle(english_text: str, japanese_text: str) -> None:
    """全字幕を subtitle_logs.jsonl へ記録する(画面サーバーのナレッジ収集用)。"""
    try:
        record = {"ts": round(time.time(), 3), "en": english_text, "ja": japanese_text}
        with _SUBTITLE_LOG_PATH.open("a", encoding="utf-8") as f:
            f.write(json.dumps(record, ensure_ascii=False) + "\n")
    except Exception:
        pass
_COMMON_WORDS = {
    "I", "The", "This", "That", "It", "He", "She", "We", "They", "You",
    "And", "But", "So", "If", "When", "What", "Why", "How", "Now",
    "Just", "Like", "Yeah", "Okay", "Well", "Oh", "Right", "Good",
    "My", "Me", "His", "Her", "Their", "Our", "Your", "Mine", "Him", "Them", "Us",
    "I'm", "I'll", "It's", "I've", "I'd", "You're", "You'll", "You've",
    "He's", "She's", "We're", "They're", "That's", "There's", "Here's",
    "Don't", "Doesn't", "Didn't", "Can't", "Won't", "Isn't", "Aren't",
    "Let's", "Gonna", "Wanna", "Got", "Get", "Go", "Going", "One", "Two",
    "All", "No", "Yes", "Not", "For", "With", "From", "Into", "Out", "Bye", "Because",
    "Thank", "Thanks", "Please", "Sorry", "Wait", "Look", "See", "Actually", "Really",
    "Up", "Down", "Over", "Back", "Again", "Still", "Even", "Also",
}


def extract_unknown_terms(english_text: str, known: set) -> list:
    """大文字始まりの連続を熟語として優先し、単独の固有名詞・略語も拾う。"""
    words = re.findall(r"[A-Za-z][A-Za-z'\u2019\-]{1,}", english_text)
    def is_candidate(i, w):
        if w.replace("\u2019", "'") in _COMMON_WORDS or w.lower() in known or w.endswith("-"):
            return False
        return (w.isupper() and len(w) >= 2) or (w[0].isupper() and i > 0)
    unknown = []
    i = 0
    while i < len(words):
        if is_candidate(i, words[i]):
            j = i
            while j + 1 < len(words) and is_candidate(j + 1, words[j + 1]) and j - i < 2:
                j += 1
            phrase = " ".join(words[i:j + 1])
            if phrase.lower() not in known and phrase not in unknown:
                unknown.append(phrase)
            i = j + 1
        else:
            i += 1
    return unknown


def log_unknown_terms(english_text: str, japanese_text: str, glossary: "GlossaryProcessor") -> None:
    """用語集にない固有名詞らしい語・熟語を未知語ログへ記録する。"""
    try:
        known = {k.lower() for k in glossary.en_to_ja} | {k.lower() for k in glossary.pre_aliases}
        unknown = extract_unknown_terms(english_text, known)
        if not unknown:
            return
        record = {
            "ts": round(time.time(), 3),
            "en": english_text,
            "ja": japanese_text,
            "unknown": unknown,
        }
        with _UNKNOWN_LOG_PATH.open("a", encoding="utf-8") as f:
            f.write(json.dumps(record, ensure_ascii=False) + "\n")
    except Exception:
        pass


def decode_pcm_chunk(
    raw_bytes: bytes,
    sample_format: str = "pcm_s16le",
    input_sample_rate: int = 16000,
    target_sample_rate: int = 16000,
) -> np.ndarray:
    """WebSocketで受信したバイナリPCMデータを 16kHz float32 (-1.0〜1.0) に変換する。"""
    if not raw_bytes:
        return np.zeros(0, dtype=np.float32)

    if sample_format == "pcm_f32le":
        usable = (len(raw_bytes) // 4) * 4
        samples = np.frombuffer(raw_bytes[:usable], dtype="<f4").astype(np.float32, copy=True)
    else:
        # 既定: pcm_s16le (16-bit signed integer little-endian)
        usable = (len(raw_bytes) // 2) * 2
        int_samples = np.frombuffer(raw_bytes[:usable], dtype="<i2")
        samples = int_samples.astype(np.float32) / 32768.0

    samples = np.clip(samples, -1.0, 1.0)

    if input_sample_rate != target_sample_rate and samples.size > 1:
        duration = samples.size / float(input_sample_rate)
        target_len = max(1, int(round(duration * target_sample_rate)))
        x_old = np.linspace(0.0, 1.0, num=samples.size, endpoint=False)
        x_new = np.linspace(0.0, 1.0, num=target_len, endpoint=False)
        samples = np.interp(x_new, x_old, samples).astype(np.float32)

    return samples


def compute_rms(samples: np.ndarray) -> float:
    """音声配列のRMS音量を算出する。"""
    if samples.size == 0:
        return 0.0
    return float(math.sqrt(float(np.mean(np.square(samples, dtype=np.float64)))))


@dataclass
class ClientAudioBuffer:
    """
    クライアント接続ごとの音声ストリーム蓄積バッファ。
    発話の切れ目（無音区間）または最大チャンク長に達した時点で推論キューへ切り出す。
    """

    sample_rate: int = 16000
    sample_format: str = "pcm_s16le"
    min_chunk_sec: float = 1.6
    max_chunk_sec: float = 3.2
    overlap_sec: float = 0.3
    trailing_silence_sec: float = 0.35
    silence_rms_threshold: float = 0.007

    _chunks: List[np.ndarray] = field(default_factory=list)
    _total_samples: int = 0
    _has_speech: bool = False
    _silent_samples_tail: int = 0

    def append_bytes(self, raw_bytes: bytes) -> Optional[np.ndarray]:
        """PCMバイト列を追加し、推論すべきチャンクが溜まれば切り出して返す。"""
        samples = decode_pcm_chunk(
            raw_bytes,
            sample_format=self.sample_format,
            input_sample_rate=self.sample_rate,
            target_sample_rate=16000,
        )
        if samples.size == 0:
            return None

        rms = compute_rms(samples)
        if rms >= self.silence_rms_threshold:
            self._has_speech = True
            self._silent_samples_tail = 0
        else:
            self._silent_samples_tail += int(samples.size)

        self._chunks.append(samples)
        self._total_samples += int(samples.size)

        total_sec = self._total_samples / 16000.0
        silent_tail_sec = self._silent_samples_tail / 16000.0

        # 条件A: 発話後に自然な間（無音）が空いた場合はオーバーラップなしで即フラッシュ
        if (
            self._has_speech
            and total_sec >= self.min_chunk_sec
            and silent_tail_sec >= self.trailing_silence_sec
        ):
            return self._pop_all(keep_overlap=False)

        # 条件B: 最大チャンク秒数に達した場合
        if total_sec >= self.max_chunk_sec:
            if not self._has_speech:
                # 無音のみの場合は推論をスキップしてバッファ破棄
                self.reset()
                return None
            return self._pop_all(keep_overlap=True)

        return None

    def flush_remaining(self) -> Optional[np.ndarray]:
        """停止要求時に残っている発話バッファを取り出す。"""
        if not self._has_speech or self._total_samples < int(16000 * 0.5):
            self.reset()
            return None
        return self._pop_all(keep_overlap=False)

    def _pop_all(self, keep_overlap: bool) -> np.ndarray:
        combined = np.concatenate(self._chunks) if len(self._chunks) > 1 else self._chunks[0]
        overlap_samples = int(16000 * self.overlap_sec) if keep_overlap else 0

        if overlap_samples > 0 and combined.size > overlap_samples:
            tail = combined[-overlap_samples:].copy()
            self._chunks = [tail]
            self._total_samples = int(tail.size)
            self._has_speech = compute_rms(tail) >= self.silence_rms_threshold
            self._silent_samples_tail = 0 if self._has_speech else int(tail.size)
        else:
            self.reset()

        return combined

    def reset(self) -> None:
        self._chunks.clear()
        self._total_samples = 0
        self._has_speech = False
        self._silent_samples_tail = 0


class SubtitleWebSocketServer:
    """WebSocket接続を受け付け、音声チャンクの受信と翻訳結果JSON送信を管理する。"""

    def __init__(self, config: Dict[str, Any], engine: LocalTranslatorEngine) -> None:
        self.config = config
        self.engine = engine
        # CPU推論の同時多重実行によるメモリ飽和を防ぐ直列化ロック
        self._inference_lock = asyncio.Lock()

    async def handle_client(self, websocket: Any) -> None:
        peer = getattr(websocket, "remote_address", ("unknown", 0))
        logger.info("クライアント接続: %s", peer)
        self.engine.reset_session_state()

        audio_cfg = self.config["audio"]
        max_pending = max(1, int(audio_cfg.get("max_pending_chunks", 3)))
        buffer = ClientAudioBuffer(
            sample_rate=int(audio_cfg.get("sample_rate", 16000)),
            sample_format="pcm_s16le",
            min_chunk_sec=float(audio_cfg.get("min_chunk_duration_sec", 1.6)),
            max_chunk_sec=float(audio_cfg.get("chunk_duration_sec", 3.2)),
            overlap_sec=float(audio_cfg.get("overlap_duration_sec", 0.3)),
            trailing_silence_sec=float(audio_cfg.get("trailing_silence_sec", 0.35)),
            silence_rms_threshold=float(audio_cfg.get("silence_rms_threshold", 0.007)),
        )

        queue: asyncio.Queue[Optional[np.ndarray]] = asyncio.Queue()
        last_original: str = ""
        # YouTube英語字幕の直取りが稼働している間は Whisper 音声推論を一時停止して二重表示・CPU負荷を防ぐ
        caption_state: Dict[str, Any] = {"last_caption_at": 0.0, "last_caption_text": ""}
        CAPTION_HOLD_SEC = 8.0

        async def _send_json(payload: Dict[str, Any]) -> None:
            try:
                await websocket.send(json.dumps(payload, ensure_ascii=False))
            except Exception:
                pass

        def _enqueue_chunk(chunk: np.ndarray) -> None:
            # 推論が追いつかず滞留した場合は古いチャンクを破棄し、ライブ遅延の蓄積を防止
            while queue.qsize() >= max_pending:
                try:
                    dropped = queue.get_nowait()
                    queue.task_done()
                    if dropped is not None:
                        logger.warning("CPU負荷保護のため古い未処理音声チャンクを1件スキップしました。")
                except asyncio.QueueEmpty:
                    break
            queue.put_nowait(chunk)

        async def _worker() -> None:
            nonlocal last_original
            while True:
                chunk = await queue.get()
                try:
                    if chunk is None:
                        break
                    async with self._inference_lock:
                        result = await asyncio.to_thread(
                            self.engine.transcribe_and_translate,
                            chunk,
                        )
                    if result is None:
                        continue
                    # オーバーラップ境界で直前と全く同じ短文が重複した場合は抑制
                    if result["original"] == last_original:
                        continue
                    last_original = result["original"]
                    logger.info(
                        "[%dms] EN: %s | JA: %s",
                        result["latency_ms"],
                        result["original"],
                        result["translated"],
                    )
                    await _send_json(result)
                except Exception as exc:
                    logger.exception("音声推論中にエラーが発生しました: %s", exc)
                    await _send_json({"type": "error", "message": f"推論エラー: {exc}"})
                finally:
                    queue.task_done()

        worker_task = asyncio.create_task(_worker())

        await _send_json(
            {
                "type": "status",
                "status": "ready",
                "model_size": self.config["whisper"].get("model_size", "small"),
                "compute_type": self.config["whisper"].get("compute_type", "int8"),
                "message": "ローカル字幕サーバーに接続しました",
            }
        )

        try:
            async for message in websocket:
                if isinstance(message, bytes):
                    # YouTube英語字幕が直近届いている間は音声チャンクを捨てる（CPU負荷ゼロ＆誤認識防止）
                    if time.monotonic() - caption_state["last_caption_at"] < CAPTION_HOLD_SEC:
                        buffer.reset()
                        continue
                    ready_chunk = buffer.append_bytes(message)
                    if ready_chunk is not None:
                        _enqueue_chunk(ready_chunk)
                elif isinstance(message, str):
                    await self._handle_control_message(
                        message,
                        buffer=buffer,
                        enqueue_fn=_enqueue_chunk,
                        send_json_fn=_send_json,
                        caption_state=caption_state,
                    )
        except Exception as exc:
            logger.info("クライアント切断 (%s): %s", peer, exc)
        finally:
            await queue.put(None)
            await worker_task
            logger.info("セッション終了: %s", peer)

    async def _handle_control_message(
        self,
        raw_text: str,
        buffer: ClientAudioBuffer,
        enqueue_fn: Callable[[np.ndarray], None],
        send_json_fn: Callable[[Dict[str, Any]], Any],
        caption_state: Optional[Dict[str, Any]] = None,
    ) -> None:
        try:
            data = json.loads(raw_text)
        except json.JSONDecodeError:
            return

        msg_type = data.get("type")
        if msg_type == "config":
            if "sample_rate" in data:
                buffer.sample_rate = max(8000, min(96000, int(data["sample_rate"])))
            if data.get("format") in ("pcm_s16le", "pcm_f32le"):
                buffer.sample_format = data["format"]
            if "chunk_duration_sec" in data:
                val = float(data["chunk_duration_sec"])
                buffer.max_chunk_sec = max(1.2, min(10.0, val))
                buffer.min_chunk_sec = min(buffer.min_chunk_sec, buffer.max_chunk_sec * 0.7)
            await send_json_fn(
                {
                    "type": "status",
                    "status": "configured",
                    "sample_rate": buffer.sample_rate,
                    "format": buffer.sample_format,
                    "chunk_duration_sec": buffer.max_chunk_sec,
                }
            )
        elif msg_type == "flush":
            rem = buffer.flush_remaining()
            if rem is not None:
                enqueue_fn(rem)
        elif msg_type == "ping":
            await send_json_fn({"type": "pong", "timestamp": round(time.time(), 3)})
        elif msg_type == "translate_text":
            # YouTube英語字幕の直取り翻訳 および テキスト単体テスト用
            text = str(data.get("text", "")).strip()
            source = str(data.get("source", "text"))
            if text:
                if caption_state is not None and source == "youtube_caption":
                    caption_state["last_caption_at"] = time.monotonic()
                    buffer.reset()
                    if text == caption_state.get("last_caption_text"):
                        return
                    caption_state["last_caption_text"] = text
                started = time.perf_counter()
                translated = await asyncio.to_thread(self.engine.translate_text, text)
                latency_ms = int((time.perf_counter() - started) * 1000)
                logger.info("[%s %dms] EN: %s | JA: %s", source, latency_ms, text, translated)
                await send_json_fn(
                    {
                        "type": "subtitle",
                        "original": text,
                        "translated": translated,
                        "source": source,
                        "timestamp": round(time.time(), 3),
                        "latency_ms": latency_ms,
                    }
                )


async def run_server(config: Dict[str, Any], engine: LocalTranslatorEngine) -> None:
    try:
        import websockets
    except ImportError as exc:
        raise RuntimeError(
            "websockets がインストールされていません。`pip install -r requirements.txt` を実行してください。"
        ) from exc

    host = str(config["server"].get("host", "127.0.0.1"))
    port = int(config["server"].get("port", 8765))
    ws_server = SubtitleWebSocketServer(config, engine)

    logger.info("WebSocket サーバーを起動しました: ws://%s:%d", host, port)
    logger.info("終了するには Ctrl+C を押してください。")

    async with websockets.serve(
        ws_server.handle_client,
        host,
        port,
        max_size=8 * 1024 * 1024,
        ping_interval=20,
        ping_timeout=20,
    ):
        await asyncio.Future()


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="LoL海外配信リアルタイム日本語字幕サーバー (faster-whisper + Argos Translate)"
    )
    parser.add_argument(
        "--config",
        type=Path,
        default=DEFAULT_CONFIG_PATH,
        help="設定ファイルのパス (既定: config.json)",
    )
    parser.add_argument(
        "--model-size",
        type=str,
        default=None,
        help="Whisperモデルサイズを一時上書き (例: tiny, base, small, medium)",
    )
    parser.add_argument(
        "--port",
        type=int,
        default=None,
        help="待受ポート番号を一時上書き (既定: 8765)",
    )
    parser.add_argument(
        "--install-models",
        action="store_true",
        help="Argos Translate 英日モデルと Whisper モデルをダウンロード・初期化して終了する",
    )
    return parser.parse_args()


def main() -> int:
    args = parse_args()
    config_path = args.config if args.config.is_absolute() else (Path.cwd() / args.config).resolve()
    if not config_path.exists() and (BASE_DIR / args.config).exists():
        config_path = (BASE_DIR / args.config).resolve()

    config = load_config(config_path)

    if args.model_size:
        config["whisper"]["model_size"] = args.model_size
    if args.port:
        config["server"]["port"] = args.port

    glossary_rel = Path(config["translation"].get("glossary_path", "glossary.json"))
    glossary_path = (
        glossary_rel if glossary_rel.is_absolute() else (config_path.parent / glossary_rel).resolve()
    )
    if not glossary_path.exists() and (BASE_DIR / glossary_rel).exists():
        # config.json が無いまま別フォルダから起動した場合の保険（辞書が空になるのを防ぐ）
        glossary_path = (BASE_DIR / glossary_rel).resolve()

    glossary = GlossaryProcessor(glossary_path)
    engine = LocalTranslatorEngine(config, glossary)

    try:
        engine.initialize(force_install_argos=args.install_models)
    except RuntimeError as exc:
        logger.error("%s", exc)
        return 1

    if args.install_models:
        # サンプル文で翻訳パイプラインの疎通確認を実行
        sample_en = "Viego finished Liandry's Torment and is heading to Baron with bot prio."
        sample_ja = engine.translate_text(sample_en)
        logger.info("モデル導入・動作確認が完了しました。")
        logger.info("テスト原文: %s", sample_en)
        logger.info("テスト訳文: %s", sample_ja)
        return 0

    try:
        asyncio.run(run_server(config, engine))
    except KeyboardInterrupt:
        logger.info("サーバーを停止しました。")
    return 0


if __name__ == "__main__":
    sys.exit(main())
