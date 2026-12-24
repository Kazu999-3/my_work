#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""SPEC 59 §7: 既存記事 analysis_meta の role / champion 遡及補完。

判定（SPEC 59 §7.1）:
- champion: 記事 champion 列から写せる（推測ではない）。meta に有効値があれば
  上書きせず、列と食い違う場合は衝突として報告のみ。
- is_multi_champion: 欠落時のみ champion のカンマ区切り / タグから導出。
- role: 専用列が無く一括補完はできない。タグ完全一致（「ジャングル」「JG」等）が
  1種類だけの場合は候補として提示するが、既定では適用しない
  （--apply --include-tag-role の両方明示時のみ適用）。
  facts の category 分布・タイトル/本文キーワード・champion の主ロールからの
  推定はしない（ヒント件数の表示のみ）。

対象: review_status='approved' かつ analysis_meta.facts が1件以上あり、
      role が欠落/UNKNOWN、または champion が欠落/Unknown の記事。

使い方:
  python3 scripts/backfill_article_role_champion.py            # dry-run（既定）
  python3 scripts/backfill_article_role_champion.py --apply    # champion系のみ書き込み
  python3 scripts/backfill_article_role_champion.py --apply --include-tag-role
環境変数: SUPABASE_URL, SUPABASE_KEY（または SUPABASE_SERVICE_ROLE_KEY / SUPABASE_SERVICE_KEY）
"""
import argparse
import json
import os
import sys
import urllib.parse
import urllib.request

try:
    sys.stdout.reconfigure(encoding="utf-8")
except Exception:
    pass

VALID_ROLES = {"TOP", "JUNGLE", "MID", "ADC", "SUPPORT", "SUP"}

# タグ完全一致でのみ候補にする（「ジャングル対策」のような部分一致は話題の可能性があり除外）
TAG_ROLE_MAP = {
    "JUNGLE": "JUNGLE", "JG": "JUNGLE", "ジャングル": "JUNGLE",
    "TOP": "TOP", "トップ": "TOP",
    "MID": "MID", "ミッド": "MID",
    "ADC": "ADC",
    "SUPPORT": "SUPPORT", "SUP": "SUPPORT", "サポート": "SUPPORT",
}

ROLE_HINT_KEYWORDS = {
    "JUNGLE": ("ジャングル", "JG"),
    "TOP": ("トップレーン",),
    "MID": ("ミッドレーン",),
    "ADC": ("ADC",),
    "SUPPORT": ("サポート",),
}


def _env(*names):
    for n in names:
        v = os.environ.get(n)
        if v:
            return v
    return None


def _valid_champion(value):
    s = str(value or "").strip()
    return s if s and s.lower() != "unknown" else None


def _valid_role(value):
    s = str(value or "").strip().upper()
    return s if s in VALID_ROLES else None


def tag_role_candidate(tags):
    """タグ完全一致でロールが1種類だけ特定できれば (role, tag) を返す。"""
    found = {}
    for tag in tags or []:
        role = TAG_ROLE_MAP.get(str(tag).strip()) or TAG_ROLE_MAP.get(str(tag).strip().upper())
        if role:
            found[role] = str(tag).strip()
    if len(found) == 1:
        role, tag = next(iter(found.items()))
        return role, tag
    return None


def role_hints(article):
    """推定には使わない参考ヒント（category分布・タイトル/本文キーワード）。"""
    hints = []
    meta = article.get("analysis_meta") or {}
    facts = meta.get("facts") or []
    jungle_facts = sum(1 for f in facts if isinstance(f, dict) and f.get("category") == "jungle")
    if facts and jungle_facts * 2 > len(facts):
        hints.append(f"factsの過半数がjungleカテゴリ（{jungle_facts}/{len(facts)}）")
    text = f"{article.get('title') or ''}\n{article.get('content') or ''}"
    for role, keywords in ROLE_HINT_KEYWORDS.items():
        if any(k in text for k in keywords):
            hints.append(f"タイトル/本文に{role}系キーワード")
    return hints


def plan_backfill(article, include_tag_role=False):
    """1記事分の補完案を返す純粋関数。

    戻り値 dict:
      patch: analysis_meta へマージする項目（無ければ {}）
      proposals: [(項目, 値, 根拠)] 適用される補完
      tag_role: (role, tag) | None  タグ由来role候補（include_tag_role=False でも提示用に返す）
      conflicts: [str] 上書きしない食い違い
      unresolved: [str] 補完できない項目と理由
      fact_count: facts 件数
    """
    meta = article.get("analysis_meta") or {}
    facts = meta.get("facts") or []
    patch, proposals, conflicts, unresolved = {}, [], [], []

    # champion: meta 欠落/Unknown のときだけ列から写す
    meta_champion = _valid_champion(meta.get("champion"))
    column_champion = _valid_champion(article.get("champion"))
    effective_champion = meta_champion
    if not meta_champion and column_champion:
        patch["champion"] = column_champion
        patch["champion_source"] = "champion_column"
        proposals.append(("champion", column_champion, "記事champion列"))
        effective_champion = column_champion
    elif meta_champion and column_champion and meta_champion != column_champion:
        conflicts.append(
            f"champion食い違い: meta={meta_champion} / 列={column_champion}（上書きしない）")
    elif not meta_champion and not column_champion:
        unresolved.append("champion: meta・列とも Unknown/欠落")

    # is_multi_champion: 欠落時のみ導出
    if meta.get("is_multi_champion") is None and effective_champion:
        is_multi = ("," in effective_champion) or ("複数チャンピオン" in (article.get("tags") or []))
        patch["is_multi_champion"] = is_multi
        proposals.append(("is_multi_champion", is_multi, "champion表記/タグから導出"))

    # role: 有効値があれば触らない。無ければタグ候補の提示（適用は明示時のみ）
    tag_role = None
    if not _valid_role(meta.get("role")):
        tag_role = tag_role_candidate(article.get("tags"))
        if tag_role and include_tag_role:
            role, tag = tag_role
            patch["role"] = role
            patch["role_source"] = f"tag_exact:{tag}"
            proposals.append(("role", role, f"タグ完全一致「{tag}」"))
        elif tag_role:
            unresolved.append(
                f"role: タグ候補 {tag_role[0]}（「{tag_role[1]}」）あり。"
                "適用は --include-tag-role 明示時のみ")
        else:
            unresolved.append("role: 補完材料なし（再解析か新規分から積むか要判断）")

    return {
        "patch": patch,
        "proposals": proposals,
        "tag_role": tag_role,
        "conflicts": conflicts,
        "unresolved": unresolved,
        "fact_count": len(facts),
    }


def is_target(article):
    meta = article.get("analysis_meta") or {}
    if not (meta.get("facts") or []):
        return False
    return not _valid_role(meta.get("role")) or not _valid_champion(meta.get("champion"))


def sb(method, path, body=None, base_url=None, key=None):
    req = urllib.request.Request(
        f"{base_url}/rest/v1/{path}",
        data=json.dumps(body, ensure_ascii=False).encode("utf-8") if body is not None else None,
        method=method,
        headers={
            "apikey": key,
            "Authorization": f"Bearer {key}",
            "Content-Type": "application/json",
        },
    )
    with urllib.request.urlopen(req, timeout=60) as res:
        raw = res.read().decode("utf-8")
        return json.loads(raw) if raw else None


def main():
    ap = argparse.ArgumentParser(description="SPEC 59 §7 既存記事 role/champion 遡及補完（既定dry-run）")
    ap.add_argument("--apply", action="store_true", help="実際に書き込む（省略時はdry-run）")
    ap.add_argument("--include-tag-role", action="store_true",
                    help="タグ完全一致由来の role 候補も適用する（--apply と併用必須）")
    ap.add_argument("--limit", type=int, default=500, help="走査する承認済み記事の上限（既定500）")
    args = ap.parse_args()

    if args.include_tag_role and not args.apply:
        print("--include-tag-role は --apply と併用してください（dry-runでは候補表示のみ）",
              file=sys.stderr)
        return 2

    base_url = (_env("SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_URL") or "").rstrip("/")
    key = _env("SUPABASE_KEY", "SUPABASE_SERVICE_ROLE_KEY", "SUPABASE_SERVICE_KEY")
    if not base_url or not key:
        print("SUPABASE_URL / SUPABASE_KEY が未設定です", file=sys.stderr)
        return 1

    articles = []
    page = 200
    while len(articles) < args.limit:
        rows = sb(
            "GET",
            "personal_knowledge?review_status=eq.approved"
            "&select=id,title,champion,tags,analysis_meta"
            f"&order=id.desc&limit={min(page, args.limit - len(articles))}"
            f"&offset={len(articles)}",
            base_url=base_url, key=key,
        ) or []
        articles.extend(rows)
        if len(rows) < page:
            break

    targets = [a for a in articles if is_target(a)]
    mode = "APPLY" if args.apply else "DRY-RUN"
    print(f"[{mode}] 承認済み記事 {len(articles)}件走査 / 補完対象 {len(targets)}件")

    stats = {"champion_fill": 0, "tag_role_candidate": 0, "role_unresolved": 0,
             "role_unresolved_facts": 0, "conflicts": 0, "patched": 0}
    for article in targets:
        plan = plan_backfill(article, include_tag_role=args.include_tag_role)
        title = str(article.get("title") or "")[:50]
        print(f"- #{article['id']} {title}（facts {plan['fact_count']}件）")
        for field, value, basis in plan["proposals"]:
            print(f"    補完案: {field} = {value}（根拠: {basis}）")
            if field == "champion":
                stats["champion_fill"] += 1
        if plan["tag_role"] and not args.include_tag_role:
            stats["tag_role_candidate"] += 1
        for conflict in plan["conflicts"]:
            print(f"    衝突: {conflict}")
            stats["conflicts"] += 1
        for unresolved in plan["unresolved"]:
            print(f"    未解決: {unresolved}")
            if unresolved.startswith("role:"):
                stats["role_unresolved"] += 1
                stats["role_unresolved_facts"] += plan["fact_count"]
        hints = role_hints(article)
        if hints and any(u.startswith("role:") for u in plan["unresolved"]):
            print(f"    ヒント（推定には使わない）: {' / '.join(hints)}")
        if args.apply and plan["patch"]:
            merged = {**(article.get("analysis_meta") or {}), **plan["patch"]}
            sb("PATCH", f"personal_knowledge?id=eq.{urllib.parse.quote(str(article['id']))}",
               {"analysis_meta": merged}, base_url=base_url, key=key)
            stats["patched"] += 1

    print(
        f"集計: champion補完 {stats['champion_fill']}件 / "
        f"タグrole候補（未適用） {stats['tag_role_candidate']}件 / "
        f"role未解決 {stats['role_unresolved']}記事（影響fact {stats['role_unresolved_facts']}件） / "
        f"衝突 {stats['conflicts']}件 / 書き込み {stats['patched']}件")
    if not args.apply:
        print("dry-run のため書き込みは行っていません。適用は --apply 明示時。")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
