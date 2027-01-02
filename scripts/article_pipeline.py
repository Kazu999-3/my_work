# -*- coding: utf-8 -*-
"""
article_pipeline.py - 動画の字幕から攻略記事を作る2段階パイプライン（2026-10-19 新設）

【なぜ作ったか】
それまでの字幕→記事のプロンプト（youtube_worker.py の旧 gemini_summarize）は
「7章固定・3,000〜5,000字以上・省略厳禁」を強制していた。動画で扱っていない章まで埋めさせるため、
長いのに中身は一般論、という記事が多かった（2026-10-19 実測: 承認待ち331件のうち、
数値・時刻を含む具体的な記述が1,000字あたり1.4件未満の記事が約4分の1。
「現パッチの仕様に準拠」のように字幕に無いことを AI の記憶で書いた箇所もあった）。

【方針】（2026-10-19 ユーザーと決めたプロンプト改善 A〜H）
  A. 章立ての固定と文字数の下限をやめる。動画が扱った範囲だけ書く
  B. 2段階にする。①字幕から事実（主張・理由・条件・時刻）を JSON で抽出 → ②事実だけから記事化
     抽出した件数がそのまま「中身の量」の指標になる（analysis_meta.fact_count）
  C. 各記述に根拠（字幕の時刻）を付ける。根拠の無い文は書かない
  D. 数値・条件・理由のどれも含まない助言（「視界を取ろう」だけ等）は事実として拾わない
  E. 字幕に無い知識（現パッチでの評価・勝率・一般的なビルド等）を書かせない
  F. 動画の種類（解説 / 実況プレイ / ハイライト / Shorts）を①で判定し、②の書き方を切り替える
  G. 字幕の誤変換が疑われる固有名詞は [要確認] を付けて残す
  H. ②の最後に「字幕に根拠の無い文を消したか」を自己点検させる

再解析（承認画面の「🔁 再解析」）でも同じ関数を使い、理由・深掘りしたい観点・前回の記事を追加で渡す。
"""
import json
import os
import re
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

# チャンピオンID正規化モジュールを安全インポート（未配置・通信不可環境でもフォールバック可能）
_lol_core_dir = Path(__file__).resolve().parent.parent / "03_SYSTEMS" / "v2_CORE" / "_LOL"
if str(_lol_core_dir) not in sys.path:
    sys.path.insert(0, str(_lol_core_dir))
try:
    from champ_id_normalizer import normalize_champion_id, resolve_roster_champion
except ImportError:
    def normalize_champion_id(name): return name
    def resolve_roster_champion(name): return None

PROMPT_VERSION = "2stage-v5-coach-2027"

# 2027年最新シーズン（Season 17 / Patch 27.x）準拠メタ注記
CURRENT_SEASON_META_NOTE = """
【2027年シーズン（Season 17 / Patch 27.x）最新メタ前提】
- 過去シーズン（Season 14 / 15 以前の旧仕様）の知識は厳禁。
- 序盤オブジェクト: リフトスカトル初湧き（02:55）、第1ドラゴン（05:00）、ヴォイドグラブ（08:00湧き〜14:45消滅・1試合1回のみ）。
- 中盤以降オブジェクト: リフトヘラルド（15:00湧き〜19:45）、バロン・ナッシャー（20:00湧き）。※アタカンは削除済み。
- 2027年環境注記: ロールクエスト調整・Faelights（視界補助）廃止・アイテム/ルーン改定があるが、動画内で語られていない最新評価・数値をAIの記憶で補わないこと。
- 逃げ言葉の禁止: 「状況に応じて」「味方と連携して」「意識することが大切」「落ち着いて」は出力禁止。
"""

# 抽出する事実の分類（承認画面の「深掘りしたい観点」と同じキー）
CATEGORIES = {
    "build": "ビルド・ルーン",
    "skill": "スキル・コンボ・操作",
    "laning": "レーン戦",
    "jungle": "ジャングルの周回・ガンク",
    "objective": "オブジェクト・視界",
    "macro": "試合運び・ローテーション",
    "teamfight": "集団戦",
    "matchup": "対面・相性",
    "mindset": "考え方・よくあるミス",
}

# 05_PILOT/src/lib/vodPhase2.ts (SITUATION_TAGS) / knowledgeCard.ts と完全一致させる固定10語彙
SITUATION_TAGS = {
    "early_death": "序盤デス回避・リスク管理",
    "rapid_death": "連続デス・被キャッチ防止・劣勢リカバリー",
    "gank_response": "ガンク合わせ・ガンク回避・敵JG対応",
    "wave_management": "ウェーブ管理・リコール調整",
    "object_setup": "オブジェクト準備・視界（スカトル/ドラゴン/グラブ/ヘラルド/バロン）",
    "tempo_conversion": "有利後のテンポ変換・プレート/インベード/逆サイド交換",
    "teamfight_positioning": "集団戦の立ち位置・エンゲージ・ターゲット選択",
    "build_choice": "ビルド・アイテム・ルーン選択",
    "matchup_trade": "対面トレード・オールイン・スキル交換",
    "macro_rotation": "ローテーション・サイドプッシュ・ローム・試合運び",
}

_CATEGORY_TO_DEFAULT_SITUATION_TAG = {
    "build": "build_choice",
    "skill": "matchup_trade",
    "laning": "wave_management",
    "jungle": "gank_response",
    "objective": "object_setup",
    "macro": "macro_rotation",
    "teamfight": "teamfight_positioning",
    "matchup": "matchup_trade",
    "mindset": "tempo_conversion",
}

# 長尺字幕チャンク分割設定（30,000字超を打ち切らず分割抽出して統合）
LONG_TRANSCRIPT_THRESHOLD_CHARS = 30000
TRANSCRIPT_CHUNK_TARGET_CHARS = 24000
TRANSCRIPT_CHUNK_OVERLAP_CHARS = 1500
MAX_TRANSCRIPT_CHUNKS = 12
TRANSCRIPT_CHUNK_INTERVAL_SEC = int(os.environ.get("ARTICLE_CHUNK_INTERVAL_SEC", "3"))

# クォータ一時停止ファイル（youtube_worker.py と共通パス・共通フォーマット）
QUOTA_PAUSE_FILE = Path(__file__).resolve().parent.parent / "03_SYSTEMS" / "logs" / "gemini_quota_pause.json"
QUOTA_PAUSE_MIN = 60

VIDEO_TYPES = {
    "guide": "解説・講座（単一チャンピオン中心）",
    "gameplay": "実況プレイ（試合しながら説明）",
    "multi_tier": "複数チャンピオン・ティアリスト・パッチ解説",
    "highlight": "ハイライト・切り抜き",
    "shorts": "Shorts（1分以内の小技）",
    "other": "その他",
}

REASONS = {
    "thin": "全体的に中身が薄い（一般論ばかり・具体的な数値や条件が少ない）",
    "focus": "特定の観点をもっと深く知りたい",
    "generic": "動画と関係ない一般論や、AIの記憶で書いた内容が混じっている",
    "wrong": "内容に誤りや聞き間違いがある",
    "other": "その他",
}


class GeminiQuotaError(RuntimeError):
    """Gemini の利用上限（429 RESOURCE_EXHAUSTED）。呼び出し側で待機・後回しにする。"""


def _get_quota_paused_until():
    """既存の gemini_quota_pause.json を確認し、一時停止中なら再開時刻（epoch秒）を返す。"""
    try:
        until = json.loads(QUOTA_PAUSE_FILE.read_text(encoding="utf-8")).get("until", 0)
        return until if until > time.time() else None
    except Exception:
        return None


def _set_quota_pause(reason):
    """429検知時に gemini_quota_pause.json へ一時停止時刻を記録する（youtube_worker.py と共通形式）。"""
    try:
        QUOTA_PAUSE_FILE.parent.mkdir(parents=True, exist_ok=True)
        until = time.time() + QUOTA_PAUSE_MIN * 60
        QUOTA_PAUSE_FILE.write_text(
            json.dumps({"until": until, "reason": str(reason)[:300]}, ensure_ascii=False),
            encoding="utf-8",
        )
    except Exception as e:
        print(f"⚠️ 一時停止ファイルの書き込みに失敗: {e}")


# ---------------------------------------------------------------- 字幕

def _vtt_ts(s):
    """'00:01:02.345' / '01:02.345' → 秒"""
    parts = s.strip().split(":")
    try:
        if len(parts) == 3:
            return int(parts[0]) * 3600 + int(parts[1]) * 60 + float(parts[2])
        if len(parts) == 2:
            return int(parts[0]) * 60 + float(parts[1])
    except ValueError:
        return None
    return None


def fmt_ts(sec):
    sec = int(sec)
    h, m, s = sec // 3600, (sec % 3600) // 60, sec % 60
    return f"{h}:{m:02d}:{s:02d}" if h else f"{m:02d}:{s:02d}"


