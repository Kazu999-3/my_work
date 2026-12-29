"""
Sovereign HUD v3.0 - Edge WebView2 透過・最前面・マウス貫通ランチャー (run_webview_hud.py)
========================================================================================
Windows 標準の Microsoft Edge WebView2 (pywebview) 上で 05_PILOT の React/Tailwind HUD を
フレームレス・最前面・完全透過・戦闘中マウス貫通（クリックスルー）で描画する次世代シェル。

特徴:
  1. ローカル npm run dev (3005) 不要でも、裏スレッドで 127.0.0.1:2999 を取得して
     本番 https://ktm-pilot.vercel.app/overlay?native=1 へ JS Bridge で 0ms 注入可能。
  2. Win32 API (WS_EX_LAYERED | WS_EX_TRANSPARENT) による戦闘中マウス貫通（誤クリックゼロ）。
  3. グローバルホットキー:
     - [F8] HUD 表示 / 非表示 トグル
     - [F9] マウス貫通 ON / OFF（設定ボタン操作モード）切替
"""

import argparse
import ctypes
import io
import json
import os
import sys
import threading
import time
import urllib.parse
from typing import Optional

# pythonw.exe (GUI/完全非表示モード) や cp932 環境での print() クラッシュ防止
if sys.stdout is None:
    sys.stdout = io.StringIO()
if sys.stderr is None:
    sys.stderr = sys.stdout
for _stream in (sys.stdout, sys.stderr):
    if hasattr(_stream, "reconfigure"):
        try:
            _stream.reconfigure(encoding="utf-8", errors="replace")
        except Exception:
            pass

sys.path.append(os.path.join(os.path.dirname(__file__), "..", "..", ".."))

from v2_CORE.settings import settings
from v2_CORE._LOL.overlay.lol_live_client import LiveClient
from v2_CORE._LOL.overlay.lcu_champ_select import LcuChampSelectClient

# Win32 ウィンドウスタイル定数
GWL_EXSTYLE = -20
WS_EX_LAYERED = 0x00080000
WS_EX_TRANSPARENT = 0x00000020
WS_EX_TOOLWINDOW = 0x00000080
HWND_TOPMOST = -1
SWP_NOSIZE = 0x0001
SWP_NOMOVE = 0x0002
SWP_NOACTIVATE = 0x0010
SWP_SHOWWINDOW = 0x0040
SW_HIDE = 0
SW_SHOWNOACTIVATE = 4
VK_F8 = 0x77
VK_F9 = 0x78
VK_F10 = 0x79


def compute_exstyle_for_clickthrough(current_style: int, clickthrough: bool) -> int:
    """マウス貫通（WS_EX_TRANSPARENT）を切り替えた拡張スタイル値を返す純粋関数。"""
    base = current_style | WS_EX_LAYERED | WS_EX_TOOLWINDOW
    if clickthrough:
        return base | WS_EX_TRANSPARENT
    return base & (~WS_EX_TRANSPARENT)


STEALTH_END_CONFIRM_COUNT = 5


def compute_stealth_transition(
    *,
    stealth: bool,
    visible: bool,
    was_in_game: bool,
    in_game: bool,
    consecutive_not_in_game: int,
) -> tuple[bool, bool, int, bool]:
    """
    --stealth モード時の自動表示・自動格納を判定する純粋関数。

    Returns:
        (next_visible, next_was_in_game, next_consecutive_not_in_game, visibility_changed)
    """
    if not stealth:
        return (visible, in_game, 0, False)

    if in_game:
        # 試合開始を検知した瞬間だけ自動で表示ON（試合中の手動F8非表示は尊重する）
        if not was_in_game and not visible:
            return (True, True, 0, True)
        return (visible, True, 0, False)

    # 非試合中: 試合中だった場合のみ5回連続の未検出で試合終了とみなして自動格納
    if was_in_game:
        next_count = consecutive_not_in_game + 1
        if next_count >= STEALTH_END_CONFIRM_COUNT:
            changed = visible is not False
            return (False, False, 0, changed)
        return (visible, True, next_count, False)

    return (visible, False, 0, False)


