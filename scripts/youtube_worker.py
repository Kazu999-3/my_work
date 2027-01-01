# ============================================================
# YouTube解析クラウドワーカー (#88)
# PC常駐デーモンの代替として GitHub Actions 上で動く。
#   youtube_queue(pending) → yt-dlpで字幕取得 → Geminiで攻略バイブル生成
#   → personal_knowledge へ保存 → queueをcompletedに更新
# 必要な環境変数: SUPABASE_URL, SUPABASE_SERVICE_KEY, GEMINI_API_KEY
# ============================================================
import os, re, json, glob, math, subprocess, sys, time
import urllib.request, urllib.error
from pathlib import Path
from datetime import datetime, timezone

def check_video_freshness(published_at_str, title=""):
    """動画の公開日およびタイトルから鮮度・旧パッチ判定を行う（検索汚染防止・ジョージぱぱ原則）。
    60日以上前の動画、または前シーズン以前の動画は旧パッチとして扱う。
    """
    days_ago = None
    is_stale = False
    pub_date_display = None

    if published_at_str:
        try:
            clean_str = str(published_at_str).replace("Z", "+00:00")
            dt = datetime.fromisoformat(clean_str)
            if dt.tzinfo is None:
                dt = dt.replace(tzinfo=timezone.utc)
            now = datetime.now(timezone.utc)
            delta = now - dt
            days_ago = max(0, delta.days)
            pub_date_display = dt.strftime("%Y-%m-%d")
            if days_ago > 60 or dt.year < now.year - 1:
                is_stale = True
        except Exception:
            pass

    # タイトルに明示的に古いシーズン表記がある場合 (Season 14, 15, S14, S15, パッチ14.xなど)
    if re.search(r"\b(s1[0-5]|season\s*1[0-5]|パッチ\s*1[0-5]\.|patch\s*1[0-5]\.)", title or "", re.IGNORECASE):
        is_stale = True

    return {
        "is_stale": is_stale,
        "days_ago": days_ago,
        "pub_date_display": pub_date_display,
    }

# Windowsのコンソール(cp932)では絵文字や記号で UnicodeEncodeError になるため。
# 元々GitHub Actions(Linux/UTF-8)専用だったのでこの手当てが無かった。
try:
    sys.stdout.reconfigure(encoding='utf-8')
    sys.stderr.reconfigure(encoding='utf-8')
except Exception:
    pass

# ローカル実行時は .env から環境変数を読む（2026-09-23 追加）。
# このワーカーは元々 GitHub Actions 専用で、環境変数がプロセスに注入されている
# 前提だった。そのため TODO に載っていたローカル実行コマンドが
#   KeyError: SUPABASE_URL
# で即落ちしていた。load_dotenv は既存の環境変数を上書きしないので、
# GitHub Actions 側の挙動は変わらない。
try:
    from dotenv import load_dotenv
    _root = Path(__file__).resolve().parent.parent
    for _env in [_root / "04_PORTAL" / ".env.local", _root / "04_PORTAL" / ".env", _root / ".env"]:
        if _env.exists():
            load_dotenv(_env)
    # SUPABASE_URL は名前が揺れるので、ポータル側の名前からも補う
    if not os.environ.get("SUPABASE_URL"):
        _url = os.environ.get("NEXT_PUBLIC_SUPABASE_URL")
        if _url:
            os.environ["SUPABASE_URL"] = _url
except ImportError:
    pass  # GitHub Actions では python-dotenv が無くても環境変数が直接入っている

from notify import notify, COLOR_OK, COLOR_WARN
from video_filter import is_shorts_video, detect_other_game_title
from resource_guard import check_heavy_task_allowed, unload_ollama_models
# 字幕→記事の2段階パイプライン（2026-10-19。旧 gemini_summarize の「7章固定・5,000字以上」を置き換え）
from article_pipeline import (
    generate_article,
    vtt_to_timestamped_text,
    link_timestamps,
    GeminiQuotaError,
    _clean_facts,
    _is_duplicate_fact,
    _merge_two_facts,
    SITUATION_TAGS,
    CATEGORIES,
    infer_explicit_role,
    is_daily_quota_error,
)

# チャンピオン判定モジュール（DDragon公式173体＋タイトル照合）
_lol_core_dir = Path(__file__).resolve().parent.parent / "03_SYSTEMS" / "v2_CORE" / "_LOL"
if str(_lol_core_dir) not in sys.path:
    sys.path.insert(0, str(_lol_core_dir))
try:
    from champ_id_normalizer import determine_champion, determine_champions, detect_champions_from_text, resolve_roster_champion
except ImportError:
    def determine_champion(t, f=None): return f or "Unknown"
    def determine_champions(t, f=None): return f or "Unknown"
    def resolve_roster_champion(c): return c

SUPABASE_URL = os.environ["SUPABASE_URL"].rstrip("/")
# シークレット名は環境によって揺れる（Vercelは SUPABASE_SERVICE_ROLE_KEY、
# 旧バッチは SUPABASE_KEY 等）。どれでも拾えるようにする。
SUPABASE_KEY = (
    os.environ.get("SUPABASE_SERVICE_KEY")
    or os.environ.get("SUPABASE_SERVICE_ROLE_KEY")
    or os.environ.get("SUPABASE_KEY")
    or ""
).strip()
if not SUPABASE_KEY:
    sys.exit(
        "❌ Supabaseのキーが未設定です。GitHubのSecretsに "
        "SUPABASE_SERVICE_ROLE_KEY（推奨）または SUPABASE_KEY を登録してください。"
    )
GEMINI_KEY = os.environ["GEMINI_API_KEY"]
DEFAULT_GEMINI_MODEL = "gemini-3.8-flash"
GEMINI_FALLBACK_MODELS = (
    "gemini-3.8-flash",
    "gemini-3.7-flash",
    "gemini-3-flash-preview",
    "gemini-3.5-flash",
    "gemini-3.5-flash-lite",
)
FORBIDDEN_GEMINI_MODELS = frozenset({"gemini-3.1-flash-lite", "gemini-2.5-flash"})


def resolve_gemini_model(raw_model, default=DEFAULT_GEMINI_MODEL):
    """環境変数で禁止/非推奨モデルが指定されていても安定モデルへ自動補正する。"""
    candidate = (raw_model or "").strip()
    if not candidate:
        return default, None
    if candidate in FORBIDDEN_GEMINI_MODELS:
        return (
            default,
            f"環境変数に非推奨モデル '{candidate}' が指定されていたため '{default}' へ自動補正しました",
        )
    return candidate, None


def build_model_fallback_chain(primary_model=None, fallback_models=GEMINI_FALLBACK_MODELS):
    """優先モデルを先頭にし、重複を除いた多段フォールバックモデル列を返す。"""
    primary, _ = resolve_gemini_model(primary_model)
    ordered = []
    for m in (primary, *fallback_models):
        mm = (m or "").strip()
        if mm and mm not in FORBIDDEN_GEMINI_MODELS and mm not in ordered:
            ordered.append(mm)
    return ordered


# ポータル側(lib/geminiClient.ts)と同じ安定モデルに揃える（2026-10-29健全化）。
# 3.1-flash-lite は503過負荷、2.5-flash は日次20回上限の地雷があるため使用禁止。
GEMINI_MODEL, _gm_warn = resolve_gemini_model(os.environ.get("GEMINI_MODEL"))
if _gm_warn:
    print(f"⚠️ [GEMINI_MODEL] {_gm_warn}", file=sys.stderr)
MAX_ITEMS = int(os.environ.get("MAX_ITEMS", "3"))
# 1回の実行で新しい動画に着手してよい時間（秒）。PCデーモンはこのスクリプトを2400秒で強制終了するため、
# 3本目の途中で切られて再試行を繰り返さないよう、経過したら残りは次の実行（10分おき）に回す。
# 2026-10-05 に9月から残っていた長尺動画をまとめて処理した際、40分の強制終了が8回連続した
RUN_TIME_BUDGET_SEC = int(os.environ.get("RUN_TIME_BUDGET_SEC", "1500"))
# 字幕が無い動画をWhisperで文字起こしするか。CPUで走るため1本あたり数分かかる。
ENABLE_WHISPER = os.environ.get("ENABLE_WHISPER", "1") not in ("0", "false", "False")
WHISPER_MODEL = os.environ.get("WHISPER_MODEL", "base")
# Whisper(CPU)で文字起こしする動画の最大長。これを超える・長さ不明の動画は映像解析へ回す（40分のタスク制限対策）
WHISPER_MAX_SEC = int(os.environ.get("WHISPER_MAX_SEC", "1200"))
# 字幕が取れない動画を Gemini の映像解析で処理するか。
# Gemini が YouTube URL を直接読むため yt-dlp を使わず、cookie も bot判定も無関係。
# 2026-09-23 実測: 12分の動画・低解像度で 約88,000トークン / 79秒。
# 字幕がある動画にも使うと質は上がるがトークンが2桁増えるので、既定では
# 「字幕が取れなかったときだけ」にしている（ENABLE_VIDEO_ANALYSIS_ALWAYS=1 で全件）。
ENABLE_VIDEO_ANALYSIS = os.environ.get("ENABLE_VIDEO_ANALYSIS", "1") not in ("0", "false", "False")
ENABLE_VIDEO_ANALYSIS_ALWAYS = os.environ.get("ENABLE_VIDEO_ANALYSIS_ALWAYS", "0") in ("1", "true", "True")
# 映像解析に使うモデル。2026-10-29: 2.5-flashの20回制限トラップを排除し 3.5-flash へ統一。
VIDEO_MODEL, _vm_warn = resolve_gemini_model(os.environ.get("VIDEO_MODEL"))
if _vm_warn:
    print(f"⚠️ [VIDEO_MODEL] {_vm_warn}", file=sys.stderr)