def vtt_to_timestamped_text(vtt_text, marker_interval_sec=20, max_chars=None):
    """VTT を「[MM:SS] 本文」形式の行へ変換する（C: 根拠の時刻を記事に残すため）。

    自動字幕は同じ文が何度も繰り返されるので重複を除き、時刻は marker_interval_sec 秒おきにだけ付ける
    （全行に付けるとトークンが倍近くになる）。
    max_chars が None の場合は長尺字幕も打ち切らず全文を返す（Stage 1 側でチャンク分割抽出する）。
    """
    out, seen = [], set()
    cur_ts = None
    last_marker = None
    for raw in vtt_text.splitlines():
        line = raw.strip()
        if not line or line.startswith(("WEBVTT", "Kind:", "Language:", "NOTE")):
            continue
        if "-->" in line:
            cur_ts = _vtt_ts(line.split("-->")[0])
            continue
        line = re.sub(r"<[^>]+>", "", line).strip()
        if not line or line in seen or line.isdigit():
            continue
        seen.add(line)
        if cur_ts is not None and (last_marker is None or cur_ts - last_marker >= marker_interval_sec):
            out.append(f"[{fmt_ts(cur_ts)}] {line}")
            last_marker = cur_ts
        else:
            out.append(line)
    text = "\n".join(out)
    if max_chars is not None and max_chars > 0:
        text = text[:max_chars]
    return text or None


def has_timestamps(transcript):
    """VTT形式 `[MM:SS]` および Whisper形式 `[MM:SS --> MM:SS]` の両方を時刻付きと認識する。"""
    return bool(re.search(
        r"^\[\d{1,2}:\d{2}(?::\d{2})?(?:\s*-->\s*\d{1,2}:\d{2}(?::\d{2})?)?\]",
        transcript or "",
        re.M,
    ))


_TS_LINE_RE = re.compile(r"^\[(\d{1,2}:\d{2}(?::\d{2})?)(?:\s*-->\s*\d{1,2}:\d{2}(?::\d{2})?)?\]")


def _extract_ts_range(text):
    """テキスト内の最初と最後の行頭タイムスタンプ (start_ts, end_ts) を返す（Whisper形式にも対応）。"""
    matches = re.findall(
        r"^\[(\d{1,2}:\d{2}(?::\d{2})?)(?:\s*-->\s*\d{1,2}:\d{2}(?::\d{2})?)?\]",
        text or "",
        re.M,
    )
    if not matches:
        return None, None
    return matches[0], matches[-1]


