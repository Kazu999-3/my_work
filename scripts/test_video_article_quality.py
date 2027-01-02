# -*- coding: utf-8 -*-
"""動画解析→記事生成パイプライン第1弾品質改善の単体・結合テスト。

検証対象:
1. select_best_subtitle_file: ja-orig > en-orig > en > ja（壊れた自動翻訳.jaを回避）
2. resolve_gemini_model: 禁止モデル（3.1-flash-lite / 2.5-flash）を 3.5-flash へ自動補正
3. build_video_analysis_meta + ingest_knowledge_cards.convert_fact: video-v2 facts がカード変換を通過
4. detect_non_instructional_video: 雑談・空記事を安全に除外し、通常記事は誤除外しない
5. VIDEO_PROMPT / SHORTS_PROMPT: Harvest 廃止 & is_lol_instructional / facts スキーマ存在
6. llm_fallback_adapter.build_ollama_chat_payload: situation_tag / action_trigger 等の同期
7. reanalyze_article.py: 禁止モデル gemini-3.1-flash-lite を含まないこと
"""
import os
import sys
import unittest
from pathlib import Path
from unittest import mock

# 環境変数なしで安全に import できるようダミー値を設定
os.environ.setdefault("SUPABASE_URL", "https://example.supabase.co")
os.environ.setdefault("SUPABASE_SERVICE_KEY", "dummy-service-key")
os.environ.setdefault("GEMINI_API_KEY", "dummy-gemini-key")

SCRIPTS_DIR = Path(__file__).resolve().parent
if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))

import article_pipeline as ap  # noqa: E402
import ingest_knowledge_cards as ikc  # noqa: E402
import llm_fallback_adapter as lfa  # noqa: E402
import reanalyze_article as ra  # noqa: E402
import youtube_worker as yw  # noqa: E402


class TestSubtitleSelection(unittest.TestCase):
    def test_japanese_original_wins(self):
        files = [
            "/tmp/yt_abc.en-orig.vtt",
            "/tmp/yt_abc.en.vtt",
            "/tmp/yt_abc.ja.vtt",
            "/tmp/yt_abc.ja-orig.vtt",
        ]
        self.assertEqual(yw.select_best_subtitle_file(files), "/tmp/yt_abc.ja-orig.vtt")

    def test_english_original_beats_auto_translated_ja(self):
        files = [
            "/tmp/yt_abc.ja.vtt",
            "/tmp/yt_abc.en.vtt",
            "/tmp/yt_abc.en-orig.vtt",
        ]
        self.assertEqual(yw.select_best_subtitle_file(files), "/tmp/yt_abc.en-orig.vtt")

    def test_en_beats_ja_when_no_orig(self):
        files = ["/tmp/yt_abc.ja.vtt", "/tmp/yt_abc.en.vtt"]
        self.assertEqual(yw.select_best_subtitle_file(files), "/tmp/yt_abc.en.vtt")

    def test_ja_fallback_when_only_ja(self):
        files = ["/tmp/yt_abc.ja.vtt"]
        self.assertEqual(yw.select_best_subtitle_file(files), "/tmp/yt_abc.ja.vtt")

    def test_empty_returns_none(self):
        self.assertIsNone(yw.select_best_subtitle_file([]))


class TestModelResolution(unittest.TestCase):
    def test_forbidden_models_corrected_with_warning(self):
        for bad in ("gemini-3.1-flash-lite", "gemini-2.5-flash"):
            model, warn = yw.resolve_gemini_model(bad)
            self.assertEqual(model, "gemini-3.8-flash")
            self.assertIsNotNone(warn)
            self.assertIn(bad, warn)

    def test_recommended_and_empty_models(self):
        model, warn = yw.resolve_gemini_model("gemini-3.5-flash")
        self.assertEqual(model, "gemini-3.5-flash")
        self.assertIsNone(warn)

        for empty in (None, "", "   "):
            model, warn = yw.resolve_gemini_model(empty)
            self.assertEqual(model, "gemini-3.8-flash")
            self.assertIsNone(warn)

    def test_model_fallback_chain_order_and_dedupe(self):
        chain = yw.build_model_fallback_chain("gemini-3.7-flash")
        self.assertEqual(
            chain,
            ["gemini-3.7-flash", "gemini-3.8-flash", "gemini-3-flash-preview", "gemini-3.5-flash", "gemini-3.5-flash-lite"],
        )
        chain_bad = yw.build_model_fallback_chain("gemini-3.1-flash-lite")
        self.assertEqual(chain_bad[0], "gemini-3.8-flash")
        self.assertNotIn("gemini-3.1-flash-lite", chain_bad)

    def test_daily_quota_error_detection(self):
        daily_err = (
            "429 RESOURCE_EXHAUSTED GenerateRequestsPerDayPerProjectPerModel-FreeTier "
            "limit: 20 model: gemini-3.6-flash retryDelay: '32195s'"
        )
        self.assertTrue(ap.is_daily_quota_error(daily_err))
        self.assertFalse(ap.is_daily_quota_error("503 UNAVAILABLE high demand"))
        self.assertFalse(ap.is_daily_quota_error("429 retryDelay: '15s'"))
        # 503 UNAVAILABLE も多段モデル切替対象として _is_quota_error で True になること
        self.assertTrue(ap._is_quota_error("503 UNAVAILABLE high demand"))


