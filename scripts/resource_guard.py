"""
リソースガード (Resource Guard)
================================================================================
ゲームプレイ中や動画の全画面視聴中に、裏ワーカー（Ollama / Whisper / 動画解析）が
CPU・GPU・VRAMを奪ってカクつきや音飛びを起こすのを防ぐ共通モジュール。

【動作方針】
- ゲーム起動中（LoL試合中・Steamゲーム等）または全画面メディア再生中:
    -> 重い裏タスクの新規着手を一時待機し、OllamaのVRAMを即解放する。
- 通常作業中（ウィンドウ表示でのYouTube視聴・ブラウジング等）:
    -> 実行は許可しつつ、スレッド数制限（既定: 論理コアの1/4・最大4）と
       Windowsプロセス優先度「通常以下 (BELOW_NORMAL)」で裏に徹する。
- Linux / GitHub Actions 環境では安全に no-op（常に許可）となる。
"""

from __future__ import annotations

import json
import os
import sys
import time
import urllib.request
from typing import Iterable, Optional

OLLAMA_BASE_URL = os.environ.get("OLLAMA_BASE_URL", "http://localhost:11434").rstrip("/")

# 既定のワーカー／Ollamaスレッド上限（16論理コア環境では 4 スレッド = 約25%上限）
def get_default_worker_threads() -> int:
    raw = os.environ.get("OLLAMA_NUM_THREAD") or os.environ.get("WORKER_CPU_THREADS")
    if raw:
        try:
            val = int(raw)
            if val >= 1:
                return val
        except ValueError:
            pass
    cores = os.cpu_count() or 8
    return min(4, max(2, cores // 4))


# 明確にゲーム本体とみなす実行ファイル名（小文字）
GAME_PROCESS_NAMES = frozenset({
    "league of legends.exe",
    "valorant-win64-shipping.exe",
    "r5apex.exe",
    "genshinimpact.exe",
    "starrail.exe",
    "zenlesszonezero.exe",
    "overwatch.exe",
    "cs2.exe",
    "dota2.exe",
    "eldenring.exe",
    "monsterhunterwilds.exe",
    "monsterhunterworld.exe",
    "monsterhunterrise.exe",
    "ffxiv_dx11.exe",
    "fortniteclient-win64-shipping.exe",
    "palworld-win64-shipping.exe",
    "streetfighter6.exe",
    "tekken 8.exe",
    "minecraft.windows.exe",
})

# フルパスにこれらを含むプロセスはゲーム本体とみなす（小文字）
GAME_PATH_MARKERS = (
    "\\steamapps\\common\\",
    "\\epic games\\",
)

# 上記パスに含まれていてもゲーム本体ではない常駐・ランチャー系（小文字）
GAME_PATH_EXCLUDES = frozenset({
    "crashreportclient.exe",
    "ue4prereqsetup_x64.exe",
    "steamwebhelper.exe",
    "steam.exe",
    "epicgameslauncher.exe",
    "vgtray.exe",
    "riotclientservices.exe",
    "leagueclient.exe",
    "leagueclientux.exe",
    "leagueclientuxrender.exe",
})

# Windows SHQueryUserNotificationState の定数
QUNS_NOT_PRESENT = 1
QUNS_BUSY = 2                  # 全画面アプリ・全画面動画再生など
QUNS_RUNNING_D3D_FULL_SCREEN = 3  # Direct3D 全画面ゲーム
QUNS_PRESENTATION_MODE = 4     # プレゼンモード
QUNS_ACCEPTS_NOTIFICATIONS = 5  # 通常状態

_last_unload_ts = 0.0


def _get_extra_game_names() -> set[str]:
    raw = os.environ.get("RESOURCE_GUARD_EXTRA_APPS", "")
    if not raw:
        return set()
    return {item.strip().lower() for item in raw.split(",") if item.strip()}


def list_running_process_paths_windows() -> list[tuple[str, str]]:
    """Windows API (Toolhelp32 + QueryFullProcessImageNameW) で稼働中プロセスの (exe名, フルパス) を軽量取得する。"""
    if sys.platform != "win32":
        return []
    import ctypes
    from ctypes import wintypes

    kernel32 = ctypes.windll.kernel32
    TH32CS_SNAPPROCESS = 0x00000002
    PROCESS_QUERY_LIMITED_INFORMATION = 0x1000
    INVALID_HANDLE_VALUE = ctypes.c_void_p(-1).value

    class PROCESSENTRY32W(ctypes.Structure):
        _fields_ = [
            ("dwSize", wintypes.DWORD),
            ("cntUsage", wintypes.DWORD),
            ("th32ProcessID", wintypes.DWORD),
            ("th32DefaultHeapID", ctypes.POINTER(wintypes.ULONG)),
            ("th32ModuleID", wintypes.DWORD),
            ("cntThreads", wintypes.DWORD),
            ("th32ParentProcessID", wintypes.DWORD),
            ("pcPriClassBase", wintypes.LONG),
            ("dwFlags", wintypes.DWORD),
            ("szExeFile", wintypes.WCHAR * 260),
        ]

    snap = kernel32.CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0)
    if snap == INVALID_HANDLE_VALUE:
        return []

    results: list[tuple[str, str]] = []
    try:
        entry = PROCESSENTRY32W()
        entry.dwSize = ctypes.sizeof(PROCESSENTRY32W)
        if not kernel32.Process32FirstW(snap, ctypes.byref(entry)):
            return results
        buf = ctypes.create_unicode_buffer(1024)
        while True:
            exe_name = entry.szExeFile
            full_path = ""
            pid = entry.th32ProcessID
            if pid > 4:
                hproc = kernel32.OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, False, pid)
                if hproc:
                    try:
                        size = wintypes.DWORD(len(buf))
                        if kernel32.QueryFullProcessImageNameW(hproc, 0, buf, ctypes.byref(size)):
                            full_path = buf.value
                    finally:
                        kernel32.CloseHandle(hproc)
            results.append((exe_name, full_path))
            if not kernel32.Process32NextW(snap, ctypes.byref(entry)):
                break
    finally:
        kernel32.CloseHandle(snap)
    return results