VIDEO_PROMPT_VERSION = "video-v2-facts-2027"
# 映像解析で読む最大秒数。低解像度で約103トークン/秒（2026-09-23実測: 12分で74,179）。
# 長さ不明(99999)の動画は長時間配信のアーカイブが多く、丸ごと渡すと入力上限(約100万)超過の
# 400 INVALID_ARGUMENT で失敗し続けていた（2026-10-04: "KHA SHYVANA TO RANK 1" 等）。長い動画は先頭だけを解析する。
# 35分(約22万トークン)にしているのは、無料枠の 1分あたり25万トークン(TPM) に1回で収めるため。
MAX_VIDEO_ANALYSIS_SEC = int(os.environ.get("MAX_VIDEO_ANALYSIS_SEC", "2100"))
# 長さが分かっている動画は35分ずつ最大この区間数まで分割して読む（2026-10-04 ユーザー判断: 上限付き分割）
MAX_VIDEO_CHUNKS = int(os.environ.get("MAX_VIDEO_CHUNKS", "3"))
# 区間の間隔。無料枠の 1分あたり25万トークン を超えないよう1分以上空ける
VIDEO_CHUNK_INTERVAL_SEC = int(os.environ.get("VIDEO_CHUNK_INTERVAL_SEC", "65"))
# Gemini映像解析APIの1回あたりのHTTPタイムアウト（秒）。
# google-genai の HttpOptions.timeout は既定 None（無期限待機）のため、応答が詰まると
# PCデーモンの2400秒強制終了まで40分間ハングし続けていた（2026-12-03実測）。
# 既定300秒（5分）で打ち切り、ハングによる2400秒強制終了を根絶する。
VIDEO_API_TIMEOUT_SEC = int(os.environ.get("VIDEO_API_TIMEOUT_SEC", "300"))
DURATION_UNKNOWN = 99999
# Pilot 指示文41: 「字幕なし」かつ「2時間超」の長尺動画（ライブ配信アーカイブ等）は
# Whisper上限超過・映像解析2400秒タイムアウトで失敗がほぼ確実なため自動解析の対象から外す。
# 字幕がある長尺動画は対象外にしない。閾値は環境変数または定数で変更可能。
MAX_NO_SUBTITLE_VIDEO_SEC = int(os.environ.get("MAX_NO_SUBTITLE_VIDEO_SEC", "7200"))
# これ未満の文字数なら「実況なし」とみなしてGeminiへ渡さない
WHISPER_MIN_CHARS = int(os.environ.get("WHISPER_MIN_CHARS", "500"))

MAX_RETRY = 3

class NoTranscript(RuntimeError):
    """字幕が取得できなかった。再試行しても回復しないので区別する。"""


class NonInstructionalVideo(RuntimeError):
    """LoL攻略要素を含まない雑談・ネタ動画。記事保存せずキューをクローズする。"""

class GeminiQuotaExceeded(RuntimeError):
    """Gemini API の利用上限(429 RESOURCE_EXHAUSTED)。動画の問題ではないため retry_count を消費しない。
    (2026-10-03: 映像解析の経路に429の扱いが無く、日次上限に達していた数時間で13本が
    retry_count を使い切って error_generation に固定された)"""


# 利用上限に当たったら、この時刻までワーカーの実行自体を見送る（数分おきに429を叩き続けないため）
QUOTA_PAUSE_FILE = Path(__file__).resolve().parent.parent / "03_SYSTEMS" / "logs" / "gemini_quota_pause.json"
QUOTA_PAUSE_MIN = 60


def _is_quota_error(err) -> bool:
    code = getattr(err, "code", None)
    err_str = str(err).lower()
    if code in (429, 503):
        return True
    temporary_indicators = (
        "resource_exhausted", "resourceexhausted",
        "unavailable", "503", "high demand", "spikes in demand",
        "temporary failure", "overloaded", "servererror"
    )
    return any(ind in err_str for ind in temporary_indicators)


def _quota_paused_until():
    try:
        until = json.loads(QUOTA_PAUSE_FILE.read_text(encoding="utf-8")).get("until", 0)
        return until if until > time.time() else None
    except Exception:
        return None


def _set_quota_pause(reason: str):
    try:
        QUOTA_PAUSE_FILE.parent.mkdir(parents=True, exist_ok=True)
        until = time.time() + QUOTA_PAUSE_MIN * 60
        QUOTA_PAUSE_FILE.write_text(json.dumps({"until": until, "reason": reason[:300]}, ensure_ascii=False), encoding="utf-8")
    except Exception as e:
        print(f"⚠️ 一時停止ファイルの書き込みに失敗: {e}", file=sys.stderr)


# 処理中の動画を記録するファイル。デーモンは900秒でこのスクリプトを強制終了するため、
# そのとき処理していた動画は失敗として記録されず pending のまま残り、次の回も同じ動画から
# 始まって同じところで止まり続けていた（2026-09-26〜10-02 に毎日数件〜23件のタイムアウト）。
# 着手時に書き、処理を終えたら消す。次の回に残っていれば「前回これで時間切れになった」と分かる。
INFLIGHT_FILE = Path(__file__).resolve().parent.parent / "03_SYSTEMS" / "logs" / "youtube_worker_inflight.json"


def _set_inflight(vid: str):
    try:
        INFLIGHT_FILE.parent.mkdir(parents=True, exist_ok=True)
        INFLIGHT_FILE.write_text(json.dumps({"vid": vid, "started": time.time()}), encoding="utf-8")
    except Exception as e:
        print(f"⚠️ 処理中ファイルの書き込みに失敗: {e}", file=sys.stderr)


def _clear_inflight():
    try:
        INFLIGHT_FILE.unlink(missing_ok=True)
    except Exception:
        pass


def _penalize_timed_out_video():
    """前回の実行が時間切れで強制終了されていたら、その動画の再試行回数を増やして優先度を下げる"""
    try:
        data = json.loads(INFLIGHT_FILE.read_text(encoding="utf-8"))
    except Exception:
        return
    _clear_inflight()
    vid = data.get("vid")
    if not vid:
        return
    rows = sb("GET", f"youtube_queue?id=eq.{vid}&select=id,title,status,retry_count") or []
    if not rows or rows[0].get("status") != "pending":
        return  # 既に別の経路で完了・失敗が記録されている
    row = rows[0]
    retry = (row.get("retry_count") or 0) + 1
    payload = {"retry_count": retry, "priority": "low"}
    if retry >= MAX_RETRY:
        base = re.sub(r"\s*\[エラー:.*\]", "", row.get("title") or "").strip()
        payload["status"] = "error_generation"
        payload["title"] = f"{base} [エラー: 処理が時間切れ(900秒)で{retry}回中断されたため打ち切り]"
    sb("PATCH", f"youtube_queue?id=eq.{vid}", payload)
    print(f"⏬ 前回時間切れになった動画の優先度を下げました ({retry}/{MAX_RETRY}): {vid}")


class RateLimited(RuntimeError):
    """YouTube側のレート制限(429)やbot判定によるエラー。「字幕が存在しない」動画とは異なり、
    時間を置けば成功する可能性が高いため、NoTranscriptとは区別してリトライ対象(pending)に戻す。
    (2026-08-10: この区別が無く、429もNoTranscript扱いでerror_no_transcript(リトライなし)に
    即確定していたため、一時的な制限のはずの動画が永久に処理されない状態になっていた)"""

def sb(method, path, body=None, prefer=None):
    req = urllib.request.Request(f"{SUPABASE_URL}/rest/v1/{path}", method=method)
    req.add_header("apikey", SUPABASE_KEY)
    req.add_header("Authorization", f"Bearer {SUPABASE_KEY}")
    req.add_header("Content-Type", "application/json")
    if prefer: req.add_header("Prefer", prefer)
    data = json.dumps(body).encode() if body is not None else None
    try:
        with urllib.request.urlopen(req, data=data, timeout=60) as r:
            t = r.read().decode()
            return json.loads(t) if t else None
    except urllib.error.HTTPError as e:
        # エラー本文を必ず拾う（2026-09-23）。従来は e をそのまま投げており
        # 「HTTP Error 409: Conflict」としか残らず、どのテーブルのどの制約に
        # ぶつかったのか分からなかった。実際それで原因特定に時間を要した。
        detail = ""
        try:
            detail = e.read().decode()[:300]
        except Exception:
            pass
        if e.code == 401:
            # キーが空・別プロジェクトのキー・失効のいずれか。原因を明示して即終了する。
            sys.exit(
                "❌ Supabaseに認証拒否されました (401)。GitHubのSecretのキーが正しいか、"
                "対象プロジェクトのものか確認してください。"
            )
        raise RuntimeError(
            "HTTP %s %s %s -> %s" % (e.code, method, path.split("?")[0], detail or "(本文なし)")
        ) from e

import tempfile, shutil

def select_best_subtitle_file(files):
    """取得した VTT 候補から最も翻訳崩壊が少ない原文字幕を選ぶ。

    優先順位:
      0: .ja-orig.vtt （日本語動画の原文）
      1: .en-orig.vtt （英語動画の原文。自動翻訳 .ja.vtt より優先）
      2: .en.vtt / .en-*.vtt （英語字幕）
      3: .ja.vtt / .ja-*.vtt （手動日本語などフォールバック）
      4: その他
    """
    if not files:
        return None

    def _score(path):
        name = os.path.basename(str(path)).lower()
        if name.endswith(".ja-orig.vtt"):
            return (0, name)
        if name.endswith(".en-orig.vtt"):
            return (1, name)
        if name.endswith(".en.vtt") or ".en-" in name:
            return (2, name)
        if name.endswith(".ja.vtt") or ".ja-" in name:
            return (3, name)
        return (4, name)

    return sorted(files, key=_score)[0]