class TestVideoV2MetaAndCardConversion(unittest.TestCase):
    def test_video_v2_meta_passes_ingest_convert_fact(self):
        sample_video_data = {
            "is_lol_instructional": True,
            "non_instructional_reason": None,
            "title": "ダークシール8スタックからのメジャイ強化判断",
            "champion": "Ekko",
            "role": "JUNGLE",
            "summary": "## 🎬 この動画の種類\nビルド\n## 🧭 判断ルール\n### ルール1: 8スタックで強化 [実演: 00:08]",
            "facts": [
                {
                    "category": "build",
                    "situation_tag": "build_choice",
                    "action_trigger": "ダークシール8スタックで生還できそうな時はメジャイへ強化する",
                    "subject_champion": "Ekko",
                    "enemy_champion": None,
                    "claim": "ダークシール8スタック時点でも安全に帰還できる状況ならメジャイへ強化する",
                    "condition": "ダークシールが8スタックで生存見込みが高い時",
                    "reason": "キル・アシスト時のスタック増加効率が上がりスノーボールできるため",
                    "numbers": "8スタック",
                    "ts": "00:08",
                    "uncertain": False,
                }
            ],
        }
        meta = yw.build_video_analysis_meta(sample_video_data, "gemini-3.5-flash", is_short=False)
        self.assertEqual(meta["prompt_version"], "video-v2-facts-2027")
        self.assertEqual(meta["role"], "JUNGLE")
        self.assertEqual(meta["champion"], "Ekko")
        self.assertEqual(meta["fact_count"], 1)
        self.assertEqual(meta["situation_tags"], {"build_choice": 1})

        article = {
            "id": 99999,
            "source_url": "https://www.youtube.com/watch?v=QfU-b5RXtyo",
            "champion": "Ekko",
            "analysis_meta": meta,
        }
        with mock.patch.object(ikc, "resolve_roster_champion", side_effect=lambda x: x):
            row, skip_reason = ikc.convert_fact(article, 0, meta["facts"][0])
        self.assertIsNone(skip_reason)
        self.assertIsNotNone(row)
        self.assertEqual(row["champion_id"], "Ekko")
        self.assertEqual(row["role"], "JUNGLE")
        self.assertEqual(row["situation_tag"], "build_choice")
        self.assertEqual(row["category"], "build")


class TestNonInstructionalDetection(unittest.TestCase):
    def test_explicit_false_is_skipped(self):
        data = {
            "is_lol_instructional": False,
            "non_instructional_reason": "容姿についての雑談",
            "summary": "ストリーマー同士の雑談",
        }
        skip, reason = yw.detect_non_instructional_video(data, [], is_short=False)
        self.assertTrue(skip)
        self.assertIn("容姿", reason)

    def test_empty_template_summary_is_skipped(self):
        data = {
            "summary": (
                "## 🎬 この動画の種類\nその他\n\n"
                "## 🧭 判断ルール\nなし（ゲームプレイに関する判断ルールや解説は含まれていません）\n"
            ),
        }
        skip, reason = yw.detect_non_instructional_video(data, [], is_short=False)
        self.assertTrue(skip)
        self.assertIsNotNone(reason)

    def test_valid_facts_never_skipped_when_flag_true(self):
        data = {
            "is_lol_instructional": True,
            "summary": "## 🧭 判断ルール\n### ルール1: テスト",
        }
        facts = [{"category": "macro", "claim": "敵JGがBotに見えたら反対側のキャンプを奪う"}]
        skip, reason = yw.detect_non_instructional_video(data, facts, is_short=False)
        self.assertFalse(skip)
        self.assertIsNone(reason)

    def test_no_facts_but_real_content_not_false_positive(self):
        data = {
            "summary": (
                "## 🎬 この動画の種類\nマクロ\n\n"
                "## 🧭 判断ルール\n### ルール1: 敵JGが逆サイドに見えたらインベードする\n"
            ),
        }
        skip, reason = yw.detect_non_instructional_video(data, [], is_short=False)
        self.assertFalse(skip)
        self.assertIsNone(reason)