def transform_live_client_to_web_payload(raw_data: Optional[dict]) -> dict:
    """
    Riot Live Client Data API (127.0.0.1:2999) の生データを
    05_PILOT /overlay 画面の LiveGameData 型へ 100% 互換変換する純粋関数。
    """
    if not isinstance(raw_data, dict) or not raw_data.get("activePlayer"):
        return {"inGame": False}

    active_player = raw_data.get("activePlayer") or {}
    all_players = raw_data.get("allPlayers") or []
    events = (raw_data.get("events") or {}).get("Events") or []
    game_data = raw_data.get("gameData") or {}

    active_summoner = str(active_player.get("summonerName") or "")
    my_player = next(
        (p for p in all_players if p.get("summonerName") == active_summoner),
        all_players[0] if all_players else {},
    )
    my_team = my_player.get("team")
    my_pos = my_player.get("position")

    enemy_player = next(
        (
            p
            for p in all_players
            if p.get("team") != my_team
            and my_pos
            and my_pos != "NONE"
            and p.get("position") == my_pos
        ),
        next((p for p in all_players if p.get("team") != my_team), None),
    )

    enemy_riot_id = None
    if enemy_player:
        if enemy_player.get("riotId"):
            enemy_riot_id = str(enemy_player["riotId"])
        elif enemy_player.get("riotIdGameName") and enemy_player.get("riotIdTagLine"):
            enemy_riot_id = f"{enemy_player['riotIdGameName']}#{enemy_player['riotIdTagLine']}"
        elif "#" in str(enemy_player.get("summonerName") or ""):
            enemy_riot_id = str(enemy_player["summonerName"])

    my_scores = my_player.get("scores") or {}
    mapped_players = []
    for p in all_players:
        sc = p.get("scores") or {}
        raw_items = p.get("items") or []
        item_gold = 0
        item_ids = []
        for it in raw_items:
            if isinstance(it, dict) and it.get("itemID") is not None:
                item_ids.append(it.get("itemID"))
                try:
                    price = int(it.get("price") or 0)
                    count = max(1, int(it.get("count") or 1))
                    item_gold += price * count
                except Exception:
                    pass
        mapped_players.append({
            "championName": p.get("championName", "Unknown"),
            "summonerName": p.get("summonerName", ""),
            "team": p.get("team", "ORDER"),
            "position": p.get("position", "NONE"),
            "level": p.get("level", 1),
            "isDead": bool(p.get("isDead", False)),
            "kills": sc.get("kills", 0),
            "deaths": sc.get("deaths", 0),
            "assists": sc.get("assists", 0),
            "cs": sc.get("creepScore", 0),
            "items": item_ids,
            "itemGold": item_gold,
        })

    return {
        "inGame": True,
        "gameTimeSec": int(game_data.get("gameTime", 0) or 0),
        "activePlayer": {
            "championName": my_player.get("championName") or active_player.get("championName") or "Unknown",
            "summonerName": active_summoner,
            "level": active_player.get("level", 1),
            "currentGold": int(active_player.get("currentGold", 0) or 0),
            "kills": my_scores.get("kills", 0),
            "deaths": my_scores.get("deaths", 0),
            "assists": my_scores.get("assists", 0),
            "cs": my_scores.get("creepScore", 0),
            "wardScore": my_scores.get("wardScore", 0),
        },
        "enemyPlayer": {
            "championName": enemy_player.get("championName", "Unknown"),
            "summonerName": enemy_player.get("summonerName", ""),
            "position": enemy_player.get("position", "NONE"),
            "kills": (enemy_player.get("scores") or {}).get("kills", 0),
            "deaths": (enemy_player.get("scores") or {}).get("deaths", 0),
            "assists": (enemy_player.get("scores") or {}).get("assists", 0),
            "cs": (enemy_player.get("scores") or {}).get("creepScore", 0),
            "riotId": enemy_riot_id,
        } if enemy_player else None,
        "allPlayers": mapped_players,
        "recentEvents": events[-5:],
        "events": events,
    }


def _find_window_hwnd(title: str) -> int:
    try:
        return int(ctypes.windll.user32.FindWindowW(None, title))
    except Exception:
        return 0


def _apply_clickthrough(hwnd: int, clickthrough: bool) -> None:
    if not hwnd:
        return
    try:
        user32 = ctypes.windll.user32
        cur = user32.GetWindowLongW(hwnd, GWL_EXSTYLE)
        new_style = compute_exstyle_for_clickthrough(cur, clickthrough)
        user32.SetWindowLongW(hwnd, GWL_EXSTYLE, new_style)
    except Exception:
        pass


