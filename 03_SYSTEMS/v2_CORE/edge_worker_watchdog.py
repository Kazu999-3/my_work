"""
Edge Worker Daemon Watchdog (サーキットブレーカー付き自動再起動ラッパー)

- edge_worker_daemon をフォアグラウンドで起動し、異常終了（exit != 0）時は 60秒待機して再起動する。
- 1時間以内に 3回連続で異常終了した場合はサーキットブレーカーを発動して停止し、Discord へ通知する。
- 正常終了（exit == 0、stop_edge_worker.bat による停止など）時は再起動せず終了する。
"""
import os
import subprocess
import sys
import time
from collections import deque
from pathlib import Path

WINDOW_SEC = 3600
MAX_CRASHES_IN_WINDOW = 3
RESTART_DELAY_SEC = 60


def _notify_circuit_breaker(crashes: int, last_code: int):
    try:
        scripts_dir = str(Path("d:/my_work/scripts"))
        if scripts_dir not in sys.path:
            sys.path.append(scripts_dir)
        from notify import notify, COLOR_WARN

        notify(
            "🚨 Edge Worker Daemon 停止（サーキットブレーカー発動）",
            [
                f"1時間以内に {crashes}回連続で異常終了したため、自動再起動を停止しました（最終終了コード: {last_code}）。",
                "ログを確認してください: `03_SYSTEMS/logs/edge_worker.log`",
            ],
            color=COLOR_WARN,
            worker_name="edge_worker_watchdog",
            status="error",
            skip_discord=False,
        )
    except Exception as e:
        print(f"[Watchdog] Discord 通知失敗: {e}", file=sys.stderr)


def run_watchdog():
    crash_timestamps: deque[float] = deque()
    cmd = [sys.executable, "-m", "v2_CORE.edge_worker_daemon"]

    while True:
        started_at = time.time()
        print(f"[Watchdog] EdgeWorkerDaemon を起動します: {' '.join(cmd)}", flush=True)
        proc = subprocess.run(cmd, cwd="d:/my_work/03_SYSTEMS")
        code = proc.returncode

        if code == 0:
            print("[Watchdog] EdgeWorkerDaemon が正常終了したため Watchdog も終了します。", flush=True)
            break

        now = time.time()
        # 1時間以上安定稼働していた後の終了ならクラッシュ履歴をリセット
        if now - started_at > WINDOW_SEC:
            crash_timestamps.clear()

        crash_timestamps.append(now)
        while crash_timestamps and now - crash_timestamps[0] > WINDOW_SEC:
            crash_timestamps.popleft()

        print(
            f"[Watchdog] ⚠️ EdgeWorkerDaemon が異常終了しました (code={code}, 直近1hクラッシュ={len(crash_timestamps)}/{MAX_CRASHES_IN_WINDOW})",
            file=sys.stderr,
            flush=True,
        )

        if len(crash_timestamps) >= MAX_CRASHES_IN_WINDOW:
            print("[Watchdog] 🛑 サーキットブレーカー発動: 再起動を停止します。", file=sys.stderr, flush=True)
            _notify_circuit_breaker(len(crash_timestamps), code)
            sys.exit(code)

        time.sleep(RESTART_DELAY_SEC)


if __name__ == "__main__":
    run_watchdog()
