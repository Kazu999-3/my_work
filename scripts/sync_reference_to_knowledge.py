#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
reference_items → personal_knowledge 冪等同期スクリプト

Supabase の `reference_items` テーブルから指定グループ・判定（既定: Y群 × 取り込み候補）
を読み取り、Pilot の AI コーチ検索（personalKnowledgeSearch.ts）および /library 画面で
参照される `personal_knowledge` テーブルへ安全に同期する。

安全設計:
  1. review_status='approved' で投入し、承認待ちキュー（pending）を圧迫しない。
  2. created_at に元の記事投稿日を設定し、日次ダイジェスト爆撃や最新動画知見の押し出しを防ぐ。
  3. tags に 'reference:<CODE>' を付与して冪等同期・ロールバックを可能にする。
  4. 主力チャンプ記事は champion 正規名を付与し、旧ビルド誤提案防止の注記を冒頭に添える。

使い方:
  py -3 scripts/sync_reference_to_knowledge.py --group Y --verdict 取り込み候補 --dry-run
  py -3 scripts/sync_reference_to_knowledge.py --group Y --verdict 取り込み候補
  py -3 scripts/sync_reference_to_knowledge.py --verify --group Y
  py -3 scripts/sync_reference_to_knowledge.py --rollback --group Y
"""

import argparse
import io
import json
import re
import sys
import urllib.parse
from pathlib import Path
from typing import Any, Dict, List, Optional

# Windows cp932 対策（二重ラップ防止）
if sys.platform == "win32":
    try:
        if getattr(sys.stdout, "encoding", "").lower() != "utf-8":
            sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding="utf-8", errors="replace")
        if getattr(sys.stderr, "encoding", "").lower() != "utf-8":
            sys.stderr = io.TextIOWrapper(sys.stderr.buffer, encoding="utf-8", errors="replace")
    except Exception:
        pass

sys.path.insert(0, str(Path(__file__).resolve().parent))
import import_reference_items as ref_mod  # noqa: E402

# 主力チャンプ記事の公式 champion ID マッピング（DDragon ID 準拠）
CHAMPION_BY_CODE: Dict[str, str] = {
    "Y44": "Viego",
    "Y70": "Graves",
    "Y80": "Lillia",
    "Y98": "Nocturne",
    "Y122": "Khazix",
    "Y129": "MonkeyKing",
    "Y135": "Lillia",
}

ENV_2026_CODES = {"Y1", "Y13", "Y14", "Y20", "Y23", "Y26", "Y27"}

CHAMP_NOTE_PREFIX = (
    "> ※立ち回り・考え方参照用（ルーン・アイテム・数値は最新パッチ情報を優先してください）\n\n"
)
ENV_2026_NOTE_PREFIX = (
    "> ※2026年環境前提の解説（シーズン変更時は最新仕様を確認してください）\n\n"
)

# 掲示板など投稿日記載がないレコード用の基準過去日（当日ダイジェスト混入防止）
DEFAULT_BOARD_CREATED_AT = "2026-11-01T00:00:00+00:00"


def extract_published_iso(adoption_note: Optional[str]) -> str:
    """adoption_note 内の '投稿日YYYY-MM-DD' を ISO 8601 へ変換する。"""
    m = re.search(r"投稿日(\d{4}-\d{2}-\d{2})", adoption_note or "")
    if m:
        return f"{m.group(1)}T00:00:00+00:00"
    return DEFAULT_BOARD_CREATED_AT


def extract_theme_tag(adoption_note: Optional[str]) -> Optional[str]:
    """adoption_note 内の '[分類:<テーマ> / ...]' からテーマタグを抽出する。"""
    m = re.search(r"\[分類:([^/\]]+)", adoption_note or "")
    if m:
        return m.group(1).strip()
    return None


def fetch_reference_candidates(
    url: str,
    service_key: str,
    group: str,
    verdict: str,
) -> List[Dict[str, Any]]:
    """reference_items から同期対象レコードを全件取得する。"""
    results: List[Dict[str, Any]] = []
    offset = 0
    page_size = 50
    select = "code,title,author,url,category,summary,content,source_group,verdict,target_project,adoption_note"
    while True:
        query = (
            f"reference_items?select={urllib.parse.quote(select, safe=',')}"
            f"&source_group=eq.{urllib.parse.quote(group)}"
            f"&verdict=eq.{urllib.parse.quote(verdict)}"
            f"&order=code.asc"
        )
        _, batch, _ = ref_mod.supabase_request(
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
    results.sort(key=lambda x: ref_mod.natural_code_key(x.get("code", "")))
    return results


def fetch_existing_synced_knowledge(
    url: str,
    service_key: str,
    group: str,
) -> Dict[str, Dict[str, Any]]:
    """personal_knowledge から既に同期済みの reference:<group>* レコードを code キーで取得する。"""
    synced: Dict[str, Dict[str, Any]] = {}
    offset = 0
    page_size = 200
    prefix = f"reference:{group}"
    while True:
        # analysis_meta->>source_group = group で安全に絞り込み
        query = (
            f"personal_knowledge?select=id,title,champion,tags,created_at,review_status,analysis_meta"
            f"&analysis_meta->>source=eq.reference_items"
            f"&analysis_meta->>source_group=eq.{urllib.parse.quote(group)}"
            f"&order=id.asc"
        )
        _, batch, _ = ref_mod.supabase_request(
            url,
            service_key,
            query,
            method="GET",
            extra_headers={"Range": f"{offset}-{offset + page_size - 1}"},
        )
        if not batch:
            break
        for row in batch:
            meta = row.get("analysis_meta") or {}
            code = meta.get("reference_code")
            if not code:
                for t in row.get("tags") or []:
                    if isinstance(t, str) and t.startswith(prefix):
                        code = t[len("reference:") :]
                        break
            if code:
                synced[code] = row
        if len(batch) < page_size:
            break
        offset += page_size
    return synced


def build_knowledge_payload(item: Dict[str, Any]) -> Dict[str, Any]:
    """reference_items の 1 件を personal_knowledge 用レコードへ変換する。"""
    code = item["code"]
    content = (item.get("content") or "").strip()
    if code in CHAMPION_BY_CODE and not content.startswith(CHAMP_NOTE_PREFIX.strip()):
        content = CHAMP_NOTE_PREFIX + content
    elif code in ENV_2026_CODES and not content.startswith(ENV_2026_NOTE_PREFIX.strip()):
        content = ENV_2026_NOTE_PREFIX + content

    tags = ["LoL", "JG", "ゆにか", f"reference:{code}"]
    theme = extract_theme_tag(item.get("adoption_note"))
    if theme and theme not in tags:
        tags.append(theme)
    champ = CHAMPION_BY_CODE.get(code)
    if champ and champ not in tags:
        tags.append(champ)

    return {
        "title": item["title"].strip(),
        "content": content,
        "champion": champ,
        "source_url": item.get("url"),
        "author": item.get("author") or "ゆにか/Yunika",
        "genre": "LoL攻略",
        "tags": tags,
        "review_status": "approved",
        "is_atomic": False,
        "created_at": extract_published_iso(item.get("adoption_note")),
        "analysis_meta": {
            "source": "reference_items",
            "reference_code": code,
            "source_group": item.get("source_group"),
            "verdict": item.get("verdict"),
            "theme": theme,
        },
    }


def sync_items(
    url: str,
    service_key: str,
    group: str,
    verdict: str,
    dry_run: bool = False,
) -> None:
    """reference_items → personal_knowledge へ冪等同期する。"""
    candidates = fetch_reference_candidates(url, service_key, group, verdict)
    existing_map = fetch_existing_synced_knowledge(url, service_key, group)

    new_count = sum(1 for c in candidates if c["code"] not in existing_map)
    update_count = len(candidates) - new_count
    print(f"📚 同期対象 ({group}群 × verdict='{verdict}'): {len(candidates)} 件")
    print(f"  - 新規挿入予定: {new_count} 件 / 既存更新予定: {update_count} 件")

    if dry_run:
        print("🧪 --dry-run 指定のため、personal_knowledge への書き込みは行わずに終了します。")
        return

    total = len(candidates)
    inserted = 0
    updated = 0
    for idx, item in enumerate(candidates, start=1):
        code = item["code"]
        payload = build_knowledge_payload(item)

        if code in existing_map:
            row_id = existing_map[code]["id"]
            # 既存レコードのタイトルを変えずに安全に更新（衝突回避のため title は既存維持可）
            update_payload = dict(payload)
            update_payload["title"] = existing_map[code]["title"]
            ref_mod.supabase_request(
                url,
                service_key,
                f"personal_knowledge?id=eq.{row_id}",
                method="PATCH",
                payload=update_payload,
                extra_headers={"Prefer": "return=minimal"},
            )
            updated += 1
        else:
            try:
                ref_mod.supabase_request(
                    url,
                    service_key,
                    "personal_knowledge",
                    method="POST",
                    payload=payload,
                    extra_headers={"Prefer": "return=minimal"},
                )
            except RuntimeError as e:
                # タイトルユニーク制約 (23505) 衝突時は末尾に [Y<code>] を付与してリトライ
                if "23505" in str(e) or "personal_knowledge_title_key" in str(e):
                    payload["title"] = f"{payload['title']} [{code}]"
                    ref_mod.supabase_request(
                        url,
                        service_key,
                        "personal_knowledge",
                        method="POST",
                        payload=payload,
                        extra_headers={"Prefer": "return=minimal"},
                    )
                else:
                    raise
            inserted += 1

        if idx % 20 == 0 or idx == total:
            print(f"  ✅ 同期進捗: {idx}/{total} 件 (新規={inserted}, 更新={updated}, 最新={code})")

    print(f"🎉 同期完了: 新規 {inserted} 件 / 更新 {updated} 件 (合計 {total} 件)")


def verify_synced(url: str, service_key: str, group: str) -> None:
    """personal_knowledge に同期されたレコードの件数・状態・検索ヒットを検証する。"""
    synced = fetch_existing_synced_knowledge(url, service_key, group)
    champs = sorted(
        f"{code}:{row['champion']}"
        for code, row in synced.items()
        if row.get("champion")
    )
    approved_cnt = sum(1 for r in synced.values() if r.get("review_status") == "approved")
    today_cnt = sum(1 for r in synced.values() if str(r.get("created_at") or "").startswith("2026-12-09"))

    print("=" * 70)
    print(f"🔍 personal_knowledge 同期検証 ({group}群)")
    print(f"  - 同期済み件数: {len(synced)} 件")
    print(f"  - review_status='approved': {approved_cnt} 件")
    print(f"  - created_at が今日(2026-12-09)の件数: {today_cnt} 件 (0件なら日次ダイジェスト混入なし)")
    print(f"  - champion 設定済み ({len(champs)}件): {', '.join(champs)}")

    # 実クエリによる検索ヒット確認（カウンターガンク / Lillia）
    _, q1, _ = ref_mod.supabase_request(
        url,
        service_key,
        "personal_knowledge?select=id,title,author&title=ilike."
        + urllib.parse.quote("*カウンターガンク*")
        + "&author=eq."
        + urllib.parse.quote("ゆにか/Yunika"),
    )
    _, q2, _ = ref_mod.supabase_request(
        url,
        service_key,
        "personal_knowledge?select=id,title,champion&champion=eq.Lillia&author=eq."
        + urllib.parse.quote("ゆにか/Yunika"),
    )
    print(f"  - 実検索テスト('カウンターガンク'): {len(q1 or [])} 件ヒット")
    print(f"  - 実検索テスト(champion='Lillia'): {len(q2 or [])} 件ヒット")
    print("=" * 70)


def rollback_synced(url: str, service_key: str, group: str, dry_run: bool = False) -> None:
    """指定グループの同期済みレコードだけを personal_knowledge から削除する。"""
    synced = fetch_existing_synced_knowledge(url, service_key, group)
    print(f"🧹 ロールバック対象 ({group}群): {len(synced)} 件")
    if dry_run or not synced:
        return
    ref_mod.supabase_request(
        url,
        service_key,
        f"personal_knowledge?analysis_meta->>source=eq.reference_items"
        f"&analysis_meta->>source_group=eq.{urllib.parse.quote(group)}",
        method="DELETE",
        extra_headers={"Prefer": "return=minimal"},
    )
    print(f"✅ {len(synced)} 件を削除しました。")


def main() -> int:
    parser = argparse.ArgumentParser(
        description="reference_items → personal_knowledge 冪等同期スクリプト"
    )
    parser.add_argument("--group", type=str, default="Y", help="対象 source_group (既定: Y)")
    parser.add_argument("--verdict", type=str, default="取り込み候補", help="対象 verdict (既定: 取り込み候補)")
    parser.add_argument("--dry-run", action="store_true", help="DB書き込みせず件数確認のみ")
    parser.add_argument("--verify", action="store_true", help="同期済みレコードを実DB検証")
    parser.add_argument("--rollback", action="store_true", help="同期済みレコードを削除（ロールバック）")
    args = parser.parse_args()

    try:
        url, service_key = ref_mod.load_supabase_credentials()
        if args.rollback:
            rollback_synced(url, service_key, args.group, dry_run=args.dry_run)
        elif args.verify:
            verify_synced(url, service_key, args.group)
        else:
            sync_items(url, service_key, args.group, args.verdict, dry_run=args.dry_run)
            if not args.dry_run:
                verify_synced(url, service_key, args.group)
        return 0
    except Exception as e:
        print(f"❌ エラー: {e}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
