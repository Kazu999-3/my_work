#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
scripts/cloud_youtube_monitor.py
--------------------------------------------------------------------------------
YouTube新着巡回・起票スクリプト（完全クラウド対応）
PC常駐に依存せず、GitHub Actions や Cloudflare から実行可能。

【仕組み】
1. Supabase の youtube_channels (active=true) からチャンネル一覧を取得。
2. YouTube RSS フィード (https://www.youtube.com/feeds/videos.xml?channel_id={id})
   から各チャンネルの最新動画（最大15件）を軽量取得（yt-dlp不要・bot判定なし）。
3. 既に youtube_queue / personal_knowledge に存在する動画を除外し、新着のみを起票。
4. 新着は解析キューに積む（個別の通知は送らない。結果は通知ベル・健康診断で確認する）。
--------------------------------------------------------------------------------
"""

import os
import sys
import re
import json
import time
from datetime import datetime, timezone
import random
import urllib.request
import urllib.error
import xml.etree.ElementTree as ET
from pathlib import Path
from dotenv import load_dotenv

# Windows cp932対策
try:
    sys.stdout.reconfigure(encoding="utf-8")
    sys.stderr.reconfigure(encoding="utf-8")
except Exception:
    pass

ROOT_DIR = Path(__file__).resolve().parent.parent

for env_file in [ROOT_DIR / "04_PORTAL" / ".env.local", ROOT_DIR / "04_PORTAL" / ".env", ROOT_DIR / ".env"]:
    if env_file.exists():
        load_dotenv(env_file)
        break

SUPABASE_URL = (os.getenv("NEXT_PUBLIC_SUPABASE_URL") or os.getenv("SUPABASE_URL") or "").rstrip("/")
SUPABASE_KEY = (
    os.getenv("SUPABASE_SERVICE_ROLE_KEY")
    or os.getenv("SUPABASE_SERVICE_KEY")
    or os.getenv("SUPABASE_KEY")
    or ""
).strip()

if not SUPABASE_URL or not SUPABASE_KEY:
    sys.exit("❌ SupabaseのURLまたはキーが設定されていません。")

sys.path.append(str(ROOT_DIR / "scripts"))
from notify import notify, COLOR_INFO
from video_filter import is_blacklisted_title


RETRYABLE_HTTP_CODES = {429, 500, 502, 503, 504, 520, 521, 522, 523, 524}


def _sleep_with_jitter(base_sec: float, attempt: int) -> None:
    delay = base_sec * (2 ** attempt) + random.uniform(0.1, 0.7)
    time.sleep(delay)


def sb_request(method, path, body=None, prefer=None, headers_extra=None, max_retries=3):
    """Supabase REST API 呼び出し（一時的な5xx/52x・接続タイムアウト時は指数バックオフでリトライ）"""
    url = f"{SUPABASE_URL}/rest/v1/{path}"
    data = json.dumps(body).encode("utf-8") if body is not None else None

    for attempt in range(max_retries + 1):
        req = urllib.request.Request(url, method=method)
        req.add_header("apikey", SUPABASE_KEY)
        req.add_header("Authorization", f"Bearer {SUPABASE_KEY}")
        req.add_header("Content-Type", "application/json")
        if prefer:
            req.add_header("Prefer", prefer)
        if headers_extra:
            for k, v in headers_extra.items():
                req.add_header(k, v)
        try:
            with urllib.request.urlopen(req, data=data, timeout=30) as r:
                res = r.read().decode("utf-8")
                return json.loads(res) if res else None
        except urllib.error.HTTPError as e:
            err_msg = e.read().decode("utf-8", errors="replace")
            if e.code in RETRYABLE_HTTP_CODES and attempt < max_retries:
                print(
                    f"[Supabase HTTP {e.code}] {method} {path} リトライ ({attempt + 1}/{max_retries})",
                    file=sys.stderr,
                )
                _sleep_with_jitter(2.0, attempt)
                continue
            print(f"[Supabase HTTP {e.code}] {method} {path} -> {err_msg[:200]}", file=sys.stderr)
            raise
        except (urllib.error.URLError, TimeoutError, ConnectionError, OSError) as e:
            if attempt < max_retries:
                print(
                    f"[Supabase 接続エラー] {method} {path}: {e} リトライ ({attempt + 1}/{max_retries})",
                    file=sys.stderr,
                )
                _sleep_with_jitter(2.0, attempt)
                continue
            print(f"[Supabase Error] {e}", file=sys.stderr)
            raise


def fetch_existing_queue_ids() -> set:
    """youtube_queue の全 ID を Range ページング＋リトライ付きで取得する"""
    page_size = 1000
    offset = 0
    existing_ids = set()
    while True:
        rows = sb_request(
            "GET",
            "youtube_queue?select=id",
            headers_extra={
                "Range-Unit": "items",
                "Range": f"{offset}-{offset + page_size - 1}",
            },
        ) or []
        for r in rows:
            if "id" in r:
                existing_ids.add(r["id"])
        if len(rows) < page_size:
            break
        offset += page_size
    return existing_ids


def fetch_channel_videos_via_rss(channel_id, max_retries=2):
    """YouTube Atom RSSフィードから最新動画一覧を取得（一時エラー時は短いリトライ、失敗時は None を返す）"""
    rss_url = f"https://www.youtube.com/feeds/videos.xml?channel_id={channel_id}"
    headers = {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko)"
    }
    xml_data = None
    for attempt in range(max_retries + 1):
        req = urllib.request.Request(rss_url, headers=headers)
        try:
            with urllib.request.urlopen(req, timeout=15) as r:
                xml_data = r.read().decode("utf-8")
            break
        except urllib.error.HTTPError as e:
            if e.code in RETRYABLE_HTTP_CODES and attempt < max_retries:
                print(
                    f"  ⚠️ RSS取得 HTTP {e.code} (Channel: {channel_id}) リトライ ({attempt + 1}/{max_retries})",
                    file=sys.stderr,
                )
                _sleep_with_jitter(1.5, attempt)
                continue
            print(f"  ⚠️ RSS取得エラー HTTP {e.code} (Channel: {channel_id}): {e}", file=sys.stderr)
            return None
        except (urllib.error.URLError, TimeoutError, ConnectionError, OSError) as e:
            if attempt < max_retries:
                print(
                    f"  ⚠️ RSS接続エラー (Channel: {channel_id}): {e} リトライ ({attempt + 1}/{max_retries})",
                    file=sys.stderr,
                )
                _sleep_with_jitter(1.5, attempt)
                continue
            print(f"  ⚠️ RSS取得エラー (Channel: {channel_id}): {e}", file=sys.stderr)
            return None
        except Exception as e:
            print(f"  ⚠️ RSS取得エラー (Channel: {channel_id}): {e}", file=sys.stderr)
            return None

    try:
        root = ET.fromstring(xml_data)
        ns = {
            "atom": "http://www.w3.org/2005/Atom",
            "yt": "http://www.youtube.com/xml/schemas/2015",
            "media": "http://search.yahoo.com/mrss/"
        }
        channel_title = root.find("atom:title", ns)
        channel_name = channel_title.text.strip() if channel_title is not None else "Unknown Channel"

        videos = []
        for entry in root.findall("atom:entry", ns):
            vid_el = entry.find("yt:videoId", ns)
            title_el = entry.find("atom:title", ns)
            published_el = entry.find("atom:published", ns)
            if vid_el is not None and title_el is not None:
                vid = vid_el.text.strip()
                title = title_el.text.strip()
                pub = published_el.text.strip() if published_el is not None else ""
                videos.append({
                    "id": vid,
                    "title": title,
                    "channel_name": channel_name,
                    "url": f"https://www.youtube.com/watch?v={vid}",
                    "published_at": pub
                })
        return videos
    except Exception as e:
        print(f"  ⚠️ RSS解析エラー (Channel: {channel_id}): {e}", file=sys.stderr)
        return None


def run_monitor(dry_run=False):
    print("============================================================")
    print(" 📡 Sovereign OS YouTube 新着監視・自動起票 (Cloud Monitor)")
    print("============================================================")

    # 1. アクティブチャンネル取得
    channels = sb_request("GET", "youtube_channels?active=eq.true&select=id,name") or []
    print(f"▶ 監視対象チャンネル: {len(channels)} 件")

    # 2. 既存の youtube_queue の ID リストを全件取得（PostgRESTの1000件制限を回避＋リトライ対応）
    existing_ids = fetch_existing_queue_ids()

    new_videos = []
    failed_channels = []
    now_iso = datetime.now(timezone.utc).isoformat()

    for ch in channels:
        ch_id = ch["id"]
        ch_name = ch.get("name") or "Channel"
        print(f"  🔍 巡回中: {ch_name} ({ch_id})")
        videos = fetch_channel_videos_via_rss(ch_id)
        time.sleep(1)  # 礼儀正しい間隔

        if videos is None:
            failed_channels.append(f"{ch_name} ({ch_id})")
            continue

        for v in videos:
            vid = v["id"]
            title = v.get("title", "")
            if vid not in existing_ids:
                is_bad, bad_kw = is_blacklisted_title(title, allow_shorts=True)
                if is_bad:
                    print(f"    🚫 ブラックリスト除外 ({bad_kw}): {title[:45]}")
                    existing_ids.add(vid)
                    continue
                new_videos.append(v)
                existing_ids.add(vid)  # 同一実行内での重複防止

        # 最終巡回日時を更新
        if not dry_run:
            try:
                sb_request("PATCH", f"youtube_channels?id=eq.{ch_id}", {"last_fetched_at": now_iso})
            except Exception:
                pass

    if failed_channels:
        print(f"\n⚠️ RSS取得失敗チャンネル ({len(failed_channels)}/{len(channels)}件、警告のみで続行): {', '.join(failed_channels)}", file=sys.stderr)

    print(f"\n✨ 新着未起票の動画: {len(new_videos)} 件")
    if not new_videos:
        print("新規動画はありませんでした。すべて最新です。")
        return

    # 3. youtube_queue に pending として起票
    inserted = 0
    now_epoch = int(time.time())
    for v in new_videos:
        print(f"  ➕ 起票: [{v['channel_name']}] {v['title']} ({v['id']})")
        if not dry_run:
            payload = {
                "id": v["id"],
                "url": v["url"],
                "title": v["title"],
                "channel_name": v["channel_name"],
                "status": "pending",
                "priority": "medium",
                "retry_count": 0,
                "date_added": now_epoch
            }
            try:
                sb_request("POST", "youtube_queue", [payload], prefer="resolution=ignore-duplicates,return=minimal")
                inserted += 1
            except Exception as e:
                print(f"    ❌ 起票失敗 ({v['id']}): {e}", file=sys.stderr)

    if not dry_run and inserted > 0:
        lines = [
            f"**📺 {inserted}本の新着動画を解析キューに起票しました**",
            *[f"・[{v['channel_name']}] {v['title'][:40]}..." for v in new_videos[:5]]
        ]
        if len(new_videos) > 5:
            lines.append(f"  ... 他 {len(new_videos) - 5} 本")
        notify("📡 YouTube新着検知・起票完了", lines, color=COLOR_INFO, worker_name="cloud_youtube_monitor")

    print(f"\n============================================================")
    print(f" ✅ 巡回完了: {inserted} 件を起票しました (dry_run: {dry_run})")
    print(f"============================================================")


if __name__ == "__main__":
    import argparse
    parser = argparse.ArgumentParser(description="YouTube新着監視・起票スクリプト")
    parser.add_argument("--dry-run", action="store_true", help="DB書き込みを行わず新着一覧を表示")
    args = parser.parse_args()

    run_monitor(dry_run=args.dry_run)
