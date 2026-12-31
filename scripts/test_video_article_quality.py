# -*- coding: utf-8 -*-
"""動画解析→記事生成パイプライン第1弾品質改善の単体・結合テスト。

検証対象:
1. select_best_subtitle_file: ja-orig > en-orig > en > ja（壊れた自動翻訳.jaを回避）
2. resolve_gemini_model: 禁止モデル（3.1-flash-lite / 2.5-flash）を 3.5-flash へ自動補正
3. build_video_analysis_meta + ingest_knowledge_cards.convert_fact: video-v2 facts がカード変換を通過
4. detect_non_instructional_video: 雑談・空記事を安全に除外し、通常記事は誤除外しない
5. VIDEO_PROMPT / SHORTS_PROMPT: Harvest 廃止 & is_lol_instructional / facts スキーマ存在
6. llm_fallback_adapter.build_ollama_chat_payload: situation_tag / action_trigger 等の同期
7. reanalyze_article.py: 禁止モデル gemini-3.1-flash-lite を含まないこと
"""
import os
import sys
import unittest
from pathlib import Path
from unittest import mock

# 環境変数なしで安全に import できるようダミー値を設定
os.environ.setdefault("SUPABASE_URL", "https://example.supabase.co")
os.environ.setdefault("SUPABASE_SERVICE_KEY", "dummy-service-key")
os.environ.setdefault("GEMINI_API_KEY", "dummy-gemini-key")

SCRIPTS_DIR = Path(__file__).resolve().parent
if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))

import article_pipeline as ap  # noqa: E402
import ingest_knowledge_cards as ikc  # noqa: E402
import llm_fallback_adapter as lfa  # noqa: E402
import youtube_worker as yw  # noqa: E402


class TestSubtitleSelection(unittest.TestCase):
    def test_japanese_original_wins(self):
        files = [
            "/tmp/yt_abc.en-orig.vtt",
            "/tmp/yt_abc.en.vtt",
            "/tmp/yt_abc.ja.vtt",
            "/tmp/yt_abc.ja-orig.vtt",
        ]
        self.assertEqual(yw.select_best_subtitle_file(files), "/tmp/yt_abc.ja-orig.vtt")

    def test_english_original_beats_auto_translated_ja(self):
        files = [
            "/tmp/yt_abc.ja.vtt",
            "/tmp/yt_abc.en.vtt",
            "/tmp/yt_abc.en-orig.vtt",
        ]
        self.assertEqual(yw.select_best_subtitle_file(files), "/tmp/yt_abc.en-orig.vtt")

    def test_en_beats_ja_when_no_orig(self):
        files = ["/tmp/yt_abc.ja.vtt", "/tmp/yt_abc.en.vtt"]
        self.assertEqual(yw.select_best_subtitle_file(files), "/tmp/yt_abc.en.vtt")

    def test_ja_fallback_when_only_ja(self):
        files = ["/tmp/yt_abc.ja.vtt"]
        self.assertEqual(yw.select_best_subtitle_file(files), "/tmp/yt_abc.ja.vtt")

    def test_empty_returns_none(self):
        self.assertIsNone(yw.select_best_subtitle_file([]))


class TestModelResolution(unittest.TestCase):
    def test_forbidden_models_corrected_with_warning(self):
        for bad in ("gemini-3.1-flash-lite", "gemini-2.5-flash"):
            model, warn = yw.resolve_gemini_model(bad)
            self.assertEqual(model, "gemini-3.5-flash")
            self.assertIsNotNone(warn)
            self.assertIn(bad, warn)

    def test_recommended_and_empty_models(self):
        model, warn = yw.resolve_gemini_model("gemini-3.5-flash")
        self.assertEqual(model, "gemini-3.5-flash")
        self.assertIsNone(warn)

        for empty in (None, "", "   "):
            model, warn = yw.resolve_gemini_model(empty)
            self.assertEqual(model, "gemini-3.5-flash")
            self.assertIsNone(warn)