class TestPromptsAndAdaptersSync(unittest.TestCase):
    def test_video_prompt_removes_harvest_and_has_schema(self):
        self.assertNotIn("拾い上げ", yw.VIDEO_PROMPT)
        self.assertNotIn("Harvest", yw.VIDEO_PROMPT)
        for token in ("is_lol_instructional", "non_instructional_reason", "role", "facts", "situation_tag", "action_trigger"):
            self.assertIn(token, yw.VIDEO_PROMPT)
            self.assertIn(token, yw.SHORTS_PROMPT)

    def test_article_pipeline_has_english_proper_noun_guidance(self):
        extract_prompt = ap.build_extract_prompt("Test", "Ch", "[00:00] Singed vs Kha'Zix")
        write_prompt = ap.build_write_prompt("Test", "Ch", {"video_type": "guide", "champion": "Singed", "facts": []})
        self.assertIn("英語原文字幕", extract_prompt)
        self.assertIn("Singed→シンジド", extract_prompt)
        self.assertIn("英語原文字幕", write_prompt)

    def test_ollama_payload_includes_v4_fact_keys(self):
        payload = lfa.build_ollama_chat_payload("字幕サンプル")
        user_content = payload["messages"][1]["content"]
        for key in ("situation_tag", "action_trigger", "subject_champion", "enemy_champion"):
            self.assertIn(key, user_content)

    def test_reanalyze_excludes_forbidden_model(self):
        src = (SCRIPTS_DIR / "reanalyze_article.py").read_text(encoding="utf-8")
        # fallback_pool に禁止モデルが含まれていないことを確認（再取得判定の文字列比較は許可）
        pool_line = next((line for line in src.splitlines() if "fallback_pool =" in line), "")
        self.assertTrue(pool_line)
        self.assertNotIn("gemini-3.1-flash-lite", pool_line)
        self.assertNotIn("gemini-2.5-flash", pool_line)
        self.assertIn("build_model_fallback_chain", pool_line)
        self.assertIn("model=model", src)
        self.assertIn("NonInstructionalVideo", src)
        self.assertNotIn('"prompt_version": "video-v1"', src)


