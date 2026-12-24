#!/usr/bin/env python3
"""SPEC 57 Phase 3a-2: personal_knowledge.analysis_meta.facts → knowledge_cards 取り込み。

- 承認済み記事（review_status='approved'）のみ対象
- 決定的ID kc_<knowledge_id>_<fact_index> で冪等
- 既存カードの metrics / status は上書きしない（新規は insert、既存は本文系のみ PATCH）
- 語彙外 situation_tag / チャンピオン正規化失敗 / 逃げ言葉 / role不明 は取り込まない
- uncertain fact は status='demoted' で開始（2026-12-24 決定）
- 日次バッチ（knowledge-auto-approve.yml）に相乗り。新規cronは作らない
- SPEC 59: analysis_meta.role/champion 前提。subject欠落時は単一チャンプ記事のみ
  記事championへフォールバック。スキップ理由の内訳と変換0件警告を標準出力に出す

使い方: python3 scripts/ingest_knowledge_cards.py [--dry-run] [--limit N]
環境変数: SUPABASE_URL, SUPABASE_KEY（または SUPABASE_SERVICE_ROLE_KEY / SUPABASE_SERVICE_KEY）
"""
import argparse
import json
import os
import re
import sys
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

try:
    sys.stdout.reconfigure(encoding="utf-8")
except Exception:
    pass

_root = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(_root / "03_SYSTEMS" / "v2_CORE" / "_LOL"))
sys.path.insert(0, str(_root / "scripts"))

from champ_id_normalizer import is_roster_available, resolve_roster_champion  # noqa: E402
from article_pipeline import FORBIDDEN_VAGUE_PHRASES, SITUATION_TAGS  # noqa: E402

# Python側カテゴリ（9種）→ KnowledgeCardカテゴリ（TS側3種）の決定的マッピング
CATEGORY_MAP = {
    "build": "build",
    "matchup": "matchup",
    "skill": "decision_reason",
    "laning": "decision_reason",
    "jungle": "decision_reason",
    "objective": "decision_reason",
    "macro": "decision_reason",
    "teamfight": "decision_reason",
    "mindset": "decision_reason",
}
ROLE_MAP = {"TOP": "TOP", "JUNGLE": "JUNGLE", "MID": "MID", "ADC": "ADC",
            "SUPPORT": "SUP", "SUP": "SUP"}


def _env(*names):
    for n in names:
        v = os.environ.get(n)
        if v:
            return v
    return None


SUPABASE_URL = (_env("SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_URL") or "").rstrip("/")
SUPABASE_KEY = _env("SUPABASE_KEY", "SUPABASE_SERVICE_ROLE_KEY", "SUPABASE_SERVICE_KEY")


def sb(method, path, body=None, prefer=None):
    req = urllib.request.Request(
        f"{SUPABASE_URL}/rest/v1/{path}",
        data=json.dumps(body, ensure_ascii=False).encode("utf-8") if body is not None else None,
        method=method,
        headers={
            "apikey": SUPABASE_KEY,
            "Authorization": f"Bearer {SUPABASE_KEY}",
            "Content-Type": "application/json",
            **({"Prefer": prefer} if prefer else {}),
        },
    )
    with urllib.request.urlopen(req, timeout=60) as res:
        raw = res.read().decode("utf-8")
        return json.loads(raw) if raw else None


def _ts_seconds(ts):
    if not ts:
        return None
    m = re.fullmatch(r"(?:(\d+):)?(\d{1,2}):(\d{2})", str(ts).strip())
    if not m:
        return None
    h, mi, s = m.groups()
    return int(h or 0) * 3600 + int(mi) * 60 + int(s)


def _time_phase(sec):
    if sec is None:
        return "all"
    if sec < 14 * 60:
        return "early"
    if sec < 25 * 60:
        return "mid"
    return "late"


def _one_line(text, limit=300):
    return re.sub(r"\s+", " ", str(text or "")).strip()[:limit]


def _clamp(value, lo, hi):
    return min(hi, max(lo, value))