def detect_running_game(processes: Optional[Iterable[tuple[str, str]]] = None) -> Optional[str]:
    """稼働中プロセス一覧からゲーム本体を検知し、最初に見つかったプロセス名を返す。"""
    if processes is None:
        processes = list_running_process_paths_windows()

    extra_names = _get_extra_game_names()
    for exe_name, full_path in processes:
        name_l = (exe_name or "").lower()
        path_l = (full_path or "").lower()
        if not name_l or name_l in GAME_PATH_EXCLUDES:
            continue
        if name_l in GAME_PROCESS_NAMES or name_l in extra_names:
            return exe_name
        if path_l and any(marker in path_l for marker in GAME_PATH_MARKERS):
            return exe_name
    return None


def get_windows_user_notification_state() -> Optional[int]:
    """SHQueryUserNotificationState で全画面動画再生・全画面ゲーム状態を軽量取得する。"""
    if sys.platform != "win32":
        return None
    try:
        import ctypes
        from ctypes import wintypes

        shell32 = ctypes.windll.shell32
        state = wintypes.INT(0)
        hr = shell32.SHQueryUserNotificationState(ctypes.byref(state))
        if hr == 0:  # S_OK
            return int(state.value)
    except Exception:
        return None
    return None


def is_fullscreen_media_or_game(state: Optional[int] = None) -> tuple[bool, str]:
    """全画面ゲーム・全画面YouTube視聴などの専有状態かを判定する。"""
    if state is None:
        state = get_windows_user_notification_state()
    if state == QUNS_RUNNING_D3D_FULL_SCREEN:
        return True, "全画面D3Dアプリ/ゲーム実行中"
    if state == QUNS_BUSY:
        return True, "全画面アプリ/動画視聴中"
    if state == QUNS_PRESENTATION_MODE:
        return True, "プレゼンテーションモード中"
    return False, ""


def check_heavy_task_allowed(
    processes: Optional[Iterable[tuple[str, str]]] = None,
    notification_state: Optional[int] = None,
) -> tuple[bool, str]:
    """重い裏タスク（Ollama / Whisper / 動画解析）を今すぐ開始してよいか判定する。
    返り値: (許可フラグ, 待機理由メッセージ)
    """
    if os.environ.get("DISABLE_RESOURCE_GUARD", "0") in ("1", "true", "True"):
        return True, ""

    # テストで明示的に渡されていない場合、非Windows環境では常に許可
    if sys.platform != "win32" and processes is None and notification_state is None:
        return True, ""

    game_name = detect_running_game(processes=processes)
    if game_name:
        return False, f"ゲーム起動中 ({game_name})"

    if os.environ.get("RESOURCE_GUARD_PAUSE_FULLSCREEN", "1") not in ("0", "false", "False"):
        is_fs, fs_reason = is_fullscreen_media_or_game(state=notification_state)
        if is_fs:
            return False, fs_reason

    return True, ""


def unload_ollama_models(base_url: Optional[str] = None, min_interval_sec: float = 30.0) -> list[str]:
    """Ollama にロード中の全モデルへ keep_alive=0 を送り、VRAM を即座に解放する。"""
    global _last_unload_ts
    now = time.time()
    if min_interval_sec > 0 and (now - _last_unload_ts) < min_interval_sec:
        return []
    _last_unload_ts = now

    target_url = (base_url or OLLAMA_BASE_URL).rstrip("/")
    unloaded: list[str] = []
    try:
        req = urllib.request.Request(f"{target_url}/api/ps", method="GET")
        with urllib.request.urlopen(req, timeout=2) as res:
            data = json.loads(res.read().decode("utf-8"))
        models = data.get("models") or []
        for m in models:
            model_name = m.get("name") or m.get("model")
            if not model_name:
                continue
            payload = json.dumps({"model": model_name, "keep_alive": 0}).encode("utf-8")
            ureq = urllib.request.Request(
                f"{target_url}/api/generate",
                data=payload,
                headers={"Content-Type": "application/json"},
                method="POST",
            )
            try:
                with urllib.request.urlopen(ureq, timeout=5):
                    unloaded.append(model_name)
            except Exception:
                pass
    except Exception:
        return []
    return unloaded


def get_low_priority_creationflags(no_window: bool = True) -> int:
    """Windows サブプロセス起動用の低優先度フラグ（BELOW_NORMAL_PRIORITY_CLASS）を返す。"""
    if sys.platform != "win32":
        return 0
    BELOW_NORMAL_PRIORITY_CLASS = 0x00004000
    CREATE_NO_WINDOW = 0x08000000
    return BELOW_NORMAL_PRIORITY_CLASS | (CREATE_NO_WINDOW if no_window else 0)


if __name__ == "__main__":
    allowed, reason = check_heavy_task_allowed()
    print(f"allowed={allowed} reason={reason!r} default_threads={get_default_worker_threads()}")
