"""resource_guard および llm_fallback_adapter の単体テスト"""

import os
import sys
import unittest
from pathlib import Path

SCRIPTS_DIR = Path(__file__).resolve().parent
if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))

import resource_guard as rg
import llm_fallback_adapter as lfa


class TestResourceGuard(unittest.TestCase):
    def setUp(self):
        self._orig_disable = os.environ.get("DISABLE_RESOURCE_GUARD")
        self._orig_extra = os.environ.get("RESOURCE_GUARD_EXTRA_APPS")
        os.environ.pop("DISABLE_RESOURCE_GUARD", None)
        os.environ.pop("RESOURCE_GUARD_EXTRA_APPS", None)

    def tearDown(self):
        if self._orig_disable is None:
            os.environ.pop("DISABLE_RESOURCE_GUARD", None)
        else:
            os.environ["DISABLE_RESOURCE_GUARD"] = self._orig_disable
        if self._orig_extra is None:
            os.environ.pop("RESOURCE_GUARD_EXTRA_APPS", None)
        else:
            os.environ["RESOURCE_GUARD_EXTRA_APPS"] = self._orig_extra

    def test_detects_lol_game_exe(self):
        procs = [
            ("chrome.exe", r"C:\Program Files\Google\Chrome\Application\chrome.exe"),
            ("League of Legends.exe", r"C:\Riot Games\League of Legends\Game\League of Legends.exe"),
        ]
        allowed, reason = rg.check_heavy_task_allowed(
            processes=procs,
            notification_state=rg.QUNS_ACCEPTS_NOTIFICATIONS,
        )
        self.assertFalse(allowed)
        self.assertIn("League of Legends.exe", reason)

    def test_detects_steam_game_by_path(self):
        procs = [
            ("steam.exe", r"C:\Program Files (x86)\Steam\steam.exe"),
            (
                "DragonQuestMonsters4-Win64-Shipping.exe",
                r"C:\Program Files (x86)\Steam\steamapps\common\DQM\DragonQuestMonsters4-Win64-Shipping.exe",
            ),
        ]
        allowed, reason = rg.check_heavy_task_allowed(
            processes=procs,
            notification_state=rg.QUNS_ACCEPTS_NOTIFICATIONS,
        )
        self.assertFalse(allowed)
        self.assertIn("DragonQuestMonsters4-Win64-Shipping.exe", reason)

    def test_ignores_launchers_and_normal_browser(self):
        procs = [
            ("chrome.exe", r"C:\Program Files\Google\Chrome\Application\chrome.exe"),
            ("steam.exe", r"C:\Program Files (x86)\Steam\steam.exe"),
            ("RiotClientServices.exe", r"C:\Riot Games\Riot Client\RiotClientServices.exe"),
            ("LeagueClient.exe", r"C:\Riot Games\League of Legends\LeagueClient.exe"),
            ("vgtray.exe", r"C:\Program Files\Riot Vanguard\vgtray.exe"),
        ]
        allowed, reason = rg.check_heavy_task_allowed(
            processes=procs,
            notification_state=rg.QUNS_ACCEPTS_NOTIFICATIONS,
        )
        self.assertTrue(allowed)
        self.assertEqual(reason, "")

    def test_pauses_during_fullscreen_video_or_game(self):
        procs = [("chrome.exe", r"C:\Program Files\Google\Chrome\Application\chrome.exe")]
        allowed_busy, reason_busy = rg.check_heavy_task_allowed(
            processes=procs,
            notification_state=rg.QUNS_BUSY,
        )
        self.assertFalse(allowed_busy)
        self.assertIn("全画面", reason_busy)

        allowed_d3d, reason_d3d = rg.check_heavy_task_allowed(
            processes=procs,
            notification_state=rg.QUNS_RUNNING_D3D_FULL_SCREEN,
        )
        self.assertFalse(allowed_d3d)
        self.assertIn("全画面", reason_d3d)

    def test_disable_guard_env_overrides(self):
        os.environ["DISABLE_RESOURCE_GUARD"] = "1"
        procs = [("League of Legends.exe", r"C:\Riot Games\League of Legends\Game\League of Legends.exe")]
        allowed, reason = rg.check_heavy_task_allowed(
            processes=procs,
            notification_state=rg.QUNS_BUSY,
        )
        self.assertTrue(allowed)
        self.assertEqual(reason, "")

    def test_ollama_payload_includes_thread_limit_and_keep_alive(self):
        payload = lfa.build_ollama_chat_payload("テスト字幕")
        self.assertEqual(payload["format"], "json")
        self.assertIs(payload["stream"], False)
        self.assertIn("keep_alive", payload)
        self.assertIn("options", payload)
        self.assertGreaterEqual(payload["options"]["num_thread"], 1)
        self.assertLessEqual(payload["options"]["num_thread"], 4)


if __name__ == "__main__":
    unittest.main()
