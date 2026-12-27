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

    bench_raw = payload.get("benchmark") if isinstance(payload.get("benchmark"), dict) else None
    benchmark = None
    if bench_raw:
        benchmark = {
            "tier": str(bench_raw.get("tier", "EMERALD IV")),
            "role": str(bench_raw.get("role", "JUNGLE")),
            "cs_per_min": bench_raw.get("csPerMin"),
            "vision_per_min": bench_raw.get("visionPerMin"),
            "deaths": bench_raw.get("deaths"),
        }

    tags_raw = payload.get("scouterTags") if isinstance(payload.get("scouterTags"), list) else []
    scouter_tags = []
    for t in tags_raw[:3]:
        if isinstance(t, dict) and t.get("label"):
            scouter_tags.append({
                "label": str(t["label"]),
                "tone": str(t.get("tone", "info")),
            })

    return {
        "mission_line": str(mission_raw.get("summaryLine", "")).strip() if mission_raw else "",
        "mission_action": str(mission_raw.get("actionRule", "")).strip() if mission_raw else "",
        "next_rule_title": str(rule_raw.get("title", "")).strip() if rule_raw else "",
        "next_rule_text": str(rule_raw.get("actionRule", "")).strip() if rule_raw else "",
        "top_weaknesses": top_weaknesses,
        "matchup_notes": matchup_notes,
        "knowledge_trigger": str(trigger_raw).strip() if isinstance(trigger_raw, str) else "",
        "benchmark": benchmark,
        "scouter_tags": scouter_tags,
        "sample_match_count": int(meta_raw.get("sampleMatchCount", 0) or 0),
        "fetched_at": str(meta_raw.get("fetchedAt", "")),
    }


def evaluate_pace_vs_benchmark(
    current_cs_per_min: float,
    current_vision_per_min: float,
    current_deaths: int,
    benchmark: Optional[dict],
) -> dict:
    """
    Mobalytics式: 現在の実測値と目標ランク基準(benchmark)を比較し、
    差分テキストと色コード(#22c55e 緑 / #facc15 黄 / #f87171 赤)を返す純粋関数。
    """
    if not isinstance(benchmark, dict):
        return {}
    tier = str(benchmark.get("tier") or "目標")
    parts = []
    statuses = []

    b_cs = benchmark.get("cs_per_min")
    if isinstance(b_cs, (int, float)) and b_cs > 0:
        diff = round(float(current_cs_per_min) - float(b_cs), 1)
        sign = "+" if diff >= 0 else ""
        parts.append(f"CS {current_cs_per_min:.1f}({sign}{diff:.1f})")
        statuses.append("good" if diff >= 0 else ("warn" if diff >= -0.6 else "bad"))

    b_vis = benchmark.get("vision_per_min")
    if isinstance(b_vis, (int, float)) and b_vis > 0:
        diff = round(float(current_vision_per_min) - float(b_vis), 2)
        sign = "+" if diff >= 0 else ""
        parts.append(f"視界 {current_vision_per_min:.2f}({sign}{diff:.2f})")
        statuses.append("good" if diff >= 0 else ("warn" if diff >= -0.15 else "bad"))

    b_deaths = benchmark.get("deaths")
    if isinstance(b_deaths, (int, float)) and b_deaths > 0:
        parts.append(f"D {int(current_deaths)}/{b_deaths:.1f}")
        statuses.append("good" if current_deaths <= b_deaths else "bad")

    if not parts:
        return {}

    if "bad" in statuses:
        color = "#f87171"
    elif "warn" in statuses:
        color = "#facc15"
    else:
        color = "#22c55e"

    return {
        "tier": tier,
        "summary": f"📊 {tier}比: " + " | ".join(parts),
        "color": color,
    }


YELLOW_TRINKET_ID = 3340
VISION_STALE_SEC = 180.0


def evaluate_trinket_and_vision_alerts(
    game_time_sec: float,
    my_level: int,
    is_jg: bool,
    my_items: list,
    last_vision_change_sec: float,
) -> dict:
    """
    Blitz式: トリンケット切替忘れ＆ワード置き忘れ（直近3分間視界スコア増加なし）を判定する純粋関数。
    """
    item_ids = set()
    for it in (my_items or []):
        if isinstance(it, dict):
            iid = it.get("itemID")
            if iid is not None:
                try:
                    item_ids.add(int(iid))
                except (TypeError, ValueError):
                    pass
        elif isinstance(it, int):
            item_ids.add(it)

    has_yellow_trinket = YELLOW_TRINKET_ID in item_ids

    trinket_swap_hint = ""
    if has_yellow_trinket:
        if is_jg and game_time_sec >= 240.0:
            trinket_swap_hint = "🔴 赤レンズ(オラクル)への切替を検討"
        elif (not is_jg) and my_level >= 9:
            trinket_swap_hint = "🔵 青/🔴 赤トリンケットへの切替を検討"

    vision_stale_sec = max(0.0, float(game_time_sec) - float(last_vision_change_sec))
    vision_stale_alert = ""
    if game_time_sec >= 210.0 and vision_stale_sec >= VISION_STALE_SEC:
        stale_min = int(vision_stale_sec // 60)
        vision_stale_alert = f"👁️ {stale_min}分間視界増加なし — トリンケット置き忘れ注意！"

    return {
        "has_yellow_trinket": has_yellow_trinket,
        "trinket_swap_hint": trinket_swap_hint,
        "vision_stale_alert": vision_stale_alert,
        "vision_stale_sec": int(vision_stale_sec),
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