def fetch_subtitles(url, vid):
    tmp_dir = tempfile.gettempdir()
    out = os.path.join(tmp_dir, f"yt_{vid}")

    yt_bin = shutil.which("yt-dlp") or shutil.which("yt-dlp.exe")
    cmd = [yt_bin] if yt_bin else [sys.executable, "-m", "yt_dlp"]

    cmd.extend([
        "--skip-download", "--write-subs", "--write-auto-subs",
        "--sub-langs", "ja-orig,en-orig,en,ja", "--sub-format", "vtt",
        # android_vr は署名済み直リンクを返すためcookie併用時にも弾かれにくい。
        # android/webは非cookie時の保険として残す（2026-07-31実測でandroid_vrが最も安定）。
        "--extractor-args", "youtube:player_client=android_vr,android,web",
        "-o", out, url
    ])
    # クライアント偽装だけでは防ぎきれないため cookie を併用する。
    # 2026-07実測: これが無いとGitHub Actions上の字幕取得は実質100%失敗する。
    # 2026-09-21: ここはシークレット(YOUTUBE_COOKIES_TXT)しか見ておらず、ローカルの
    # `.env`に設定された YT_DLP_COOKIES_FROM が効かなかったため、共通モジュールへ集約した。
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    from yt_dlp_cookies import get_cookie_cli_args, get_ffmpeg_cli_args
    cmd.extend(get_cookie_cli_args())
    cmd.extend(get_ffmpeg_cli_args())
    # ⚠️ 2026-09-23: 429（Too Many Requests）はその場で待って再試行する。
    # 従来は1回叩いて429なら即RateLimitedにしていたため、次のワーカー起動まで
    # 何分も空いたうえに retry_count だけが減っていった。実測では59件のエラーのうち
    # 23件がこの429で、いずれも retry_count を3まで使い切って error_generation に
    # 固定されていた（2026-09-22 16:53〜2026-09-23 08:54 に発生）。
    BACKOFF_SEC = [10, 30]
    chosen = None
    for attempt in range(len(BACKOFF_SEC) + 1):
        res = subprocess.run(cmd, capture_output=True, text=True, timeout=300)
        files = glob.glob(f"{out}*.vtt")
        if files:
            chosen = select_best_subtitle_file(files)
            break
        err = (res.stderr or "").strip()
        tail = err.splitlines()[-1] if err else "(yt-dlpの出力なし)"

        # ⚠️ ログイン認証必須 ("Sign in to confirm you're not a bot" 等) は
        # 一時的なレート制限(429)ではなく「その動画自体がログイン必須」であるため、
        # 永久リトライさせずに字幕なし/取得不能として通常フォールバックさせる
        if "sign in to confirm" in err.lower():
            print(f"  [認証必須/bot制限] {vid}: ログイン必須の動画のため通常フローへフォールバック", file=sys.stderr)
            return None

        is_limited = "bot" in err.lower() or "429" in err
        if not is_limited:
            # yt-dlpのstderr末尾は ffmpeg の警告など無関係な行であることが多く、
            # 実際の失敗理由が埋もれる。ERROR行があればそちらを優先して出す。
            reason = next((l for l in reversed(err.splitlines()) if "ERROR" in l), tail)
            print(f"  [字幕なし] {vid}: {reason}", file=sys.stderr)
            return None
        if attempt < len(BACKOFF_SEC):
            wait = BACKOFF_SEC[attempt]
            print(f"  ⏳ 429/bot判定。{wait}秒待って再試行 ({attempt + 1}/{len(BACKOFF_SEC)}): {vid}", file=sys.stderr)
            time.sleep(wait)
            continue
        print(f"  ⚠️ IP制限が解消しません（YouTubeがbot判定）: {vid}", file=sys.stderr)
        raise RateLimited(tail)
    # 2026-10-19: 時刻を残す（[MM:SS] を20秒おきに付ける）。記事の各記述に「動画の何分何秒の話か」を
    # 付けられるようにするため。以前は時刻を捨てて本文だけにしていた。
    print(f"  📝 字幕採用: {os.path.basename(chosen)}")
    with open(chosen, encoding="utf-8", errors="ignore") as fh:
        text = vtt_to_timestamped_text(fh.read())
    for f in glob.glob(f"{out}*"):
        try: os.remove(f)
        except Exception: pass
    return text

_CATEGORY_KEYS_STR = " / ".join(f"{k}={v}" for k, v in CATEGORIES.items())
_SITUATION_TAG_LIST_STR = " / ".join(f"{k}={v}" for k, v in SITUATION_TAGS.items())
_SITUATION_TAG_KEYS_STR = ", ".join(SITUATION_TAGS.keys())

VIDEO_PROMPT = f"""あなたはLoLのコーチです。この動画から、**視聴者が自分の試合で再現できる判断ルール**と**構造化された事実（facts）**を抜き出してください。

【攻略動画かどうかの事前判定（最重要）】
この動画がLoLの戦術・立ち回り・ビルド・メカニクス・マッチアップのいずれの実戦知識も含まない場合（ストリーマー同士の容姿・日常雑談、単なるリアクション・ネタ切り抜き等）は、`is_lol_instructional` を `false`、`non_instructional_reason` に短い理由を書き、`facts` は空配列 `[]` にすること。無理やり「なし」で記事を作らないこと。

【絶対に書かないこと】
- 動画で何が起きたかの実況・あらすじ
- 「〜と解説しています」という伝聞
- その試合でしか使えない固有の展開

【まず動画の種類を判定し、理由の説明軸をそれに合わせること】
- マクロ（試合運び）… リソース / テンポ / 視界 / 経験値 / オブジェクト のいずれかで説明する
- メカニクス（操作）… 射程 / クールダウン / 硬直 / 判定 / 反応時間 のいずれかで説明する
- ビルド（構成）……… パワースパイク / ステータス効率 / 対面の脅威 のいずれかで説明する
どの軸でも説明できないルールは**書かないこと**。「強いから」「プロがやっているから」は理由ではない。

【実演タイムスタンプの記録】
各判断ルールやコンボ、重要なテクニックが動画内の「何分何秒」で実演・解説されているかを必ず記録してください（例: "02:15"）。

【動画に無いことは書かない】
- 現在のパッチでの強さ・勝率・流行のビルドなど、動画で語られていない知識で埋めないこと
- 動画で扱っていない見出しは作らないこと（下の構成のうち該当しない節は省く）。文字数の目安は無い
- 聞き取り・読み取りに自信の無い固有名詞（チャンピオン名・アイテム名）には直後に [要確認] を付ける
- 出力前に、各文が動画の内容に根拠を持つか確認し、根拠の無い文を削除すること

【facts の厳格ルール】
- `category`: {_CATEGORY_KEYS_STR} のどれか1つのキー
- `situation_tag`: 必ず固定10語彙（{_SITUATION_TAG_LIST_STR}）から1つ選ぶこと
- `action_trigger`: 試合中に即発動できる1行の行動トリガー（改行禁止・逃げ言葉禁止）
- `subject_champion` / `enemy_champion`: 英語公式IDまたは null

【優先順位】
「何を差し置いても先にやること」だけを**最大5件**。話題の羅列にしないこと。

【出力】純粋なJSONのみ（コードブロック不要）:
{{"is_lol_instructional": true,
 "non_instructional_reason": null,
 "title":"<日本語の記事タイトル>",
 "summary":"<下記のMarkdown構成で本文>",
 "genre":"<LoL攻略/ビルド/マクロ/その他 から1つ>",
 "tags":["<最大5つ>"],
 "champion":"<主題のチャンピオン英語ID。無ければUnknown>",
 "role":"<JUNGLE / TOP / MID / ADC / SUPPORT / UNKNOWN>",
 "key_clips":[{{"timestamp":"<MM:SS形式。例: 02:15>", "label":"<実演内容の簡潔な説明>"}}],
 "facts":[
   {{"category":"<9分類キー>",
    "situation_tag":"<固定10語彙({_SITUATION_TAG_KEYS_STR})から1つ>",
    "action_trigger":"<試合中に即発動する1行の行動トリガー（改行なし・逃げ言葉禁止）>",
    "subject_champion":"<操作チャンプ英語IDまたはnull>",
    "enemy_champion":"<敵チャンプ英語IDまたはnull>",
    "claim":"<1〜2文>",
    "condition":"<具体的状況条件>",
    "reason":"<論理的理由>",
    "numbers":"<数値またはnull>",
    "ts":"<MM:SSまたはnull>",
    "uncertain":false}}
 ]}}

summary は次の構成にすること:
## 🎬 この動画の種類
（マクロ / メカニクス / ビルド のどれか。理由の説明軸もここに明記）

## 🧭 判断ルール
### ルール1: <短い見出し> [実演: MM:SS]
- **状況**: いつ・何が成立しているとき
- **行動**: 何をするか
- **理由**: 上の軸のどれかで説明
- **反例**: その条件が崩れたらどうするか
（ルール2以降も同じ形式で続ける。実演時間があれば見出し末尾に [実演: MM:SS] を付与）

## 🥇 優先順位（最大5件）

## ⚠️ よくあるミス
- **ミス** / **なぜ悪い** / **直し方** の3点セットで

## 📌 前提
（対象レート帯・パッチ・前提知識。動画から読み取れなければ「明示なし」と書く）

## 🤔 実戦への問いかけ（思考トリガー）
（この解説を実戦で活かすための、プレイヤー自身への具体的な問いかけを1行で提示。「何を学んだか？」のような汎用的な問いは【絶対厳禁】。例：「相手JGがLv3でBotガンクに見えたとき、自分のトップ側ヘラルド判断とリコールタイミングはどう動かすか？」のように具体的状況に基づく問い）

日本語で書くこと。チャンピオン名・アイテム名・ルーン名などの固有名詞のみ英語可。"""

SHORTS_PROMPT = f"""あなたはLoL(League of Legends)の最高峰戦術アナリスト・プロコーチAIです。
このショート動画（Shorts）の映像または字幕・音声から、**1分間で凝縮された核心テクニック・ワンポイントTips**と**構造化された事実（facts）**を漏れなく抽出してください。

【攻略動画かどうかの事前判定（最重要）】
LoLの戦術・コンボ・仕様・ビルド・対面対策を含まない場合（単なる雑談・容姿トーク・ネタ切り抜き・リアクション等）は、`is_lol_instructional` を `false`、`non_instructional_reason` に短い理由を書き、`facts` は空配列 `[]` にすること。

【厳格ルール】
- 存在しない長文の試合展開や架空のルーン・アイテムビルドを捏造（ハルシネーション）することは【絶対厳禁】です。
- 動画内で実際に解説・実演されている「小技」「コンボ手順」「隠れた仕様」「特定の対面対策」だけに集中して、高密度かつ端的に言語化してください。
- 動画で触れていない節は作らないこと。聞き取りに自信の無い固有名詞には直後に [要確認] を付けること。
- `facts[].situation_tag` は必ず固定10語彙（{_SITUATION_TAG_KEYS_STR}）から選び、`action_trigger` は1行（改行・逃げ言葉禁止）にすること。

【出力】純粋なJSONのみ（コードブロック不要）:
{{"is_lol_instructional": true,
 "non_instructional_reason": null,
 "title":"【1分Tips】<具体的で分かりやすい日本語タイトル>",
 "summary":"<下記のMarkdown構成で本文。動画が扱った内容だけを書く（文字数の目安は無い）>",
 "genre":"LoL攻略",
 "tags":["Shorts", "Tips", "<チャンピオン名英語>", "<関連タグ最大2つ>"],
 "champion":"<主題のチャンピオン英語ID。無ければUnknown>",
 "role":"<JUNGLE / TOP / MID / ADC / SUPPORT / UNKNOWN>",
 "facts":[
   {{"category":"<9分類キー({_CATEGORY_KEYS_STR})>",
    "situation_tag":"<固定10語彙({_SITUATION_TAG_KEYS_STR})から1つ>",
    "action_trigger":"<試合中に即発動する1行の行動トリガー（改行なし・逃げ言葉禁止）>",
    "subject_champion":"<操作チャンプ英語IDまたはnull>",
    "enemy_champion":"<敵チャンプ英語IDまたはnull>",
    "claim":"<1〜2文>",
    "condition":"<具体的状況条件>",
    "reason":"<論理的理由>",
    "numbers":"<数値またはnull>",
    "ts":"<MM:SSまたはnull>",
    "uncertain":false}}
 ]}}

summary は次の構成にすること:
# 💡 【1分Tips】<タイトル>

## 🎯 核心ポイント（何ができるテクニックか）
- このショート動画が教えているテクニック・小技の要点
- なぜこれが実戦で強いのか（ダメージ最大化、相手の反応不能、視界外からの強襲など）

## ⌨️ スキル操作・コンボ手順（キー入力順）
- **キー入力順**: 例: `E ➔ Flash ➔ Q ➔ AA`
- **操作のコツ・タイミング**: アニメーションキャンセル、入力受付時間、ブッシュ・壁の利用など

## ⚠️ 注意点・知っておくべき仕様
- 失敗しやすいポイント、仕様上の注意（敵がフラッシュを持っている時の挙動など）
- 反対にこの技を使わない方がいい状況（敵のCCが残っている時など）

## 🏆 実戦での活用シーン
- レーン戦でのキルライン、集団戦でのエンゲージ、ローム時など、どこで狙うべきか

## 🤔 実戦への問いかけ（思考トリガー）
- このTipsを実戦で発動するための、具体的状況に関する1行の問いかけ（汎用的な問いは禁止）

日本語で書くこと。チャンピオン名・アイテム名・スキルキーなどの固有名詞のみ英語可。"""


