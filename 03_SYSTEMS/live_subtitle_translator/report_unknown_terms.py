"""未知語ログ（unknown_terms.jsonl）を頻出順に集計し、用語集追加候補を出す。

使い方: python report_unknown_terms.py [--top 20]
字幕ツールとPilot記事翻訳で共有する用語集の拡充候補レビュー用。
"""
import argparse
import collections
import json
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent
LOG_PATH = BASE_DIR / "unknown_terms.jsonl"
GLOSSARY_PATH = BASE_DIR / "glossary.json"


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--top", type=int, default=20)
    args = parser.parse_args()

    if not LOG_PATH.exists():
        print("未知語ログがまだありません。字幕ツールを使うと unknown_terms.jsonl が作られます。")
        return 0

    glossary = json.loads(GLOSSARY_PATH.read_text(encoding="utf-8"))
    known = set()
    for section in ("champions", "items", "terms", "pre_aliases"):
        known |= {k.lower() for k in glossary.get(section, {})}

    counts = collections.Counter()
    examples = {}
    for line in LOG_PATH.read_text(encoding="utf-8").splitlines():
        if not line.strip():
            continue
        rec = json.loads(line)
        for w in rec.get("unknown", []):
            if w.lower() in known:
                continue
            counts[w] += 1
            examples.setdefault(w, (rec.get("en", ""), rec.get("ja", "")))

    if not counts:
        print("用語集未登録の未知語はありません。")
        return 0

    print(f"用語集追加候補トップ{args.top}（頻出順）:")
    for i, (word, count) in enumerate(counts.most_common(args.top), 1):
        en, ja = examples[word]
        print(f"{i}. {word}（{count}回）")
        print(f"   原文: {en}")
        print(f"   訳文: {ja}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
