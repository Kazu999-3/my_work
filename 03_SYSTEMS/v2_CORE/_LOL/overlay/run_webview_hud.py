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
from ctypes import wintypes
import io
import json
import os
import sys
import threading
import time
import urllib.parse
from datetime import datetime
from pathlib import Path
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
WS_EX_NOACTIVATE = 0x08000000
HWND_TOPMOST = -1
SWP_NOSIZE = 0x0001
SWP_NOMOVE = 0x0002
SWP_NOZORDER = 0x0004
SWP_NOACTIVATE = 0x0010
SWP_FRAMECHANGED = 0x0020
SWP_SHOWWINDOW = 0x0040
SW_HIDE = 0
SW_SHOWNOACTIVATE = 4
VK_F8 = 0x77
VK_F9 = 0x78
VK_F10 = 0x79

_USER32_CONFIGURED = False


class _POINT(ctypes.Structure):
    _fields_ = [("x", ctypes.c_long), ("y", ctypes.c_long)]


class _RECT(ctypes.Structure):
    _fields_ = [
        ("left", ctypes.c_long),
        ("top", ctypes.c_long),
        ("right", ctypes.c_long),
        ("bottom", ctypes.c_long),
    ]


def _get_user32():
    """64bit Windows で HWND / HWND_TOPMOST(-1) が切り捨てられないよう argtypes/restype を設定した user32 を返す。"""
    global _USER32_CONFIGURED
    user32 = ctypes.windll.user32
    if not _USER32_CONFIGURED:
        user32.FindWindowW.argtypes = [wintypes.LPCWSTR, wintypes.LPCWSTR]
        user32.FindWindowW.restype = wintypes.HWND
        user32.GetWindowLongW.argtypes = [wintypes.HWND, ctypes.c_int]
        user32.GetWindowLongW.restype = ctypes.c_long
        user32.SetWindowLongW.argtypes = [wintypes.HWND, ctypes.c_int, ctypes.c_long]
        user32.SetWindowLongW.restype = ctypes.c_long
        user32.IsWindowVisible.argtypes = [wintypes.HWND]
        user32.IsWindowVisible.restype = wintypes.BOOL
        user32.ShowWindow.argtypes = [wintypes.HWND, ctypes.c_int]
        user32.ShowWindow.restype = wintypes.BOOL
        user32.GetCursorPos.argtypes = [ctypes.POINTER(_POINT)]
        user32.GetCursorPos.restype = wintypes.BOOL
        user32.GetWindowRect.argtypes = [wintypes.HWND, ctypes.POINTER(_RECT)]
        user32.GetWindowRect.restype = wintypes.BOOL
        user32.SetWindowPos.argtypes = [
            wintypes.HWND,
            wintypes.HWND,
            ctypes.c_int,
            ctypes.c_int,
            ctypes.c_int,
            ctypes.c_int,
            wintypes.UINT,
        ]
        user32.SetWindowPos.restype = wintypes.BOOL
        _USER32_CONFIGURED = True
    return user32


def is_cursor_in_interactive_rects(
    cursor_x: int,
    cursor_y: int,
    win_rect: tuple[int, int, int, int],
    viewport_w: float,
    viewport_h: float,
    rects: list[dict],
    margin: float = 4.0,
) -> bool:
    """画面座標のカーソルが WebView2 内のクリック可能矩形（CSS座標）上にあるか判定する純粋関数。"""
    if not rects or viewport_w <= 0 or viewport_h <= 0:
        return False
    wl, wt, wr, wb = win_rect
    win_w = wr - wl
    win_h = wb - wt
    if win_w <= 0 or win_h <= 0:
        return False
    css_x = (cursor_x - wl) * (viewport_w / win_w)
    css_y = (cursor_y - wt) * (viewport_h / win_h)
    for r in rects:
        try:
            l = float(r.get("l", 0)) - margin
            t = float(r.get("t", 0)) - margin
            ri = float(r.get("r", 0)) + margin
            b = float(r.get("b", 0)) + margin
            if ri > l and b > t and l <= css_x <= ri and t <= css_y <= b:
                return True
        except Exception:
            continue
    return False