def compute_effective_score(confidence_score, helpful_count=0, known_count=0,
                            miss_count=0, recurrence_before_rate=None,
                            recurrence_after_rate=None):
    """SPEC 60 §7: TS knowledgeCard.ts computeEffectiveScore と同一計算。

    初期値（カウント0・再発率なし）では confidence 0.6→0.525 / 0.3→0.45。
    既存カードの metrics は不変のため、この値は新規取り込み分にのみ入る。
    """
    feedback_score = _clamp(
        (helpful_count * 1.0 + known_count * 0.3 - miss_count * 1.5 + 2.0)
        / (helpful_count + known_count + miss_count + 4.0),
        0, 1,
    )
    if recurrence_before_rate is None or recurrence_after_rate is None:
        normalized_improvement = 0.5
    else:
        improvement = _clamp(
            (recurrence_before_rate - recurrence_after_rate)
            / max(recurrence_before_rate, 0.1),
            -1.0, 1.0,
        )
        normalized_improvement = (improvement + 1.0) / 2.0
    score = (
        0.25 * _clamp(confidence_score, 0, 1)
        + 0.5 * feedback_score
        + 0.25 * normalized_improvement
    )
    return round(_clamp(score, 0, 1), 4)


def _single_champion(value):
    """単一チャンピオンのときだけ値を返す。複数（カンマ区切り）・Unknown・空は None。

    SPEC 59: 複数チャンプ記事の一般論 fact を特定チャンプへ誤帰属させないため、
    フォールバックは単一チャンピオン記事に限る。
    """
    s = str(value or "").strip()
    if not s or "," in s or s.lower() == "unknown":
        return None
    return s


def convert_fact(article, index, fact):
    """(row, skip_reason) を返す。取り込まない場合は row=None。"""
    meta = article.get("analysis_meta") or {}
    role = ROLE_MAP.get(str(meta.get("role") or "").strip().upper())
    if not role:
        return None, "role不明"
    tag = str(fact.get("situation_tag") or "").strip().lower()
    if tag not in SITUATION_TAGS:
        return None, "situation_tag語彙外"
    category = CATEGORY_MAP.get(str(fact.get("category") or "").strip().lower())
    if not category:
        return None, "category不明"
    claim = _one_line(fact.get("claim"))
    condition = _one_line(fact.get("condition"))
    trigger = _one_line(fact.get("action_trigger"), 200)
    # SPEC 59: 欠落理由を区別して数える。condition は抽出側 null 可・取り込み必須の
    # 不整合があるが、捏造せずスキップを維持し、内訳で実測できるようにする。
    if not claim:
        return None, "claim欠落"
    if not condition:
        return None, "condition欠落"
    if not trigger:
        return None, "action_trigger欠落"
    if any(p in trigger for p in FORBIDDEN_VAGUE_PHRASES):
        return None, "逃げ言葉"
    # subject 決定順: fact → analysis_meta.champion → 記事 champion 列。
    # フォールバックは単一チャンピオン記事のみ（is_multi_champion 時は使わない）。
    subject = fact.get("subject_champion")
    if not subject and not meta.get("is_multi_champion"):
        subject = _single_champion(meta.get("champion")) or _single_champion(article.get("champion"))
    champion_id = resolve_roster_champion(subject) if subject else None
    if not champion_id:
        return None, "champion正規化失敗"
    enemy_raw = fact.get("enemy_champion")
    enemy_id = resolve_roster_champion(enemy_raw) if enemy_raw else None
    if enemy_raw and not enemy_id:
        return None, "enemy正規化失敗"
    sec = _ts_seconds(fact.get("ts"))
    uncertain = bool(fact.get("uncertain"))
    url = article.get("source_url") or ""
    vid_m = re.search(r"(?:v=|youtu\.be/|shorts/)([a-zA-Z0-9_-]{11})", url)
    numbers = _one_line(fact.get("numbers"), 200)
    row = {
        "id": f"kc_{article['id']}_{index}",
        "category": category,
        "champion_id": champion_id,
        "enemy_champion_id": enemy_id,
        "role": role,
        "situation_tag": tag,
        "target_entities": [numbers] if numbers else [],
        "time_phase": _time_phase(sec),
        "rule_summary": claim,
        "condition": condition,
        "exception": None,
        "action_trigger": trigger,
        "source": {
            "videoId": vid_m.group(1) if vid_m else "",
            "timestampSec": sec or 0,
            "timestampLabel": str(fact.get("ts") or ""),
        },
        "metrics": {
            "confidenceScore": 0.3 if uncertain else 0.6,
            "helpfulCount": 0,
            "missCount": 0,
            "knownCount": 0,
            "recurrenceBeforeRate": None,
            "recurrenceAfterRate": None,
            "effectiveScore": compute_effective_score(0.3 if uncertain else 0.6),
        },
        "status": "demoted" if uncertain else "active",
        "knowledge_id": article["id"],
    }
    return row, None