def parse_timestamp_to_seconds(ts_str):
    """'02:15' や '1:23:45' を秒数に変換"""
    try:
        parts = [int(p) for p in ts_str.strip().split(":")]
        if len(parts) == 2:
            return parts[0] * 60 + parts[1]
        elif len(parts) == 3:
            return parts[0] * 3600 + parts[1] * 60 + parts[2]
    except Exception:
        pass
    return None


def build_youtube_timestamp_url(video_url, ts_str):
    """動画URLとタイムスタンプ文字列から秒数リンクを生成"""
    sec = parse_timestamp_to_seconds(ts_str)
    if sec is None:
        return video_url
    # 短縮URL(youtu.be/VID) または 通常URL(watch?v=VID)
    vid_match = re.search(r"(?:v=|youtu\.be/)([a-zA-Z0-9_-]{11})", video_url)
    if vid_match:
        return f"https://youtu.be/{vid_match.group(1)}?t={sec}"
    sep = "&" if "?" in video_url else "?"
    return f"{video_url}{sep}t={sec}s"


def enrich_summary_with_timestamps(summary, key_clips, video_url):
    """本文中の [実演: MM:SS] や key_clips をクリッカブルな動画リンクへ変換"""
    if not summary:
        return summary

    # 1. 本文中の [実演: MM:SS] をリンクに変換
    def replace_inline_ts(match):
        ts = match.group(1)
        url = build_youtube_timestamp_url(video_url, ts)
        return f"[▶ {ts} 実演シーン]({url})"

    enriched = re.sub(r"\[(?:実演:\s*)?(\d{1,2}:\d{2}(?::\d{2})?)\]", replace_inline_ts, summary)

    # 2. key_clips があれば先頭にタイムスタンプ目次を追加
    if key_clips and isinstance(key_clips, list):
        clip_lines = []
        for c in key_clips:
            if not isinstance(c, dict): continue
            ts = c.get("timestamp") or ""
            label = c.get("label") or ""
            if ts and label:
                ts_url = build_youtube_timestamp_url(video_url, ts)
                clip_lines.append(f"> - [▶ {ts}]({ts_url}) **{label}**")
        if clip_lines:
            clip_header = "> ⏱️ **実演チャプター・キーシーン**\n" + "\n".join(clip_lines) + "\n\n"
            enriched = clip_header + enriched

    return enriched


def _is_timeout_error(err) -> bool:
    if isinstance(err, TimeoutError):
        return True
    name = type(err).__name__.lower()
    err_str = str(err).lower()
    return (
        "timeout" in name
        or "timed out" in err_str
        or "deadline_exceeded" in err_str
        or "deadline exceeded" in err_str
        or "readtimeout" in err_str
    )


def gemini_analyze_video(url, title, channel, is_short=False, duration_sec=None, extra_instructions="", run_started=None, model=None):
    """YouTube URL を Gemini に直接渡して解析する。

    model を明示指定した場合はその1モデルのみを実行する。
    省略時は build_model_fallback_chain(VIDEO_MODEL) の順で429/503時に自動切替する。
    """
    from google import genai
    from google.genai import types

    client = genai.Client(
        api_key=GEMINI_KEY,
        http_options=types.HttpOptions(timeout=VIDEO_API_TIMEOUT_SEC * 1000),
    )
    head = f"動画タイトル: {title}\nチャンネル: {channel}\n\n"
    if extra_instructions:
        # 承認画面の「再解析」から呼ばれた時の追加指示（理由・深掘りしたい観点・前回の記事）
        head += extra_instructions.strip() + "\n\n"
    prompt_text = SHORTS_PROMPT if is_short else VIDEO_PROMPT
    known = bool(duration_sec) and duration_sec < DURATION_UNKNOWN

    candidate_models = [model] if model else build_model_fallback_chain(VIDEO_MODEL)
    last_quota_err = None
    for idx, target_model in enumerate(candidate_models):
        try:
            if not is_short and known and MAX_VIDEO_ANALYSIS_SEC < duration_sec <= MAX_VIDEO_ANALYSIS_SEC * MAX_VIDEO_CHUNKS:
                return _analyze_video_in_chunks(
                    client, types, url, head, prompt_text, title, int(duration_sec),
                    run_started=run_started, model=target_model,
                )

            clip_end = None
            model_head = head
            if not is_short and (not known or duration_sec > MAX_VIDEO_ANALYSIS_SEC):
                clip_end = MAX_VIDEO_ANALYSIS_SEC
                model_head += f"（注意: 長時間の動画のため、冒頭{MAX_VIDEO_ANALYSIS_SEC // 60}分のみを解析対象としています。それ以降の内容に触れないこと）\n\n"
                print(f"  ✂️ 長さ{'不明' if not known else f'{duration_sec // 60}分'}のため、冒頭{MAX_VIDEO_ANALYSIS_SEC // 60}分だけを映像解析します ({target_model})")
            res = _generate_video(client, types, url, model_head, prompt_text, clip_end=clip_end, model=target_model)
            return _finish_video_result(res, (res.text or "").strip(), url, is_short, title=title, model=target_model)
        except NonInstructionalVideo:
            raise
        except GeminiQuotaExceeded as qe:
            last_quota_err = qe
            if idx < len(candidate_models) - 1:
                next_model = candidate_models[idx + 1]
                print(f"  ↻ [{target_model}] 利用上限/過負荷のため {next_model} へ切り替えます", file=sys.stderr)
                continue
            raise
        except Exception as e:
            if _is_quota_error(e):
                last_quota_err = GeminiQuotaExceeded(str(e)[:250])
                if idx < len(candidate_models) - 1:
                    next_model = candidate_models[idx + 1]
                    print(f"  ↻ [{target_model}] 利用上限/過負荷のため {next_model} へ切り替えます", file=sys.stderr)
                    continue
                raise last_quota_err from e
            if _is_timeout_error(e):
                raise TimeoutError(f"Gemini映像解析がタイムアウトしました（上限 {VIDEO_API_TIMEOUT_SEC}秒 / {target_model}）: {str(e)[:120]}") from e
            raise
    if last_quota_err:
        raise last_quota_err


def _fmt_ts(sec):
    sec = int(sec)
    h, m, s = sec // 3600, (sec % 3600) // 60, sec % 60
    return f"{h}:{m:02d}:{s:02d}" if h else f"{m:02d}:{s:02d}"


def _ts_to_sec(ts):
    try:
        parts = [int(p) for p in str(ts).strip().split(":")]
    except ValueError:
        return None
    if len(parts) == 2:
        return parts[0] * 60 + parts[1]
    if len(parts) == 3:
        return parts[0] * 3600 + parts[1] * 60 + parts[2]
    return None


_NON_INSTRUCTIONAL_SUMMARY_PATTERNS = (
    r"##\s*🧭\s*判断ルール\s*\n+\s*(?:なし|該当なし|含まれていません)",
    r"ゲームプレイに関する判断ルールや解説は含まれていません",
    r"容姿についての雑談動画",
    r"攻略要素は含まれていません",
)


def detect_non_instructional_video(data, cleaned_facts, is_short=False):
    """映像解析結果が非攻略・雑談動画かを安全側で判定する。"""
    if not isinstance(data, dict):
        return False, None
    if data.get("is_lol_instructional") is False:
        reason = str(data.get("non_instructional_reason") or "攻略要素なしの雑談・ネタ動画").strip()[:80]
        return True, reason or "攻略要素なしの雑談・ネタ動画"
    if not cleaned_facts:
        summary = str(data.get("summary") or "")
        for pat in _NON_INSTRUCTIONAL_SUMMARY_PATTERNS:
            if re.search(pat, summary):
                return True, "判断ルールなし（雑談・非攻略）"
    return False, None


