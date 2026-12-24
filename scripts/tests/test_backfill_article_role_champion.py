#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""SPEC 59 §7: backfill_article_role_champion.plan_backfill の単体テスト。

外部API・DBを叩かない純粋関数のみ。
実行: python3 scripts/tests/test_backfill_article_role_champion.py
"""
import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
import backfill_article_role_champion as bf  # noqa: E402


def make_article(meta=None, **overrides):
    article = {
        "id": 1,
        "title": "リー・シン ジャングル解説",
        "champion": "LeeSin",
        "tags": ["ジャングル", "LeeSin"],
        "analysis_meta": {"facts": [{"category": "jungle", "claim": "x"}]},
    }
    if meta is not None:
        article["analysis_meta"] = meta
    article.update(overrides)
    return article


class TestChampionBackfill(unittest.TestCase):
    def test_meta欠落時はchampion列から補完する(self):
        plan = bf.plan_backfill(make_article())
        self.assertEqual(plan["patch"]["champion"], "LeeSin")
        self.assertEqual(plan["patch"]["champion_source"], "champion_column")
        self.assertFalse(plan["patch"]["is_multi_champion"])

    def test_metaがUnknownでも列から補完する(self):
        plan = bf.plan_backfill(make_article(
            meta={"champion": "Unknown", "facts": [{"category": "jungle"}]}))
        self.assertEqual(plan["patch"]["champion"], "LeeSin")

    def test_metaに有効値があれば上書きしない(self):
        plan = bf.plan_backfill(make_article(
            meta={"champion": "LeeSin", "is_multi_champion": False,
                  "facts": [{"category": "jungle"}]}))
        self.assertNotIn("champion", plan["patch"])
        self.assertEqual(plan["conflicts"], [])

    def test_metaと列が食い違えば衝突報告のみ(self):
        plan = bf.plan_backfill(make_article(
            meta={"champion": "JarvanIV", "is_multi_champion": False,
                  "facts": [{"category": "jungle"}]}))
        self.assertNotIn("champion", plan["patch"])
        self.assertEqual(len(plan["conflicts"]), 1)

    def test_複数チャンプ列からはis_multiを導出する(self):
        plan = bf.plan_backfill(make_article(champion="LeeSin, JarvanIV", tags=[]))
        self.assertEqual(plan["patch"]["champion"], "LeeSin, JarvanIV")
        self.assertTrue(plan["patch"]["is_multi_champion"])

    def test_両方Unknownなら未解決(self):
        plan = bf.plan_backfill(make_article(champion="Unknown", tags=[]))
        self.assertNotIn("champion", plan["patch"])
        self.assertTrue(any(u.startswith("champion:") for u in plan["unresolved"]))


class TestRoleBackfill(unittest.TestCase):
    def test_タグ候補は既定では適用しない(self):
        plan = bf.plan_backfill(make_article())
        self.assertEqual(plan["tag_role"], ("JUNGLE", "ジャングル"))
        self.assertNotIn("role", plan["patch"])
        self.assertTrue(any("タグ候補" in u for u in plan["unresolved"]))

    def test_include_tag_role明示時のみ適用し由来を残す(self):
        plan = bf.plan_backfill(make_article(), include_tag_role=True)
        self.assertEqual(plan["patch"]["role"], "JUNGLE")
        self.assertEqual(plan["patch"]["role_source"], "tag_exact:ジャングル")

    def test_部分一致タグは候補にしない(self):
        plan = bf.plan_backfill(make_article(tags=["ジャングル対策"]))
        self.assertIsNone(plan["tag_role"])
        self.assertNotIn("role", plan["patch"])

    def test_複数ロールのタグは候補にしない(self):
        plan = bf.plan_backfill(make_article(tags=["ジャングル", "ミッド"]))
        self.assertIsNone(plan["tag_role"])

    def test_role有効値があれば触らない(self):
        plan = bf.plan_backfill(make_article(
            meta={"role": "JUNGLE", "champion": "LeeSin",
                  "is_multi_champion": False, "facts": [{"category": "jungle"}]}))
        self.assertEqual(plan["patch"], {})
        self.assertEqual(plan["unresolved"], [])

    def test_category分布では推定しない(self):
        # facts 全件 jungle でも role は入らない（ヒント表示のみ）
        plan = bf.plan_backfill(make_article(tags=[]), include_tag_role=True)
        self.assertNotIn("role", plan["patch"])
        self.assertTrue(any("補完材料なし" in u for u in plan["unresolved"]))


class TestIsTarget(unittest.TestCase):
    def test_facts無しは対象外(self):
        self.assertFalse(bf.is_target(make_article(meta={"facts": []})))
        self.assertFalse(bf.is_target(make_article(meta={"prompt_version": "video-v1"})))

    def test_roleとchampionが揃えば対象外(self):
        self.assertFalse(bf.is_target(make_article(
            meta={"role": "JUNGLE", "champion": "LeeSin",
                  "facts": [{"category": "jungle"}]})))

    def test_roleUNKNOWNは対象(self):
        self.assertTrue(bf.is_target(make_article(
            meta={"role": "UNKNOWN", "champion": "LeeSin",
                  "facts": [{"category": "jungle"}]})))


if __name__ == "__main__":
    unittest.main(verbosity=2)
