"""
Sovereign HUD v3.0 - LCU チャンプセレクト読み取りクライアント (lcu_champ_select.py)
================================================================================
LoL クライアントのローカル LCU API (lockfile 経由) からチャンピオンピック画面
(`/lol-champ-select/v1/session`) を非破壊で読み取り、05_PILOT のドラフトアドバイスHUD
向けペイロードへ変換する。

規約準拠:
  - 読み取り専用 (GET のみ)。オートピック・自動バン・クライアント操作は一切行わない。
"""

import base64
import json
import os
from typing import Dict, List, Optional
import requests
import urllib3

urllib3.disable_warnings(urllib3.exceptions.InsecureRequestWarning)

DEFAULT_LOCKFILE_PATHS = [
    r"C:\Riot Games\League of Legends\lockfile",
    r"D:\Riot Games\League of Legends\lockfile",
    r"E:\Riot Games\League of Legends\lockfile",
]

POSITION_NORMALIZE_MAP = {
    "top": "TOP",
    "jungle": "JUNGLE",
    "middle": "MID",
    "mid": "MID",
    "bottom": "ADC",
    "adc": "ADC",
    "utility": "SUP",
    "support": "SUP",
}


class LcuChampSelectClient:
    def __init__(self, timeout: float = 0.8):
        self.timeout = timeout
        self.session = requests.Session()
        self.session.verify = False
        self._champ_key_map: Optional[Dict[int, str]] = None

    def _load_champion_key_map(self) -> Dict[int, str]:
        """DDragon の champion.json から 数値ID(key) -> 英語ID(id) マップを取得・キャッシュする。"""
        if self._champ_key_map is not None:
            return self._champ_key_map

        mapping: Dict[int, str] = {}
        try:
            v_res = requests.get("https://ddragon.leagueoflegends.com/api/versions.json", timeout=3.0)
            if v_res.status_code == 200:
                version = v_res.json()[0]
                c_res = requests.get(
                    f"https://ddragon.leagueoflegends.com/cdn/{version}/data/en_US/champion.json",
                    timeout=5.0,
                )
                if c_res.status_code == 200:
                    data = c_res.json().get("data") or {}
                    for info in data.values():
                        try:
                            mapping[int(info["key"])] = str(info["id"])
                        except Exception:
                            continue
        except Exception:
            pass

        self._champ_key_map = mapping
        return mapping

    def _read_lockfile(self) -> Optional[tuple[str, str]]:
        """LoL クライアントの lockfile から (port, password) を読み取る。"""
        candidates = list(DEFAULT_LOCKFILE_PATHS)
        env_path = os.environ.get("LOL_LOCKFILE_PATH", "").strip()
        if env_path:
            candidates.insert(0, env_path)

        for path in candidates:
            if not os.path.exists(path):
                continue
            try:
                with open(path, "r", encoding="utf-8", errors="ignore") as f:
                    parts = f.read().strip().split(":")
                if len(parts) >= 5:
                    return (parts[2], parts[3])
            except Exception:
                continue
        return None

    def fetch_champ_select_payload(self) -> dict:
        """現在のチャンプセレクト状態を取得して Web HUD 用ペイロードに変換する。"""
        creds = self._read_lockfile()
        if not creds:
            return {"inChampSelect": False}

        port, password = creds
        auth = base64.b64encode(f"riot:{password}".encode("utf-8")).decode("ascii")
        headers = {"Authorization": f"Basic {auth}"}

        try:
            r = self.session.get(
                f"https://127.0.0.1:{port}/lol-champ-select/v1/session",
                headers=headers,
                timeout=self.timeout,
            )
            if r.status_code != 200:
                return {"inChampSelect": False}
            raw = r.json()
        except Exception:
            return {"inChampSelect": False}

        return transform_lcu_session_to_payload(raw, self._load_champion_key_map())

    @staticmethod
    def get_mock_champ_select_payload() -> dict:
        """--mock-draft 用のテストペイロード"""
        return {
            "inChampSelect": True,
            "myRole": "JUNGLE",
            "allyChampions": ["Yasuo", "Jinx", "Thresh"],
            "enemyChampions": ["Ornn", "Sejuani", "Orianna"],
            "bannedChampions": ["Kindred"],
            "phase": "PLANNING",
        }


def transform_lcu_session_to_payload(raw: Optional[dict], champ_key_map: Dict[int, str]) -> dict:
    """LCU /lol-champ-select/v1/session JSON を Web HUD 向けペイロードへ変換する純粋関数。"""
    if not isinstance(raw, dict):
        return {"inChampSelect": False}

    my_team = raw.get("myTeam") or []
    their_team = raw.get("theirTeam") or []
    if not my_team and not their_team:
        return {"inChampSelect": False}

    local_cell_id = raw.get("localPlayerCellId")
    my_role = "JUNGLE"

    ally_champs: List[str] = []
    for p in my_team:
        if not isinstance(p, dict):
            continue
        if local_cell_id is not None and p.get("cellId") == local_cell_id:
            pos = str(p.get("assignedPosition") or "").lower()
            if pos in POSITION_NORMALIZE_MAP:
                my_role = POSITION_NORMALIZE_MAP[pos]
        cid = int(p.get("championId") or p.get("championPickIntent") or 0)
        if cid > 0:
            name = champ_key_map.get(cid)
            if name:
                ally_champs.append(name)

    enemy_champs: List[str] = []
    for p in their_team:
        if not isinstance(p, dict):
            continue
        cid = int(p.get("championId") or 0)
        if cid > 0:
            name = champ_key_map.get(cid)
            if name:
                enemy_champs.append(name)

    bans_obj = raw.get("bans") or {}
    banned_ids = list(bans_obj.get("myTeamBans") or []) + list(bans_obj.get("theirTeamBans") or [])
    banned_champs: List[str] = []
    for bid in banned_ids:
        try:
            cid = int(bid or 0)
        except Exception:
            cid = 0
        if cid > 0:
            name = champ_key_map.get(cid)
            if name and name not in banned_champs:
                banned_champs.append(name)

    phase = str((raw.get("timer") or {}).get("phase") or "")
    return {
        "inChampSelect": True,
        "myRole": my_role,
        "allyChampions": ally_champs,
        "enemyChampions": enemy_champs,
        "bannedChampions": banned_champs,
        "phase": phase,
    }
