"""
Sovereign HUD - 05_PILOT AIコーチ共通ブリッジクライアント (pilot_coach_bridge.py)
=============================================================================
05_PILOT の /api/overlay/coach-bridge と通信し、以下を1本のパイプラインで接続する。
  1. 試合前〜試合中 (GET): 1試合1課題ミッション・次戦ルール・自分の悪癖Top3・あなたの対面メモ
  2. 試合終了後 (POST): 5分未満リメイクを除外し、自動振り返り(デス前15秒監査)＆ミッション自動更新を起動

UIスレッドを絶対にブロックしないよう、通信はすべてバックグラウンドスレッドで非同期実行し、
タイムアウトやネットワーク断が発生しても HUD 本体を落とさない安全設計とする。
"""

import logging
import threading
import time
from typing import Callable, Optional
import httpx

from v2_CORE.settings import settings

logger = logging.getLogger("SovereignHUD.PilotBridge")

REMAKE_SKIP_SEC = 300.0


def build_auth_headers(token: Optional[str]) -> dict:
    """Bearer 認証ヘッダーを組み立てる（トークン値はログ出力しない）。"""
    headers = {"Accept": "application/json", "Content-Type": "application/json"}
    if token and str(token).strip():
        headers["Authorization"] = f"Bearer {str(token).strip()}"
    return headers


def parse_coach_context_response(payload: object) -> dict:
    """GET /api/overlay/coach-bridge の応答を HUD 表示用の正規化辞書へ整形する。"""
    if not isinstance(payload, dict) or not payload.get("ok"):
        return {}

    mission_raw = payload.get("mission") if isinstance(payload.get("mission"), dict) else None
    rule_raw = payload.get("nextMatchRule") if isinstance(payload.get("nextMatchRule"), dict) else None
    weak_raw = payload.get("topWeaknesses") if isinstance(payload.get("topWeaknesses"), list) else []
    notes_raw = payload.get("matchupNotes") if isinstance(payload.get("matchupNotes"), list) else []
    trigger_raw = payload.get("knowledgeTrigger")
    meta_raw = payload.get("meta") if isinstance(payload.get("meta"), dict) else {}

    top_weaknesses = []
    for item in weak_raw[:3]:
        if isinstance(item, dict) and item.get("label"):
            top_weaknesses.append({
                "label": str(item["label"]),
                "count": int(item.get("count", 0) or 0),
                "weighted_score": float(item.get("weightedScore", 0.0) or 0.0),
            })

    matchup_notes = [str(n).strip() for n in notes_raw[:3] if isinstance(n, str) and str(n).strip()]

    return {
        "mission_line": str(mission_raw.get("summaryLine", "")).strip() if mission_raw else "",
        "mission_action": str(mission_raw.get("actionRule", "")).strip() if mission_raw else "",
        "next_rule_title": str(rule_raw.get("title", "")).strip() if rule_raw else "",
        "next_rule_text": str(rule_raw.get("actionRule", "")).strip() if rule_raw else "",
        "top_weaknesses": top_weaknesses,
        "matchup_notes": matchup_notes,
        "knowledge_trigger": str(trigger_raw).strip() if isinstance(trigger_raw, str) else "",
        "sample_match_count": int(meta_raw.get("sampleMatchCount", 0) or 0),
        "fetched_at": str(meta_raw.get("fetchedAt", "")),
    }


def format_postgame_toast_message(result: dict, my_champ: str, enemy_champ: str) -> str:
    """試合終了同期の結果からシステムトレイ通知用の短い日本語メッセージを生成する。"""
    if not isinstance(result, dict):
        return f"{my_champ} vs {enemy_champ} の試合後同期が完了しました。"
    if result.get("skipped"):
        return "5分未満のリメイク試合のため、自動振り返りをスキップしました。"
    if not result.get("ok"):
        return "05_PILOT との自動振り返り同期に接続できませんでした（次回手動同期可）。"

    parts = []
    review_sync = result.get("reviewSync") or {}
    analyzed_cnt = int(review_sync.get("analyzedCount", 0) or 0)
    if analyzed_cnt > 0:
        parts.append(f"振り返り {analyzed_cnt}戦を更新")

    mission_sync = result.get("missionSync") or {}
    evaluated = mission_sync.get("evaluated")
    if isinstance(evaluated, dict):
        status = evaluated.get("status")
        if status == "achieved":
            parts.append("1課題 達成！")
        elif status == "missed":
            parts.append("1課題 未達（次戦へ更新）")

    next_mission = mission_sync.get("mission")
    if isinstance(next_mission, dict) and next_mission.get("summaryLine"):
        parts.append(f"次戦課題: {next_mission['summaryLine']}")

    if not parts:
        if result.get("pending"):
            return "Riot戦績の反映待ちです。数分後に /coach で「今すぐ同期」できます。"
        return f"{my_champ} vs {enemy_champ} の自動チェックが完了しました。"

    return " / ".join(parts)


