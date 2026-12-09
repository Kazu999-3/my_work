#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
参考資料ライブラリ（reference_items）Supabase 直接 upsert ＆ 実DB照会スクリプト

SPEC 51（05_PILOT/docs/specs/51-yunika-reference-import.md）対応。
メンバー限定コンテンツ等を含むローカル JSON を、リポジトリやマイグレーション SQL に
埋め込まずに Supabase の `reference_items` テーブルへ直接 upsert する。

使い方:
  py -3 scripts/import_reference_items.py --summary
  py -3 scripts/import_reference_items.py --list [--group Y]
  py -3 scripts/import_reference_items.py --input path/to/items.json --dry-run
  py -3 scripts/import_reference_items.py --input path/to/items.json --expected-group Y
  py -3 scripts/import_reference_items.py --verify-group Y --expected-count 159
"""

import argparse
import datetime
import io
import json
import os
import re
import sys
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

# Windows コンソール文字化け（cp932）対策（二重ラップ防止）
if sys.platform == "win32":
    try:
        if getattr(sys.stdout, "encoding", "").lower() != "utf-8":
            sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding="utf-8", errors="replace")
        if getattr(sys.stderr, "encoding", "").lower() != "utf-8":
            sys.stderr = io.TextIOWrapper(sys.stderr.buffer, encoding="utf-8", errors="replace")
    except Exception:
        pass

REPO_ROOT = Path(__file__).resolve().parent.parent

# reference_items テーブルの受け入れカラム定義（マイグレーション 128 + 129 準拠）
ALLOWED_COLUMNS = (
    "code",
    "title",
    "author",
    "url",
    "category",
    "summary",
    "content",
    "has_fulltext",
    "source_group",
    "verdict",
    "target_project",
    "adoption_note",
    "metadata",
)
REQUIRED_COLUMNS = ("code", "title", "category", "source_group")


def load_supabase_credentials() -> Tuple[str, str]:
    """環境変数またはローカル .env ファイルから Supabase URL と Service Role Key を取得する。
    ※機密値は決して標準出力・エラー出力に表示しない。
    """
    url = os.environ.get("NEXT_PUBLIC_SUPABASE_URL") or os.environ.get("SUPABASE_URL")
    service_key = os.environ.get("SUPABASE_SERVICE_ROLE_KEY")

    env_candidates = [
        REPO_ROOT / "05_PILOT" / ".env.local",
        REPO_ROOT / "04_PORTAL" / ".env.local",
        REPO_ROOT / ".env",
    ]

    for env_path in env_candidates:
        if url and service_key:
            break
        if not env_path.exists():
            continue
        try:
            for raw_line in env_path.read_text(encoding="utf-8", errors="ignore").splitlines():
                line = raw_line.strip()
                if not line or line.startswith("#") or "=" not in line:
                    continue
                k, v = line.split("=", 1)
                k = k.strip()
                v = v.strip().strip('"').strip("'")
                if not url and k in ("NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_URL") and v:
                    url = v
                elif not service_key and k == "SUPABASE_SERVICE_ROLE_KEY" and v:
                    service_key = v
        except Exception:
            continue

    if not url or not service_key:
        raise RuntimeError(
            "Supabase 接続情報（NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY）が見つかりません。"
        )
    return url.rstrip("/"), service_key


def supabase_request(
    url: str,
    service_key: str,
    path_and_query: str,
    method: str = "GET",
    payload: Optional[Any] = None,
    extra_headers: Optional[Dict[str, str]] = None,
    timeout: int = 60,
) -> Tuple[int, Any, Dict[str, str]]:
    """Supabase PostgREST API へリクエストを送信する。"""
    full_url = f"{url}/rest/v1/{path_and_query.lstrip('/')}"
    headers = {
        "apikey": service_key,
        "Authorization": f"Bearer {service_key}",
        "Accept": "application/json",
    }
    data_bytes = None
    if payload is not None:
        data_bytes = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        headers["Content-Type"] = "application/json; charset=utf-8"
    if extra_headers:
        headers.update(extra_headers)

    req = urllib.request.Request(full_url, data=data_bytes, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            status = resp.status
            resp_headers = {k.lower(): v for k, v in resp.headers.items()}
            raw = resp.read().decode("utf-8", errors="replace")
            body = json.loads(raw) if raw.strip() else None
            return status, body, resp_headers
    except urllib.error.HTTPError as e:
        err_body = e.read().decode("utf-8", errors="replace")
        raise RuntimeError(f"Supabase API エラー (HTTP {e.code}): {err_body[:500]}") from None


def fetch_all_reference_items(
    url: str,
    service_key: str,
    select: str = "code,title,author,category,has_fulltext,source_group,verdict,target_project,adoption_note",
    source_group: Optional[str] = None,
    page_size: int = 500,
) -> List[Dict[str, Any]]:
    """reference_items をページングして全件取得する。"""
    results: List[Dict[str, Any]] = []
    offset = 0
    while True:
        params = [f"select={urllib.parse.quote(select, safe=',()')}", "order=code.asc"]
        if source_group:
            params.append(f"source_group=eq.{urllib.parse.quote(source_group)}")
        query = f"reference_items?{'&'.join(params)}"
        _, batch, _ = supabase_request(
            url,
            service_key,
            query,
            method="GET",
            extra_headers={"Range": f"{offset}-{offset + page_size - 1}"},
        )
        if not batch:
            break
        results.extend(batch)
        if len(batch) < page_size:
            break
        offset += page_size
    return results


def natural_code_key(code: str) -> Tuple[str, int, str]:
    """A1, A2, ..., A10, Y1, ..., Y159 の自然順ソートキー。"""
    m = re.match(r"^([A-Za-z]+)(\d+)$", code or "")
    if m:
        return (m.group(1), int(m.group(2)), code)
    return (code or "", 0, code or "")


def print_db_summary(url: str, service_key: str) -> None:
    """Supabase 実DBの reference_items 集計を表示する。"""
    items = fetch_all_reference_items(
        url,
        service_key,
        select="code,category,has_fulltext,source_group,verdict,target_project,metadata",
    )
    groups: Dict[str, int] = {}
    categories: Dict[str, int] = {}
    verdicts: Dict[str, int] = {}
    fulltext_count = 0
    non_empty_meta = 0

    for it in items:
        g = it.get("source_group") or "(NULL)"
        groups[g] = groups.get(g, 0) + 1
        c = it.get("category") or "(NULL)"
        categories[c] = categories.get(c, 0) + 1
        v = it.get("verdict") if it.get("verdict") is not None else "(NULL)"
        verdicts[v] = verdicts.get(v, 0) + 1
        if it.get("has_fulltext"):
            fulltext_count += 1
        if it.get("metadata"):
            non_empty_meta += 1

    print("=" * 70)
    print(f"📚 Supabase reference_items 実DB集計 (合計: {len(items)} 件)")
    group_str = ", ".join(f"{k}={v}" for k, v in sorted(groups.items()))
    print(f"  - グループ内訳: {group_str}")
    print(f"  - 全文ありフラグ: {fulltext_count} 件 / 要点のみ: {len(items) - fulltext_count} 件")
    print(f"  - metadata 非空レコード: {non_empty_meta} 件")
    print("  - カテゴリ内訳:")
    for c, cnt in sorted(categories.items(), key=lambda x: (-x[1], x[0])):
        print(f"    * {c}: {cnt} 件")
    print("  - 一次評価 (verdict) 内訳:")
    for v, cnt in sorted(verdicts.items(), key=lambda x: (-x[1], x[0])):
        print(f"    * {v}: {cnt} 件")
    print("=" * 70)


def print_db_list(url: str, service_key: str, group_filter: Optional[str] = None) -> None:
    """Supabase 実DBの reference_items 一覧を表示する（seed_reference_items.py --list 相当）。"""
    items = fetch_all_reference_items(url, service_key, source_group=group_filter)
    items.sort(key=lambda x: natural_code_key(x.get("code", "")))
    print(f"{'コード':<6} | {'群':<3} | {'カテゴリ':<14} | {'本文':<4} | {'判定':<8} | {'行き先':<14} | タイトル")
    print("-" * 105)
    for it in items:
        ft = "全文" if it.get("has_fulltext") else "要点"
        v = it.get("verdict") or "―"
        tp = it.get("target_project") or "―"
        title = (it.get("title") or "")[:40]
        print(
            f"{(it.get('code') or ''):<6} | {(it.get('source_group') or ''):<3} | "
            f"{(it.get('category') or ''):<12} | {ft:<4} | {v:<6} | {tp:<12} | {title}"
        )
    print(f"\n合計: {len(items)} 件")


def validate_and_prepare_records(
    raw_items: Any,
    expected_group: Optional[str] = None,
) -> List[Dict[str, Any]]:
    """JSON データを検証し、Supabase upsert 用のレコード配列へ整形する。"""
    if not isinstance(raw_items, list) or not raw_items:
        raise ValueError("投入JSONは1件以上のオブジェクト配列である必要があります。")

    seen_codes = set()
    now_iso = datetime.datetime.now(datetime.timezone.utc).isoformat()
    prepared: List[Dict[str, Any]] = []

    for idx, item in enumerate(raw_items):
        if not isinstance(item, dict):
            raise ValueError(f"インデックス {idx} がオブジェクトではありません。")
        for req_col in REQUIRED_COLUMNS:
            if not item.get(req_col):
                raise ValueError(f"インデックス {idx} に必須項目 '{req_col}' がありません。")

        code = str(item["code"]).strip()
        if code in seen_codes:
            raise ValueError(f"投入JSON内で code '{code}' が重複しています。")
        seen_codes.add(code)

        grp = str(item["source_group"]).strip()
        if expected_group and grp != expected_group:
            raise ValueError(
                f"code '{code}' の source_group が '{grp}' です（期待値: '{expected_group}'）。"
            )

        rec: Dict[str, Any] = {}
        for col in ALLOWED_COLUMNS:
            if col in item:
                rec[col] = item[col]
        rec["code"] = code
        rec["source_group"] = grp
        rec["has_fulltext"] = bool(item.get("has_fulltext", bool((item.get("content") or "").strip())))
        rec["updated_at"] = now_iso
        prepared.append(rec)

    return prepared


def upsert_items(
    url: str,
    service_key: str,
    input_path: Path,
    expected_group: Optional[str] = None,
    batch_size: int = 25,
    dry_run: bool = False,
) -> None:
    """ローカル JSON から reference_items へ code キーで直接 upsert する。"""
    if not input_path.exists():
        raise FileNotFoundError(f"投入JSONが見つかりません: {input_path}")

    raw_items = json.loads(input_path.read_text(encoding="utf-8"))
    records = validate_and_prepare_records(raw_items, expected_group=expected_group)

    # 既存コードを確認し、別グループのレコードを誤って上書きしないかガード
    existing = fetch_all_reference_items(url, service_key, select="code,source_group")
    existing_map = {it["code"]: it.get("source_group") for it in existing}

    conflicts_other_group = [
        r["code"]
        for r in records
        if r["code"] in existing_map and existing_map[r["code"]] != r["source_group"]
    ]
    if conflicts_other_group:
        raise RuntimeError(
            f"別グループの既存コードと衝突するため中断しました: {conflicts_other_group[:10]}"
        )

    new_count = sum(1 for r in records if r["code"] not in existing_map)
    update_count = len(records) - new_count
    empty_content = sum(1 for r in records if not (r.get("content") or "").strip())

    print(f"📄 読み込み完了: {input_path.name} ({len(records)} 件)")
    print(f"  - 新規追加予定: {new_count} 件 / 既存更新予定: {update_count} 件")
    print(f"  - 本文空レコード: {empty_content} 件")

    if dry_run:
        print("🧪 --dry-run 指定のため、DBへの書き込みは行わずに終了します。")
        return

    total = len(records)
    for start in range(0, total, batch_size):
        chunk = records[start : start + batch_size]
        supabase_request(
            url,
            service_key,
            "reference_items?on_conflict=code",
            method="POST",
            payload=chunk,
            extra_headers={"Prefer": "resolution=merge-duplicates,return=minimal"},
        )
        end = min(start + batch_size, total)
        print(f"  ✅ upsert 完了: {end}/{total} 件 ({chunk[0]['code']}〜{chunk[-1]['code']})")

    print(f"🎉 全 {total} 件の upsert が完了しました。")


def patch_evaluations(
    url: str,
    service_key: str,
    patch_path: Path,
    expected_group: Optional[str] = None,
    dry_run: bool = False,
) -> None:
    """ローカル JSON から既存レコードの verdict / target_project / adoption_note のみを部分更新する。
    ※本文(content)やタイトル等は一切変更しない。
    """
    if not patch_path.exists():
        raise FileNotFoundError(f"評価JSONが見つかりません: {patch_path}")

    items = json.loads(patch_path.read_text(encoding="utf-8"))
    if not isinstance(items, list) or not items:
        raise ValueError("評価JSONは1件以上のオブジェクト配列である必要があります。")

    existing = fetch_all_reference_items(url, service_key, select="code,source_group")
    existing_map = {it["code"]: it.get("source_group") for it in existing}

    missing_codes = [it.get("code") for it in items if it.get("code") not in existing_map]
    if missing_codes:
        raise RuntimeError(f"DBに存在しないコードが含まれているため中断しました: {missing_codes[:10]}")

    if expected_group:
        wrong_group = [
            it["code"] for it in items if existing_map.get(it["code"]) != expected_group
        ]
        if wrong_group:
            raise RuntimeError(
                f"期待グループ '{expected_group}' 以外のコードが含まれているため中断しました: {wrong_group[:10]}"
            )

    print(f"📄 評価パッチ読み込み完了: {patch_path.name} ({len(items)} 件)")
    if dry_run:
        print("🧪 --dry-run 指定のため、DBへの更新は行わずに終了します。")
        return

    now_iso = datetime.datetime.now(datetime.timezone.utc).isoformat()
    total = len(items)
    for idx, it in enumerate(items, start=1):
        code = str(it["code"]).strip()
        payload: Dict[str, Any] = {"updated_at": now_iso}
        for col in ("verdict", "target_project", "adoption_note"):
            if col in it:
                payload[col] = it[col]
        supabase_request(
            url,
            service_key,
            f"reference_items?code=eq.{urllib.parse.quote(code)}",
            method="PATCH",
            payload=payload,
            extra_headers={"Prefer": "return=minimal"},
        )
        if idx % 25 == 0 or idx == total:
            print(f"  ✅ 評価更新完了: {idx}/{total} 件 (最新: {code})")

    print(f"🎉 全 {total} 件の評価（verdict / target_project / adoption_note）更新が完了しました。")


def verify_group(
    url: str,
    service_key: str,
    group: str,
    expected_count: Optional[int] = None,
) -> bool:
    """指定グループの件数・連番・本文非空を実DBで検証する。"""
    # content 本文を含めて取得（チャンクサイズを抑えて安定取得）
    items = fetch_all_reference_items(
        url,
        service_key,
        select="code,title,source_group,has_fulltext,verdict,target_project,adoption_note,content",
        source_group=group,
        page_size=50,
    )
    items.sort(key=lambda x: natural_code_key(x.get("code", "")))
    codes = [it["code"] for it in items]
    empty_content_codes = [it["code"] for it in items if not (it.get("content") or "").strip()]
    total_chars = sum(len(it.get("content") or "") for it in items)

    ok = True
    print("=" * 70)
    print(f"🔍 グループ '{group}' 実DB検証結果")
    print(f"  - 取得件数: {len(items)} 件")
    if codes:
        print(f"  - コード範囲: {codes[0]} 〜 {codes[-1]}")
    print(f"  - 本文空件数: {len(empty_content_codes)} 件")
    print(f"  - 本文総文字数: {total_chars:,} 文字")

    if expected_count is not None:
        expected_codes = [f"{group}{i}" for i in range(1, expected_count + 1)]
        missing = [c for c in expected_codes if c not in set(codes)]
        extra = [c for c in codes if c not in set(expected_codes)]
        if len(items) != expected_count or missing or extra:
            ok = False
            print(f"  ❌ 件数・連番不一致: 期待={expected_count}, 不足={missing[:10]}, 余剰={extra[:10]}")
        else:
            print(f"  ✅ 連番完全一致: {group}1 〜 {group}{expected_count} ({expected_count} 件)")

    if empty_content_codes:
        ok = False
        print(f"  ❌ 本文空コードあり: {empty_content_codes[:10]}")
    else:
        print("  ✅ 全件で本文（content）非空を確認")
    print("=" * 70)
    return ok


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Supabase reference_items 直接 upsert ＆ 実DB照会スクリプト"
    )
    parser.add_argument("--input", type=str, help="投入用JSONファイルのパス")
    parser.add_argument("--patch-eval", type=str, help="評価(verdict/target_project/adoption_note)のみ更新するJSONのパス")
    parser.add_argument("--expected-group", type=str, help="想定する source_group（誤投入防止）")
    parser.add_argument("--batch-size", type=int, default=25, help="1リクエストあたりのupsert件数 (既定: 25)")
    parser.add_argument("--dry-run", action="store_true", help="DB書き込みを行わず事前確認のみ実行")
    parser.add_argument("--summary", action="store_true", help="実DBのグループ・カテゴリ・評価集計を表示")
    parser.add_argument("--list", action="store_true", help="実DBの全件一覧を表示")
    parser.add_argument("--group", type=str, help="--list 時のグループ絞り込み (例: Y)")
    parser.add_argument("--verify-group", type=str, help="指定グループの件数・本文非空を実DB検証")
    parser.add_argument("--expected-count", type=int, help="--verify-group 時の期待件数 (例: 159)")
    args = parser.parse_args()

    if not any([args.input, args.patch_eval, args.summary, args.list, args.verify_group]):
        parser.print_help()
        return 1

    try:
        url, service_key = load_supabase_credentials()
        if args.input:
            upsert_items(
                url,
                service_key,
                Path(args.input),
                expected_group=args.expected_group,
                batch_size=args.batch_size,
                dry_run=args.dry_run,
            )
        if args.patch_eval:
            patch_evaluations(
                url,
                service_key,
                Path(args.patch_eval),
                expected_group=args.expected_group,
                dry_run=args.dry_run,
            )
        if args.summary:
            print_db_summary(url, service_key)
        if args.list:
            print_db_list(url, service_key, group_filter=args.group)
        if args.verify_group:
            ok = verify_group(url, service_key, args.verify_group, args.expected_count)
            if not ok:
                return 2
        return 0
    except Exception as e:
        print(f"❌ エラー: {e}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