BODY_FIELDS = ["category", "champion_id", "enemy_champion_id", "role", "situation_tag",
               "target_entities", "time_phase", "rule_summary", "condition",
               "exception", "action_trigger", "source", "knowledge_id"]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--limit", type=int, default=500)
    args = ap.parse_args()

    if not SUPABASE_URL or not SUPABASE_KEY:
        print("SUPABASE_URL / SUPABASE_KEY が未設定です", file=sys.stderr)
        return 1
    if not is_roster_available():
        print("DDragonチャンピオン一覧を取得できないため中止します（正規化不能）", file=sys.stderr)
        return 1

    articles = sb(
        "GET",
        "personal_knowledge?review_status=eq.approved"
        "&select=id,source_url,champion,analysis_meta"
        f"&order=id.desc&limit={args.limit}",
    ) or []

    rows, skipped = [], {}
    total_facts = 0
    for article in articles:
        facts = (article.get("analysis_meta") or {}).get("facts") or []
        for i, fact in enumerate(facts):
            total_facts += 1
            if not isinstance(fact, dict):
                skipped["fact形式不正"] = skipped.get("fact形式不正", 0) + 1
                continue
            row, reason = convert_fact(article, i, fact)
            if row:
                rows.append(row)
            else:
                skipped[reason] = skipped.get(reason, 0) + 1

    # SPEC 59: スキップ理由の内訳を標準出力に集計表示する。
    # ワークフローが continue-on-error で0件でも成功扱いになるため、
    # 変換0件は警告として分かる行を出す（終了コードは変えない）。
    print(f"対象記事 {len(articles)}件 / 対象fact {total_facts}件 / 変換成功 {len(rows)}件 / スキップ {sum(skipped.values())}件")
    for reason, count in sorted(skipped.items(), key=lambda kv: -kv[1]):
        print(f"  スキップ内訳: {reason} {count}件")
    if total_facts > 0 and not rows:
        print(f"⚠️ 警告: 対象fact {total_facts}件あるのに変換成功0件です（knowledge_cardsへ1件も取り込まれません）。スキップ内訳を確認してください")
    if args.dry_run:
        for r in rows[:5]:
            print(json.dumps(r, ensure_ascii=False)[:300])
        return 0
    if not rows:
        return 0

    existing = set()
    for chunk_start in range(0, len(rows), 100):
        ids = ",".join(r["id"] for r in rows[chunk_start:chunk_start + 100])
        found = sb("GET", f"knowledge_cards?id=in.({urllib.parse.quote(ids, safe=',')})&select=id") or []
        existing.update(f["id"] for f in found)

    new_rows = [r for r in rows if r["id"] not in existing]
    update_rows = [r for r in rows if r["id"] in existing]
    if new_rows:
        sb("POST", "knowledge_cards", new_rows, prefer="resolution=ignore-duplicates")
    for r in update_rows:
        body = {k: r[k] for k in BODY_FIELDS}
        sb("PATCH", f"knowledge_cards?id=eq.{urllib.parse.quote(r['id'])}", body)
    print(f"新規 {len(new_rows)}件 / 本文更新 {len(update_rows)}件（metrics・statusは不変）")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
