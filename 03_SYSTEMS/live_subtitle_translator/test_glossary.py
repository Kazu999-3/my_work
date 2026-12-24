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
        restored = self.glossary.postprocess(" ".join(f"<<{k}>>" for k in token_map), token_map)
        self.assertIn("茨の絞首台", restored)
        self.assertNotIn("(ザイラR)", restored)

    def test_glossary_takes_precedence(self) -> None:
        # 両方にある表記は glossary.json の訳語を使う
        self.assertEqual(self.glossary.en_to_ja.get("Baron"), "バロン")

    def test_html_garbage_terms_are_gone(self) -> None:
        self.assertFalse(any("<" in term for term in self.glossary.en_to_ja))
        self.assertEqual(self.glossary.en_to_ja.get("Death's Daughter"), "死の女神")


if __name__ == "__main__":
    unittest.main()