def _ensure_topmost(hwnd: int, visible: bool) -> None:
    """フォーカスを奪わずに最前面表示／非表示を安定制御する（F8後の即消え・裏回り防止）。"""
    if not hwnd:
        return
    try:
        user32 = ctypes.windll.user32
        if visible:
            user32.ShowWindow(hwnd, SW_SHOWNOACTIVATE)
            user32.SetWindowPos(
                hwnd,
                HWND_TOPMOST,
                0,
                0,
                0,
                0,
                SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_SHOWWINDOW,
            )
        else:
            user32.ShowWindow(hwnd, SW_HIDE)
    except Exception:
        pass


def main():
    parser = argparse.ArgumentParser(description="Sovereign HUD v3.0 (WebView2 透過ランチャー)")
    parser.add_argument(
        "--url",
        default="",
        help="表示先オーバーレイURL（省略時は PILOT_BASE_URL/overlay?native=1）",
    )
    parser.add_argument("--local", action="store_true", help="ローカル開発サーバー (http://localhost:3005/overlay?native=1) を開く")
    parser.add_argument("--mock", action="store_true", help="モック試合データを注入して表示テストを行う")
    parser.add_argument("--mock-draft", action="store_true", help="モックのピック画面データを注入してドラフトアドバイスを表示テストする")
    parser.add_argument("--stealth", action="store_true", help="試合外は非表示で常駐待機し、LoL試合開始を検知したら自動表示する")
    args = parser.parse_args()

    import webview

    if args.url:
        target_url = args.url
    elif args.local:
        target_url = "http://localhost:3005/overlay?native=1"
    else:
        base = (settings.PILOT_BASE_URL or "https://ktm-pilot.vercel.app").rstrip("/")
        token = (settings.PILOT_SECRET_TOKEN or "").strip()
        # 本番URLは ?token= でセッションCookieを自動発行してログイン不要で開く（#等の特殊文字をURLエンコード）
        encoded_token = urllib.parse.quote(token, safe="") if token else ""
        target_url = f"{base}/overlay?native=1" + (f"&token={encoded_token}" if encoded_token else "")

    window_title = "Sovereign HUD v3.0"
    user32 = ctypes.windll.user32
    screen_w = int(user32.GetSystemMetrics(0))
    screen_h = int(user32.GetSystemMetrics(1))

    win = webview.create_window(
        window_title,
        url=target_url,
        x=0,
        y=0,
        width=screen_w,
        height=screen_h,
        frameless=True,
        on_top=True,
        transparent=True,
        background_color="#000000",
    )

    initial_visible = (not args.stealth) or bool(args.mock) or bool(args.mock_draft)
    state = {
        "visible": initial_visible,
        "clickthrough": True,
        "running": True,
        "was_in_game": False,
        "consecutive_not_in_game": 0,
    }

    def _background_loop():
        # WebView2 ウィンドウ生成を待ってマウス貫通＆初期表示状態（stealth時は非表示）を適用
        hwnd = 0
        for _ in range(40):
            hwnd = _find_window_hwnd(window_title)
            if hwnd:
                _apply_clickthrough(hwnd, True)
                _ensure_topmost(hwnd, state["visible"])
                break
            time.sleep(0.2)

        live_client = LiveClient()
        lcu_client = LcuChampSelectClient()
        prev_f8 = False
        prev_f9 = False
        prev_f10 = False
        last_key_at = {"f8": 0.0, "f9": 0.0, "f10": 0.0}
        last_poll = 0.0
        last_topmost = 0.0

        while state["running"]:
            now = time.time()
            # グローバルホットキー監視 (F8: 表示切替 / F9: マウス貫通切替 / F10: 引き算⇔フル表示切替)
            f8_down = bool(user32.GetAsyncKeyState(VK_F8) & 0x8000)
            f9_down = bool(user32.GetAsyncKeyState(VK_F9) & 0x8000)
            f10_down = bool(user32.GetAsyncKeyState(VK_F10) & 0x8000)

            if f8_down and not prev_f8 and (now - last_key_at["f8"] >= 0.35):
                last_key_at["f8"] = now
                state["visible"] = not state["visible"]
                if not hwnd:
                    hwnd = _find_window_hwnd(window_title)
                _ensure_topmost(hwnd, state["visible"])
                if state["visible"]:
                    _apply_clickthrough(hwnd, state["clickthrough"])

            if f9_down and not prev_f9 and (now - last_key_at["f9"] >= 0.35):
                last_key_at["f9"] = now
                state["clickthrough"] = not state["clickthrough"]
                if not hwnd:
                    hwnd = _find_window_hwnd(window_title)
                _apply_clickthrough(hwnd, state["clickthrough"])
                try:
                    interactive = "false" if state["clickthrough"] else "true"
                    win.evaluate_js(f"window.__SOVEREIGN_SET_INTERACTIVE__ && window.__SOVEREIGN_SET_INTERACTIVE__({interactive});")
                except Exception:
                    pass

            if f10_down and not prev_f10 and (now - last_key_at["f10"] >= 0.35):
                last_key_at["f10"] = now
                try:
                    win.evaluate_js("window.__SOVEREIGN_TOGGLE_FOCUS_MODE__ && window.__SOVEREIGN_TOGGLE_FOCUS_MODE__();")
                except Exception:
                    pass

            prev_f8 = f8_down
            prev_f9 = f9_down
            prev_f10 = f10_down

            # 表示中は2秒ごとに最前面と貫通スタイルを再維持（別ウィンドウ操作で裏に回るのを防止）
            if state["visible"] and hwnd and (now - last_topmost >= 2.0):
                last_topmost = now
                _ensure_topmost(hwnd, True)
                _apply_clickthrough(hwnd, state["clickthrough"])

            # 1秒おきに Live Client Data (127.0.0.1:2999) ＆ LCU チャンプセレクトを裏取得して WebView2 へ注入
            if now - last_poll >= 1.0:
                last_poll = now
                raw = LiveClient.get_mock_game_data() if args.mock else live_client.fetch_all_game_data()
                payload = transform_live_client_to_web_payload(raw)
                in_game_now = bool(payload.get("inGame"))

                # 試合外は LCU からチャンピオンピック画面を検知してドラフトアドバイスへ送る
                if not in_game_now:
                    cs_payload = (
                        LcuChampSelectClient.get_mock_champ_select_payload()
                        if args.mock_draft
                        else lcu_client.fetch_champ_select_payload()
                    )
                else:
                    cs_payload = {"inChampSelect": False}
                in_draft_now = bool(cs_payload.get("inChampSelect"))

                # --stealth 時は試合開始またはチャンプセレクト開始で自動表示、両方終了で自動格納
                next_vis, next_was_in_game, next_cnt, vis_changed = compute_stealth_transition(
                    stealth=bool(args.stealth),
                    visible=state["visible"],
                    was_in_game=state["was_in_game"],
                    in_game=(in_game_now or in_draft_now),
                    consecutive_not_in_game=state["consecutive_not_in_game"],
                )
                state["visible"] = next_vis
                state["was_in_game"] = next_was_in_game
                state["consecutive_not_in_game"] = next_cnt
                if vis_changed:
                    if not hwnd:
                        hwnd = _find_window_hwnd(window_title)
                    _ensure_topmost(hwnd, state["visible"])
                    if state["visible"]:
                        _apply_clickthrough(hwnd, state["clickthrough"])

                js_payload = json.dumps(payload, ensure_ascii=False)
                js_cs_payload = json.dumps(cs_payload, ensure_ascii=False)
                try:
                    win.evaluate_js(
                        f"window.__SOVEREIGN_RECEIVE_LIVE_DATA__ && window.__SOVEREIGN_RECEIVE_LIVE_DATA__({js_payload});"
                        f"window.__SOVEREIGN_RECEIVE_CHAMP_SELECT__ && window.__SOVEREIGN_RECEIVE_CHAMP_SELECT__({js_cs_payload});"
                    )
                except Exception:
                    pass

            time.sleep(0.08)

    def _on_closed():
        state["running"] = False

    win.events.closed += _on_closed
    threading.Thread(target=_background_loop, daemon=True).start()

    print("=" * 65)
    print("👑 Sovereign HUD v3.0 (Edge WebView2 透過・マウス貫通ランチャー)")
    print("  [F8]  HUD 表示 / 非表示 トグル")
    print("  [F9]  マウス貫通 ON / OFF（設定ボタン操作モード）")
    print("  [F10] 引き算モード ⇔ フル表示モード 切替")
    print("=" * 65)
    webview.start(gui="edgechromium")


if __name__ == "__main__":
    main()
