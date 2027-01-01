#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""既存YouTube記事の優先順位付き小ロット再生成バッチ。

使い方:
  py scripts/batch_reanalyze_old_articles.py --dry-run --limit 10
  py scripts/batch_reanalyze_old_articles.py --status pending --days 60 --limit 5
  py scripts/batch_reanalyze_old_articles.py --status approved --champion LeeSin --limit 3
"""
import argparse
import json
import os
import subprocess
import sys
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path

try:
    sys.stdout.reconfigure(encoding="utf-8")
    sys.stderr.reconfigure(encoding="utf-8")
except Exception:
    pass

REPO_ROOT = Path(__file__).resolve().parent.parent
REANALYZE_SCRIPT = REPO_ROOT / "scripts" / "reanalyze_article.py"

EXCLUDED_TAGS = frozenset({"__DELETED__", "__SUPERSEDED__", "__AUTO_ARCHIVED__"})
NEW_PROMPT_VERSIONS = frozenset({"2stage-v5-coach-2027", "video-v2-facts-2027"})
NEW_MODELS = frozenset({"gemini-3.8-flash", "gemini-3.7-flash", "gemini-3-flash-preview"})


def _load_env():
    try:
        from dotenv import load_dotenv
        for env_path in (REPO_ROOT / "04_PORTAL" / ".env.local", REPO_ROOT / "04_PORTAL" / ".env", REPO_ROOT / ".env"):
            if env_path.exists():
                load_dotenv(env_path)
    except ImportError:
        pass


def _parse_iso_utc(raw):
    if not raw:
        return None
    try:
        dt = datetime.fromisoformat(str(raw).replace("Z", "+00:00"))
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt.astimezone(timezone.utc)
    except Exception:
        return None


def is_old_quality_article(row):
    """再生成対象の旧品質記事かを判定する。"""
    meta = (row or {}).get("analysis_meta") or {}
    pv = str(meta.get("prompt_version") or "").strip()
    model = str(meta.get("model") or "").strip()
    if pv in NEW_PROMPT_VERSIONS or model in NEW_MODELS:
        return False
    return True


def _priority_bucket(row):
    """優先度: 0=3.1-flash-lite, 1=video-v1, 2=その他旧世代。"""
    meta = (row or {}).get("analysis_meta") or {}
    if str(meta.get("model") or "").strip() == "gemini-3.1-flash-lite":
        return 0
    if str(meta.get("prompt_version") or "").strip() == "video-v1":
        return 1
    return 2


def select_reanalyze_candidates(
    rows,
    *,
    status="pending",
    days=60,
    champion=None,
    limit=10,
    now_utc=None,
):
    """Supabase行配列から再生成候補を優先度順・上限付きで抽出する純粋関数。"""
    now = now_utc or datetime.now(timezone.utc)
    cutoff = now - timedelta(days=days) if days and days > 0 else None
    champ_filter = (champion or "").strip().lower() or None

    # すでに再解析版が作られている元記事IDは除外
    already_reanalyzed = {
        r.get("reanalysis_of") for r in (rows or []) if r.get("reanalysis_of")
    }

    candidates = []
    for row in rows or []:
        rid = row.get("id")
        if rid in already_reanalyzed:
            continue
        tags = set(row.get("tags") or [])
        if tags & EXCLUDED_TAGS:
            continue
        r_status = str(row.get("review_status") or "").strip()
        if status != "all" and r_status != status:
            continue
        if r_status not in ("pending", "approved"):
            continue
        if not is_old_quality_article(row):
            continue
        if champ_filter:
            raw_champ = str(row.get("champion") or "").lower()
            if champ_filter not in [p.strip() for p in raw_champ.split(",")]:
                continue
        if cutoff is not None:
            dt = _parse_iso_utc(row.get("created_at"))
            if dt is not None and dt < cutoff:
                continue
        candidates.append(row)

    candidates.sort(key=lambda r: (_priority_bucket(r), -(int(r.get("id") or 0))))
    return candidates[: max(0, int(limit))]


def build_reanalyze_payload(row):
    """記事の世代に応じて reanalyze_article.py へ渡すJSONペイロードを作る。"""
    meta = (row or {}).get("analysis_meta") or {}
    pv = str(meta.get("prompt_version") or "").strip()
    rid = int(row["id"])
    if pv == "video-v1":
        return {
            "article_id": rid,
            "reason": "thin",
            "force_video": True,
            "clean_reanalyze": True,
        }
    return {
        "article_id": rid,
        "reason": "wrong",
        "refetch_transcript": True,
        "clean_reanalyze": True,
    }


def _fetch_youtube_rows(url, key, max_rows=5000):
    rows = []
    offset = 0
    while len(rows) < max_rows:
        batch_size = min(1000, max_rows - len(rows))
        path = (
            "personal_knowledge?source_url=ilike.*youtu*&parent_id=is.null"
            "&select=id,title,champion,review_status,analysis_meta,tags,reanalysis_of,created_at"
            f"&order=id.desc&limit={batch_size}&offset={offset}"
        )
        req = urllib.request.Request(
            f"{url}/rest/v1/{path}",
            headers={"apikey": key, "Authorization": f"Bearer {key}"},
        )
        with urllib.request.urlopen(req, timeout=30) as r:
            batch = json.loads(r.read().decode("utf-8"))
        if not batch:
            break
        rows.extend(batch)
        if len(batch) < batch_size:
            break
        offset += batch_size
    return rows


def main():
    parser = argparse.ArgumentParser(description="既存YouTube記事の優先順位付き再生成バッチ")
    parser.add_argument("--status", choices=("pending", "approved", "all"), default="pending")
    parser.add_argument("--days", type=int, default=60, help="直近N日以内のみ対象（0で全期間）")
    parser.add_argument("--limit", type=int, default=10, help="1回の最大処理件数")
    parser.add_argument("--champion", type=str, default=None, help="特定チャンピオンIDのみ対象")
    parser.add_argument("--timeout", type=int, default=240, help="1本あたりのタイムアウト秒数")
    parser.add_argument("--dry-run", action="store_true", help="対象確認のみ（再解析は実行しない）")
    args = parser.parse_args()

    _load_env()
    url = (os.environ.get("SUPABASE_URL") or os.environ.get("NEXT_PUBLIC_SUPABASE_URL") or "").rstrip("/")
    key = (
        os.environ.get("SUPABASE_SERVICE_KEY")
        or os.environ.get("SUPABASE_SERVICE_ROLE_KEY")
        or os.environ.get("SUPABASE_KEY")
        or ""
    ).strip()
    if not url or not key:
        print("❌ SUPABASE_URL / SUPABASE_KEY が未設定です", file=sys.stderr)
        return 1

    rows = _fetch_youtube_rows(url, key)
    targets = select_reanalyze_candidates(
        rows,
        status=args.status,
        days=args.days,
        champion=args.champion,
        limit=args.limit,
    )

    print(
        f"再生成候補: {len(targets)}件 "
        f"(status={args.status}, days={args.days}, champion={args.champion or 'ALL'}, limit={args.limit})"
    )
    for idx, row in enumerate(targets, start=1):
        meta = row.get("analysis_meta") or {}
        payload = build_reanalyze_payload(row)
        mode = "video-v2再解析" if payload.get("force_video") else "原文字幕再取得"
        print(
            f"  [{idx:02d}] #{row['id']} [{row.get('review_status')}] "
            f"champ={row.get('champion')} pv={meta.get('prompt_version')} "
            f"model={meta.get('model')} -> {mode} | {(row.get('title') or '')[:45]}"
        )

    if args.dry_run or not targets:
        return 0

    succeeded = 0
    skipped = 0
    failed = 0
    quota_stopped = False

    env = dict(os.environ)
    env["PYTHONUNBUFFERED"] = "1"
    for idx, row in enumerate(targets, start=1):
        payload_str = json.dumps(build_reanalyze_payload(row), ensure_ascii=False)
        print(f"\n▶ [{idx}/{len(targets)}] #{row['id']} 再解析開始...")
        try:
            proc = subprocess.run(
                [sys.executable, str(REANALYZE_SCRIPT), payload_str],
                capture_output=True,
                text=True,
                encoding="utf-8",
                errors="replace",
                timeout=args.timeout,
                env=env,
            )
            last_line = next(
                (ln for ln in reversed((proc.stdout or "").splitlines()) if ln.strip().startswith("{")),
                "",
            )
            result = json.loads(last_line) if last_line else {}
            if result.get("success"):
                succeeded += 1
                print(f"  ✅ {result.get('message')}")
            elif result.get("is_quota"):
                quota_stopped = True
                print(f"  ⏸ クォータ到達のため安全中断します: {result.get('message')}")
                break
            elif result.get("skipped"):
                skipped += 1
                print(f"  🚫 スキップ/退避: {result.get('message')}")
            else:
                failed += 1
                print(f"  ❌ 失敗: {result.get('message') or (proc.stderr or '')[:200]}")
        except subprocess.TimeoutExpired:
            failed += 1
            print(f"  ⏱ タイムアウト（{args.timeout}秒）: #{row['id']}")
        except Exception as e:
            failed += 1
            print(f"  ❌ 実行エラー: #{row['id']} - {e}")

    print(
        f"\n=== バッチ結果 === 成功: {succeeded} / スキップ退避: {skipped} / 失敗: {failed}"
        + (" / クォータ中断あり" if quota_stopped else "")
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