def compute_exstyle_for_clickthrough(current_style: int, clickthrough: bool) -> int:
    """マウス貫通（WS_EX_TRANSPARENT）を切り替えた拡張スタイル値を返す純粋関数。"""
    base = current_style | WS_EX_LAYERED | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE
    if clickthrough:
        return base | WS_EX_TRANSPARENT
    return base & (~WS_EX_TRANSPARENT)


STEALTH_END_CONFIRM_COUNT = 5
HUD_LOG_PATH = Path(__file__).resolve().parents[4] / "00_LOGS" / "webview_hud.log"
HUD_LOG_MAX_BYTES = 2 * 1024 * 1024  # 2MB超でローテート


def _write_hud_log(level: str, message: str) -> None:
    """透過HUD v3.0 の軽量診断ログを 00_LOGS/webview_hud.log へ追記する（トークン非記載）。"""
    try:
        HUD_LOG_PATH.parent.mkdir(parents=True, exist_ok=True)
        if HUD_LOG_PATH.exists() and HUD_LOG_PATH.stat().st_size >= HUD_LOG_MAX_BYTES:
            backup = HUD_LOG_PATH.with_name(HUD_LOG_PATH.name + ".1")
            if backup.exists():
                backup.unlink()
            HUD_LOG_PATH.rename(backup)
        ts = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
        with HUD_LOG_PATH.open("a", encoding="utf-8") as f:
            f.write(f"[{ts}] [{level}] {message}\n")
    except Exception:
        pass


