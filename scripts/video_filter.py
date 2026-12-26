#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
scripts/video_filter.py
--------------------------------------------------------------------------------
YouTube動画の戦術的有用性を判定する選別フィルターモジュール。
prospector（自動発掘）および cloud_youtube_monitor（登録チャンネル巡回）で共用。
--------------------------------------------------------------------------------
"""

import re
from typing import Tuple, Optional

# ショート動画・縦型プラットフォームを示すキーワード
SHORTS_KEYWORDS = [
    "#shorts", "shorts", "tiktok"
]

# 純粋なノイズ（キル集、ミーム、生放送垂れ流し等）として除外するキーワード
NOISE_KEYWORDS = [
    # ネタ・ミーム
    "funny", "meme", "exe", "troll",
    # キル集・スーパープレイ
    "montage", "highlights", "outplay", "superplay", "best plays", "pentakill", "penta kill",
    # 垂れ流し生放送・切り抜き
    "stream", "vod", "live stream", "生放送", "アーカイブ", "切り抜き", "配信アーカイブ",
    # スキン・PV
    "skin spotlight", "skin review", "teaser", "cinematic", "trailer",
]

# PC版LoL以外のタイトル（SPEC 63）。
# Wild Rift は 2026-10-04 ユーザー判断で不要。2026-12-26 に TFT 記事が自動分解で
# LoL 教本へ統合されたため、チャンピオン名・チャンネルが LoL と重なり混入しやすい
# Riot 系＋MOBA/オートチェス近縁まで広げた。
# TS 側 05_PILOT/src/lib/otherGameFilter.ts と同じ判定表を持つ。片方だけ直さないこと。
# 部分一致でよいもの（日本語・複数単語の固有名詞）。
OTHER_GAME_KEYWORDS = [
    # TFT（チームファイトタクティクス）。"teamfight" 単体は LoL の集団戦用語なので入れない
    "teamfight tactics", "チームファイトタクティクス", "チームファイト・タクティクス",
    "オートチェス", "auto chess",
    # Wild Rift（スマホ版はマップ・アイテム・性能が別物）
    "wild rift", "wildrift", "ワイルドリフト", "ワイリフ",
    # Riot 系の他タイトル
    "valorant", "ヴァロラント", "バロラント",
    "legends of runeterra", "ルーンテラ",
    "2xko",
    # MOBA 近縁
    "mobile legends", "モバイルレジェンド", "モバレジェ",
    "honor of kings", "オナーオブキングス",
    "pokemon unite", "ポケモンユナイト", "ポケユナ",
    "arena of valor", "伝説対決",
]

# 単語境界が要る略称（別単語の一部では弾かない。"smite" は LoL のスペル名と同名のため入れない）。
# Python の \b は日本語も単語文字扱いで「TFT攻略」に当たらないため、ASCII 英数字だけを境界にする。
OTHER_GAME_WORD_PATTERNS = [
    r"(?<![a-z0-9_])tft(?![a-z0-9_])",
    r"(?<![a-z0-9_])dota(?![a-z0-9_])",
]


def detect_other_game_title(title: str) -> str:
    """
    タイトルが PC版LoL以外のゲームのものなら、ヒットしたキーワードを返す（SPEC 63）。
    別ゲームでなければ空文字。タイトルだけを見る（本文中の言及では弾かない）。
    """
    if not title:
        return ""
    lower = title.lower()
    for kw in OTHER_GAME_KEYWORDS:
        if kw in lower:
            return kw
    for pattern in OTHER_GAME_WORD_PATTERNS:
        m = re.search(pattern, lower)
        if m:
            return m.group(0)
    return ""

# 解説・戦術を示すポジティブキーワード（prospector等の外部検索用）
GUIDE_KEYWORDS = [
    # 日本語
    "解説", "立ち回り", "ビルド", "ガイド", "徹底", "対策", "使い方", "講座", "本質", "教則", "勝率", "小技", "コンボ",
    # 英語
    "guide", "how to", "coaching", "tutorial", "tips", "breakdown", "matchup", "macro", "review", "build", "combo", "mechanic"
]

# 既定の推奨尺（秒）: 8分 〜 40分
DEFAULT_MIN_SEC = 480   # 8分 (短尺クリップやキル集を排除)
DEFAULT_MAX_SEC = 2400  # 40分 (長時間垂れ流し配信を排除)


def is_shorts_video(title: str, duration_sec: Optional[int] = None) -> bool:
    """
    タイトルや再生時間（<= 90秒）から、Shorts（ショート動画）かどうかを判定。
    """
    if duration_sec is not None and 0 < duration_sec <= 90:
        return True

    if not title:
        return False

    lower = title.lower()
    for kw in SHORTS_KEYWORDS:
        if kw in lower:
            return True
    return False


def is_blacklisted_title(title: str, allow_shorts: bool = False) -> Tuple[bool, str]:
    """
    タイトルにブラックリストキーワードが含まれているか判定する。
    
    Args:
        title: 動画タイトル
        allow_shorts: Trueの場合、登録チャンネル/プレイリスト向けにShorts動画の通過を許可する。
                      Falseの場合（prospector全体検索用）、Shortsも除外する。
    
    戻り値: (除外すべきか, ヒットしたキーワード)
    """
    if not title:
        return True, "empty_title"

    lower = title.lower()

    # 1. 純粋なノイズキーワード（キル集、ミーム、生放送垂れ流し等）は常に除外
    for kw in NOISE_KEYWORDS:
        if kw in lower:
            return True, kw

    # 1b. PC版LoL以外（TFT・Wild Rift 等、SPEC 63）は登録チャンネルからでも常に除外
    other_game_kw = detect_other_game_title(title)
    if other_game_kw:
        return True, other_game_kw

    # 2. Shortsキーワードの判定（allow_shorts=False の時のみ除外）
    if not allow_shorts:
        for kw in SHORTS_KEYWORDS:
            if kw in lower:
                return True, kw

    return False, ""


def is_valid_guide_title(title: str) -> Tuple[bool, str]:
    """
    タイトルに「解説・立ち回り・ガイド」を示すキーワードが含まれているか判定する。
    YouTube全体検索からの発掘（prospector）時に必須条件として適用。
    戻り値: (解説動画として適切か, ヒットしたキーワード)
    """
    if not title:
        return False, "empty_title"

    lower = title.lower()
    for kw in GUIDE_KEYWORDS:
        if kw in lower:
            return True, kw
    return False, "no_guide_keyword"


def is_valid_duration(duration_sec: int, min_sec: int = DEFAULT_MIN_SEC, max_sec: int = DEFAULT_MAX_SEC) -> bool:
    """
    動画の長さが戦術解説として適切な範囲（8分〜40分）に収まっているか判定。
    """
    if duration_sec is None or duration_sec <= 0:
        return False
    return min_sec <= duration_sec <= max_sec