def build_video_analysis_meta(data, model, is_short=False, title=""):
    """映像解析JSONから article_pipeline.generate_article と完全互換の analysis_meta を構築する。"""
    cleaned_facts = _clean_facts((data or {}).get("facts"))
    role = infer_explicit_role(
        (data or {}).get("role"),
        title=title or (data or {}).get("title") or "",
        tags=(data or {}).get("tags"),
    )
    champion = str((data or {}).get("champion") or "Unknown").strip() or "Unknown"
    is_multi = "," in champion
    cats = {}
    sit_counts = {}
    for f in cleaned_facts:
        cats[f["category"]] = cats.get(f["category"], 0) + 1
        st = f.get("situation_tag")
        if st in SITUATION_TAGS:
            sit_counts[st] = sit_counts.get(st, 0) + 1
    not_covered = [c for c in CATEGORIES if c not in cats]
    video_type = "shorts" if is_short else ("multi_tier" if is_multi else "video_guide")
    return {
        "prompt_version": VIDEO_PROMPT_VERSION,
        "model": model,
        "video_type": video_type,
        "role": role,
        "champion": champion,
        "is_multi_champion": is_multi,
        "fact_count": len(cleaned_facts),
        "facts_with_reason": sum(1 for f in cleaned_facts if f.get("reason")),
        "facts_with_numbers": sum(1 for f in cleaned_facts if f.get("numbers")),
        "facts_with_ts": sum(1 for f in cleaned_facts if f.get("ts")),
        "facts_with_action_trigger": sum(1 for f in cleaned_facts if f.get("action_trigger")),
        "uncertain_count": sum(1 for f in cleaned_facts if f.get("uncertain")),
        "categories": cats,
        "situation_tags": sit_counts,
        "not_covered": not_covered,
        "facts": [
            {
                k: (str(f.get(k))[:200] if f.get(k) is not None else None)
                for k in (
                    "category",
                    "situation_tag",
                    "action_trigger",
                    "subject_champion",
                    "enemy_champion",
                    "claim",
                    "condition",
                    "reason",
                    "numbers",
                    "ts",
                )
            }
            | {"uncertain": bool(f.get("uncertain"))}
            for f in cleaned_facts[:30]
        ],
    }


def _merge_video_facts(results):
    """複数区間の映像解析 facts を重複排除して統合する。"""
    merged_facts = []
    for r in results:
        raw_facts = (r.get("data") or {}).get("facts") or []
        for f in _clean_facts(raw_facts):
            dup_idx = next((i for i, ex in enumerate(merged_facts) if _is_duplicate_fact(ex, f)), None)
            if dup_idx is None:
                merged_facts.append(dict(f))
            else:
                merged_facts[dup_idx] = _merge_two_facts(merged_facts[dup_idx], f)
    return merged_facts


def _analyze_video_in_chunks(client, types, url, head, prompt_text, title, duration_sec, run_started=None, model=None):
    """35分ずつ区切って映像解析し、区間ごとの結果を1本の記事にまとめる。"""
    target_model = model or VIDEO_MODEL
    n = math.ceil(duration_sec / MAX_VIDEO_ANALYSIS_SEC)
    print(f"  🧩 {duration_sec // 60}分の動画を{n}区間（{MAX_VIDEO_ANALYSIS_SEC // 60}分ずつ）に分けて映像解析します ({target_model})")
    results, stopped_reason = [], None
    for i in range(n):
        start = i * MAX_VIDEO_ANALYSIS_SEC
        end = min(duration_sec, (i + 1) * MAX_VIDEO_ANALYSIS_SEC)
        if i > 0:
            if run_started is not None and time.time() - run_started > RUN_TIME_BUDGET_SEC:
                stopped_reason = "実行時間予算の到達"
                print(f"  ⏱ 実行時間予算（{RUN_TIME_BUDGET_SEC}秒）に達したため区間{i + 1}/{n}以降は打ち切り、読めた{len(results)}区間で記事を作ります", file=sys.stderr)
                break
            time.sleep(VIDEO_CHUNK_INTERVAL_SEC)
        chunk_head = head + (
            f"（この映像は動画全体（{duration_sec // 60}分）のうち {_fmt_ts(start)}〜{_fmt_ts(end)} の区間です。"
            f"この区間の内容だけを扱い、タイムスタンプは動画の先頭からの時刻で書くこと）\n\n")
        try:
            res = _generate_video(client, types, url, chunk_head, prompt_text, clip_start=start, clip_end=end, model=target_model)
            data = _parse_video_json(res, False)
        except Exception as e:
            if i == 0:
                if _is_quota_error(e):
                    raise GeminiQuotaExceeded(str(e)[:250]) from e
                if _is_timeout_error(e):
                    raise TimeoutError(f"Gemini映像解析（区間1/{n}）がタイムアウトしました（上限 {VIDEO_API_TIMEOUT_SEC}秒）: {str(e)[:120]}") from e
                raise
            stopped_reason = (
                "Geminiの利用上限" if _is_quota_error(e)
                else f"タイムアウト（上限 {VIDEO_API_TIMEOUT_SEC}秒）" if _is_timeout_error(e)
                else f"エラー（{str(e)[:80]}）"
            )
            print(f"  ⚠️ 区間{i + 1}/{n}で{stopped_reason}のため打ち切り、読めた{len(results)}区間で記事を作ります", file=sys.stderr)
            break
        # 区間の先頭からの時刻で返ってきた場合は動画全体の時刻に直す
        for c in data.get("key_clips") or []:
            sec = _ts_to_sec(c.get("timestamp")) if isinstance(c, dict) else None
            if sec is not None:
                c["timestamp"] = _fmt_ts(sec + start if sec < start else sec)
        for f in data.get("facts") or []:
            if isinstance(f, dict) and f.get("ts"):
                sec = _ts_to_sec(f.get("ts"))
                if sec is not None:
                    f["ts"] = _fmt_ts(sec + start if sec < start else sec)
        results.append({"range": f"{_fmt_ts(start)}〜{_fmt_ts(end)}", "data": data})
        print(f"  ✅ 区間{i + 1}/{n}（{_fmt_ts(start)}〜{_fmt_ts(end)}）を解析しました")

    # 全区間が非攻略だった場合は統合前にスキップする
    if results and all(r["data"].get("is_lol_instructional") is False for r in results):
        reason = str(results[0]["data"].get("non_instructional_reason") or "攻略要素なしの雑談・ネタ動画").strip()[:80]
        raise NonInstructionalVideo(reason)

    analyzed_until = results[-1]["range"].split("〜")[1]
    note = (f"区間{len(results)}/{n}まで解析。{stopped_reason}のため {analyzed_until} 以降は未解析"
            if stopped_reason else "")
    merged = _merge_chunk_results(client, types, title, results, note, model=target_model)
    cleaned_facts = _clean_facts(merged.get("facts"))
    is_non_inst, reason = detect_non_instructional_video(merged, cleaned_facts, is_short=False)
    if is_non_inst:
        raise NonInstructionalVideo(reason)
    merged["analysis_meta"] = build_video_analysis_meta(merged, target_model, is_short=False, title=title)
    key_clips = merged.get("key_clips") or []
    if merged.get("summary"):
        merged["summary"] = enrich_summary_with_timestamps(merged["summary"], key_clips, url)
    return merged


def _merge_chunk_results(client, types, title, results, note, model=None):
    """区間ごとの解析結果を、同じJSON形式の記事1本にまとめる（文字だけのやり取りなので安い）。"""
    target_model = model or VIDEO_MODEL
    if len(results) == 1:
        data = dict(results[0]["data"])
        if note and data.get("summary"):
            data["summary"] += f"\n\n> ⚠️ {note}"
        return data
    merged_facts = _merge_video_facts(results)
    parts = "\n\n".join(
        f"### 区間 {r['range']}\n{json.dumps(r['data'], ensure_ascii=False)}" for r in results)
    prompt = (
        f"以下は動画「{title}」を時間帯ごとに区切って解析した結果（JSON）です。\n"
        "これらを1本の記事にまとめ、各区間と同じJSON形式"
        "（is_lol_instructional/non_instructional_reason/title/summary/genre/tags/champion/role/key_clips/facts）"
        "だけを出力してください。\n"
        "- summary の章立ては各区間と同じにし、判断ルールは動画全体で重要なものを選び直すこと（重複は統合）\n"
        "- facts も各区間のものを統合し、重複はまとめて最大30件まで残すこと\n"
        "- 優先順位は動画全体で最大5件\n"
        "- [実演: 時刻] と key_clips の時刻は各区間の値をそのまま使い、新しい時刻を作らないこと\n"
        "- 区間に書かれていない内容を足さないこと\n"
        + (f"- 「📌 前提」に次の注記をそのまま入れること: {note}\n" if note else "")
        + "\n" + parts)
    try:
        res = client.models.generate_content(
            model=target_model, contents=prompt,
            config=types.GenerateContentConfig(temperature=0.2),
        )
        merged = _parse_video_json(res, False)
        if validate_article_json(merged):
            if not merged.get("facts") and merged_facts:
                merged["facts"] = merged_facts
            if not merged.get("role"):
                roles = [str(r["data"].get("role") or "").upper() for r in results]
                merged["role"] = next((rl for rl in roles if rl in ("JUNGLE", "TOP", "MID", "ADC", "SUPPORT")), "UNKNOWN")
            return merged
        print("  ⚠️ まとめの出力が形式を満たさないため、区間ごとの結果を連結します", file=sys.stderr)
    except Exception as e:
        print(f"  ⚠️ まとめに失敗したため、区間ごとの結果を連結します: {e}", file=sys.stderr)
    # まとめに失敗しても解析済みの区間は捨てない: 先頭区間を本体にし、残りを区間ごとに追記する
    base = dict(results[0]["data"])
    extra = "\n\n".join(f"## 🎞️ 区間 {r['range']}\n\n{r['data'].get('summary', '')}" for r in results[1:])
    base["summary"] = (base.get("summary") or "") + "\n\n" + extra + (f"\n\n> ⚠️ {note}" if note else "")
    base["key_clips"] = [c for r in results for c in (r["data"].get("key_clips") or [])]
    base["facts"] = merged_facts
    if any(r["data"].get("is_lol_instructional") is not False for r in results):
        base["is_lol_instructional"] = True
        base["non_instructional_reason"] = None
    return base