class TestVideoV2MetaAndCardConversion(unittest.TestCase):
    def test_video_v2_meta_passes_ingest_convert_fact(self):
        sample_video_data = {
            "is_lol_instructional": True,
            "non_instructional_reason": None,
            "title": "ダークシール8スタックからのメジャイ強化判断",
            "champion": "Ekko",
            "role": "JUNGLE",
            "summary": "## 🎬 この動画の種類\nビルド\n## 🧭 判断ルール\n### ルール1: 8スタックで強化 [実演: 00:08]",
            "facts": [
                {
                    "category": "build",
                    "situation_tag": "build_choice",
                    "action_trigger": "ダークシール8スタックで生還できそうな時はメジャイへ強化する",
                    "subject_champion": "Ekko",
                    "enemy_champion": None,
                    "claim": "ダークシール8スタック時点でも安全に帰還できる状況ならメジャイへ強化する",
                    "condition": "ダークシールが8スタックで生存見込みが高い時",
                    "reason": "キル・アシスト時のスタック増加効率が上がりスノーボールできるため",
                    "numbers": "8スタック",
                    "ts": "00:08",
                    "uncertain": False,
                }
            ],
        }
        meta = yw.build_video_analysis_meta(sample_video_data, "gemini-3.5-flash", is_short=False)
        self.assertEqual(meta["prompt_version"], "video-v2-facts-2026")
        self.assertEqual(meta["role"], "JUNGLE")
        self.assertEqual(meta["champion"], "Ekko")
        self.assertEqual(meta["fact_count"], 1)
        self.assertEqual(meta["situation_tags"], {"build_choice": 1})

        article = {
            "id": 99999,
            "source_url": "https://www.youtube.com/watch?v=QfU-b5RXtyo",
            "champion": "Ekko",
            "analysis_meta": meta,
        }
        with mock.patch.object(ikc, "resolve_roster_champion", side_effect=lambda x: x):
            row, skip_reason = ikc.convert_fact(article, 0, meta["facts"][0])
        self.assertIsNone(skip_reason)
        self.assertIsNotNone(row)
        self.assertEqual(row["champion_id"], "Ekko")
        self.assertEqual(row["role"], "JUNGLE")
        self.assertEqual(row["situation_tag"], "build_choice")
        self.assertEqual(row["category"], "build")


class TestNonInstructionalDetection(unittest.TestCase):
    def test_explicit_false_is_skipped(self):
        data = {
            "is_lol_instructional": False,
            "non_instructional_reason": "容姿についての雑談",
            "summary": "ストリーマー同士の雑談",
        }
        skip, reason = yw.detect_non_instructional_video(data, [], is_short=False)
        self.assertTrue(skip)
        self.assertIn("容姿", reason)

    def test_empty_template_summary_is_skipped(self):
        data = {
            "summary": (
                "## 🎬 この動画の種類\nその他\n\n"
                "## 🧭 判断ルール\nなし（ゲームプレイに関する判断ルールや解説は含まれていません）\n"
            ),
        }
        skip, reason = yw.detect_non_instructional_video(data, [], is_short=False)
        self.assertTrue(skip)
        self.assertIsNotNone(reason)

    def test_valid_facts_never_skipped_when_flag_true(self):
        data = {
            "is_lol_instructional": True,
            "summary": "## 🧭 判断ルール\n### ルール1: テスト",
        }
        facts = [{"category": "macro", "claim": "敵JGがBotに見えたら反対側のキャンプを奪う"}]
        skip, reason = yw.detect_non_instructional_video(data, facts, is_short=False)
        self.assertFalse(skip)
        self.assertIsNone(reason)

    def test_no_facts_but_real_content_not_false_positive(self):
        data = {
            "summary": (
                "## 🎬 この動画の種類\nマクロ\n\n"
                "## 🧭 判断ルール\n### ルール1: 敵JGが逆サイドに見えたらインベードする\n"
            ),
        }
        skip, reason = yw.detect_non_instructional_video(data, [], is_short=False)
        self.assertFalse(skip)
        self.assertIsNone(reason)


class TestPromptsAndAdaptersSync(unittest.TestCase):
    def test_video_prompt_removes_harvest_and_has_schema(self):
        self.assertNotIn("拾い上げ", yw.VIDEO_PROMPT)
        self.assertNotIn("Harvest", yw.VIDEO_PROMPT)
        for token in ("is_lol_instructional", "non_instructional_reason", "role", "facts", "situation_tag", "action_trigger"):
            self.assertIn(token, yw.VIDEO_PROMPT)
            self.assertIn(token, yw.SHORTS_PROMPT)

    def test_article_pipeline_has_english_proper_noun_guidance(self):
        extract_prompt = ap.build_extract_prompt("Test", "Ch", "[00:00] Singed vs Kha'Zix")
        write_prompt = ap.build_write_prompt("Test", "Ch", {"video_type": "guide", "champion": "Singed", "facts": []})
        self.assertIn("英語原文字幕", extract_prompt)
        self.assertIn("Singed→シンジド", extract_prompt)
        self.assertIn("英語原文字幕", write_prompt)

    def test_ollama_payload_includes_v4_fact_keys(self):
        payload = lfa.build_ollama_chat_payload("字幕サンプル")
        user_content = payload["messages"][1]["content"]
        for key in ("situation_tag", "action_trigger", "subject_champion", "enemy_champion"):
            self.assertIn(key, user_content)

    def test_reanalyze_excludes_forbidden_model(self):
        src = (SCRIPTS_DIR / "reanalyze_article.py").read_text(encoding="utf-8")
        self.assertNotIn("gemini-3.1-flash-lite", src)
        self.assertIn("NonInstructionalVideo", src)
        self.assertNotIn('"prompt_version": "video-v1"', src)


if __name__ == "__main__":
    unittest.main()