def split_transcript_chunks(
    transcript,
    threshold_chars=LONG_TRANSCRIPT_THRESHOLD_CHARS,
    chunk_chars=TRANSCRIPT_CHUNK_TARGET_CHARS,
    overlap_chars=TRANSCRIPT_CHUNK_OVERLAP_CHARS,
    max_chunks=MAX_TRANSCRIPT_CHUNKS,
):
    """長尺字幕（threshold_chars 超）を行・時刻境界を尊重してオーバーラップ付きチャンクへ分割する。
    threshold_chars 以下の場合はそのまま単一要素リスト [transcript] を返す。
    """
    if not transcript:
        return [""]
    if len(transcript) <= threshold_chars:
        return [transcript]

    # 改行なしの超長行がある場合に備え、安全に行単位へ正規化
    safe_line_max = max(1000, chunk_chars // 4)
    lines = []
    for raw_line in transcript.splitlines():
        if len(raw_line) <= safe_line_max:
            lines.append(raw_line)
        else:
            for pos in range(0, len(raw_line), safe_line_max):
                lines.append(raw_line[pos:pos + safe_line_max])

    if not lines:
        return [transcript]

    chunks = []
    start_idx = 0
    total_lines = len(lines)

    while start_idx < total_lines and len(chunks) < max_chunks:
        cur_lines = []
        cur_len = 0
        idx = start_idx

        while idx < total_lines:
            line = lines[idx]
            add_len = len(line) + (1 if cur_lines else 0)
            if cur_lines and cur_len + add_len > chunk_chars:
                break
            cur_lines.append(line)
            cur_len += add_len
            idx += 1

        chunks.append("\n".join(cur_lines))
        if idx >= total_lines:
            break

        # オーバーラップ分だけ後ろから戻す（時刻境界があれば優先）
        ov_len = 0
        next_start = idx
        back = idx - 1
        while back > start_idx:
            cand_len = len(lines[back]) + (1 if ov_len else 0)
            if ov_len + cand_len > overlap_chars and next_start < idx:
                break
            ov_len += cand_len
            next_start = back
            back -= 1

        # 開始行が時刻マーカーでなければ、直前の近い時刻マーカー行まで少し戻す
        if next_start > start_idx and not _TS_LINE_RE.match(lines[next_start]):
            probe = next_start - 1
            extra = 0
            max_extra = overlap_chars // 2
            while probe > start_idx and extra <= max_extra:
                extra += len(lines[probe]) + 1
                if _TS_LINE_RE.match(lines[probe]):
                    next_start = probe
                    break
                probe -= 1

        # 無限ループ防止の進行保証
        if next_start <= start_idx:
            next_start = idx
        start_idx = next_start

    return chunks


# ---------------------------------------------------------------- プロンプト

def reanalysis_instructions(reanalysis):
    """再解析の依頼内容（理由・観点・メモ・前回の記事）をプロンプトに足す"""
    if not reanalysis:
        return ""
    lines = ["", "【今回は再解析です】前回の記事は管理者に「不十分」と判断されました。"]
    reason = reanalysis.get("reason")
    if reason:
        lines.append(f"- 理由: {REASONS.get(reason, reason)}")
    focus = [f for f in (reanalysis.get("focus") or []) if f in CATEGORIES]
    if focus:
        lines.append("- 特に深掘りしてほしい観点: " + "、".join(CATEGORIES[f] for f in focus)
                     + "（この観点の事実は、字幕にある限り細部まで漏らさず拾うこと）")
    note = (reanalysis.get("note") or "").strip()
    if note:
        lines.append(f"- 管理者のメモ（字幕と矛盾する場合は字幕を優先）: {note[:500]}")
    prev = (reanalysis.get("previous_article") or "").strip()
    if prev:
        lines.append("- 前回の記事（これと同じ一般論を繰り返さないこと。前回に無い具体的な事実を優先して拾うこと）:")
        lines.append("<<<前回の記事")
        lines.append(prev[:6000])
        lines.append("前回の記事>>>")
    return "\n".join(lines) + "\n"


def build_extract_prompt(title, channel, transcript, is_short=False, reanalysis=None, chunk_info=None):
    """① 字幕から事実だけを抜き出す（B・C・D・E・F・G + situation_tag / action_trigger）"""
    ts_rule = (
        "- ts: その事実が話されている字幕の時刻。字幕の行頭の [MM:SS] または [H:MM:SS] のうち、その発言の直前にある時刻を書く。分からなければ null"
        if has_timestamps(transcript) else
        "- ts: この字幕には時刻が無いので常に null"
    )
    cats = " / ".join(f"{k}={v}" for k, v in CATEGORIES.items())
    sit_tags = " / ".join(f"{k}={v}" for k, v in SITUATION_TAGS.items())
    sit_tag_keys = ", ".join(SITUATION_TAGS.keys())
    types = " / ".join(f"{k}={v}" for k, v in VIDEO_TYPES.items())
    chunk_note = ""
    if chunk_info and chunk_info.get("total", 1) > 1:
        ts_range = ""
        if chunk_info.get("start_ts") and chunk_info.get("end_ts"):
            ts_range = f"（時刻目安: {chunk_info['start_ts']}〜{chunk_info['end_ts']}）"
        chunk_note = (
            f"\n【長尺分割パート {chunk_info['index']}/{chunk_info['total']}】{ts_range}\n"
            f"このパート内で話されている事実だけを漏れなく抽出し、ts には字幕内の時刻をそのまま記載してください。\n"
        )
    return f"""あなたは League of Legends の試合分析者・プロコーチです。以下の YouTube 動画の字幕から「視聴者が自分の試合で使える2027年最新の事実」だけを抜き出してください。記事はまだ書きません。

動画タイトル: {title}
チャンネル: {channel}
{"（1分以内の Shorts 動画）" if is_short else ""}{chunk_note}
{CURRENT_SEASON_META_NOTE}

【抜き出す事実の条件】すべて満たすものだけ
1. 字幕の中で実際に話されている（字幕に無いことを、あなたの知識で補わない）
2. 次のどれかを含む:
   - 具体的な秒数・時間軸（初動カニ02:55、ドラゴン05:00、幼虫08:00、ヘラルド15:00、リコール秒数など）
   - 具体的な条件（「敵フラッシュ落ち」「敵JGが逆サイド見えた時」「自陣ウェーブ有利時」など）
   - スキルCDの隙やコンボ操作順（E > Flash > Qなど）
   - 理由（「なぜそうするか」「なぜそのキャンプを捨てるか」）
   - 負けている時・腐った時（Behind）のリカバリー判断
3. 「視界を取ろう」「状況に応じて判断」「意識することが大切」「落ち着いて」のような、条件も理由も数値も無い一般論ではない

【situation_tag と action_trigger の厳格ルール】
- situation_tag: 必ず以下の固定10語彙から最も当てはまる1つを選ぶこと（10語彙以外の造語・別表記は禁止）。
  {sit_tags}
- action_trigger: 試合中に即発動できる「1行の行動トリガー」（改行禁止）。「〇〇したら△△する」のように具体的な物理トリガー（敵JG位置・スキルCD・HP・ウェーブ・時間）と行動を1行で書く。逃げ言葉（「状況に応じて判断」「味方と連携して」「意識することが大切」「落ち着いて対処」）は禁止。

【絶対に書かないこと】
- 2027年以前の旧仕様（Season 14 / 15 以前の古い神話アイテムや旧パッチ）の知識
- 字幕で触れていない話題（数を水増ししない）
- 試合の実況・あらすじ（「この試合では3分にキルを取った」）。そこから読み取れる判断の理由があれば、それを事実として書く
- **汎用テーマでの誤チャンプ紐づけ**: メンタル・連敗対策・MMR・ダメージ計算・アイテム仕様・共通マクロが主題の動画で、例として一瞬チャンピオン名が出ただけの場合は、必ず champion を `"Unknown"` とする
- **数値の増減矛盾**: 「AからBへ増加/上昇/延長」は A < B、「AからBへ減少/低下/短縮/半減」は A > B であることを厳密確認する

【固有名詞の扱い】
自動字幕は固有名詞をよく聞き間違える（例: チャンピオン名・アイテム名がカタカナの別語になる）。
文脈から正しい名前が確実に分かれば直す。確実でなければ字幕の表記のまま残し、uncertain に true を付ける。
- **英語原文字幕（en-orig / en）が入力された場合**: チャンピオン名・アイテム名・スキル名・ルーン名は公式の日本語表記（例: Singed→シンジド、Kha'Zix→カ＝ジックス、Syndra→シンドラ）または正確な英語公式名へ統一し、カタカナの誤訳（例: シングド、シニンドラ）を絶対に作らないこと。

【出力】純粋な JSON のみ
{{"video_type": "<{types} のどれかのキー>",
 "champion": "<主題のチャンピオンの英語ID（単一なら 'LeeSin'、複数ならカンマ区切り。無ければ 'Unknown'）>",
 "role": "<主題のロール: JUNGLE / TOP / MID / ADC / SUPPORT / UNKNOWN>",
 "is_multi_champion": <複数チャンピオンを扱った動画なら true, 単一なら false>,
 "enemy": "<対面または敵JGが明確ならその英語ID。無ければ null>",
 "combos": ["<言及されているスキル操作順。例: 'Q > W > E > AA'。無ければ空配列 []>"],
 "first_timing": "<1周目フルクリア完了秒数、または1stリコール秒数。言及があれば '03:15' など、無ければ null>",
 "behind_recovery": "<劣勢時・腐った時の立ち回りやビルド変更についての言及があれば簡潔に、無ければ null>",
 "facts": [
   {{"category": "<{cats} のどれかのキー>",
    "situation_tag": "<固定10語彙({sit_tag_keys})から1つ>",
    "action_trigger": "<試合中に即発動する1行の行動トリガー（改行なし・逃げ言葉禁止）>",
    "subject_champion": "<この事実で操作する自チャンピオン英語ID。一般論なら null>",
    "enemy_champion": "<この事実が特定の対面対策なら敵チャンピオン英語ID。なければ null>",
    "claim": "<何をするか・何が起きるか。1〜2文>",
    "condition": "<いつ・どんな状況で（敵JG位置、ウェーブ、敵CDなど）。無ければ null>",
    "reason": "<なぜか。字幕で説明されていなければ null>",
    "numbers": "<関係する数値（秒・分・ゴールド・%など）。無ければ null>",
    "ts": "<MM:SS または H:MM:SS または null>",
    "uncertain": <聞き間違いの疑いがある固有名詞を含むなら true>}}
 ],
 "not_covered": ["<動画で触れていない分類のキー>"]}}

【時刻】
{ts_rule}
{reanalysis_instructions(reanalysis)}
字幕:
{transcript}

------------------------
【最重要: 出力指示】
上の字幕から抽出した事実を、必ず指定スキーマの純粋な JSON のみで出力してください（前置き・後書き・Markdownコードブロック不要）。
各 fact に category / situation_tag（固定10語彙: {sit_tag_keys} のいずれか1つ）/ action_trigger（1行の具体的行動トリガー）/ subject_champion / enemy_champion / claim / condition / reason / numbers / ts / uncertain を必ず含めてください。"""


_TYPE_STYLE = {
    "guide": "解説動画なので、話されている順ではなく、視聴者が使う場面ごと（序盤→中盤→終盤、または分類ごと）に並べ直す。",
    "gameplay": "実況プレイなので、試合の流れは書かず、プレイヤーが口にした判断とその理由を「判断ルール」として並べる。",
    "multi_tier": "複数チャンピオン・ティアリスト・パッチ解説なので、言及されているチャンピオンごとに明確に見出しを分けて整理し、各チャンプの具体的な強み・変更点・立ち回り・対策だけを記述する。",
    "highlight": "ハイライトなので、各場面から読み取れる判断（なぜその行動が成功したか）だけを短く書く。事実が少なければ記事も短くてよい。",
    "shorts": "Shorts なので、1つの小技に絞り、手順・条件・注意点を短く書く。",
    "other": "動画の内容に合わせて、読み手が使う場面ごとに並べる。",
}


def _build_type_structure_guide(vtype: str, is_multi: bool) -> str:
    """動画タイプに応じた推奨構成を返す（字幕に言及がない見出しの強制穴埋めを防ぐ）。"""
    if vtype == "multi_tier" or is_multi:
        return """【推奨する記事構成（複数チャンピオン / パッチ解説向け）】
※動画内で言及がないチャンピオンや項目を一般論で水増ししないでください。
# 🧭 この動画の全体方針・環境のポイント
（パッチ全体の変更点やメタ傾向の要約。言及がなければ省略）

## 🧩 チャンピオン別の実戦ポイント
### <チャンピオン名1>（ロール） [実演 MM:SS]
- **変更点・強み**: 具体的な数値・スキル・相性
- **立ち回り・対策**: トリガーと具体的アクション、理由
（※言及されているチャンピオンごとに同様の見出しを展開）

## 💡 実戦への問いかけ（思考トリガー）
（具体的なシチュエーションに基づく1行の問い）"""

    if vtype == "shorts":
        return """【推奨する記事構成（Shorts 小技向け）】
※1つの小技・判断に絞り、動画に無い項目は書かないでください。
# ⚡ 結論・この小技で起きること [実演 MM:SS]
- **発動条件**: いつ・どの状況で使うか
- **手順・コンボ**: 具体的な操作順
- **注意点・NG**: 使ってはいけない場面（言及がなければ省略）"""

    return """【推奨する記事構成（Markdown）】
※以下の見出しは「字幕・事実リストに該当内容が存在するものだけ」出力してください。動画内で触れられていない項目（例：腐った時の言及が無いのに「Behind Playbook」を捏造するなど）は絶対に出力しないでください。
# ⚡ 0秒ロード画面チートシート（試合前3秒で頭に叩き込む）
- **勝ち筋（Win Condition）**: [字幕に基づく勝ち筋]
- **初手ルート ＆ 目標秒数**: [言及がある場合のみ記載]
- **キルライン / 腐った時の動き**: [言及がある場合のみ記載]

## 🧭 実戦判断ルール（4大トリガー）
### ルール1: <具体的で分かりやすいルール名> [実演 MM:SS]
- **トリガー・隙**: 相手が〇〇を使った瞬間 / 敵JG位置 / ウェーブ状況
- **アクション**: 具体的な操作・移動（コンボ順があれば 'E > AA > Q' 等）
- **理由**: テンポ / 敵JG位置 / スキルCD等に基づいた論理的理由
- **反例・NG**: 禁止行動（言及がある場合のみ）
（※事実リストの重要ポイントを「ルール2」「ルール3」...と展開）

## ⚠️ よくあるミスと回避策（言及がある場合のみ）
## 💡 実戦への問いかけ（思考トリガー）
（読者がこの知識を実戦で発動するための、具体的シチュエーションに基づく1行の問い。「何を学んだか？」等の汎用的な問いは絶対厳禁）"""


def _build_transcript_context_for_write(transcript, max_chars=25000):
    """Stage 2（記事執筆）用の参照字幕を作る。長尺時は先頭・中盤・終盤から均等に抜粋する。"""
    if not transcript or len(transcript) <= max_chars:
        return transcript or ""
    part_budget = max(2000, (max_chars - 200) // 3)
    head = transcript[:part_budget]
    mid_start = max(part_budget, (len(transcript) - part_budget) // 2)
    mid = transcript[mid_start:mid_start + part_budget]
    tail = transcript[-part_budget:]
    return (
        f"{head}\n\n"
        f"...(長尺動画のため中略: この区間の事実も下の事実リストに統合済み)...\n\n"
        f"{mid}\n\n"
        f"...(長尺動画のため中略: この区間の事実も下の事実リストに統合済み)...\n\n"
        f"{tail}"
    )


def build_write_prompt(title, channel, extraction, transcript="", is_short=False, reanalysis=None):
    """② 抽出された客観的事実（骨格）に、字幕のリアルタイム思考プロセス、および前回の旧版記事を融合して濃厚な新旧統合実戦バイブルを執筆"""
    vtype = extraction.get("video_type") if extraction.get("video_type") in VIDEO_TYPES else ("shorts" if is_short else "other")
    is_multi = bool(extraction.get("is_multi_champion") or ("," in str(extraction.get("champion") or "")))
    if is_multi and not is_short and vtype == "other":
        vtype = "multi_tier"
    type_structure = _build_type_structure_guide(vtype, is_multi)
    facts_json = json.dumps(extraction.get("facts") or [], ensure_ascii=False, indent=1)
    used = sorted({f.get("category") for f in (extraction.get("facts") or []) if f.get("category") in CATEGORIES})
    used_labels = "、".join(CATEGORIES[c] for c in used) or "（なし）"

    transcript_section = ""
    if transcript:
        is_long_transcript = len(transcript) > 25000
        excerpt = _build_transcript_context_for_write(transcript, max_chars=25000)
        header = (
            "【参照用: 字幕抜粋（長尺動画の先頭・中盤・終盤を抜粋。全区間の事実は下の事実リストに統合済み）】"
            if is_long_transcript else
            "【参照用: 字幕全文（思考プロセス・文脈・発言の機微の肉付け用）】"
        )
        transcript_section = f"""
{header}
{excerpt}
"""

    merged_section = ""
    prev_article = (reanalysis.get("previous_article") or "").strip() if reanalysis else ""
    if prev_article:
        merged_section = f"""
【最重要: 新旧自動統合指示（前回の記事と新事実の完全融合）】
以下は以前作成された「前回の記事（旧版）」です。
今回は前回の記事を単純に切り捨てるのではなく、**「旧版の良質な解説・構成・背景説明」と「今回新たに抽出された客観的事実・ルール」を最高純度でブレンドした完全統合バイブル**を執筆してください。

<<<前回の記事（旧版）
{prev_article[:12000]}
前回の記事>>>

【統合の3原則】
1. **旧版の良質な文脈・解説の継承**:
   - 旧版に書かれている「丁寧な背景説明」「チャンピオンの立ち回り解説」「ウェーブや試合展開の描写」「分かりやすい見出し展開」など、読者にとって有益な記述・文脈を積極的に継承し、記事全体の厚みと読みやすさを維持してください。
2. **新版の客観的事実・4点ルールでアップデート**:
   - 旧版に存在した漠然とした一般論や、字幕と一致しないAIの記憶による記述は排除し、今回抽出された「タイムスタンプ付き客観的事実（facts）」「状況・行動・理由・反例の4点ルール」を核として旧版の記述を大幅に補強・刷新してください。
3. **シームレスな1本の完成記事**:
   - 「旧版パート」「新版パート」のように分離・つぎはぎするのではなく、初めて読む読者が違和感なく圧倒的な説得力を感じる「究極の1本の統合記事」として自然に融合させてください。
"""

    reanalysis_req_section = ""
    if reanalysis:
        req_lines = ["【再解析の個別リクエスト】"]
        if reanalysis.get("reason"):
            req_lines.append(f"- 再解析の理由: {REASONS.get(reanalysis['reason'], reanalysis['reason'])}")
        focus_list = [f for f in (reanalysis.get("focus") or []) if f in CATEGORIES]
        if focus_list:
            req_lines.append(f"- 特に深掘り・強化すべき観点: {'、'.join(CATEGORIES[f] for f in focus_list)}")
        if reanalysis.get("note"):
            req_lines.append(f"- 管理者の個別メモ: {reanalysis['note'][:500]}")
        if len(req_lines) > 1:
            reanalysis_req_section = "\n".join(req_lines) + "\n"

    return f"""あなたは League of Legends の最高峰戦術アナリスト・プロコーチ（Veigar v2 スタイル）です。
下の「事実リスト（検証済みの客観的事実・骨格）」を主軸とし、字幕の生きた文脈やプレイヤーの思考プロセス、さらに前回の旧版記事の良質な解説を融合して、
読者が自分の実戦（ソロQ）でそのまま再現できる、圧倒的密度と読み応えを持つ2027年最新の日本語攻略バイブル（Markdown）を執筆してください。

動画タイトル: {title}
チャンネル: {channel}
動画の種類: {VIDEO_TYPES.get(vtype, "一般攻略")}
事実がある分類: {used_labels}
{CURRENT_SEASON_META_NOTE}
{transcript_section}
{merged_section}
{reanalysis_req_section}
【執筆の鉄則・ハイブリッド統合ルール】
1. **事実リストの完全網羅**: 抽出された事実（facts）はすべて網羅し、各事実の `action_trigger`（行動トリガー）を実戦判断ルールの核として活かし、各記述の末尾にタイムスタンプ `[実演 MM:SS]`（または `[実演 H:MM:SS]`、ts があれば）を明記する。
2. **生きた文脈・思考プロセスの肉付け**: 単なる事実の箇条書きに終わらせず、字幕からプレイヤーが口にしている「細かな判断基準・気付き・心理戦・ゲーム展開の機微」を積極的に拾い上げ、読み応えのある厚み（通常動画: 1,800〜3,500文字程度、Shorts: 400〜800文字程度）を持たせる。
3. **具体的な理由の説明軸（旧仕様の強み）**:
   - マクロ（試合運び）… テンポ / 敵JG位置 / 視界 / オブジェクト（カニ02:55・ドラゴン05:00・幼虫08:00・ヘラルド15:00・バロン20:00）のクロストレード
   - メカニクス（操作）… 射程 / クールダウン / 硬直 / 判定 / コンボキー順
   - ビルド（構成）… パワースパイク / ステータス効率 / 対面の脅威
   単に「強いから」「プロがやっているから」ではなく、上記の論理的理由で読者を納得させること。
4. **逃げ言葉・一般論の完全禁止（ペナルティ対象）**:
   - ❌ 「〜することが大切」「状況に応じて判断」「味方と連携して」「落ち着いて対処」「〜を意識しよう」は出力禁止。
   - ⭕ 「何秒」「HP何％」「ミニオン何体」「スキルキー（Q/W/E/R）」の**具体的物理トリガー**のみで記述すること。
5. **ハルシネーション（嘘の捏造）の絶対排除**: 字幕や事実に存在しない架空のアイテム・ルーン・パッチ数値の捏造は厳禁。
6. **uncertain の固有名詞**: uncertain が true の固有名詞には、直後に `[要確認]` を付与する。
7. **英語原文字幕の公式表記統一**: 英語原文字幕（en-orig / en）から執筆する場合、チャンピオン名・アイテム名・スキル名・ルーン名は公式の日本語表記（例: Singed→シンジド、Kha'Zix→カ＝ジックス、Syndra→シンドラ）または正確な英語公式名へ統一し、カタカナの誤訳（例: シングド、シニンドラ）を絶対に作らないこと。

{type_structure}

【出力】純粋な JSON のみ（Markdownコードブロック不要）
{{"title": "<具体的でわかりやすい日本語記事タイトル。誇張語（究極・神・完全など）は避け、学べる内容を明示>",
 "summary": "<Markdown 本文>",
 "genre": "<LoL攻略 / ビルド / マクロ / その他 のどれか>",
 "tags": ["<最大5つ。複数チャンピオンを扱うなら '複数チャンピオン' を含める>"],
 "champion": "<主題のチャンピオンの英語ID（単一なら 'LeeSin'、複数なら 'LeeSin, JarvanIV'。無ければ 'Unknown'）>",
 "is_multi_champion": <複数チャンピオン対象なら true, 単一なら false>}}

事実リスト:
{facts_json}"""


# ---------------------------------------------------------------- Gemini

def _is_quota_error(err):
    s = str(err)
    sl = s.lower()
    return (
        "429" in s
        or "503" in s
        or "RESOURCE_EXHAUSTED" in s
        or "UNAVAILABLE" in s
        or "quota" in sl
        or "high demand" in sl
        or "overloaded" in sl
    )


def safe_json_loads(text):
    """LLMが生成したJSONを安全にパースする。制御文字やフォーマットの揺れ（未エスケープ改行・末尾カンマ等）を吸収する。"""
    if not text:
        raise ValueError("JSON文字列が空です")
    txt = text.strip()
    for pre in ("```json", "```JSON", "```"):
        if txt.startswith(pre):
            txt = txt[len(pre):]
    if txt.endswith("```"):
        txt = txt[:-3]
    txt = txt.strip()

    s, e = txt.find("{"), txt.rfind("}")
    target = txt[s:e + 1] if (s != -1 and e != -1 and s < e) else txt

    # 1. strict=False でパース（未エスケープの改行・タブ等の制御文字を許容）
    try:
        return json.loads(target, strict=False)
    except Exception:
        pass

    # 2. 末尾の余計なカンマを除去して再試行
    try:
        cleaned = re.sub(r",\s*([}\]])", r"\1", target)
        return json.loads(cleaned, strict=False)
    except Exception:
        pass

    # 3. 最後の手段
    return json.loads(target, strict=False)


def is_daily_quota_error(err_or_msg):
    """日次クォータ上限（PerDay / 60秒超の retryDelay）かを判定する純粋関数。"""
    s = str(err_or_msg or "").lower()
    if any(k in s for k in ("generaterequestsperday", "per day", "perday", "requests per day")):
        return True
    m = re.search(r"retrydelay['\"]?\s*[:=]\s*['\"]?(\d+(?:\.\d+)?)s", s)
    if m:
        try:
            if float(m.group(1)) > 60:
                return True
        except ValueError:
            pass
    return False


GEMINI_HTTP_TIMEOUT_SEC = int(os.environ.get("GEMINI_HTTP_TIMEOUT_SEC", "90"))


def call_gemini_json(prompt, api_key, model, max_tokens=8192, temperature=0.2, retries=3, log_prefix="gemini", ignore_quota_pause=False):
    """Gemini（REST）を呼んで JSON を返す。日次429は再試行せず即座に GeminiQuotaError を送出する。"""
    if not ignore_quota_pause:
        paused_until = _get_quota_paused_until()
        if paused_until is not None:
            resume_str = time.strftime("%H:%M", time.localtime(paused_until))
            raise GeminiQuotaError(
                f"Gemini クォータ一時停止中（{resume_str} まで）のため呼び出しを見送りました"
            )

    body = {
        "contents": [{"parts": [{"text": prompt}]}],
        "generationConfig": {
            "temperature": temperature,
            "maxOutputTokens": max_tokens,
            "responseMimeType": "application/json",
        },
    }
    last_err = None
    for attempt in range(retries):
        try:
            req = urllib.request.Request(
                f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key={api_key}",
                data=json.dumps(body).encode(), method="POST")
            req.add_header("Content-Type", "application/json")
            with urllib.request.urlopen(req, timeout=GEMINI_HTTP_TIMEOUT_SEC) as r:
                res = json.loads(r.read().decode())
            # 返事は複数の part に分かれることがある。最初の part だけだと途中で切れるため、考え中のメモ以外をつなげる（2026-10-20）
            text = "".join(p.get("text", "") for p in res["candidates"][0]["content"]["parts"] if not p.get("thought")).strip()
            if res["candidates"][0].get("finishReason") not in (None, "STOP"):
                print(f"⚠️ Gemini の生成が途中で止まりました: {res['candidates'][0].get('finishReason')}")
            return safe_json_loads(text)
        except urllib.error.HTTPError as err:
            last_err = err
            detail = ""
            try:
                detail = err.read().decode(errors="replace")[:300]
            except Exception:
                pass
            if err.code == 429:
                if is_daily_quota_error(detail):
                    raise GeminiQuotaError(f"Gemini 日次クォータ上限 ({model}): {detail}") from err
                if attempt >= 1:
                    raise GeminiQuotaError(f"Gemini 429 レート制限 ({model}): {detail}") from err
                wait = 5
                print(f"[{log_prefix}] 429 レート制限。{wait}秒待って再試行 ({attempt + 1}/{retries})")
                time.sleep(wait)
                continue
            if err.code in (500, 502, 503, 504):
                if err.code == 503 and attempt >= 1:
                    raise GeminiQuotaError(f"Gemini 503 一時過負荷 ({model}): {detail}") from err
                wait = 5 * (attempt + 1)
                print(f"[{log_prefix}] Google側一時エラー {err.code} ({detail[:60]})。{wait}秒待って再試行 ({attempt + 1}/{retries})")
                time.sleep(wait)
                continue
            if err.code == 404:
                raise RuntimeError(f"モデル {model} が見つかりません (404): {detail}") from err
            print(f"[{log_prefix}] HTTPエラー {err.code}: {detail} ({attempt + 1}/{retries})")
            time.sleep(3)
        except (urllib.error.URLError, TimeoutError, ConnectionError, OSError) as err:
            last_err = err
            if isinstance(err, TimeoutError) or "timed out" in str(err).lower():
                if attempt >= 1:
                    raise GeminiQuotaError(f"Gemini 応答タイムアウト ({model}): {err}") from err
            wait = 4 * (attempt + 1)
            print(f"[{log_prefix}] 通信一時切断 ({err})。{wait}秒待って再試行 ({attempt + 1}/{retries})")
            time.sleep(wait)
        except Exception as err:
            last_err = err
            print(f"[{log_prefix}] 応答の解釈に失敗: {err} ({attempt + 1}/{retries})")
            time.sleep(2)
    if last_err is not None and _is_quota_error(last_err):
        raise GeminiQuotaError(f"Gemini 429（{model} / {retries}回待っても回復せず）: {last_err}")
    raise RuntimeError(f"Gemini の応答を JSON として読めませんでした: {last_err}")


def _valid_article(a):
    return (isinstance(a, dict) and all(a.get(k) for k in ("title", "summary"))
            and isinstance(a.get("tags", []), list))


_JA_CHAR_RE = re.compile(r"[\u3040-\u309f\u30a0-\u30ff\u4e00-\u9fff]")

FORBIDDEN_VAGUE_PHRASES = (
    "状況に応じて判断",
    "味方と連携して",
    "意識することが大切",
    "落ち着いて対処",
)


_EXPLICIT_ROLE_TAG_MAP = {
    "JUNGLE": "JUNGLE", "JG": "JUNGLE", "ジャングル": "JUNGLE",
    "TOP": "TOP", "トップ": "TOP", "トップレーン": "TOP",
    "MID": "MID", "ミッド": "MID", "ミッドレーン": "MID",
    "ADC": "ADC", "BOT": "ADC", "マークスマン": "ADC",
    "SUPPORT": "SUPPORT", "SUP": "SUPPORT", "サポート": "SUPPORT",
}

_EXPLICIT_ROLE_TITLE_PATTERNS = {
    "JUNGLE": re.compile(r"(?:(?<![a-zA-Z0-9])(?:jungle|jg)(?![a-zA-Z0-9])|ジャングル)", re.IGNORECASE),
    "TOP": re.compile(r"(?:(?<![a-zA-Z0-9])top(?![a-zA-Z0-9])|トップレーン)", re.IGNORECASE),
    "MID": re.compile(r"(?:(?<![a-zA-Z0-9])mid(?![a-zA-Z0-9])|ミッドレーン)", re.IGNORECASE),
    "ADC": re.compile(r"(?:(?<![a-zA-Z0-9])(?:adc|bot\s*lane)(?![a-zA-Z0-9])|マークスマン)", re.IGNORECASE),
    "SUPPORT": re.compile(r"(?:(?<![a-zA-Z0-9])(?:support|sup)(?![a-zA-Z0-9])|サポート)", re.IGNORECASE),
}


_GENERIC_TOPIC_RE = re.compile(
    r"連敗|MMR|メンタル|撤退戦略|ランク停滞|ソロQ.*戦略|ダメージ計算|物理防御|魔法防御|リコール妨害|ホームガード|オブジェクト獲得術|視界.*基本",
    re.IGNORECASE,
)


def should_reset_generic_champion(title, champion, facts=None):
    """汎用テーマ動画が本文中の単発言及チャンプへ誤分類されていたら True を返す。"""
    clean_title = str(title or "").strip()
    clean_champ = str(champion or "").strip()
    if not clean_title or not clean_champ or clean_champ.lower() == "unknown":
        return False
    if "," in clean_champ or "、" in clean_champ:
        return False
    if not _GENERIC_TOPIC_RE.search(clean_title):
        return False
    if clean_champ.lower() in clean_title.lower():
        return False
    if isinstance(facts, list) and len(facts) > 0:
        matched = sum(
            1
            for f in facts
            if isinstance(f, dict) and str(f.get("subject_champion") or "").strip().lower() == clean_champ.lower()
        )
        if matched * 2 >= len(facts):
            return False
    return True


def _normalize_fact_champion(raw_value):
    """fact 内の champion 文字列を正規DDragon IDへ変換する（複数・Unknown・空は None）。"""
    if raw_value is None:
        return None
    s = str(raw_value).strip()
    if not s or s.lower() in ("null", "none", "unknown") or "," in s or "、" in s:
        return None
    resolved = None
    try:
        resolved = resolve_roster_champion(s)
    except Exception:
        resolved = None
    if resolved:
        return resolved
    try:
        normed = normalize_champion_id(s)
        if normed and str(normed).strip().lower() not in ("null", "none", "unknown"):
            return str(normed).strip()
    except Exception:
        pass
    return s


def infer_explicit_role(raw_role, title="", tags=None):
    """明示ロールのみを返す（複数ロール混在や根拠なし時は UNKNOWN のまま推測しない）。"""
    role_str = str(raw_role or "").strip().upper()
    if role_str == "SUP":
        return "SUPPORT"
    if role_str in ("TOP", "JUNGLE", "MID", "ADC", "SUPPORT"):
        return role_str

    found = set()
    for tag in (tags or []):
        t_raw = str(tag or "").strip()
        mapped = _EXPLICIT_ROLE_TAG_MAP.get(t_raw) or _EXPLICIT_ROLE_TAG_MAP.get(t_raw.upper())
        if mapped:
            found.add(mapped)

    title_text = str(title or "")
    for role_key, pat in _EXPLICIT_ROLE_TITLE_PATTERNS.items():
        if pat.search(title_text):
            found.add(role_key)

    return next(iter(found)) if len(found) == 1 else "UNKNOWN"


def _clean_facts(facts):
    """形の崩れた事実・英語オウム返しゴミを落とし、situation_tag（固定10語彙）と action_trigger（1行）を正規化する。"""
    out = []
    for f in facts or []:
        if not isinstance(f, dict):
            continue
        item = dict(f)
        claim = str(item.get("claim") or "").strip()
        if not claim or len(_JA_CHAR_RE.findall(claim)) < 2:
            continue
        item["claim"] = claim
        cat = item.get("category")
        if cat not in CATEGORIES:
            cat = "mindset"
        item["category"] = cat

        # situation_tag: 固定10語彙へ正規化（不正値・欠落時は category から決定論的にフォールバック）
        raw_tag = str(item.get("situation_tag") or "").strip().lower()
        if raw_tag in SITUATION_TAGS:
            item["situation_tag"] = raw_tag
        else:
            item["situation_tag"] = _CATEGORY_TO_DEFAULT_SITUATION_TAG.get(cat, "macro_rotation")

        # optional テキスト項目をクリーンアップ
        for ok_key in ("condition", "reason", "numbers"):
            val = item.get(ok_key)
            if val is not None:
                sval = str(val).strip()
                item[ok_key] = sval if sval and sval.lower() not in ("null", "none") else None

        # action_trigger: 改行なしの1行行動トリガーに正規化（欠落・逃げ言葉混入時は condition/claim から補完）
        raw_trigger = re.sub(r"\s+", " ", str(item.get("action_trigger") or "")).strip()
        if (
            not raw_trigger
            or raw_trigger.lower() in ("null", "none")
            or len(_JA_CHAR_RE.findall(raw_trigger)) < 2
            or any(p in raw_trigger for p in FORBIDDEN_VAGUE_PHRASES)
        ):
            cond = re.sub(r"\s+", " ", str(item.get("condition") or "")).strip()
            first_sentence = re.sub(r"\s+", " ", claim).split("。")[0].strip()
            raw_trigger = f"{cond} → {first_sentence}" if cond else first_sentence
            raw_trigger = raw_trigger[:140]
        item["action_trigger"] = raw_trigger

        ts = item.get("ts")
        if ts and re.fullmatch(r"\d{1,2}:\d{2}(?::\d{2})?", str(ts).strip()):
            item["ts"] = str(ts).strip()
        else:
            item["ts"] = None
        for ck in ("subject_champion", "enemy_champion"):
            item[ck] = _normalize_fact_champion(item.get(ck))
        item["uncertain"] = bool(item.get("uncertain"))
        out.append(item)
    return out


def _ts_to_seconds(ts):
    """'MM:SS' または 'H:MM:SS' を秒数へ変換。解釈不能なら None。"""
    if not ts:
        return None
    try:
        parts = [int(p) for p in str(ts).strip().split(":")]
    except ValueError:
        return None
    if len(parts) == 2:
        return parts[0] * 60 + parts[1]
    if len(parts) == 3:
        return parts[0] * 3600 + parts[1] * 60 + parts[2]
    return None


def _norm_compare_text(text):
    return re.sub(r"[\s。、,.・!！?？「」『』（）()\[\]【】→➔>:/\-_]+", "", str(text or "").lower())


def _char_bigrams(text):
    s = _norm_compare_text(text)
    if len(s) < 2:
        return {s} if s else set()
    return {s[i:i + 2] for i in range(len(s) - 1)}


def _jaccard(set_a, set_b):
    if not set_a or not set_b:
        return 0.0
    union = len(set_a | set_b)
    return len(set_a & set_b) / union if union else 0.0


def _fact_richness(f):
    score = len(str(f.get("claim") or ""))
    score += len(str(f.get("condition") or "")) * 1.5
    score += len(str(f.get("reason") or "")) * 1.5
    score += len(str(f.get("numbers") or "")) * 2.0
    score += len(str(f.get("action_trigger") or "")) * 1.0
    if f.get("ts"):
        score += 15
    if not f.get("uncertain"):
        score += 5
    return score


def _is_duplicate_fact(a, b):
    """チャンク境界オーバーラップ等で二重抽出された同一事実を決定論的に判定する。"""
    sec_a = _ts_to_seconds(a.get("ts"))
    sec_b = _ts_to_seconds(b.get("ts"))
    time_diff = abs(sec_a - sec_b) if (sec_a is not None and sec_b is not None) else None

    norm_a = _norm_compare_text(a.get("claim"))
    norm_b = _norm_compare_text(b.get("claim"))
    if norm_a and norm_b:
        if norm_a == norm_b:
            return time_diff is None or time_diff <= 180
        shorter, longer = (norm_a, norm_b) if len(norm_a) <= len(norm_b) else (norm_b, norm_a)
        if len(shorter) >= 12 and shorter in longer:
            return time_diff is None or time_diff <= 180

    # 境界重複判定（vodPhase2.ts 準拠: 時刻差120秒以内 + situation_tag一致 + 主張/トリガー類似）
    if time_diff is not None and time_diff <= 120:
        if (
            a.get("situation_tag") == b.get("situation_tag")
            and a.get("subject_champion") == b.get("subject_champion")
        ):
            claim_sim = _jaccard(_char_bigrams(a.get("claim")), _char_bigrams(b.get("claim")))
            trig_sim = _jaccard(_char_bigrams(a.get("action_trigger")), _char_bigrams(b.get("action_trigger")))
            if claim_sim >= 0.45 or trig_sim >= 0.55:
                return True
    return False


def _merge_two_facts(existing, incoming):
    """重複と判定された2事実を統合する（情報量が濃い方を正とし、欠落項目を補完）。"""
    if _fact_richness(incoming) > _fact_richness(existing):
        primary, secondary = dict(incoming), existing
    else:
        primary, secondary = dict(existing), incoming
    for k in ("condition", "reason", "numbers", "ts", "subject_champion", "enemy_champion"):
        if not primary.get(k) and secondary.get(k):
            primary[k] = secondary[k]
    primary["uncertain"] = bool(primary.get("uncertain")) and bool(secondary.get("uncertain"))
    return primary


def _merge_chunk_extractions(chunk_results, is_short=False):
    """複数チャンクの Stage 1 抽出結果（JSON dict 群）を1つの抽出結果へ統合する。"""
    if not chunk_results:
        return {
            "video_type": "shorts" if is_short else "other",
            "champion": "Unknown",
            "role": "UNKNOWN",
            "is_multi_champion": False,
            "enemy": None,
            "combos": [],
            "first_timing": None,
            "behind_recovery": None,
            "facts": [],
            "not_covered": list(CATEGORIES.keys()),
        }

    # 1. facts の統合・重複排除・時系列ソート
    merged_facts = []
    for res in chunk_results:
        for f in (res.get("facts") or []):
            dup_idx = next((i for i, ex in enumerate(merged_facts) if _is_duplicate_fact(ex, f)), None)
            if dup_idx is None:
                merged_facts.append(dict(f))
            else:
                merged_facts[dup_idx] = _merge_two_facts(merged_facts[dup_idx], f)

    indexed_facts = list(enumerate(merged_facts))
    indexed_facts.sort(
        key=lambda pair: (
            0 if _ts_to_seconds(pair[1].get("ts")) is not None else 1,
            _ts_to_seconds(pair[1].get("ts")) if _ts_to_seconds(pair[1].get("ts")) is not None else 0,
            pair[0],
        )
    )
    merged_facts = [f for _, f in indexed_facts]

    # 2. チャンピオン・ロール・敵・メタ情報の統合
    champs = []
    champ_seen = set()
    for res in chunk_results:
        raw_c = str(res.get("champion") or "").strip()
        if not raw_c or raw_c.lower() == "unknown":
            continue
        for part in re.split(r"[,、/]+", raw_c):
            p = part.strip()
            if p and p.lower() != "unknown" and p.lower() not in champ_seen:
                champ_seen.add(p.lower())
                champs.append(p)
    champion_str = ", ".join(champs) if champs else "Unknown"
    is_multi = any(bool(r.get("is_multi_champion")) for r in chunk_results) or (len(champs) > 1)

    vtype_counts = {}
    for res in chunk_results:
        vt = res.get("video_type")
        if vt in VIDEO_TYPES and vt != "other":
            vtype_counts[vt] = vtype_counts.get(vt, 0) + 1
    if is_short:
        video_type = "shorts"
    elif vtype_counts:
        video_type = max(vtype_counts.items(), key=lambda kv: kv[1])[0]
    else:
        video_type = "multi_tier" if is_multi else "other"

    role_counts = {}
    for res in chunk_results:
        rl = str(res.get("role") or "").strip().upper()
        if rl in ("JUNGLE", "TOP", "MID", "ADC", "SUPPORT"):
            role_counts[rl] = role_counts.get(rl, 0) + 1
    role = max(role_counts.items(), key=lambda kv: kv[1])[0] if role_counts else "UNKNOWN"

    enemy_counts = {}
    for res in chunk_results:
        en = res.get("enemy")
        if en:
            ens = str(en).strip()
            if ens and ens.lower() not in ("null", "none", "unknown"):
                enemy_counts[ens] = enemy_counts.get(ens, 0) + 1
    enemy = max(enemy_counts.items(), key=lambda kv: kv[1])[0] if enemy_counts else None

    combos = []
    combo_seen = set()
    for res in chunk_results:
        for cb in (res.get("combos") or []):
            s = str(cb or "").strip()
            key = re.sub(r"\s+", "", s).lower()
            if s and key not in combo_seen:
                combo_seen.add(key)
                combos.append(s)

    first_timing = None
    for res in chunk_results:
        ft = res.get("first_timing")
        if ft and str(ft).strip().lower() not in ("null", "none"):
            first_timing = str(ft).strip()
            break

    behind_parts = []
    behind_seen = set()
    for res in chunk_results:
        br = res.get("behind_recovery")
        if br:
            s = str(br).strip()
            if s and s.lower() not in ("null", "none") and _norm_compare_text(s) not in behind_seen:
                behind_seen.add(_norm_compare_text(s))
                behind_parts.append(s)
    behind_recovery = " / ".join(behind_parts)[:400] if behind_parts else None

    covered_cats = {f["category"] for f in merged_facts if f.get("category") in CATEGORIES}
    not_covered = [c for c in CATEGORIES if c not in covered_cats]

    return {
        "video_type": video_type,
        "champion": champion_str,
        "role": role,
        "is_multi_champion": is_multi,
        "enemy": enemy,
        "combos": combos,
        "first_timing": first_timing,
        "behind_recovery": behind_recovery,
        "facts": merged_facts,
        "not_covered": not_covered,
    }


def _is_truncated(text):
    """文末が途中で切れているか（句点・カッコ等で終わっていない、または不自然な途切れ）"""
    if not text:
        return True
    s = text.strip()
    if len(s) < 200:
        return False
    last_char = s[-1]
    # 正常な文末終端文字: 句点、感嘆符、閉じ括弧、マークダウン装飾末尾など
    valid_ends = ("。", "！", "？", "!", "?", "）", "」", "』", "]", "}", ")", "*", "`", "#", ">", "|", "〜", "~", "…")
    if last_char in valid_ends:
        return False
    return True


_INCREASE_VERBS = {"増加", "上昇", "延長", "強化", "アップ"}
_DECREASE_VERBS = {"減少", "低下", "短縮", "半減", "ダウン"}
_NUMERIC_CHANGE_RE = re.compile(
    r"(\d+(?:\.\d+)?)(?:[-〜~]\d+(?:\.\d+)?)?\s*(?:秒|%|％|G|ゴールド|ダメージ|AD|AP|HP|MS|マナ)?\s*から\s*"
    r"(\d+(?:\.\d+)?)(?:[-〜~]\d+(?:\.\d+)?)?\s*(?:秒|%|％|G|ゴールド|ダメージ|AD|AP|HP|MS|マナ)?\s*"
    r"(?:へ|へと|に)\s*(増加|上昇|延長|強化|アップ|減少|低下|短縮|半減|ダウン)"
)


def detect_numeric_direction_mismatch(text):
    """「AからBへ(と)増加/減少」の大小関係が矛盾している表現を検出する（TS版と同一ルール）。"""
    if not text:
        return None
    for m in _NUMERIC_CHANGE_RE.finditer(text):
        before = float(m.group(1))
        after = float(m.group(2))
        verb = m.group(3)
        if before == after:
            continue
        if verb in _INCREASE_VERBS and before > after:
            return m.group(0)
        if verb in _DECREASE_VERBS and before < after:
            return m.group(0)
    return None


def _check_article_quality(article, is_short=False, fact_count=0):
    """記事の品質（タイトル・本文・文字数・文末途切れ・逃げ言葉・数値増減矛盾）を検証する。問題があれば (False, 理由) を返す。"""
    if not _valid_article(article):
        return False, "title または summary が不足しています"

    summary = (article.get("summary") or "").strip()
    chars = len(summary)
    min_chars = 250 if is_short else 750
    if chars < min_chars:
        return False, f"文字数が少なすぎます（{chars}字 / 基準: {min_chars}字以上）"

    if _is_truncated(summary):
        return False, f"本文が文の途中で終わっています（末尾: '{summary[-1]}')。句点で完結させてください"

    for phrase in FORBIDDEN_VAGUE_PHRASES:
        if phrase in summary:
            return False, f"抽象的な逃げ言葉（'{phrase}'）が含まれています。具体的な数値・スキル・盤面条件へ書き換えてください"

    mismatch = detect_numeric_direction_mismatch(summary)
    if mismatch:
        return False, f"数値の増減方向が矛盾しています（'{mismatch}'）。元数値と増加/減少・短縮の表現を一致させてください"

    return True, "OK"


def _extract_facts_for_chunk(
    title,
    channel,
    chunk_text,
    api_key,
    model,
    is_short=False,
    reanalysis=None,
    chunk_info=None,
    min_facts=4,
    max_attempts=3,
    ignore_quota_pause=False,
):
    """単一チャンク（または通常字幕全文）から Stage 1 の事実抽出を自律リトライ付きで行う。
    429 (GeminiQuotaError) はグローバルポーズを書かずに即座に呼び出し元へ伝播する（上位で多段モデル切替を行うため）。
    """
    extraction = None
    facts = []
    prefix_base = (
        f"抽出[{chunk_info['index']}/{chunk_info['total']}]"
        if chunk_info and chunk_info.get("total", 1) > 1
        else "抽出"
    )

    for attempt in range(max_attempts):
        extra_note = ""
        if attempt > 0:
            extra_note = (
                f"\n\n【再抽出・深掘り指示（試行 {attempt + 1}/{max_attempts}）】\n"
                f"前回の抽出では事実が不足していました（{len(facts)}件 / 必要: {min_facts}件以上）。\n"
                f"動画内の小さな判断（ウェーブ管理、リコールタイミング、スキル使用順・温存理由、アイテム選択の理由、対面との間合いやトレード条件等）、\n"
                f"プレイヤーが口にした具体的な判断・理由・数値を一切取りこぼさず、細部まで徹底的に抽出してください。"
            )
        prompt = build_extract_prompt(
            title,
            channel,
            chunk_text,
            is_short=is_short,
            reanalysis=reanalysis,
            chunk_info=chunk_info,
        )
        if extra_note:
            prompt += extra_note

        temp = 0.1 if attempt == 0 else (0.25 if attempt == 1 else 0.4)
        try:
            try:
                from llm_fallback_adapter import call_extract_facts_hybrid
                extraction = call_extract_facts_hybrid(
                    prompt,
                    api_key,
                    model,
                    temperature=temp,
                    log_prefix=f"{prefix_base}-{attempt + 1}",
                    ignore_quota_pause=ignore_quota_pause,
                )
            except ImportError:
                extraction = call_gemini_json(
                    prompt,
                    api_key,
                    model,
                    max_tokens=8192,
                    temperature=temp,
                    log_prefix=f"{prefix_base}-{attempt + 1}",
                    ignore_quota_pause=ignore_quota_pause,
                )
            if not isinstance(extraction, dict):
                raise ValueError("抽出結果が JSON オブジェクトではありません")
            facts = _clean_facts(extraction.get("facts"))
            extraction["facts"] = facts
            if len(facts) >= min_facts:
                return extraction
            print(f"[{prefix_base}] 事実が基準未満です（{len(facts)}件 < {min_facts}件）。指示を強化して再試行 ({attempt + 1}/{max_attempts})")
        except GeminiQuotaError:
            raise
        except Exception as e:
            if _is_quota_error(e):
                raise GeminiQuotaError(str(e)) from e
            if attempt == max_attempts - 1:
                raise
            print(f"[{prefix_base}] エラー発生: {e}。再試行 ({attempt + 1}/{max_attempts})")
            time.sleep(2)

    return extraction or {"facts": facts}


def generate_article(title, channel, transcript, api_key, model, is_short=False, reanalysis=None, ignore_quota_pause=False):
    """字幕 → ①事実抽出（長尺30,000字超はチャンク分割抽出＆統合・自己修復） → ②記事化（完全性検証・最大3回）。
    戻り値は記事の dict（title/summary/genre/tags/champion/analysis_meta）。

    基準:
      - 長尺対応: transcript が 30,000字を超える場合は打ち切らずにチャンク分割して複数回抽出し統合。
      - クォータ保護: gemini_quota_pause.json による一時停止中や429時は即時 GeminiQuotaError を送出。
      - 事実抽出: 通常動画は4件以上、Shortsは1件以上。不足時は指示を強化して再抽出。
      - 記事化: 通常動画は750字以上、文末完結（途切れなし）。不備時は最大3回まで再生成。
      - 3回試行しても基準を満たせない場合は ValueError / RuntimeError（不完全な記事を保存させない）。
    """
    min_facts = 1 if is_short else 4
    chunks = split_transcript_chunks(transcript)
    is_chunked = len(chunks) > 1

    # ① 事実抽出（通常は単一、30,000字超はチャンク分割抽出 → 統合）
    if not is_chunked:
        extraction = _extract_facts_for_chunk(
            title,
            channel,
            chunks[0],
            api_key,
            model,
            is_short=is_short,
            reanalysis=reanalysis,
            chunk_info=None,
            min_facts=min_facts,
            max_attempts=3,
            ignore_quota_pause=ignore_quota_pause,
        )
        facts = extraction.get("facts") or []
        print(f"[抽出] 完了 ({model}): {len(facts)}件")
    else:
        print(
            f"[抽出] 長尺字幕（{len(transcript or '')}字 > {LONG_TRANSCRIPT_THRESHOLD_CHARS}字）を "
            f"{len(chunks)} チャンクに分割して抽出・統合します"
        )
        chunk_results = []
        last_chunk_err = None
        for idx, chunk_text in enumerate(chunks, start=1):
            if idx > 1 and TRANSCRIPT_CHUNK_INTERVAL_SEC > 0:
                time.sleep(TRANSCRIPT_CHUNK_INTERVAL_SEC)
            start_ts, end_ts = _extract_ts_range(chunk_text)
            cinfo = {"index": idx, "total": len(chunks), "start_ts": start_ts, "end_ts": end_ts}
            try:
                res = _extract_facts_for_chunk(
                    title,
                    channel,
                    chunk_text,
                    api_key,
                    model,
                    is_short=is_short,
                    reanalysis=reanalysis,
                    chunk_info=cinfo,
                    min_facts=1,
                    max_attempts=2,
                    ignore_quota_pause=ignore_quota_pause,
                )
                chunk_results.append(res)
                print(
                    f"[抽出[{idx}/{len(chunks)}]] 完了: {len(res.get('facts') or [])}件"
                    + (f" ({start_ts}〜{end_ts})" if start_ts and end_ts else "")
                )
            except GeminiQuotaError:
                # 429 / クォータ一時停止時は残りチャンクを叩かず即中断して上位（pending据え置き）へ返す
                raise
            except Exception as ce:
                last_chunk_err = ce
                print(f"[抽出[{idx}/{len(chunks)}]] チャンク抽出に失敗（他チャンクの結果で継続）: {ce}")

        if not chunk_results:
            raise RuntimeError(f"長尺字幕の全{len(chunks)}チャンクで事実抽出に失敗しました: {last_chunk_err}")

        extraction = _merge_chunk_extractions(chunk_results, is_short=is_short)
        facts = extraction.get("facts") or []
        print(f"[抽出] 完了 ({model}): {len(facts)}件")
        print(f"[抽出] {len(chunk_results)}/{len(chunks)} チャンクを統合完了: 重複排除後 {len(facts)}件")

    if not facts or len(facts) < min_facts:
        raise ValueError(f"字幕から十分な事実を抽出できませんでした（{len(facts)}件 / 基準: {min_facts}件以上）。実況なし・雑談動画の可能性があります")

    if is_short:
        extraction["video_type"] = "shorts"

    # 汎用テーマ動画で例示チャンプへ誤分類されていた場合は Unknown へ戻す（将来の自動承認安全弁）
    if should_reset_generic_champion(title, extraction.get("champion"), facts):
        print(f"[補正] 汎用テーマ動画のチャンプ誤分類を検知: {extraction.get('champion')} -> Unknown")
        extraction["champion"] = "Unknown"

    # ② 記事化（完全性検証・自律リトライ最大3回）
    article = None
    for attempt in range(3):
        extra_prompt = ""
        if attempt > 0 and article:
            _, reason = _check_article_quality(article, is_short=is_short, fact_count=len(facts))
            extra_prompt = (
                f"\n\n【再生成指示（試行 {attempt + 1}/3）】\n"
                f"前回の出力に以下の不備がありました: {reason}\n"
                f"抽出された事実（全{len(facts)}件）のすべての項目を省略せず、状況・行動・理由を具体的に完全な日本語で記述してください。\n"
                f"文字数は必ず{'300' if is_short else '1000'}文字以上とし、文末は必ず句点（。）で文章を完結させてください。絶対に文の途中で切れてはいけません。"
            )
        base_prompt = build_write_prompt(title, channel, extraction, transcript=transcript, is_short=is_short, reanalysis=reanalysis)
        temp = 0.25 if attempt == 0 else (0.35 if attempt == 1 else 0.5)
        article = call_gemini_json(
            base_prompt + extra_prompt,
            api_key,
            model,
            max_tokens=8192,
            temperature=temp,
            log_prefix=f"記事化-{attempt + 1}",
            ignore_quota_pause=ignore_quota_pause,
        )

        ok, reason = _check_article_quality(article, is_short=is_short, fact_count=len(facts))
        if ok:
            break
        print(f"[記事化] 品質基準不合格 ({reason})。再試行 ({attempt + 1}/3)")

    ok, reason = _check_article_quality(article, is_short=is_short, fact_count=len(facts))
    if not ok:
        raise RuntimeError(f"記事の品質基準を満たせませんでした（3回試行後も不合格: {reason}）")

    if not article.get("champion") or article.get("champion") == "Unknown":
        article["champion"] = extraction.get("champion") or "Unknown"
    article.setdefault("genre", "LoL攻略")
    tags = list(article.get("tags") or [])
    is_multi = bool(article.get("is_multi_champion") or extraction.get("is_multi_champion") or ("," in str(article.get("champion", ""))))
    if is_multi and "複数チャンピオン" not in tags:
        tags.append("複数チャンピオン")
    article["tags"] = tags
    cats = {}
    sit_counts = {}
    for f in facts:
        cats[f["category"]] = cats.get(f["category"], 0) + 1
        st = f.get("situation_tag")
        if st in SITUATION_TAGS:
            sit_counts[st] = sit_counts.get(st, 0) + 1
    max_saved_facts = 50 if is_chunked else 30
    article["analysis_meta"] = {
        "prompt_version": PROMPT_VERSION,
        "model": model,
        "video_type": extraction.get("video_type"),
        # SPEC 59: ingest_knowledge_cards.convert_fact が role 必須・champion を
        # subject フォールバックに使う。書かないと全 fact がスキップされカード0件になる。
        # 取れなかった場合は null / "Unknown" のまま残し、推測で埋めない。
        "role": infer_explicit_role(extraction.get("role"), title=title, tags=tags),
        "champion": article.get("champion"),
        "is_multi_champion": is_multi,
        "chunk_count": len(chunks),
        "transcript_chars": len(transcript or ""),
        "fact_count": len(facts),
        "facts_with_reason": sum(1 for f in facts if f.get("reason")),
        "facts_with_numbers": sum(1 for f in facts if f.get("numbers")),
        "facts_with_ts": sum(1 for f in facts if f.get("ts")),
        "facts_with_action_trigger": sum(1 for f in facts if f.get("action_trigger")),
        "uncertain_count": sum(1 for f in facts if f.get("uncertain")),
        "categories": cats,
        "situation_tags": sit_counts,
        "not_covered": [c for c in (extraction.get("not_covered") or []) if c in CATEGORIES],
        "enemy": extraction.get("enemy"),
        # 2026-10-20: 承認画面で全文を読まずに判断できるよう、抽出した事実の一覧も残す（件数だけでは中身が分からなかった）
        "facts": [
            {k: (str(f.get(k))[:200] if f.get(k) is not None else None)
             for k in (
                 "category", "situation_tag", "action_trigger",
                 "subject_champion", "enemy_champion",
                 "claim", "condition", "reason", "numbers", "ts",
             )}
            | {"uncertain": bool(f.get("uncertain"))}
            for f in facts[:max_saved_facts]
        ],
    }
    return article


def link_timestamps(summary, video_url):
    """本文の [MM:SS] を動画のその時刻へのリンクにする"""
    m = re.search(r"(?:v=|youtu\.be/|shorts/)([a-zA-Z0-9_-]{11})", video_url or "")
    if not summary or not m:
        return summary
    vid = m.group(1)

    def repl(mt):
        ts = mt.group(1)
        parts = [int(p) for p in ts.split(":")]
        sec = parts[0] * 60 + parts[1] if len(parts) == 2 else parts[0] * 3600 + parts[1] * 60 + parts[2]
        return f"[▶ {ts}](https://youtu.be/{vid}?t={sec})"

    # [MM:SS] および [実演 MM:SS] の双方を動画リンクへ変換する（すでに [▶ ...] 済みのものは触らない）
    return re.sub(r"(?<!▶ )\[(?:実演\s*)?(\d{1,2}:\d{2}(?::\d{2})?)\](?!\()", repl, summary)
