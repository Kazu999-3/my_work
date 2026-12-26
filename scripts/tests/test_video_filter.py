#!/usr/bin/env python3
# -*- coding: utf-8 -*-
import unittest
import sys
import os

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
from video_filter import (
    detect_other_game_title,
    is_blacklisted_title,
    is_valid_guide_title,
    is_valid_duration,
    is_shorts_video,
    DEFAULT_MIN_SEC,
    DEFAULT_MAX_SEC,
)


class TestVideoFilter(unittest.TestCase):
    def test_ブラックリストキーワードを正しく検知する(self):
        bad_titles = [
            "【LoL】アカリのスーパープレイ集 #shorts",
            "Faker Best Plays Montage 2026",
            "Ranked SoloQ Highlights & Outplays",
            "マスター昇格戦！生放送アーカイブ Part 1",
            "切り抜き動画：味方にブチギレるプロ",
            "Project Vayne Skin Spotlight",
            "Funny Moments & Memes in Challenger",
            "TikTok compilation LoL edition",
        ]
        for title in bad_titles:
            is_bad, kw = is_blacklisted_title(title, allow_shorts=False)
            self.assertTrue(is_bad, f"除外されるべき動画が通過しました: {title} (kw: {kw})")

    def test_allow_shorts_で登録チャンネルのShortsが通過する(self):
        shorts_titles = [
            "知っておくべきリーシンのインセク小技 #Shorts",
            "1分でわかるヤスオのベイガー対策 shorts",
        ]
        for title in shorts_titles:
            # allow_shorts=True の場合は通過する
            is_bad, _ = is_blacklisted_title(title, allow_shorts=True)
            self.assertFalse(is_bad, f"登録チャンネルのShortsが誤って除外されました: {title}")

            # allow_shorts=False の場合は除外される
            is_bad_default, _ = is_blacklisted_title(title, allow_shorts=False)
            self.assertTrue(is_bad_default, f"全体検索時はShortsが除外されるべきです: {title}")

    def test_Shorts許可時でも純粋なノイズは確実に除外される(self):
        noise_titles = [
            "Faker Best Plays Montage 2026 #shorts",
            "Funny Moments in Challenger shorts",
            "生放送アーカイブ Part 2",
        ]
        for title in noise_titles:
            is_bad, kw = is_blacklisted_title(title, allow_shorts=True)
            self.assertTrue(is_bad, f"キル集やミームはShorts許可時でも除外されるべきです: {title} (kw: {kw})")

    def test_WildRiftは登録チャンネルからでも除外される(self):
        for title in [
            "Wild Rift Ahri Guide - Beginner to Pro - Build, Combo",
            "【Wild Rift】Ahri完全攻略",
            "【ワイルドリフト】ジャングル講座",
            "ワイリフ アーリ 立ち回り解説",
            "WildRift Lee Sin combo tips",
        ]:
            is_bad, kw = is_blacklisted_title(title, allow_shorts=True)
            self.assertTrue(is_bad, f"Wild Rift動画が通過しました: {title}")

    def test_TFT等別ゲームは登録チャンネルからでも除外される(self):
        # SPEC 63: #40489「【TFT Season 18】…」が自動分解でLoL教本へ統合された再発防止
        for title in [
            "【TFT Season 18】全シナジー・特性完全網羅！最強戦術バイブル",
            "TFT攻略 初心者向け構成ガイド",
            "Teamfight Tactics Set 18 Tier List Guide",
            "チームファイトタクティクス シーズン18解説",
            "VALORANT エイム講座",
            "【ヴァロラント】立ち回り解説",
            "Legends of Runeterra デッキガイド",
            "Dota 2 ジャングル講座",
            "モバレジェ ヒーロー解説",
            "ポケモンユナイト 立ち回り講座",
        ]:
            is_bad, kw = is_blacklisted_title(title, allow_shorts=True)
            self.assertTrue(is_bad, f"別ゲーム動画が通過しました: {title}")
            self.assertTrue(detect_other_game_title(title), f"別ゲーム判定が空です: {title}")

    def test_LoL用語は別ゲームと誤判定しない(self):
        for title in [
            "How to NEVER Lose Teamfights as AKALI | Complete Guide",  # teamfight単体は集団戦
            "【LoL】チームファイトの勝ち方 徹底解説",
            "Smiteの使い方 ジャングル講座",  # LoLのサモナースペル名
            "バロンの取り方とバロンバフの活かし方",  # バロラントではない
            "Ahri Full Guide - How to Play Mid Lane",
        ]:
            self.assertEqual(detect_other_game_title(title), "", f"LoL動画を誤判定しました: {title}")
            is_bad, kw = is_blacklisted_title(title, allow_shorts=True)
            self.assertFalse(is_bad, f"LoL解説動画が除外されました: {title} (kw: {kw})")

    def test_is_shorts_videoの判定(self):
        self.assertTrue(is_shorts_video("小技解説 #shorts"))
        self.assertTrue(is_shorts_video("1分Tips (SHORTS)"))
        self.assertTrue(is_shorts_video("通常タイトル", duration_sec=55)) # 55秒
        self.assertFalse(is_shorts_video("通常解説動画", duration_sec=600)) # 10分
        self.assertFalse(is_shorts_video("通常解説動画", duration_sec=None))

    def test_問題のない解説タイトルはブラックリストを通過する(self):
        clean_titles = [
            "【LoL】今期最強！ダリウスの徹底立ち回り解説 パッチ16.19",
            "Ahri Full Guide - How to Play Mid Lane in Challenger",
            "初心者向け ジャングル周回ルートとガンク講座",
            "Viego Coaching Session with Challenger Coach",
        ]
        for title in clean_titles:
            is_bad, _ = is_blacklisted_title(title)
            self.assertFalse(is_bad, f"正常な解説動画が誤って除外されました: {title}")

    def test_解説キーワードの必須判定(self):
        # 合格すべきタイトル（日/英の解説キーワード入り）
        good_titles = [
            "リリア立ち回り完全ガイド",
            "Darius Matchup & Build Guide 2026",
            "勝率を劇的に上げるJGマクロ講座",
            "Leesin Combos and Tips for Beginners",
            "アッシュ徹底解説",
            "Top Lane Review: Wave Management Breakdown",
            "知っておくべき小技集",
        ]
        for title in good_titles:
            is_guide, kw = is_valid_guide_title(title)
            self.assertTrue(is_guide, f"解説動画として認識されるべきです: {title} (kw: {kw})")

        # 不合格にすべきタイトル（解説要素のない単なるプレイ動画など）
        not_guide_titles = [
            "FAKER YASUO 1v5",
            "I played AP Riven in Challenger",
            "My team was trolling",
            "Road to Rank 1",
            "Random SoloQ Game",
        ]
        for title in not_guide_titles:
            is_guide, _ = is_valid_guide_title(title)
            self.assertFalse(is_guide, f"解説要素のない動画が通過してしまいました: {title}")

    def test_動画の尺判定(self):
        # 8分(480s) 〜 40分(2400s)
        self.assertFalse(is_valid_duration(120))   # 2分（短すぎる）
        self.assertFalse(is_valid_duration(479))   # 7分59秒（境界値）
        self.assertTrue(is_valid_duration(480))    # 8分（下限OK）
        self.assertTrue(is_valid_duration(1200))   # 20分（OK）
        self.assertTrue(is_valid_duration(2400))   # 40分（上限OK）
        self.assertFalse(is_valid_duration(2401))  # 40分1秒（長すぎる）
        self.assertFalse(is_valid_duration(3600))  # 60分（長すぎる）
        self.assertFalse(is_valid_duration(None))  # 不正値


if __name__ == "__main__":
    unittest.main(verbosity=2)
