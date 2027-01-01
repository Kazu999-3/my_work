#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""rebuild_guides_2027.py の純粋ロジック単体テスト。"""
import sys
import unittest
from pathlib import Path

SCRIPTS_DIR = Path(__file__).resolve().parent
if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))

import rebuild_guides_2027 as rg


class TestRebuildGuides2027(unittest.TestCase):
    def test_dedupe_archive_headings_and_strip_harvest(self):
        src = "\n".join(
            [
                "## 1. 基本方針",
                "内容A",
                "## 🌾 拾い上げ（Harvest）",
                "- 要らないメモ",
                "## 🌾 拾い上げ",
                "- これも要らないメモ",
                "## 実戦動画・プロ解説からの最新マクロ知見（Why & When）",
                "### 📺 動画1",
                "知見1",
                "## 実戦動画・プロ解析からの最新マクロ知見",
                "### 📺 動画2",
                "知見2",
            ]
        )
        out = rg.dedupe_archive_headings(src)
        self.assertNotIn("Harvest", out)
        self.assertNotIn("要らないメモ", out)
        self.assertEqual(out.count("最新マクロ知見"), 1)
        self.assertIn("知見1", out)
        self.assertIn("知見2", out)

    def test_split_and_reattach_video_index(self):
        src = "\n".join(
            [
                "## 1. 勝ち筋",
                "説明本文",
                "## 実戦動画・プロ解説マクロインデックス",
                "- [既存動画](https://www.youtube.com/watch?v=old1)",
                "## 【記事】新規解説",
                "https://www.youtube.com/watch?v=new1",
                "詳細",
            ]
        )
        sp = rg.split_video_index_section(src)
        self.assertNotIn("old1", sp["body_for_optimize"])
        self.assertEqual(len(sp["new_article_videos"]), 1)
        self.assertEqual(sp["new_article_videos"][0]["url"], "https://www.youtube.com/watch?v=new1")

        rebuilt = rg.reattach_video_index_section(
            "## 1. 勝ち筋\n整理済み\n## 実戦動画・プロ解説マクロインデックス\n- 空",
            sp["preserved_index_section"],
            sp["new_article_videos"],
        )
        self.assertIn("old1", rebuilt)
        self.assertIn("new1", rebuilt)
        self.assertNotIn("- 空", rebuilt)

    def test_split_oversized_body(self):
        base = "## 1. 基礎\n" + ("あ" * 3000)
        art1 = "## 【記事】1\n" + ("い" * 20000)
        art2 = "## 【記事】2\n" + ("う" * 20000)
        src = f"{base}\n{art1}\n{art2}"
        ov = rg.split_oversized_body(src, max_chunk_chars=26000)
        self.assertEqual(ov["base_body"], base)
        self.assertEqual(len(ov["article_chunks"]), 2)

    def test_validate_optimization_oversized_allows_dedupe(self):
        before = "## 1. 章\n## 2. 章\n## 3. 章\n" + ("あ" * 45000) + "\nhttps://www.youtube.com/watch?v=abc"
        after = "## 1. 章\n## 2. 章\n## 3. 章\n" + ("い" * 6000) + "\nhttps://www.youtube.com/watch?v=abc"
        res = rg.validate_optimization(before, after)
        self.assertTrue(res["ok"], res["reasons"])

    def test_validate_optimization_rejects_url_loss(self):
        before = "## 1. 章\n## 2. 章\n## 3. 章\n" + ("あ" * 5000) + "\nhttps://www.youtube.com/watch?v=u1\nhttps://www.youtube.com/watch?v=u2"
        after = "## 1. 章\n## 2. 章\n## 3. 章\n" + ("い" * 5000) + "\nhttps://www.youtube.com/watch?v=u1"
        res = rg.validate_optimization(before, after)
        self.assertFalse(res["ok"])
        self.assertTrue(any("URL欠損" in r for r in res["reasons"]))

    def test_preserve_missing_urls_appendix(self):
        before = "a https://www.youtube.com/watch?v=keep b https://www.youtube.com/watch?v=lost"
        after = "a https://www.youtube.com/watch?v=keep"
        patched, count = rg.preserve_missing_urls_appendix(before, after)
        self.assertEqual(count, 1)
        self.assertIn("https://www.youtube.com/watch?v=lost", patched)

    def test_is_ai_refusal_text(self):
        self.assertTrue(rg.is_ai_refusal_text("ご指定のシステムコンテキストには情報が含まれていません。"))
        self.assertFalse(rg.is_ai_refusal_text("序盤のフルクリア速度が高く、スカトル争いで有利。"))
        self.assertFalse(rg.is_ai_refusal_text(""))

    def test_build_prompts_contain_2027_and_no_fixed_length(self):
        bp = rg.build_champion_bible_prompt("Belveth", "本文")
        self.assertIn("文字数は固定しない", bp)
        self.assertIn("ヴォイドグラブ（08:00〜14:45", bp)
        self.assertIn("7. 🚨 絶対回避事項", bp)
        self.assertIn("[実演 12:34]", bp)
        lp = rg.build_lane_guide_prompt("ジャングル", "本文")
        self.assertIn("文字数は固定しない", lp)
        self.assertIn("アタカン削除済み", lp)
        self.assertIn("[実演 12:34]", lp)

    def test_validate_optimization_oversized_unique_timestamps(self):
        # 同一ルール4行重複で延べ80 -> ユニーク20 のケース
        before_ts = "\n".join(f"[実演 0{i // 10}:{i % 10}0]\n" * 4 for i in range(20))
        before = "## 1. 章\n## 2. 章\n## 3. 章\n" + ("あ" * 45000) + "\n" + before_ts
        # 正当1本化（ユニーク16件残存）-> OK
        after_ok_ts = "\n".join(f"[実演 0{i // 10}:{i % 10}0]" for i in range(16))
        after_ok = "## 1. 章\n## 2. 章\n## 3. 章\n" + ("い" * 8000) + "\n" + after_ok_ts
        res_ok = rg.validate_optimization(before, after_ok)
        self.assertTrue(res_ok["ok"], res_ok["reasons"])
        # 全消し（ユニーク1件）-> NG
        after_ng = "## 1. 章\n## 2. 章\n## 3. 章\n" + ("い" * 8000) + "\n[実演 00:00]"
        res_ng = rg.validate_optimization(before, after_ng)
        self.assertFalse(res_ng["ok"])
        self.assertTrue(any("実演時刻大幅欠損" in r for r in res_ng["reasons"]))

    def test_validate_optimization_excludes_meta_header_noise(self):
        meta_noise = "> 📺 **元動画情報**\n> タイトル: テスト\n---\n\n" * 300
        before = "## 1. 章\n## 2. 章\n## 3. 章\n" + meta_noise + ("あ" * 19000)
        after = "## 1. 章\n## 2. 章\n## 3. 章\n" + ("い" * 5500)
        self.assertGreater(len(before), 28000)
        res = rg.validate_optimization(before, after)
        self.assertTrue(res["ok"], res["reasons"])
        self.assertLess(res["metrics"]["effective_before_chars"], 20000)

    def test_reattach_strips_old_chapter_number(self):
        preserved = "## 7. 実戦動画・プロ解説マクロインデックス\n- [旧](https://www.youtube.com/watch?v=old1)"
        out = rg.reattach_video_index_section("## 7. 絶対回避事項\nNG", preserved, [])
        self.assertIn("## 実戦動画・プロ解説マクロインデックス", out)
        self.assertNotIn("## 7. 実戦動画", out)

    def test_validate_optimization_unique_timestamps_at_36k(self):
        before_ts = "\n".join(f"[実演 0{i // 10}:{i % 10}0]\n" * 2 for i in range(50))
        before = "## 1. 章\n## 2. 章\n## 3. 章\n" + ("あ" * 35000) + "\n" + before_ts
        after_ts = "\n".join(f"[実演 0{i // 10}:{i % 10}0]" for i in range(18))
        after = "## 1. 章\n## 2. 章\n## 3. 章\n" + ("い" * 8000) + "\n" + after_ts
        res = rg.validate_optimization(before, after)
        self.assertTrue(res["ok"], res["reasons"])

    def test_pick_canonical_global_row(self):
        rows = [
            {"matchup_id": "champ_KhaZix_global", "strategy": "短"},
            {"matchup_id": "champ_Khazix_global", "strategy": "正規の長い本文" * 100},
        ]
        picked = rg.pick_canonical_global_row(rows, "Khazix")
        self.assertEqual(picked["matchup_id"], "champ_Khazix_global")

    def test_daily_exhausted_models_skipped(self):
        rg._DAILY_EXHAUSTED_MODELS.clear()
        rg._DAILY_EXHAUSTED_MODELS.update(("m1", "m2"))
        try:
            with self.assertRaises(rg.AllModelsQuotaExhaustedError):
                rg.call_gemini_with_fallback("hello", "dummy-key", models=("m1", "m2"))
        finally:
            rg._DAILY_EXHAUSTED_MODELS.clear()


if __name__ == "__main__":
    unittest.main()