def summarize_live_payload_for_log(payload: dict) -> str:
    """試合中ペイロードの健全性チェック用1行サマリーを生成する純粋関数。"""
    if not payload.get("inGame"):
        return "inGame=False"
    gsec = int(payload.get("gameTimeSec") or 0)
    mm, ss = divmod(max(0, gsec), 60)
    ap = payload.get("activePlayer") or {}
    ep = payload.get("enemyPlayer") or {}
    players = payload.get("allPlayers") or []
    events = payload.get("events") or []
    has_item_gold = sum(1 for p in players if int(p.get("itemGold") or 0) > 0)
    obj_events = sum(1 for e in events if e.get("EventName") in ("DragonKill", "BaronKill"))
    return (
        f"time={mm:02d}:{ss:02d} me={ap.get('championName','?')}(L{ap.get('level',1)} "
        f"{ap.get('kills',0)}/{ap.get('deaths',0)}/{ap.get('assists',0)} CS={ap.get('cs',0)} "
        f"G={ap.get('currentGold',0)} VS={ap.get('wardScore',0)}) "
        f"vs={ep.get('championName','?')} players={len(players)} itemGoldNonZero={has_item_gold} "
        f"events={len(events)} objKills={obj_events}"
    )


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
        spells = p.get("summonerSpells") or {}
        sp1 = (spells.get("summonerSpellOne") or {}).get("displayName") or ""
        sp2 = (spells.get("summonerSpellTwo") or {}).get("displayName") or ""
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
            "spell1": str(sp1),
            "spell2": str(sp2),
        })

    my_stats = active_player.get("championStats") or {}
    return {
        "inGame": True,
        "gameTimeSec": int(game_data.get("gameTime", 0) or 0),
        "activePlayer": {
            "championName": my_player.get("championName") or active_player.get("championName") or "Unknown",
            "summonerName": active_summoner,
            "level": active_player.get("level", 1),
            "currentGold": int(active_player.get("currentGold", 0) or 0),
            "currentHealth": int(round(my_stats.get("currentHealth"))) if isinstance(my_stats.get("currentHealth"), (int, float)) else None,
            "maxHealth": int(round(my_stats.get("maxHealth"))) if isinstance(my_stats.get("maxHealth"), (int, float)) else None,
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
        hwnd = _get_user32().FindWindowW(None, title)
        return int(hwnd) if hwnd else 0
    except Exception:
        return 0


def _apply_clickthrough(hwnd: int, clickthrough: bool) -> None:
    if not hwnd:
        return
    try:
        user32 = _get_user32()
        cur = user32.GetWindowLongW(hwnd, GWL_EXSTYLE)
        new_style = compute_exstyle_for_clickthrough(cur, clickthrough)
        user32.SetWindowLongW(hwnd, GWL_EXSTYLE, new_style)
        user32.SetWindowPos(
            hwnd,
            wintypes.HWND(0),
            0,
            0,
            0,
            0,
            SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE | SWP_FRAMECHANGED,
        )
    except Exception:
        pass


def _ensure_topmost(hwnd: int, visible: bool) -> bool:
    """フォーカスを奪わずに最前面表示／非表示を安定制御する（64bit HWND_TOPMOST 対応）。"""
    if not hwnd:
        return False
    try:
        user32 = _get_user32()
        if visible:
            if not user32.IsWindowVisible(hwnd):
                user32.ShowWindow(hwnd, SW_SHOWNOACTIVATE)
            ok = user32.SetWindowPos(
                hwnd,
                wintypes.HWND(HWND_TOPMOST),
                0,
                0,
                0,
                0,
                SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_SHOWWINDOW,
            )
            return bool(ok)
        else:
            user32.ShowWindow(hwnd, SW_HIDE)
            return True
    except Exception:
        return False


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

    safe_log_url = target_url.split("&token=")[0] + ("&token=***" if "&token=" in target_url else "")
    _write_hud_log(
        "INFO",
        f"HUD起動 url={safe_log_url} stealth={bool(args.stealth)} mock={bool(args.mock)} mock_draft={bool(args.mock_draft)}",
    )

    window_title = "Sovereign HUD v3.0"
    user32 = ctypes.windll.user32
    screen_w = int(user32.GetSystemMetrics(0))
    screen_h = int(user32.GetSystemMetrics(1))

    initial_visible = (not args.stealth) or bool(args.mock) or bool(args.mock_draft)
    state = {
        "visible": initial_visible,
        "clickthrough": True,
        "running": True,
        "was_in_game": False,
        "consecutive_not_in_game": 0,
        "interactive_rects": [],
        "viewport_w": float(screen_w),
        "viewport_h": float(screen_h),
    }

    class _HudNativeApi:
        def set_interactive_rects(self, payload: dict) -> bool:
            try:
                if isinstance(payload, dict):
                    rects = payload.get("rects")
                    if isinstance(rects, list):
                        state["interactive_rects"] = rects
                    vw = float(payload.get("vw") or 0)
                    vh = float(payload.get("vh") or 0)
                    if vw > 0 and vh > 0:
                        state["viewport_w"] = vw
                        state["viewport_h"] = vh
                return True
            except Exception:
                return False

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
        js_api=_HudNativeApi(),
    )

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
        last_effective_ct: Optional[bool] = None
        last_key_at = {"f8": 0.0, "f9": 0.0, "f10": 0.0}
        last_poll = 0.0
        last_topmost = 0.0
        pt = _POINT()
        wrect = _RECT()
        diag = {
            "in_game": False,
            "in_draft": False,
            "last_draft_sig": "",
            "last_snapshot_at": 0.0,
            "js_push_ok": 0,
            "js_push_err": 0,
            "last_game_summary": "",
        }

        while state["running"]:
            now = time.time()
            # グローバルホットキー監視 (F8: 表示切替 / F9: 手動貫通トグル / F10: 極細⇔右端ドック切替)
            f8_down = bool(user32.GetAsyncKeyState(VK_F8) & 0x8000)
            f9_down = bool(user32.GetAsyncKeyState(VK_F9) & 0x8000)
            f10_down = bool(user32.GetAsyncKeyState(VK_F10) & 0x8000)

            if f8_down and not prev_f8 and (now - last_key_at["f8"] >= 0.35):
                last_key_at["f8"] = now
                state["visible"] = not state["visible"]
                if not hwnd:
                    hwnd = _find_window_hwnd(window_title)
                _ensure_topmost(hwnd, state["visible"])
                last_effective_ct = None

            if f9_down and not prev_f9 and (now - last_key_at["f9"] >= 0.35):
                last_key_at["f9"] = now
                state["clickthrough"] = not state["clickthrough"]
                last_effective_ct = None

            if f10_down and not prev_f10 and (now - last_key_at["f10"] >= 0.35):
                last_key_at["f10"] = now
                try:
                    win.evaluate_js("window.__SOVEREIGN_TOGGLE_FOCUS_MODE__ && window.__SOVEREIGN_TOGGLE_FOCUS_MODE__();")
                except Exception:
                    pass

            prev_f8 = f8_down
            prev_f9 = f9_down
            prev_f10 = f10_down

            # ホバー自動クリック可（Porofessor/Blitz方式）：
            # カーソルがHUDパネル上にある時だけ自動で貫通OFF、ゲーム画面上では常に100%貫通
            if state["visible"]:
                if not hwnd:
                    hwnd = _find_window_hwnd(window_title)
                if hwnd:
                    hovered = False
                    if state["clickthrough"] and state["interactive_rects"]:
                        u32 = _get_user32()
                        if u32.GetCursorPos(ctypes.byref(pt)) and u32.GetWindowRect(hwnd, ctypes.byref(wrect)):
                            hovered = is_cursor_in_interactive_rects(
                                pt.x,
                                pt.y,
                                (wrect.left, wrect.top, wrect.right, wrect.bottom),
                                state["viewport_w"],
                                state["viewport_h"],
                                state["interactive_rects"],
                            )
                    effective_ct = False if (not state["clickthrough"] or hovered) else True
                    if effective_ct != last_effective_ct:
                        last_effective_ct = effective_ct
                        _apply_clickthrough(hwnd, effective_ct)
                        try:
                            interactive = "false" if effective_ct else "true"
                            win.evaluate_js(
                                f"window.__SOVEREIGN_SET_INTERACTIVE__ && window.__SOVEREIGN_SET_INTERACTIVE__({interactive});"
                            )
                        except Exception:
                            pass

            # 表示中は2秒ごとに最前面を再維持
            if state["visible"] and hwnd and (now - last_topmost >= 2.0):
                last_topmost = now
                _ensure_topmost(hwnd, True)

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
                    diag["js_push_ok"] += 1
                except Exception as exc:
                    diag["js_push_err"] += 1
                    if diag["js_push_err"] <= 5 or diag["js_push_err"] % 30 == 0:
                        _write_hud_log("WARN", f"JS注入エラー({diag['js_push_err']}回目): {exc}")

                # 診断ログ: チャンプセレクト状態変化
                if in_draft_now:
                    sig = f"role={cs_payload.get('myRole')} ally={len(cs_payload.get('allyChampions') or [])} enemy={len(cs_payload.get('enemyChampions') or [])} ban={len(cs_payload.get('bannedChampions') or [])}"
                    if not diag["in_draft"]:
                        diag["in_draft"] = True
                        diag["last_draft_sig"] = sig
                        _write_hud_log("INFO", f"ドラフト検知開始: {sig}")
                    elif sig != diag["last_draft_sig"]:
                        diag["last_draft_sig"] = sig
                        _write_hud_log("INFO", f"ドラフト更新: {sig}")
                elif diag["in_draft"]:
                    diag["in_draft"] = False
                    diag["last_draft_sig"] = ""
                    _write_hud_log("INFO", "ドラフト終了")

                # 診断ログ: 試合開始・60秒スナップショット・試合終了
                if in_game_now:
                    summary = summarize_live_payload_for_log(payload)
                    diag["last_game_summary"] = summary
                    if not diag["in_game"]:
                        diag["in_game"] = True
                        diag["last_snapshot_at"] = now
                        _write_hud_log("INFO", f"試合検知開始: {summary}")
                    elif now - diag["last_snapshot_at"] >= 60.0:
                        diag["last_snapshot_at"] = now
                        _write_hud_log(
                            "INFO",
                            f"試合中定期確認: {summary} jsOk={diag['js_push_ok']} jsErr={diag['js_push_err']}",
                        )
                elif diag["in_game"]:
                    diag["in_game"] = False
                    _write_hud_log(
                        "INFO",
                        f"試合終了: last=({diag['last_game_summary']}) jsOk={diag['js_push_ok']} jsErr={diag['js_push_err']}",
                    )

            time.sleep(0.04)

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
