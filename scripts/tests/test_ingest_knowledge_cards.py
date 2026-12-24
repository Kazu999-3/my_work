#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""SPEC 59: ingest_knowledge_cards.convert_fact の単体テスト。

チャンピオン正規化（DDragon取得を伴う）はモックし、外部APIを叩かない。
実行: python3 scripts/tests/test_ingest_knowledge_cards.py
"""
import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
import ingest_knowledge_cards as ingest  # noqa: E402

_KNOWN = {"LeeSin", "JarvanIV"}
ingest.resolve_roster_champion = lambda s: s if s in _KNOWN else None


def make_fact(**overrides):
    fact = {
        "category": "jungle",
        "situation_tag": "gank_response",
        "action_trigger": "敵JGが逆サイドに見えたら即ドラゴンに触る",
        "subject_champion": "LeeSin",
        "enemy_champion": None,
        "claim": "敵JGが逆サイドにいる間にドラゴンを取る",
        "condition": "敵JGがトップサイドに表示されたとき",
        "reason": None,
        "numbers": None,
        "ts": "05:30",
        "uncertain": False,
    }
    fact.update(overrides)
    return fact


def make_article(meta=None, **overrides):
    article = {
        "id": 123,
        "source_url": "https://www.youtube.com/watch?v=abcdefghijk",
        "champion": "LeeSin",
        "analysis_meta": {"role": "JUNGLE", "champion": "LeeSin", "is_multi_champion": False},
    }
    if meta is not None:
        article["analysis_meta"] = meta
    article.update(overrides)
    return article


class TestConvertFactRole(unittest.TestCase):
    def test_roleありで変換成功する(self):
        row, reason = ingest.convert_fact(make_article(), 0, make_fact())
        self.assertIsNone(reason)
        self.assertEqual(row["role"], "JUNGLE")
        self.assertEqual(row["champion_id"], "LeeSin")
        self.assertEqual(row["id"], "kc_123_0")

    def test_roleなしはrole不明でスキップする(self):
        # SPEC 59 の本丸: analysis_meta に role が無い旧記事は全件この理由で落ちる
        article = make_article(meta={"champion": "LeeSin"})
        row, reason = ingest.convert_fact(article, 0, make_fact())
        self.assertIsNone(row)
        self.assertEqual(reason, "role不明")

    def test_roleがUNKNOWNでもスキップする(self):
        article = make_article(meta={"role": "UNKNOWN", "champion": "LeeSin"})
        row, reason = ingest.convert_fact(article, 0, make_fact())
        self.assertIsNone(row)
        self.assertEqual(reason, "role不明")


class TestChampionFallback(unittest.TestCase):
    def test_subject欠落時はmetaのchampionへフォールバックする(self):
        row, reason = ingest.convert_fact(
            make_article(), 1, make_fact(subject_champion=None))
        self.assertIsNone(reason)
        self.assertEqual(row["champion_id"], "LeeSin")

    def test_metaにchampionが無ければ記事champion列へフォールバックする(self):
        article = make_article(meta={"role": "JUNGLE"})
        row, reason = ingest.convert_fact(article, 2, make_fact(subject_champion=None))
        self.assertIsNone(reason)
        self.assertEqual(row["champion_id"], "LeeSin")

    def test_複数チャンプ記事ではフォールバックしない(self):
        article = make_article(
            meta={"role": "JUNGLE", "champion": "LeeSin, JarvanIV",
                  "is_multi_champion": True},
            champion="LeeSin, JarvanIV")
        row, reason = ingest.convert_fact(article, 3, make_fact(subject_champion=None))
        self.assertIsNone(row)
        self.assertEqual(reason, "champion正規化失敗")

    def test_is_multiなら単一表記でもフォールバックしない(self):
        article = make_article(
            meta={"role": "JUNGLE", "champion": "LeeSin", "is_multi_champion": True})
        row, reason = ingest.convert_fact(article, 4, make_fact(subject_champion=None))
        self.assertIsNone(row)
        self.assertEqual(reason, "champion正規化失敗")

    def test_factのsubjectが記事championより優先される(self):
        row, reason = ingest.convert_fact(
            make_article(), 5, make_fact(subject_champion="JarvanIV"))
        self.assertIsNone(reason)
        self.assertEqual(row["champion_id"], "JarvanIV")


class TestConditionMissing(unittest.TestCase):
    def test_condition欠落は区別された理由でスキップする(self):
        # 捏造しない。claim欠落等と区別して数えられる理由を返す
        row, reason = ingest.convert_fact(
            make_article(), 6, make_fact(condition=None))
        self.assertIsNone(row)
        self.assertEqual(reason, "condition欠落")

    def test_claim欠落はcondition欠落と区別される(self):
        row, reason = ingest.convert_fact(
            make_article(), 7, make_fact(claim=""))
        self.assertIsNone(row)
        self.assertEqual(reason, "claim欠落")


if __name__ == "__main__":
    unittest.main(verbosity=2)