def _generate_video(client, types, url, head, prompt_text, clip_start=0, clip_end=None, model=None):
    target_model = model or VIDEO_MODEL
    video_part = types.Part(file_data=types.FileData(file_uri=url))
    if clip_end:
        video_part = types.Part(
            file_data=types.FileData(file_uri=url),
            video_metadata=types.VideoMetadata(start_offset=f"{int(clip_start)}s", end_offset=f"{int(clip_end)}s"),
        )

    max_retries = 3
    backoffs = [5, 15, 30]
    for attempt in range(max_retries):
        try:
            return client.models.generate_content(
                model=target_model,
                contents=types.Content(parts=[
                    video_part,
                    types.Part(text=head + prompt_text),
                ]),
                config=types.GenerateContentConfig(
                    # 低解像度でも画面内テキストは読める。既定のままだとトークンが約3倍になる
                    # （2026-09-23実測: 12分の動画で 212,419 → 74,179）。
                    media_resolution="MEDIA_RESOLUTION_LOW",
                    temperature=0.2,
                ),
            )
        except Exception as e:
            if _is_quota_error(e):
                if is_daily_quota_error(e):
                    raise GeminiQuotaExceeded(f"[{target_model}] 日次上限429のため即座に切替: {str(e)[:200]}") from e
                if attempt < max_retries - 1:
                    wait_sec = backoffs[attempt]
                    print(f"  ⏳ [{target_model}] Gemini API 一時過負荷/制限 ({e}) を検知。{wait_sec}秒待機後に再試行 ({attempt+1}/{max_retries})...")
                    time.sleep(wait_sec)
                    continue
                raise GeminiQuotaExceeded(f"[{target_model}] {str(e)[:200]}") from e
            raise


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

    # 2. 末尾の余計なカンマを除去して再試行 (例: {"a": 1, })
    try:
        cleaned = re.sub(r",\s*([}\]])", r"\1", target)
        return json.loads(cleaned, strict=False)
    except Exception:
        pass

    # 3. 最後の手段（例外を上位へ送る）
    return json.loads(target, strict=False)


def _parse_video_json(res, is_short):
    txt = (res.text or "").strip()
    data = safe_json_loads(txt)
    um = getattr(res, "usage_metadata", None)
    if um:
        print(f"  📊 映像解析 ({'Shorts' if is_short else '通常'}): 入力{um.prompt_token_count} 出力{um.candidates_token_count} トークン")
    return data


def _finish_video_result(res, txt, url, is_short, title="", model=None):
    target_model = model or VIDEO_MODEL
    data = _parse_video_json(res, is_short)
    cleaned_facts = _clean_facts(data.get("facts"))
    is_non_inst, reason = detect_non_instructional_video(data, cleaned_facts, is_short=is_short)
    if is_non_inst:
        raise NonInstructionalVideo(reason)
    data["analysis_meta"] = build_video_analysis_meta(data, target_model, is_short=is_short, title=title)
    # 実演タイムスタンプを本文にリンクとして埋め込む
    key_clips = data.get("key_clips") or []
    if data.get("summary"):
        data["summary"] = enrich_summary_with_timestamps(data["summary"], key_clips, url)
    return data


def validate_article_json(data):
    if not isinstance(data, dict):
        return False
    for k in ["title", "summary", "genre", "tags", "champion"]:
        if k not in data or not data[k]:
            return False
    if not isinstance(data.get("tags"), list):
        return False
    return True

def summarize_transcript(title, channel, transcript, is_short=False):
    """字幕 → 記事（article_pipeline の2段階・多段モデルフォールバック対応）。"""
    candidate_models = build_model_fallback_chain(GEMINI_MODEL)
    last_err = None
    for idx, target_model in enumerate(candidate_models):
        try:
            return generate_article(
                title, channel, transcript, GEMINI_KEY, target_model,
                is_short=is_short, ignore_quota_pause=True,
            )
        except GeminiQuotaError as e:
            last_err = e
            if idx < len(candidate_models) - 1:
                next_model = candidate_models[idx + 1]
                print(f"  ↻ [{target_model}] 字幕解析が利用上限/過負荷のため {next_model} へ切り替えます", file=sys.stderr)
                continue
            raise GeminiQuotaExceeded(str(e)[:200]) from e
    raise GeminiQuotaExceeded(str(last_err)[:200])


def insert_knowledge(row):
    """personal_knowledge へ保存する。新しい列（transcript / analysis_meta、migration 115）がまだ
    本番に無い間は、その2列を外して保存し直す（コードの反映とマイグレーション適用の順番がずれても止めない）。"""
    try:
        return sb("POST", "personal_knowledge", [row], prefer="return=representation")
    except Exception as e:
        if not any(k in str(e) for k in ("transcript", "analysis_meta", "PGRST204")):
            raise
        print(f"  ⚠️ 新しい列が未作成のため transcript / analysis_meta を外して保存します: {e}", file=sys.stderr)
        slim = {k: v for k, v in row.items() if k not in ("transcript", "analysis_meta")}
        return sb("POST", "personal_knowledge", [slim], prefer="return=representation")


def should_block_long_no_subtitle_video(has_transcript, duration_sec, threshold_sec=MAX_NO_SUBTITLE_VIDEO_SEC):
    """Pilot 指示文41: 字幕なし かつ 閾値(既定2時間=7200秒)超 の動画を自動解析から外す判定。
    字幕ありの長尺動画はテキスト解析できるため対象外にしない。
    """
    if has_transcript:
        return False
    if duration_sec is None:
        return False
    try:
        dur = int(duration_sec)
    except (TypeError, ValueError):
        return False
    if dur <= 0 or dur >= DURATION_UNKNOWN:
        return False
    return dur > int(threshold_sec)


def resolve_video_duration_sec(url, cached_duration_sec):
    """動画の長さ(秒)を返す。DBに未保存(None / DURATION_UNKNOWN)なら yt-dlp で軽量取得を試みる。"""
    try:
        if cached_duration_sec is not None:
            dur = int(cached_duration_sec)
            if 0 < dur < DURATION_UNKNOWN:
                return dur
    except (TypeError, ValueError):
        pass
    try:
        proc = subprocess.run(
            [sys.executable, "-m", "yt_dlp", "--print", "%(duration)s", "--no-warnings", url],
            capture_output=True, text=True, timeout=15,
        )
        raw = (proc.stdout or "").strip().splitlines()
        if proc.returncode == 0 and raw:
            val = int(float(raw[0].strip()))
            if 0 < val < DURATION_UNKNOWN:
                return val
    except Exception:
        pass
    return None


