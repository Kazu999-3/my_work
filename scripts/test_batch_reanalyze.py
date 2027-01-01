# -*- coding: utf-8 -*-
"""batch_reanalyze_old_articles.py の単体テスト。"""
import sys
import unittest
from datetime import datetime, timezone
from pathlib import Path

SCRIPTS_DIR = Path(__file__).resolve().parent
if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))

import batch_reanalyze_old_articles as br  # noqa: E402


class TestBatchReanalyzeSelection(unittest.TestCase):
    def setUp(self):
        self.now = datetime(2027, 1, 1, 0, 0, tzinfo=timezone.utc)
        self.rows = [
            # 対象: 3.1-flash-lite（最優先0）
            {"id": 100, "title": "旧Lite", "champion": "LeeSin", "review_status": "pending",
             "tags": [], "reanalysis_of": None, "created_at": "2026-12-20T00:00:00Z",
             "analysis_meta": {"prompt_version": "2stage-v4-coach-2026", "model": "gemini-3.1-flash-lite"}},
            # 対象: video-v1（優先度1）
            {"id": 101, "title": "旧Video", "champion": "Ekko", "review_status": "pending",
             "tags": [], "reanalysis_of": None, "created_at": "2026-12-25T00:00:00Z",
             "analysis_meta": {"prompt_version": "video-v1", "model": "gemini-3.5-flash"}},
            # 除外: すでに新世代 3.8-flash
            {"id": 102, "title": "新記事", "champion": "Shaco", "review_status": "pending",
             "tags": [], "reanalysis_of": None, "created_at": "2026-12-30T00:00:00Z",
             "analysis_meta": {"prompt_version": "2stage-v5-coach-2027", "model": "gemini-3.8-flash"}},
            # 除外: __DELETED__ タグ付き
            {"id": 103, "title": "削除済", "champion": "LeeSin", "review_status": "pending",
             "tags": ["__DELETED__"], "reanalysis_of": None, "created_at": "2026-12-28T00:00:00Z",
             "analysis_meta": {"prompt_version": "video-v1", "model": "gemini-3.5-flash"}},
            # 除外: 60日より古い
            {"id": 104, "title": "古い記事", "champion": "LeeSin", "review_status": "pending",
             "tags": [], "reanalysis_of": None, "created_at": "2026-09-01T00:00:00Z",
             "analysis_meta": {"prompt_version": "video-v1", "model": "gemini-3.5-flash"}},
            # 除外: approved
            {"id": 105, "title": "承認済Lite", "champion": "LeeSin", "review_status": "approved",
             "tags": [], "reanalysis_of": None, "created_at": "2026-12-29T00:00:00Z",
             "analysis_meta": {"prompt_version": "2stage-v3-coach-2026", "model": "gemini-3.1-flash-lite"}},
            # 除外: 再解析済みの元記事（id=106 を指す 107 がある）
            {"id": 106, "title": "既再解析元", "champion": "Singed", "review_status": "pending",
             "tags": [], "reanalysis_of": None, "created_at": "2026-12-26T00:00:00Z",
             "analysis_meta": {"prompt_version": "2stage-v4-coach-2026", "model": "gemini-3.1-flash-lite"}},
            {"id": 107, "title": "再解析新版", "champion": "Singed", "review_status": "pending",
             "tags": [], "reanalysis_of": 106, "created_at": "2026-12-31T00:00:00Z",
             "analysis_meta": {"prompt_version": "2stage-v5-coach-2027", "model": "gemini-3.8-flash"}},
        ]

    def test_priority_order_and_exclusions(self):
        selected = br.select_reanalyze_candidates(
            self.rows, status="pending", days=60, limit=10, now_utc=self.now
        )
        self.assertEqual([r["id"] for r in selected], [100, 101])

    def test_champion_filter_and_all_period(self):
        selected = br.select_reanalyze_candidates(
            self.rows, status="pending", days=0, champion="leesin", limit=10, now_utc=self.now
        )
        self.assertEqual([r["id"] for r in selected], [100, 104])

    def test_approved_filter(self):
        selected = br.select_reanalyze_candidates(
            self.rows, status="approved", days=60, limit=10, now_utc=self.now
        )
        self.assertEqual([r["id"] for r in selected], [105])

    def test_build_payload_by_generation(self):
        p_lite = br.build_reanalyze_payload(self.rows[0])
        self.assertEqual(p_lite["refetch_transcript"], True)
        self.assertEqual(p_lite["clean_reanalyze"], True)
        self.assertNotIn("force_video", p_lite)

        p_video = br.build_reanalyze_payload(self.rows[1])
        self.assertEqual(p_video["force_video"], True)
        self.assertEqual(p_video["clean_reanalyze"], True)


if __name__ == "__main__":
    unittest.main()
