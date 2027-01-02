# -*- coding: utf-8 -*-
"""
update_lolalytics_meta.py - Lolalytics (Emerald+ Global Ranked 30日) のレーンメタデータを取得し、
05_PILOT/src/data/lolalytics_lane_meta.json と Supabase ktm_settings (lolalytics_lane_meta_stats) を更新する。
標準ライブラリのみで動作する。
"""
import json
import os
import re
import sys
import urllib.error
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
OUT_JSON_PATH = ROOT_DIR / "05_PILOT" / "src" / "data" / "lolalytics_lane_meta.json"

LOLALYTICS_TIER_URL = (
    "https://a1.lolalytics.com/mega/?ep=tier&v=1&patch=30&tier=emerald_plus&queue=ranked&region=all"
)

LANE_KEYS = {
    "top": "TOP",
    "jungle": "JG",
    "middle": "MID",
    "bottom": "ADC",
    "support": "SUP",
}


def fetch_json(url: str, timeout: int = 25) -> dict:
    req = urllib.request.Request(
        url,
        headers={
            "User-Agent": "Mozilla/5.0 (compatible; SovereignOS-Pilot/1.0)",
            "Accept": "application/json",
        },
    )
    with urllib.request.urlopen(req, timeout=timeout) as res:
        return json.loads(res.read().decode("utf-8"))


def build_ddragon_champ_map() -> dict[int, dict]:
    versions = fetch_json("https://ddragon.leagueoflegends.com/api/versions.json", timeout=15)
    latest_ver = versions[0]
    cdata = fetch_json(
        f"https://ddragon.leagueoflegends.com/cdn/{latest_ver}/data/ja_JP/champion.json",
        timeout=20,
    )
    by_key: dict[int, dict] = {}
    for c in (cdata.get("data") or {}).values():
        try:
            num_key = int(c["key"])
        except (KeyError, ValueError, TypeError):
            continue
        cid = c["id"]
        by_key[num_key] = {
            "id": cid,
            "name": c.get("name") or cid,
            "slug": re.sub(r"[^a-z0-9]", "", cid.lower()),
        }
    return by_key


def _rank_to_tier(rank: int) -> tuple[str, int]:
    if rank <= 3:
        return "OP", 0
    if rank <= 12:
        return "Tier 1", 1
    if rank <= 25:
        return "Tier 2", 2
    if rank <= 40:
        return "Tier 3", 3
    if rank <= 55:
        return "Tier 4", 4
    return "Tier 5", 5


def build_lolalytics_payload() -> dict:
    champ_map = build_ddragon_champ_map()
    lanes_out: dict[str, dict[str, dict]] = {v: {} for v in LANE_KEYS.values()}

    for l_key, out_lane in LANE_KEYS.items():
        raw = fetch_json(f"{LOLALYTICS_TIER_URL}&lane={l_key}", timeout=30)
        tier_blocks = raw.get("tier") or {}
        for block in tier_blocks.values():
            if not isinstance(block, dict):
                continue
            cid_map = ((block.get("lane") or {}).get(l_key) or {}).get("cid") or {}
            if not isinstance(cid_map, dict):
                continue
            for cid_str, info in cid_map.items():
                if not isinstance(info, dict):
                    continue
                try:
                    cid_num = int(cid_str)
                except ValueError:
                    continue
                champ = champ_map.get(cid_num)
                if not champ:
                    continue

                cid = champ["id"]
                rank = int(info.get("rank") or 999)
                wr = info.get("wr")
                pr = info.get("pr")
                br = info.get("br")
                games = info.get("n") or info.get("games")
                tier_label, tier_num = _rank_to_tier(rank)

                prev = lanes_out[out_lane].get(cid)
                if prev is not None and int(prev.get("rank") or 999) <= rank:
                    continue

                lanes_out[out_lane][cid] = {
                    "championName": champ["name"],
                    "championId": cid,
                    "slug": champ["slug"],
                    "winRate": round(float(wr), 2) if isinstance(wr, (int, float)) else None,
                    "pickRate": round(float(pr), 2) if isinstance(pr, (int, float)) else None,
                    "banRate": round(float(br), 2) if isinstance(br, (int, float)) else None,
                    "tier": tier_label,
                    "tierNum": tier_num,
                    "rank": rank,
                    "games": int(games) if isinstance(games, (int, float)) else None,
                    "isRip": False,
                }

    # 各レーンを rank 昇順でソート
    for out_lane in list(lanes_out.keys()):
        sorted_items = sorted(lanes_out[out_lane].items(), key=lambda kv: kv[1].get("rank") or 999)
        lanes_out[out_lane] = dict(sorted_items)

    total_entries = sum(len(v) for v in lanes_out.values())
    return {
        "source": "Lolalytics",
        "sourceUrl": "https://lolalytics.com/",
        "period": "Past 30 Days (Emerald+ Global Ranked)",
        "fetchedAt": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
        "patch": "30",
        "tier": "emerald_plus",
        "totalEntries": total_entries,
        "lanes": lanes_out,
    }


def upsert_supabase_setting(payload: dict) -> bool:
    sb_url = (os.environ.get("SUPABASE_URL") or os.environ.get("NEXT_PUBLIC_SUPABASE_URL") or "").strip().rstrip("/")
    sb_key = (
        os.environ.get("SUPABASE_SERVICE_ROLE_KEY")
        or os.environ.get("SUPABASE_SERVICE_KEY")
        or os.environ.get("SUPABASE_KEY")
        or ""
    ).strip()
    if not sb_url or not sb_key:
        print("ℹ️ SUPABASE 環境変数未設定のため ktm_settings 更新はスキップします")
        return False

    body = json.dumps(
        {
            "key": "lolalytics_lane_meta_stats",
            "value": payload,
            "updated_at": datetime.now(timezone.utc).isoformat(),
        },
        ensure_ascii=False,
    ).encode("utf-8")

    req = urllib.request.Request(
        f"{sb_url}/rest/v1/ktm_settings?on_conflict=key",
        data=body,
        method="POST",
        headers={
            "apikey": sb_key,
            "Authorization": f"Bearer {sb_key}",
            "Content-Type": "application/json",
            "Prefer": "resolution=merge-duplicates,return=minimal",
        },
    )
    with urllib.request.urlopen(req, timeout=20) as res:
        print(f"✅ Supabase ktm_settings (lolalytics_lane_meta_stats) 更新完了: HTTP {res.status}")
    return True


def main() -> int:
    payload = build_lolalytics_payload()
    if payload["totalEntries"] < 50:
        print(f"❌ 取得件数が少なすぎるため中断します: totalEntries={payload['totalEntries']}", file=sys.stderr)
        return 1

    OUT_JSON_PATH.parent.mkdir(parents=True, exist_ok=True)
    OUT_JSON_PATH.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"✅ {OUT_JSON_PATH} 更新完了 (totalEntries={payload['totalEntries']}, fetchedAt={payload['fetchedAt']})")

    try:
        upsert_supabase_setting(payload)
    except Exception as e:
        print(f"⚠️ Supabase 更新に失敗しましたが JSON 保存は完了しています: {e}", file=sys.stderr)

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