def main():
    allowed, guard_reason = check_heavy_task_allowed()
    if not allowed:
        unloaded = unload_ollama_models()
        extra = f" / VRAM解放: {unloaded}" if unloaded else ""
        print(f"🎮 [ResourceGuard] {guard_reason} のため動画解析を一時待機します（キューはpendingのまま保持{extra}）。")
        return

    paused = _quota_paused_until()
    if paused:
        print(f"⏸ Gemini の利用上限に達したため {time.strftime('%H:%M', time.localtime(paused))} まで処理を見送ります。")
        return

    _penalize_timed_out_video()

    # 優先度順（high → medium → low）に必要枠(MAX_ITEMS)が埋まるまで段階取得する。
    # 以前は登録順先頭30件だけを取っていたため、キューが31件以上あると high が埋もれていた。
    items = []
    seen_ids = set()
    for prio in ("high", "medium", "low"):
        need = MAX_ITEMS - len(items)
        if need <= 0:
            break
        rows = sb(
            "GET",
            f"youtube_queue?status=eq.pending&priority=eq.{prio}&order=date_added.asc&limit={need}",
        ) or []
        for r in rows:
            if r.get("id") not in seen_ids:
                seen_ids.add(r.get("id"))
                items.append(r)
    # priority が NULL や数値(100等)のレガシー行が残っている場合のフォールバック
    if len(items) < MAX_ITEMS:
        need = MAX_ITEMS - len(items)
        fallback_rows = sb(
            "GET",
            f"youtube_queue?status=eq.pending&order=date_added.asc&limit={need * 2}",
        ) or []
        for r in fallback_rows:
            if len(items) >= MAX_ITEMS:
                break
            if r.get("id") not in seen_ids:
                seen_ids.add(r.get("id"))
                items.append(r)
    if not items:
        print("キューは空です。")
        return

    done, failed = [], []   # 通知用の結果集計
    processed = 0
    run_started = time.time()
    for it in items:
        allowed, guard_reason = check_heavy_task_allowed()
        if not allowed:
            unloaded = unload_ollama_models()
            extra = f" / VRAM解放: {unloaded}" if unloaded else ""
            print(f"🎮 [ResourceGuard] {guard_reason} を検知したため、残りの動画は次回へ回して安全に待機します（{extra.lstrip(' / ') or 'pendingのまま保持'}）。")
            break
        vid, url = it["id"], it["url"]
        if processed > 0 and time.time() - run_started > RUN_TIME_BUDGET_SEC:
            print(f"⏱ 実行開始から{int(time.time() - run_started)}秒経過したため、残り{len(items) - processed}本は次回に回します")
            break
        # ⚠️ 2026-09-23: 連続アクセスでYouTubeの字幕APIが429を返すため間隔を空ける。
        # extract_video_tactics.py では 2026-09-21 の実測（間隔なしで28本中6本が429）を
        # 受けて既に5秒待っていたが、このワーカーには入っていなかった。
        if processed > 0:
            time.sleep(5)
        processed += 1
        print(f"▶ 処理開始: {it.get('title')} ({vid})")
        _set_inflight(vid)
        # 注意: status は CHECK 制約付きで、許可値は
        #   pending / completed / error_generation / error_no_transcript / failed / on_hold
        # 'processing' は許可されていないため、着手中フラグは立てない。
        # （立てようとすると 400 で落ち、しかも try の外だったため全体が停止していた）
        try:
            # SPEC 63: 別ゲーム（TFT等）は解析しない。入口（巡回・発掘・キュー追加API）を
            # すり抜けた分・手動投入・旧キュー残りもここで止める。行は消さず
            # manually_closed で閉じ、再検出で再投入されないようにする。
            other_game_kw = detect_other_game_title(it.get("title") or "")
            if other_game_kw:
                clean_title = re.sub(r"\s*\[(?:エラー|スキップ):.*\]", "", it.get("title") or "").strip()
                skip_note = f"[スキップ: 別ゲーム（{other_game_kw}）]"
                sb("PATCH", f"youtube_queue?id=eq.{vid}", {
                    "status": "manually_closed",
                    "title": f"{clean_title} {skip_note}".strip()[:250],
                })
                print(f"  🚫 別ゲームガードにより除外 ({other_game_kw}): {clean_title}")
                _clear_inflight()
                continue

            # 前回の実行で要約の保存(POST)自体は成功したが、直後の
            # youtube_queue へのPATCH(completed)だけがネットワーク障害等で失敗していた
            # 場合の救済。無条件に再生成すると Gemini呼び出しの二重コストと
            # personal_knowledge の重複行を生むため、既存の有無を先に確認する。
            existing = sb("GET", f"personal_knowledge?source_url=eq.{url}&select=id,title")
            if existing:
                done_patch = {"status": "completed"}
                clean_title = re.sub(r"\s*\[エラー:.*\]", "", it.get("title") or "").strip()
                if clean_title and clean_title != (it.get("title") or ""):
                    done_patch["title"] = clean_title  # 以前の失敗で付いたエラー表記を外す
                sb("PATCH", f"youtube_queue?id=eq.{vid}", done_patch)
                title = existing[0].get("title") or it.get("title") or "(無題)"
                done.append(title)
                print(f"✅ 完了（既存の要約を検出、再生成をスキップ）: {title}")
                continue

            a = None
            is_short = is_shorts_video(it.get("title") or "", it.get("duration_sec"))
            if is_short:
                print(f"  📱 Shorts動画として解析します: {it.get('title')}")

            # ① 映像解析を常用する設定、またはShorts動画なら最初から映像で読む
            # （Shortsはテロップや実演がメインで実況なしが多いため映像解析が最も確実・トークンも極小）
            if (ENABLE_VIDEO_ANALYSIS_ALWAYS or is_short) and ENABLE_VIDEO_ANALYSIS:
                print(f"  🎬 映像解析で読み取ります ({'Shorts特化' if is_short else '常用設定'}): {vid}")
                try:
                    a = gemini_analyze_video(url, it.get("title") or "", it.get("channel_name") or "", is_short=is_short, duration_sec=it.get("duration_sec"), run_started=run_started)
                except NonInstructionalVideo:
                    # 非攻略・雑談判定されたShorts等は字幕ルートへフォールバックさせずスキップする
                    raise
                except Exception as ve:
                    print(f"  ⚠️ 映像解析に失敗: {ve}。字幕取得へフォールバックします。", file=sys.stderr)
                    a = None

            # ② 通常は字幕を優先する（安く速いため）
            transcript = None
            if a is None:
                transcript = fetch_subtitles(url, vid)

            # ②.5 Pilot 指示文41: 長尺動画ガード（「字幕なし」かつ「2時間超」は自動解析から外す）
            # 字幕がある長尺動画はテキスト解析できるためここでは対象外にしない。
            resolved_dur = it.get("duration_sec")
            if a is None and not transcript:
                resolved_dur = resolve_video_duration_sec(url, it.get("duration_sec"))
                if should_block_long_no_subtitle_video(False, resolved_dur, MAX_NO_SUBTITLE_VIDEO_SEC):
                    mins = int(resolved_dur) // 60
                    limit_mins = MAX_NO_SUBTITLE_VIDEO_SEC // 60
                    clean_title = re.sub(r"\s*\[(?:エラー|スキップ):.*\]", "", it.get("title") or "").strip()
                    skip_note = f"[スキップ: 長尺・字幕なし（{mins}分 > {limit_mins}分）]"
                    patch_body = {
                        "status": "manually_closed",
                        "title": f"{clean_title} {skip_note}".strip()[:250],
                    }
                    if resolved_dur:
                        patch_body["duration_sec"] = int(resolved_dur)
                    sb("PATCH", f"youtube_queue?id=eq.{vid}", patch_body)
                    print(f"  🚫 長尺・字幕なしガードにより除外 ({mins}分 > {limit_mins}分): {clean_title}")
                    _clear_inflight()
                    continue

            # ③ 字幕が無ければWhisper文字起こし
            # 長さ不明・WHISPER_MAX_SEC 超の動画はWhisperを飛ばして④の映像解析へ（CPUの文字起こしが
            # 40分のタスク制限に収まらず、強制終了→再試行を繰り返していた。2026-10-04: 29分・44分の動画と配信アーカイブで実測）
            dur = resolved_dur if resolved_dur is not None else it.get("duration_sec")
            whisper_ok = bool(dur) and dur < DURATION_UNKNOWN and dur <= WHISPER_MAX_SEC
            whisper_attempted = False
            whisper_chars = 0
            whisper_error = None
            if a is None and not transcript and ENABLE_WHISPER and not whisper_ok:
                print(f"  ⏭️ 長さ{'不明' if not dur or dur >= DURATION_UNKNOWN else f'{dur // 60}分'}のためWhisperを飛ばして映像解析へ進みます")
            if a is None and not transcript and ENABLE_WHISPER and whisper_ok:
                whisper_attempted = True
                try:
                    from whisper_transcriber import transcribe_youtube_video_fallback
                    print(f"  🎙️ 字幕が無いのでWhisperで文字起こしします: {vid}")
                    text, _ = transcribe_youtube_video_fallback(vid, model_size=WHISPER_MODEL)
                    text = (text or "").strip()
                    whisper_chars = len(text)
                    min_chars = 50 if is_short else WHISPER_MIN_CHARS
                    if len(text) < min_chars:
                        print(f"  ⚠️ 文字起こしが短すぎます({len(text)}文字 < {min_chars})。実況なしの動画と判断します。",
                              file=sys.stderr)
                    else:
                        print(f"  ✅ Whisperで {len(text)} 文字を取得しました")
                        transcript = text
                except Exception as we:
                    whisper_error = str(we)
                    print(f"  ⚠️ Whisperに失敗: {we}", file=sys.stderr)

            # ④ 通常動画で字幕・Whisperが取れなかった場合は映像解析
            if a is None and not transcript and ENABLE_VIDEO_ANALYSIS:
                print(f"  🎬 字幕が無いので映像解析で読み取ります: {vid}")
                a = gemini_analyze_video(url, it.get("title") or "", it.get("channel_name") or "", is_short=is_short, duration_sec=dur, run_started=run_started)

            if a is None:
                if not transcript:
                    if whisper_error:
                        raise NoTranscript(f"Whisper文字起こしに失敗しました: {whisper_error}")
                    if whisper_attempted:
                        raise NoTranscript(f"Whisper文字起こし結果が短すぎます（{whisper_chars}文字 < {50 if is_short else WHISPER_MIN_CHARS}）。実況・解説音声なし動画の可能性があります")
                    raise NoTranscript("字幕を取得できませんでした（字幕なし or IP制限の可能性）")
                try:
                    a = summarize_transcript(it.get("title") or ("YouTube Shorts" if is_short else "YouTube Video"),
                                             it.get("channel_name") or "", transcript, is_short=is_short)
                    a["summary"] = link_timestamps(a.get("summary") or "", url)
                except ValueError as ve:
                    # 字幕はあるが使える事実が無い（雑談・BGMのみ等）。映像なら読める可能性があるので映像解析へ
                    if not ENABLE_VIDEO_ANALYSIS:
                        raise NoTranscript(str(ve)) from ve
                    print(f"  ⚠️ {ve}。映像解析で読み直します", file=sys.stderr)
                    a = gemini_analyze_video(url, it.get("title") or "", it.get("channel_name") or "", is_short=is_short, duration_sec=dur, run_started=run_started)

            # 🏷️ 鮮度ガード（検索汚染防止＆アーカイブ分離原則 / ジョージぱぱ原則）
            freshness = check_video_freshness(it.get("published_at"), it.get("title") or "")
            raw_title = a.get("title") or it.get("title") or "YouTube攻略メモ"
            
            # 旧パッチ動画の場合はタイトル先頭に必ず [旧] を付与して現行バイブルと隔離
            if freshness["is_stale"]:
                if not raw_title.startswith("[旧]"):
                    video_title = f"[旧] {raw_title}"
                else:
                    video_title = raw_title
                print(f"  ⚠️ 旧パッチ動画を検知（公開: {freshness['pub_date_display']}、約{freshness['days_ago']}日前）: [旧] プレフィックスを付与")
            else:
                video_title = raw_title

            channel_name = it.get("channel_name") or "YouTube Channel"
            summary_content = a.get("summary") or ""
            pub_date_line = f"> - **公開日**: {freshness['pub_date_display']}\n" if freshness['pub_date_display'] else ""
            stale_warning_line = (
                f"> ⚠️ **【旧パッチ・過去環境注意】**: 本動画は公開から日数が経過した過去バージョン（推定公開: {freshness['pub_date_display']}）の解説です。現在の最新仕様・パッチと乖離している可能性があるため、普遍的なマクロや判断原則を中心に活用してください。\n\n"
                if freshness["is_stale"] else ""
            )

            # 元動画情報を記事の先頭に必ず明記する（2026-08-17、ユーザー指示）
            video_meta_header = (
                f"> 📺 **元動画情報**\n"
                f"> - **動画タイトル**: {raw_title}\n"
                f"> - **チャンネル**: {channel_name}\n"
                f"{pub_date_line}"
                f"> - **動画リンク**: [{url}]({url})\n\n"
                f"{stale_warning_line}"
                f"---\n\n"
            )
            if "元動画情報" not in summary_content and url not in summary_content:
                final_content = f"{video_meta_header}{summary_content}"
            else:
                final_content = summary_content

            tags = a.get("tags") or []
            if is_short and "Shorts" not in tags:
                tags.append("Shorts")
            if freshness["is_stale"] and "旧パッチ" not in tags:
                tags.append("旧パッチ")

            # 完全自動(人間の確認なし)でチャンピオン辞典生成にそのまま使われていたため、
            # 手動登録(knowledge/add→confirm)と同じくreview_status='pending'で保存し、
            # /admin/knowledgeの「未承認」パネルで人間が承認するまではfetch_personal_knowledge
            # (champion_trend_worker.py)の対象から外れるようにする(2026-08-16、ユーザー要望)。
            # 既存の承認済み記事はそのまま維持し、今後の新規分だけが対象。
            # チャンピオン判定: タイトル（記事タイトル＋元動画タイトル）照合を最優先、複数チャンプも保持
            raw_champ = a.get("champion") or "Unknown"
            final_champ = determine_champions(video_title, raw_champ)
            if final_champ == "Unknown" and it.get("title"):
                final_champ = determine_champions(it.get("title"), raw_champ)

            if "," in final_champ and "複数チャンピオン" not in tags:
                tags.append("複数チャンピオン")

            # personal_knowledge へ保存 (review_status='pending')
            # transcript: 字幕の全文（時刻付き）。承認画面の「再解析」が字幕を取り直さずに使う（2026-10-19）。
            # raw_content は従来どおり先頭8,000字（他の処理が読んでいるため形を変えない）
            created_row = insert_knowledge({
                "title": video_title,
                "content": final_content,
                "raw_content": transcript[:8000] if transcript else f"映像直接解析による自動抽出 (ID: {vid})",
                "transcript": transcript or None,
                "analysis_meta": a.get("analysis_meta") or {"prompt_version": VIDEO_PROMPT_VERSION, "model": VIDEO_MODEL},
                "source_url": url,
                "genre": a.get("genre") or "LoL攻略",
                "tags": tags,
                "champion": final_champ,
                "review_status": "pending",
            })
            created_id = created_row[0].get("id") if (created_row and isinstance(created_row, list)) else None
            # 以前の失敗で付いた「[エラー: …]」を外す（成功しても残っていたため、失敗したように見えていた）
            clean_title = re.sub(r"\s*\[エラー:.*\]", "", it.get("title") or "").strip()
            done_patch = {"status": "completed"}
            if clean_title and clean_title != (it.get("title") or ""):
                done_patch["title"] = clean_title
            sb("PATCH", f"youtube_queue?id=eq.{vid}", done_patch)
            title = video_title
            done.append({"title": title, "id": created_id})
            print(f"✅ 完了 (ID: {created_id}): {title}")
            _clear_inflight()
        except NonInstructionalVideo as ne:
            clean_title = re.sub(r"\s*\[(?:エラー|スキップ):.*\]", "", it.get("title") or "").strip()
            skip_note = f"[スキップ: 非攻略・雑談動画（{str(ne)[:60]}）]"
            sb("PATCH", f"youtube_queue?id=eq.{vid}", {
                "status": "manually_closed",
                "title": f"{clean_title} {skip_note}".strip()[:250],
            })
            print(f"  🚫 非攻略・雑談ガードにより除外 ({ne}): {clean_title}")
            _clear_inflight()
            continue
        except GeminiQuotaExceeded as e:
            # 動画ではなくAPIの利用上限の問題なので retry_count を消費せず pending に戻し、
            # 一定時間は実行自体を止める（以降の動画も同じ429で回数を失うため、この回も打ち切る）
            sb("PATCH", f"youtube_queue?id=eq.{vid}", {"status": "pending"})
            _set_quota_pause(str(e))
            failed.append((it.get("title") or vid, "quota", str(e)[:80]))
            print(f"⏸ Gemini の利用上限のため中断（{QUOTA_PAUSE_MIN}分停止・pendingのまま据え置き）: {e}", file=sys.stderr)
            _clear_inflight()
            break
        except RateLimited as e:
            # ⚠️ 2026-09-23: レート制限は「この動画の問題」ではなく「今このIPが
            # 叩きすぎている」という環境要因なので、retry_count を消費させない。
            # さらに、以降の動画も確実に同じ429を食らって retry_count だけを
            # 削っていくため、この回の実行はここで打ち切る。
            # （実際それで23件が retry_count を使い切り error_generation に固定された）
            sb("PATCH", f"youtube_queue?id=eq.{vid}", {"status": "pending"})
            failed.append((it.get("title") or vid, "rate_limited", str(e)[:80]))
            print(f"⏸ レート制限のため中断（pendingのまま据え置き）: {e}", file=sys.stderr)
            _clear_inflight()
            break
        except Exception as e:
            # ⚠️ 2026-09-23: 要約の保存(POST)が成功した後の工程で落ちると、
            # 成果物は既にあるのに pending へ戻り、次の実行でGeminiを再課金して
            # しまう（実際 405u21rOh2M で発生。personal_knowledge には保存済みなのに
            # 409で失敗扱いになっていた）。保存済みかを確認して完了扱いにする。
            try:
                saved = sb("GET", "personal_knowledge?source_url=eq.%s&select=id,title" % url)
                if saved:
                    sb("PATCH", "youtube_queue?id=eq.%s" % vid, {"status": "completed"})
                    recovered_id = saved[0].get("id")
                    recovered_title = saved[0].get("title") or it.get("title") or vid
                    done.append({"title": recovered_title, "id": recovered_id})
                    print("✅ 完了（保存済みを検出し復旧 ID: %s）: %s" % (recovered_id, recovered_title))
                    _clear_inflight()
                    continue
            except Exception:
                pass  # 復旧の確認自体に失敗したら通常の失敗処理へ進む

            retry = (it.get("retry_count") or 0) + 1
            if isinstance(e, NoTranscript):
                status = "error_no_transcript"          # 字幕が無い動画は再試行しても無駄なので即時決定
            elif retry < MAX_RETRY:
                status = "pending"                      # まだ再試行の余地がある
            else:
                status = "error_generation"

            base = re.sub(r"\s*\[エラー:.*\]", "", it.get("title") or "").strip()
            payload = {"status": status, "retry_count": retry}
            if status == "pending":
                # 失敗した動画は後回しにして、新しく登録された動画を先に処理する
                payload["priority"] = "low"
            if status != "pending":
                payload["title"] = f"{base} [エラー: {str(e)[:120]}]"
            sb("PATCH", f"youtube_queue?id=eq.{vid}", payload)
            failed.append((it.get("title") or vid, status, str(e)[:80]))
            print(f"❌ 失敗({retry}/{MAX_RETRY}→{status}): {e}", file=sys.stderr)
            _clear_inflight()

    # 結果をDiscordへ通知する（完了か失敗があったときだけ）
    if done or failed:
        lines = []
        components = []
        if done:
            lines.append(f"**✅ 解析完了: {len(done)}本**")
            lines += [f"・{item['title'] if isinstance(item, dict) else item}" for item in done]

            # 承認は Pilot 側の記事承認画面で行う（旧 /admin/knowledge は 05 /admin/review へ移行済み）
            portal_url = os.environ.get("PORTAL_URL", "https://my-work-8jbd.vercel.app").rstrip("/")
            pilot_url = os.environ.get("PILOT_URL", "https://ktm-pilot.vercel.app").rstrip("/")
            if pilot_url or portal_url:
                components = [{
                    "type": 1,
                    "components": [{
                        "type": 2,
                        "label": "🌐 記事承認画面で確認 (Pilot)",
                        "style": 5, # リンク
                        "url": f"{pilot_url}/admin/review"
                    }]
                }]

        if failed:
            lines.append(f"\n**❌ 失敗: {len(failed)}本**")
            for t, st, reason in failed:
                label = ("字幕なし" if st == "error_no_transcript"
                         else "生成失敗" if st == "error_generation"
                         else "レート制限で中断" if st == "rate_limited"
                         else "再試行待ち")
                lines.append(f"・{t}（{label}）")
        color = COLOR_WARN if failed else COLOR_OK
        # #エラーログ へ送るのは、再試行しても直らないと確定した失敗（字幕なし・生成失敗）がある時だけ。
        # 「再試行待ち」「利用上限・レート制限」は次の回に自動でやり直して大半が成功するため、
        # 失敗として流すと同じ動画が何度も載る（2026-10-04〜08に1本が12回載っていた）。
        final_failures = [t for t, st, _ in failed if st in ("error_no_transcript", "error_generation")]
        status = "error" if final_failures else ("warn" if failed else "ok")
        if final_failures:
            # 動画単位の解析失敗は都度 Discord へ送らず、Supabase (SYSTEM_METRICS / youtube_queue) 記録のみとする
            notify("🎬 YouTube解析ワーカー: 解析できなかった動画",
                   [f"**❌ 解析失敗: {len(final_failures)}本**（再試行しても直らないもの）"] + [f"・{t}" for t in final_failures],
                   color=color, worker_name="youtube_worker", status=status, skip_discord=True)
        else:
            notify("🎬 YouTube解析ワーカー", lines, color=color, worker_name="youtube_worker", status=status, components=components, skip_discord=True)

    # 全滅かつ全て字幕なし＝データセンターIPがブロックされている疑いが濃い
    if failed and not done and all(st == "error_no_transcript" for _, st, _ in failed):
        print("⚠️ 全件が字幕取得に失敗。yt-dlpのIP制限の可能性があります。", file=sys.stderr)

    # SPEC 08: 技術的に解析できない終端エラー動画の自動プレイリスト退避＆クローズ
    try:
        from auto_close_terminal_errors import run_auto_close_cycle
        auto_close_report = run_auto_close_cycle()
        closed_n = auto_close_report.get("closed_count", 0)
        failed_n = auto_close_report.get("failed_count", 0)
        if closed_n > 0 or failed_n > 0:
            print(f"📦 [SPEC 08 自動退避] クローズ: {closed_n}件, 失敗: {failed_n}件")
    except Exception as ac_err:
        print(f"⚠️ [auto_close] 自動退避処理中にエラー: {ac_err}", file=sys.stderr)

    # Phase 4 Loop A: 新規記事が1件以上生成されたら即座に 05_PILOT の自動承認・分解・統合を連鎖キック
    if done:
        _trigger_pilot_auto_approve(len(done))


