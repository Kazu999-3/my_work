"""
pilot_coach_bridge.py 単体テスト（境界値分析・同値分割）
"""
import os
import sys
import unittest
from unittest.mock import patch, MagicMock

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", "..")))

from v2_CORE._LOL.overlay.pilot_coach_bridge import (
    PilotCoachBridge,
    build_auth_headers,
    parse_coach_context_response,
    format_postgame_toast_message,
    evaluate_pace_vs_benchmark,
    evaluate_trinket_and_vision_alerts,
)
from v2_CORE._LOL.overlay.chat_spell_detector import ChatSpellDetector
from v2_CORE._LOL.overlay.run_webview_hud import (
    WS_EX_LAYERED,
    WS_EX_TRANSPARENT,
    compute_exstyle_for_clickthrough,
    transform_live_client_to_web_payload,
)
from v2_CORE._LOL.overlay.lol_live_client import LiveClient


class TestPilotCoachBridge(unittest.TestCase):
    def test_build_auth_headers(self):
        h1 = build_auth_headers("secret-val")
        self.assertEqual(h1["Authorization"], "Bearer secret-val")
        h2 = build_auth_headers(None)
        self.assertNotIn("Authorization", h2)

    def test_parse_coach_context_response_valid_and_empty(self):
        self.assertEqual(parse_coach_context_response(None), {})
        self.assertEqual(parse_coach_context_response({"ok": False}), {})

        parsed = parse_coach_context_response({
            "ok": True,
            "mission": {
                "summaryLine": "視界スコア/分 1.25以上",
                "actionRule": "リコール毎にピンク1個",
            },
            "nextMatchRule": {
                "title": "リコール徹底",
                "actionRule": "1200G溜まったら即リコール",
            },
            "topWeaknesses": [
                {"label": "視界不足", "count": 4, "weightedScore": 3.35},
                {"label": "孤立デス", "count": 2, "weightedScore": 2.0},
                {"label": "ガンク遅れ", "count": 1, "weightedScore": 1.0},
                {"label": "4位以下は切り捨て", "count": 1, "weightedScore": 0.35},
            ],
            "matchupNotes": ["Lv6前は1v1しない", "赤バフ側にワード"],
            "knowledgeTrigger": "2:55カニ前にスマイト温存",
            "meta": {"sampleMatchCount": 20, "fetchedAt": "2026-12-28T00:00:00Z"},
        })
        self.assertEqual(parsed["mission_line"], "視界スコア/分 1.25以上")
        self.assertEqual(parsed["next_rule_text"], "1200G溜まったら即リコール")
        self.assertEqual(len(parsed["top_weaknesses"]), 3)
        self.assertEqual(parsed["top_weaknesses"][0]["label"], "視界不足")
        self.assertEqual(len(parsed["matchup_notes"]), 2)
        self.assertEqual(parsed["knowledge_trigger"], "2:55カニ前にスマイト温存")

    def test_remake_boundary_skips_postgame_sync(self):
        bridge = PilotCoachBridge(base_url="https://example.test", token="dummy")
        with patch("v2_CORE._LOL.overlay.pilot_coach_bridge.httpx.post") as mock_post:
            res = bridge.trigger_postgame_sync(
                my_champion="Zyra",
                enemy_champion="LeeSin",
                game_time_sec=299.0,
                initial_delay_sec=0,
                retry_delay_sec=0,
            )
            self.assertTrue(res["skipped"])
            self.assertEqual(res["reason"], "remake")
            mock_post.assert_not_called()

    def test_pending_retries_once_then_succeeds(self):
        bridge = PilotCoachBridge(base_url="https://example.test", token="dummy")
        first_resp = MagicMock(status_code=200)
        first_resp.json.return_value = {"ok": True, "pending": True, "reviewSync": {"analyzedCount": 0}, "missionSync": {}}
        second_resp = MagicMock(status_code=200)
        second_resp.json.return_value = {
            "ok": True,
            "pending": False,
            "reviewSync": {"analyzedCount": 1},
            "missionSync": {
                "evaluated": {"status": "achieved"},
                "mission": {"summaryLine": "デス数 4回以下"},
            },
        }
        with patch("v2_CORE._LOL.overlay.pilot_coach_bridge.httpx.post", side_effect=[first_resp, second_resp]) as mock_post:
            res = bridge.trigger_postgame_sync(
                my_champion="Zyra",
                enemy_champion="LeeSin",
                game_time_sec=1800.0,
                riot_id="Kazurin#4036",
                initial_delay_sec=0,
                retry_delay_sec=0.01,
            )
            self.assertEqual(mock_post.call_count, 2)
            self.assertFalse(res["pending"])
            msg = format_postgame_toast_message(res, "Zyra", "LeeSin")
            self.assertIn("振り返り 1戦を更新", msg)
            self.assertIn("1課題 達成！", msg)
            self.assertIn("次戦課題: デス数 4回以下", msg)

    def test_riot_policy_ult_chat_detection_removed(self):
        # 2025/03 Riot規約準拠: 敵Ult(R)は検知しないがFlashは検知する
        self.assertIsNone(ChatSpellDetector.parse_chat_message("zed r"))
        self.assertIsNone(ChatSpellDetector.parse_chat_message("darius ult"))
        parsed_flash = ChatSpellDetector.parse_chat_message("darius flash")
        self.assertEqual(parsed_flash, ("Darius", "FLASH"))

    def test_evaluate_pace_vs_benchmark(self):
        bench = {"tier": "EMERALD IV", "cs_per_min": 6.5, "vision_per_min": 1.1, "deaths": 4.5}
        good = evaluate_pace_vs_benchmark(7.0, 1.2, 2, bench)
        self.assertEqual(good["color"], "#22c55e")
        self.assertIn("EMERALD IV比", good["summary"])

        bad = evaluate_pace_vs_benchmark(5.0, 0.7, 6, bench)
        self.assertEqual(bad["color"], "#f87171")
        self.assertEqual(evaluate_pace_vs_benchmark(6.0, 1.0, 2, None), {})

    def test_blitz_trinket_and_vision_stale_alerts(self):
        # 境界値: 3:30未満・180秒未満は発火しない
        early = evaluate_trinket_and_vision_alerts(
            game_time_sec=209.0, my_level=4, is_jg=True, my_items=[{"itemID": 3340}], last_vision_change_sec=0.0
        )
        self.assertEqual(early["vision_stale_alert"], "")
        self.assertEqual(early["trinket_swap_hint"], "")

        # JG 4分以降＋黄色トリンケット(3340)＋180秒視界変化なし -> 両方発火
        stale = evaluate_trinket_and_vision_alerts(
            game_time_sec=300.0, my_level=5, is_jg=True, my_items=[{"itemID": 3340}], last_vision_change_sec=120.0
        )
        self.assertIn("赤レンズ", stale["trinket_swap_hint"])
        self.assertIn("3分間視界増加なし", stale["vision_stale_alert"])

        # 赤レンズ(3364)に切替済みならトリンケット切替ヒントは出ない
        swapped = evaluate_trinket_and_vision_alerts(
            game_time_sec=600.0, my_level=10, is_jg=True, my_items=[{"itemID": 3364}], last_vision_change_sec=550.0
        )
        self.assertEqual(swapped["trinket_swap_hint"], "")
        self.assertEqual(swapped["vision_stale_alert"], "")

    def test_webview_hud_clickthrough_and_payload_transform(self):
        # マウス貫通 ON / OFF の Win32 拡張スタイルビット演算
        on_style = compute_exstyle_for_clickthrough(0, True)
        self.assertTrue(bool(on_style & WS_EX_LAYERED))
        self.assertTrue(bool(on_style & WS_EX_TRANSPARENT))

        off_style = compute_exstyle_for_clickthrough(on_style, False)
        self.assertTrue(bool(off_style & WS_EX_LAYERED))
        self.assertFalse(bool(off_style & WS_EX_TRANSPARENT))

        # Live Client Data -> Web /overlay 互換変換
        self.assertEqual(transform_live_client_to_web_payload(None), {"inGame": False})
        mock_payload = transform_live_client_to_web_payload(LiveClient.get_mock_game_data())
        self.assertTrue(mock_payload["inGame"])
        self.assertIn("activePlayer", mock_payload)
        self.assertGreaterEqual(len(mock_payload["allPlayers"]), 2)


if __name__ == "__main__":
    unittest.main()
