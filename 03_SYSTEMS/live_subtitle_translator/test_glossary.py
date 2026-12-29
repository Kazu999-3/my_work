#!/usr/bin/env python3
"""GlossaryProcessor の辞書統合テスト（モデル不要）。

実行: python -m unittest test_glossary -v
"""
import unittest
from pathlib import Path

import server

BASE_DIR = Path(__file__).resolve().parent


class GlossaryIntegrationTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.glossary = server.GlossaryProcessor(BASE_DIR / "glossary.json")

    def test_dictionary_file_is_loaded(self) -> None:
        # data/lol_dictionary.json の1,087件が土台に入っている
        self.assertGreaterEqual(self.glossary.dictionary_entry_count, 1000)
        self.assertGreater(len(self.glossary.en_to_ja), self.glossary.dictionary_entry_count)

    def test_skill_name_is_protected(self) -> None:
        # 辞書ファイルにしかないスキル名もプレースホルダ化され、補足なしで復元される
        pre, token_map = self.glossary.preprocess("Zyra used Stranglethorns near Baron")
        self.assertNotIn("Stranglethorns", pre)
        self.assertNotIn("<<", pre)
        restored = self.glossary.postprocess(" ".join(token_map.keys()), token_map)
        self.assertIn("茨の絞首台", restored)
        self.assertNotIn("(ザイラR)", restored)

    def test_common_english_words_not_corrupted(self) -> None:
        # 一般英単語(games, platinum, phase 等)は翻訳前プレースホルダにせず文構造を守る
        pre, token_map = self.glossary.preprocess(
            "Riot Games buffed this champion in platinum phase"
        )
        self.assertIn("Games", pre)
        self.assertIn("platinum", pre)
        self.assertIn("phase", pre)
        self.assertEqual(token_map, {})

    def test_glossary_takes_precedence(self) -> None:
        # 両方にある表記は glossary.json の訳語を使う
        self.assertEqual(self.glossary.en_to_ja.get("Baron"), "バロン")

    def test_html_garbage_terms_are_gone(self) -> None:
        self.assertFalse(any("<" in term for term in self.glossary.en_to_ja))
        self.assertEqual(self.glossary.en_to_ja.get("Death's Daughter"), "死の女神")

    def test_overlap_dedup_removes_boundary_duplicates(self) -> None:
        self.assertEqual(
            server.merge_with_overlap_dedup(
                "This champion is", "Champion is very slow at clearing."
            ),
            "This champion is very slow at clearing.",
        )
        self.assertEqual(
            server.merge_with_overlap_dedup(
                "simply because", "Because the clear is slow"
            ),
            "simply because the clear is slow",
        )
        self.assertEqual(
            server.merge_with_overlap_dedup("Baron is up.", "Let's fight."),
            "Baron is up. Let's fight.",
        )

    def test_whisper_lol_typo_correction(self) -> None:
        self.assertEqual(
            server.fix_whisper_lol_typos("Hygrim is beat here with a sold 1v1 against Yumi."),
            "Hecarim is B tier with a solid 1v1 against Yuumi.",
        )


if __name__ == "__main__":
    unittest.main()