def _trigger_pilot_auto_approve(done_count: int):
    """解析完了直後に 05_PILOT /api/knowledge/review (auto_pass + decompose_auto) を即時連鎖キックする。"""
    pilot_token = os.environ.get("PILOT_SECRET_TOKEN", "").strip()
    if not pilot_token:
        return
    pilot_url = os.environ.get("PILOT_URL", "https://ktm-pilot.vercel.app").rstrip("/")
    endpoint = f"{pilot_url}/api/knowledge/review"

    def _post(payload: dict) -> dict:
        req = urllib.request.Request(
            endpoint,
            data=json.dumps(payload, ensure_ascii=False).encode("utf-8"),
            method="POST",
            headers={
                "Content-Type": "application/json",
                "Authorization": f"Bearer {pilot_token}",
            },
        )
        with urllib.request.urlopen(req, timeout=60) as res:
            return json.loads(res.read().decode("utf-8"))

    try:
        out = _post({"action": "auto_pass", "limit": 20, "minLength": 800, "excludeOldPatch": True, "dryRun": False})
        approved_n = len(out.get("approvedItems") or [])
        multi_candidates = out.get("multiCandidates") or []
        print(f"⚡ [即時連鎖] 自動承認・教本統合: {approved_n}件 (解析完了 {done_count}件)")
        for mc in multi_candidates[:2]:
            try:
                dec = _post({"action": "decompose_auto", "id": mc["id"], "autoApproved": True})
                if dec.get("success"):
                    print(f"✂️ [即時連鎖] 複数チャンプ分解統合: #{mc['id']} -> {dec.get('count', 0)}件")
            except Exception as de:
                print(f"⚠️ [即時連鎖] 分解スキップ (#{mc.get('id')}): {de}", file=sys.stderr)
    except Exception as e:
        print(f"⚠️ [即時連鎖] 自動承認キック失敗（毎朝06:17のセーフティネットで回収されます）: {e}", file=sys.stderr)


if __name__ == "__main__":
    main()