class TestPhase2QualityUpgrades(unittest.TestCase):
    def test_clean_facts_normalizes_champion_ids(self):
        raw_facts = [
            {
                "category": "jungle",
                "situation_tag": "gank_response",
                "action_trigger": "敵JGが逆サイドに見えたら即座にインベードする",
                "subject_champion": "Lee Sin",
                "enemy_champion": "Kha'Zix",
                "claim": "敵JGの位置が割れたら反対側のジャングルを奪う",
                "condition": "敵JGがBot側に見えた時",
                "reason": "テンポとゴールド差を確実に広げるため",
                "ts": "03:15",
            }
        ]
        with mock.patch.object(ap, "resolve_roster_champion", side_effect=lambda x: {"Lee Sin": "LeeSin", "Kha'Zix": "Khazix"}.get(x)):
            cleaned = ap._clean_facts(raw_facts)
        self.assertEqual(len(cleaned), 1)
        self.assertEqual(cleaned[0]["subject_champion"], "LeeSin")
        self.assertEqual(cleaned[0]["enemy_champion"], "Khazix")

    def test_infer_explicit_role_safe_fallback(self):
        self.assertEqual(ap.infer_explicit_role("UNKNOWN", title="Volibear Jungle Guide"), "JUNGLE")
        self.assertEqual(ap.infer_explicit_role("UNKNOWN", title="TOP/MID対策まとめ"), "UNKNOWN")
        self.assertEqual(ap.infer_explicit_role("SUP", title=""), "SUPPORT")
        self.assertEqual(ap.infer_explicit_role("UNKNOWN", title="雑多な解説", tags=["ジャングル"]), "JUNGLE")

    def test_whisper_timestamp_detection_and_range(self):
        whisper_text = "[00:12 --> 00:18] Hello junglers\n[01:05 --> 01:12] Clear raptors first"
        self.assertTrue(ap.has_timestamps(whisper_text))
        self.assertEqual(ap._extract_ts_range(whisper_text), ("00:12", "01:05"))
        self.assertIsNotNone(ap._TS_LINE_RE.match("[01:05 --> 01:12] text"))

    def test_year_rollover_freshness_check(self):
        # 2027-01-01 時点で 2026-12-31 公開の動画が誤って旧パッチにならないこと
        recent = yw.check_video_freshness("2026-12-31T10:00:00Z", "New Season Guide")
        self.assertFalse(recent["is_stale"])
        old_year = yw.check_video_freshness("2025-12-01T10:00:00Z", "Old Guide")
        self.assertTrue(old_year["is_stale"])

    def test_reanalyze_should_refetch_transcript(self):
        # 明示指定
        self.assertEqual(ra.should_refetch_transcript({}, {"refetch_transcript": True}, "abc")[0], True)
        self.assertEqual(ra.should_refetch_transcript({}, {"refetch_transcript": False}, "abc")[0], False)
        # 旧モデル 3.1-flash-lite 生成
        row_lite = {"title": "ガイド", "analysis_meta": {"model": "gemini-3.1-flash-lite"}}
        self.assertTrue(ra.should_refetch_transcript(row_lite, {}, "[00:00] テスト字幕")[0])
        # 英語タイトルなのに日本語仮名だらけの自動翻訳字幕
        row_en = {"title": "Agurin NA Rank 1 Jungle Guide", "analysis_meta": {"model": "gemini-3.5-flash"}}
        auto_ja = "[00:00] それは私の権利です。お父さん、ここを突いてみてください。どうして彼らは私たちを貶めるんだ？"
        self.assertTrue(ra.should_refetch_transcript(row_en, {}, auto_ja)[0])
        # 日本語動画で安定モデル済みなら再取得不要
        row_ja = {"title": "カミール立ち回り解説", "analysis_meta": {"model": "gemini-3.5-flash"}}
        self.assertFalse(ra.should_refetch_transcript(row_ja, {}, auto_ja)[0])

    def test_2027_season_constants(self):
        self.assertEqual(ap.PROMPT_VERSION, "2stage-v5-coach-2027")
        self.assertIn("2027年", ap.CURRENT_SEASON_META_NOTE)
        self.assertIn("Faelights", ap.CURRENT_SEASON_META_NOTE)

    def test_sync_meta_header_title(self):
        header = (
            "> 📺 **元動画情報**\n"
            "> - **動画タイトル**: ミッドシングド：レベル2オールイン\n"
            "> - **チャンネル**: Skill Capped\n\n---\n\n"
        )
        synced = ra.sync_meta_header_title(
            header, "[旧] ミッドシンジド完全攻略：レベル2フラッシュイン"
        )
        self.assertIn("> - **動画タイトル**: ミッドシンジド完全攻略：レベル2フラッシュイン\n", synced)
        self.assertNotIn("シングド", synced)
        self.assertNotIn("[旧]", synced)

    def test_auto_approve_hook_has_dry_run_false(self):
        src = (SCRIPTS_DIR / "youtube_worker.py").read_text(encoding="utf-8")
        self.assertIn('"action": "auto_pass"', src)
        self.assertIn('"dryRun": False', src)

    def test_reanalyze_handles_non_instructional_in_fallback(self):
        src = (SCRIPTS_DIR / "reanalyze_article.py").read_text(encoding="utf-8")
        self.assertIn("def _handle_non_instructional(", src)
        self.assertNotIn("except yw.NonInstructionalVideo:\n                        raise", src)

    def test_should_reset_generic_champion(self):
        # 実例 ID=45162: 汎用メンタル動画が単発言及の Ashe に吸い寄せられたケース
        self.assertTrue(
            ap.should_reset_generic_champion(
                "2027年最新ソロQ撤退戦略：連敗を物理的に遮断しMMRを保護する",
                "Ashe",
                [{"subject_champion": "Ashe"}, {"subject_champion": None}, {"subject_champion": None}],
            )
        )
        # タイトルにチャンプ名が入っていれば維持
        self.assertFalse(
            ap.should_reset_generic_champion(
                "Ashe 連敗を抜ける立ち回り解説",
                "Ashe",
                [{"subject_champion": None}],
            )
        )
        # facts の過半数が主題チャンプなら維持
        self.assertFalse(
            ap.should_reset_generic_champion(
                "ソロQ撤退戦略とマクロ",
                "Ashe",
                [{"subject_champion": "Ashe"}, {"subject_champion": "Ashe"}],
            )
        )

    def test_detect_numeric_direction_mismatch_and_quality_check(self):
        self.assertIsNotNone(
            ap.detect_numeric_direction_mismatch("Wのクールダウンが35-38秒から23-26秒へと増加しました。")
        )
        self.assertIsNone(
            ap.detect_numeric_direction_mismatch("Wのクールダウンが35-38秒から23-26秒へと短縮しました。")
        )
        bad_article = {
            "title": "メル調整解説",
            "summary": "Wのクールダウンが35-38秒から23-26秒へと増加しました。" + "Lv3でトレードを行う。" * 30,
        }
        ok, reason = ap._check_article_quality(bad_article, is_short=True)
        self.assertFalse(ok)
        self.assertIn("数値の増減方向", reason)

        good_article = {
            "title": "メル調整解説",
            "summary": "Wのクールダウンが35-38秒から23-26秒へと短縮しました。" + "Lv3でトレードを行う。" * 30,
        }
        ok2, _ = ap._check_article_quality(good_article, is_short=True)
        self.assertTrue(ok2)


if __name__ == "__main__":
    unittest.main()