class PilotCoachBridge:
    def __init__(
        self,
        base_url: Optional[str] = None,
        token: Optional[str] = None,
        timeout_sec: float = 5.0,
    ):
        self.base_url = (base_url or settings.PILOT_BASE_URL or "https://ktm-pilot.vercel.app").rstrip("/")
        # proxy.ts は PILOT_SECRET_TOKEN または SUPABASE_SERVICE_ROLE_KEY を Bearer 許可している
        self.token = token if token is not None else (settings.PILOT_SECRET_TOKEN or settings.SUPABASE_KEY)
        self.timeout_sec = timeout_sec
        self._lock = threading.Lock()
        self._cache: dict[str, dict] = {}
        self._inflight: set[str] = set()

    def _endpoint(self) -> str:
        return f"{self.base_url}/api/overlay/coach-bridge"

    def fetch_coach_context_sync(
        self,
        my_champion: str,
        enemy_champion: str,
        riot_id: Optional[str] = None,
    ) -> dict:
        """同期的に GET /api/overlay/coach-bridge を呼び出す（テスト・バックグラウンドスレッド用）。"""
        if not self.token:
            return {}
        params = {"my": my_champion or "", "enemy": enemy_champion or ""}
        if riot_id and "#" in riot_id:
            params["riotId"] = riot_id
        try:
            res = httpx.get(
                self._endpoint(),
                params=params,
                headers=build_auth_headers(self.token),
                timeout=self.timeout_sec,
            )
            if res.status_code == 200:
                return parse_coach_context_response(res.json())
            logger.warning(f"coach-bridge GET 応答エラー: HTTP {res.status_code}")
        except Exception as e:
            logger.warning(f"coach-bridge GET 通信失敗: {e}")
        return {}

    def get_coach_context(
        self,
        my_champion: str,
        enemy_champion: str,
        riot_id: Optional[str] = None,
    ) -> dict:
        """
        UIスレッドから安全に呼べる非ブロッキング取得。
        キャッシュ済みなら即返却し、未取得なら裏スレッドで1回だけ取得を開始する。
        """
        cache_key = f"{my_champion}_vs_{enemy_champion}_{riot_id or ''}"
        with self._lock:
            if cache_key in self._cache:
                return self._cache[cache_key]
            if cache_key in self._inflight:
                return {}
            self._inflight.add(cache_key)

        def _worker():
            data = self.fetch_coach_context_sync(my_champion, enemy_champion, riot_id)
            with self._lock:
                self._cache[cache_key] = data
                self._inflight.discard(cache_key)

        threading.Thread(target=_worker, daemon=True).start()
        return {}

    def trigger_postgame_sync(
        self,
        my_champion: str,
        enemy_champion: str,
        game_time_sec: float,
        riot_id: Optional[str] = None,
        initial_delay_sec: float = 25.0,
        retry_delay_sec: float = 45.0,
        on_done: Optional[Callable[[dict], None]] = None,
    ) -> dict:
        """
        試合終了後の同期トリガーを実行する。
        5分未満リメイクは即スキップ。それ以外は Riot Match-V5 反映待ちを挟んで POST し、
        pending の場合のみ1回だけ再試行する。
        """
        if game_time_sec is not None and game_time_sec >= 0 and game_time_sec < REMAKE_SKIP_SEC:
            skipped = {"ok": True, "skipped": True, "reason": "remake"}
            if on_done:
                on_done(skipped)
            return skipped

        if not self.token:
            err = {"ok": False, "error": "認証トークン未設定"}
            if on_done:
                on_done(err)
            return err

        if initial_delay_sec > 0:
            time.sleep(initial_delay_sec)

        body = {
            "action": "postgame_sync",
            "myChampion": my_champion,
            "enemyChampion": enemy_champion,
            "gameTimeSec": float(game_time_sec or 0),
            "riotId": riot_id or "",
        }

        result: dict = {"ok": False}
        for attempt in range(2):
            try:
                res = httpx.post(
                    self._endpoint(),
                    json=body,
                    headers=build_auth_headers(self.token),
                    timeout=55.0,
                )
                if res.status_code == 200:
                    result = res.json() if isinstance(res.json(), dict) else {"ok": False}
                    if result.get("pending") and attempt == 0 and retry_delay_sec > 0:
                        time.sleep(retry_delay_sec)
                        continue
                    break
                logger.warning(f"coach-bridge POST 応答エラー: HTTP {res.status_code}")
                result = {"ok": False, "status": res.status_code}
                break
            except Exception as e:
                logger.warning(f"coach-bridge POST 通信失敗: {e}")
                result = {"ok": False, "error": str(e)}
                break

        if on_done:
            on_done(result)
        return result
