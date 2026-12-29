# -*- coding: utf-8 -*-
"""健康診断 DB容量判定（指示文47）の単体テスト。

production_health_report.py は psycopg を import するため、
未インストール環境ではスタブを入れてから読み込む。
"""
import importlib.util
import os
import sys
import types
import unittest

sys.modules.setdefault("psycopg", types.ModuleType("psycopg"))

_spec = importlib.util.spec_from_file_location(
    "production_health_report",
    os.path.join(os.path.dirname(__file__), "..", "production_health_report.py"),
)
report = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(report)

OK, WARN, FAIL = report.OK, report.WARN, report.FAIL


class DbSizeStatusTest(unittest.TestCase):
    def test_below_70_is_ok(self):
        self.assertEqual(report.db_size_status(65, 64, 100), OK)

    def test_first_crossing_70_is_warn(self):
        self.assertEqual(report.db_size_status(70.2, 69.8, 60), WARN)
        self.assertEqual(report.db_size_status(71, None, 60), WARN)

    def test_continuing_71_is_ok(self):
        # 12/26 実測: 353MB/500MB=71%、前日も70%超、上限まで約60日
        self.assertEqual(report.db_size_status(71, 70.2, 61), OK)

    def test_85_is_warn_even_if_continuing(self):
        self.assertEqual(report.db_size_status(85, 84, 40), WARN)

    def test_90_is_fail(self):
        self.assertEqual(report.db_size_status(90, 89, 20), FAIL)
        self.assertEqual(report.db_size_status(95, 94, 5), FAIL)

    def test_fast_growth_warns_before_70(self):
        self.assertEqual(report.db_size_status(68, 60, 20), WARN)


class DbGrowthPaceTest(unittest.TestCase):
    def test_pace_from_14_day_history(self):
        # 12/12 320MB -> 12/26 353MB（14日で+33MB）
        history = [{"date": "2026-12-12", "size_mb": 320.0}]
        pace, days = report.db_growth_pace(history, "2026-12-26", 353.0)
        self.assertAlmostEqual(pace, 33 / 14, places=3)
        self.assertAlmostEqual(days, (500 - 353) / (33 / 14), places=1)

    def test_too_short_span_is_not_estimated(self):
        history = [{"date": "2026-12-25", "size_mb": 351.0}]
        self.assertEqual(report.db_growth_pace(history, "2026-12-26", 353.0), (None, None))

    def test_no_history(self):
        self.assertEqual(report.db_growth_pace([], "2026-12-26", 353.0), (None, None))

    def test_shrinking_has_no_days_to_limit(self):
        history = [{"date": "2026-12-12", "size_mb": 360.0}]
        pace, days = report.db_growth_pace(history, "2026-12-26", 353.0)
        self.assertLess(pace, 0)
        self.assertIsNone(days)


class IntegrationAndVacuumConfigTest(unittest.TestCase):
    def test_integration_backlog_excludes_decomposed_and_superseded(self):
        for tag in ("__DELETED__", "__INTEGRATED__", "__MERGED__", "__DECOMPOSED__", "__SUPERSEDED__"):
            self.assertIn(tag, report.INTEGRATION_EXCLUDED_TAGS)

    def test_vacuum_targets_include_matchup_sentinel_and_revisions(self):
        self.assertIn("public.matchup_sentinel", report.VACUUM_TARGET_TABLES)
        self.assertIn("public.knowledge_revisions", report.VACUUM_TARGET_TABLES)


if __name__ == "__main__":
    unittest.main()
