#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
reanalyze_article.py - 承認待ちの動画記事を作り直す（2026-10-19 新設）

05 の承認画面（/admin/review）の「🔁 再解析」が edge_tasks に article_reanalyze を積み、
クラウドワーカー（scripts/edge_cloud_worker.py）か PC の常駐デーモン（task_dispatch.py）がこれを実行する。

  python scripts/reanalyze_article.py '<payload JSON>'
  payload: {"article_id": 123, "base_id": 456, "reason": "thin", "focus": ["build"], "note": "...", "model": "standard|high"}
    article_id: 元の記事（再解析版をさらに作り直す時も元の記事）
    base_id   : 管理者が「不十分」と判断した版（前回の記事として渡す）。省略時は article_id

流れ:
  1. 元の記事と保存済みの字幕（transcript 列、無ければ raw_content）を読む
  2. 字幕があれば article_pipeline の2段階（事実抽出→記事化）に、理由・観点・前回の記事を添えて作り直す
     字幕が無ければ（映像解析で作った記事・字幕が先頭8,000字しか無い古い記事）字幕を取り直し、
     それも無理なら映像解析で作り直す
  3. 新しい版を review_status='pending'・reanalysis_of=元の記事ID で保存する（元の記事はそのまま）
     どちらを採用するかは承認画面で選ぶ。採用しなかった方は __DELETED__ / __SUPERSEDED__ を付けて残す

最後の行に結果の JSON を出す（edge_cloud_worker.py がエラー表示に使う）。
"""
import json
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import youtube_worker as yw  # noqa: E402  sb / fetch_subtitles / gemini_analyze_video / 設定値を共用
from article_pipeline import (  # noqa: E402
    generate_article, link_timestamps, reanalysis_instructions,
    GeminiQuotaError, CATEGORIES, REASONS,
)

RAW_CONTENT_LIMIT = 8000  # youtube_worker が raw_content に入れる字幕の上限
META_HEADER_RE = re.compile(r"^(> 📺 \*\*元動画情報\*\*.*?\n---\n\n)", re.S)


def out(ok, message, **extra):
    print(json.dumps({"success": ok, "message": message, **extra}, ensure_ascii=False))
    sys.exit(0 if ok else 1)


def _handle_non_instructional(row, article_id, err):
    """非攻略・雑談動画を __DELETED__ / 非攻略自動除外 に退避して安全終了する。"""
    try:
        old_tags = list(dict.fromkeys((row.get("tags") or []) + ["__DELETED__", "非攻略自動除外"]))
        yw.sb("PATCH", f"personal_knowledge?id=eq.{article_id}", {
            "tags": old_tags,
        })
        print(f"  [自動退避] 非攻略・雑談動画のため元記事 #{article_id} を __DELETED__ に退避しました")
    except Exception as pe:
        print(f"  [自動退避失敗] {pe}")
    out(False, f"非攻略・雑談動画のため承認待ちから除外（__DELETED__）しました: {err}", skipped=True, is_content_issue=True)


def sync_meta_header_title(header, new_title):
    """元動画情報ヘッダー内の動画タイトル行を新版タイトル（[旧] 除外）へ同期する。"""
    if not header or not new_title:
        return header
    clean_title = re.sub(r"^\[旧\]\s*", "", str(new_title)).strip()
    if not clean_title:
        return header
    return re.sub(
        r"(>\s*-\s*\*\*動画タイトル\*\*:\s*)([^\n]+)",
        lambda m: f"{m.group(1)}{clean_title}",
        header,
        count=1,
    )


def strip_header(content):
    """元動画情報・チャプター一覧を除いた本文（前回の記事として渡す用）"""
    body = META_HEADER_RE.sub("", content or "", count=1)
    body = re.sub(r"^> ⏱️ \*\*実演チャプター.*?\n\n", "", body, flags=re.S)
    return body.strip()


def load_transcript(row):
    """(字幕, 由来) を返す。全文が無ければ (None, 理由)"""
    t = (row.get("transcript") or "").strip()
    if t and len(t) != 30000:
        return t, "保存済みの字幕（全文）"
    if t and len(t) == 30000:
        # 旧仕様で先頭30,000字に切り詰められて保存された可能性が高い。
        # 全文とみなさず、呼び出し側で字幕を取り直させる。
        return None, "保存済み字幕が30,000字ちょうどで切り詰めの可能性"
    raw = (row.get("raw_content") or "").strip()
    if raw and not raw.startswith("映像直接解析") and len(raw) < RAW_CONTENT_LIMIT - 10:
        # 8,000字未満なら切れていない＝全文
        return raw, "保存済みの字幕"
    return None, ("字幕が先頭8,000字しか保存されていない" if raw and not raw.startswith("映像直接解析")
                  else "映像解析で作った記事で字幕が無い")


def resolve_unique_title(candidate_title, article_id):
    """
    personal_knowledge の title UNIQUE 制約 (personal_knowledge_title_key) 衝突を回避する。
    元記事や他の記事とタイトルが被る場合、「... (再解析)」や「... (再解析 v2)」を付与して一意化する。
    """
    import urllib.parse
    base = re.sub(r"\s*\(再解析(?:\s*v\d+)?\)$", "", candidate_title or "").strip()
    if not base:
        base = f"再解析記事 #{article_id}"

    # まずそのまま空いているか確認
    rows = yw.sb("GET", f"personal_knowledge?title=eq.{urllib.parse.quote(base)}&select=id") or []
    if not rows:
        return base

    # 埋まっていれば (再解析)
    c1 = f"{base} (再解析)"
    rows = yw.sb("GET", f"personal_knowledge?title=eq.{urllib.parse.quote(c1)}&select=id") or []
    if not rows:
        return c1

    # さらに埋まっていれば v2, v3...
    v = 2
    while v <= 30:
        cv = f"{base} (再解析 v{v})"
        rows = yw.sb("GET", f"personal_knowledge?title=eq.{urllib.parse.quote(cv)}&select=id") or []
        if not rows:
            return cv
        v += 1

    return f"{base} (再解析 #{article_id}-{v})"


def should_refetch_transcript(row, payload, saved_transcript):
    """(再取得するか, 理由) を返す純粋関数。

    - payload.refetch_transcript が明示されていればそれを最優先する
    - 未指定でも旧モデル(3.1-flash-lite)生成や、英語動画×日本語自動翻訳字幕の疑いがあれば再取得する
    """
    explicit = payload.get("refetch_transcript")
    if explicit is True:
        return True, "明示指定(refetch_transcript=true)"
    if explicit is False:
        return False, None

    if not saved_transcript:
        return True, "保存済み字幕なし"

    meta = (row or {}).get("analysis_meta") or {}
    if str(meta.get("model") or "").strip() == "gemini-3.1-flash-lite":
        return True, "旧モデル(3.1-flash-lite)生成のため原文字幕を再取得"

    title_text = str((row or {}).get("title") or "")
    content_text = str((row or {}).get("content") or "")
    m_src_title = re.search(r">\s*-\s*\*\*動画タイトル\*\*:\s*([^\n]+)", content_text)
    if m_src_title:
        title_text = f"{title_text} {m_src_title.group(1)}"

    en_words = len(re.findall(r"[A-Za-z]{3,}", title_text))
    ja_kana = len(re.findall(r"[\u3040-\u309f\u30a0-\u30ff]", title_text))
    tr_kana = len(re.findall(r"[\u3040-\u309f\u30a0-\u30ff]", (saved_transcript or "")[:1000]))
    if en_words >= 3 and ja_kana <= 2 and tr_kana >= 20:
        return True, "英語動画の自動翻訳日本語字幕の疑い"

    return False, None


def main():
    if len(sys.argv) < 2:
        out(False, "payload が指定されていません")
    try:
        payload = json.loads(sys.argv[1])
        article_id = int(payload["article_id"])
    except Exception as e:
        out(False, f"payload を読めません: {e}")

    reason = payload.get("reason") if payload.get("reason") in REASONS else "thin"
    focus = [f for f in (payload.get("focus") or []) if f in CATEGORIES]
    note = str(payload.get("note") or "")[:500]
    use_high = payload.get("model") == "high"

    base_id = int(payload.get("base_id") or article_id)
    rows = yw.sb("GET", f"personal_knowledge?id=in.({article_id},{base_id})&select=*")
    by_id = {r["id"]: r for r in rows or []}
    row = by_id.get(article_id)
    if not row:
        out(False, f"記事 #{article_id} が見つかりません（却下・削除済みの可能性）")
    base = by_id.get(base_id) or row
    url = (row.get("source_url") or "").strip()
    if "youtu" not in url:
        out(False, "YouTube 動画の記事ではないため再解析できません")

    title_src = re.sub(r"^\[旧\]\s*", "", row.get("title") or "")
    channel = ""
    m = re.search(r">\s*-\s*\*\*チャンネル\*\*:\s*([^\n]+)", row.get("content") or "")
    if m:
        channel = m.group(1).strip()
    is_short = "Shorts" in (row.get("tags") or [])
    force_video = payload.get("force_video") is True
    clean_reanalyze = payload.get("clean_reanalyze") is True
    base_meta = (base.get("analysis_meta") or {})
    prev_article = "" if clean_reanalyze else strip_header(base.get("content"))
    reanalysis = {"reason": reason, "focus": focus, "note": note,
                  "previous_article": prev_article}

    transcript, source = (None, "映像解析の明示指定(force_video=true)") if force_video else load_transcript(base)
    if not force_video and not transcript and base is not row:
        transcript, source = load_transcript(row)

    refetched_now = False
    if not force_video:
        do_refetch, refetch_reason = should_refetch_transcript(base, payload, transcript)
        if do_refetch:
            vid_m = re.search(r"(?:v=|youtu\.be/|shorts/)([a-zA-Z0-9_-]{11})", url)
            try:
                fresh = yw.fetch_subtitles(url, vid_m.group(1) if vid_m else "video")
                if fresh:
                    transcript = fresh
                    source = f"字幕を取り直した（{refetch_reason}）"
                    refetched_now = True
            except Exception as e:  # GitHub Actions の IP は YouTube に弾かれやすい（RateLimited 等）
                err_msg = str(e)
                print(f"字幕の取り直しに失敗: {err_msg}", file=sys.stderr)
                # 動画がYouTube上で削除・非公開・利用不能の場合は、映像解析やAPI無駄打ちを行わず恒久エラーとして即時退避
                if any(k in err_msg for k in ("This video is unavailable", "Video unavailable", "Private video", "This video has been removed")):
                    try:
                        old_tags = list(dict.fromkeys((row.get("tags") or []) + ["__DELETED__", "動画削除済自動除外"]))
                        yw.sb("PATCH", f"personal_knowledge?id=eq.{article_id}", {"tags": old_tags})
                    except Exception:
                        pass
                    out(False, f"動画がYouTube上で削除または非公開のため再解析不可: {err_msg}"[:300], skipped=True, is_video_unavailable=True)
                if transcript:
                    print("  ⚠️ 字幕再取得に失敗したため保存済み字幕で継続します", file=sys.stderr)

    # 新しく字幕を取り直した場合、旧版が 3.1-flash-lite または video-v1 なら壊れた旧記述を引きずらないようクリーン化
    if refetched_now and (
        str(base_meta.get("model") or "") == "gemini-3.1-flash-lite"
        or str(base_meta.get("prompt_version") or "") == "video-v1"
    ):
        reanalysis["previous_article"] = ""

    # 多段フォールバックチェーン（gemini-3.8-flash → 3.7-flash → 3.5-flash → 3.5-flash-lite）
    fallback_pool = yw.build_model_fallback_chain(yw.GEMINI_MODEL)
    # 順序を保ちつつ重複排除
    models = list(dict.fromkeys([yw.VIDEO_MODEL] + fallback_pool if use_high else fallback_pool))
    article, used_model, notes = None, None, []
    for model in models:
        try:
            if transcript:
                article = generate_article(
                    title_src, channel, transcript, yw.GEMINI_KEY, model,
                    is_short=is_short, reanalysis=reanalysis, ignore_quota_pause=True,
                )
                article["summary"] = link_timestamps(article.get("summary") or "", url)
            else:
                if not yw.ENABLE_VIDEO_ANALYSIS:
                    out(False, f"字幕が無く（{source}）、映像解析も無効のため再解析できません")
                source = f"映像解析（{source}）"
                article = yw.gemini_analyze_video(
                    url, title_src, channel, is_short=is_short,
                    extra_instructions=reanalysis_instructions(reanalysis), model=model,
                )
                article.setdefault("analysis_meta", {"prompt_version": yw.VIDEO_PROMPT_VERSION, "model": model})
            used_model = model
            break
        except yw.NonInstructionalVideo as ne:
            _handle_non_instructional(row, article_id, ne)
        except (GeminiQuotaError, yw.GeminiQuotaExceeded) as e:
            notes.append(f"{model}: 利用上限 (429/503)")
            if model == models[-1]:
                # ワーカー全体のクォータポーズを設定（15分間）し、ワーカーが数分おきに叩き続けないようにする
                try:
                    yw._set_quota_pause(f"Gemini 一時過負荷/制限: {e}")
                except Exception:
                    pass
                out(False, f"Gemini の利用上限/一時過負荷のため一時見送り（クォータ回復後に自動再開）: {e}"[:300],
                    skipped=True, is_quota=True)
        except json.JSONDecodeError as e:
            notes.append(f"{model}: JSONパース失敗 ({str(e)[:80]})")
            if model == models[-1]:
                out(False, f"再解析に失敗しました（Gemini応答のJSON解釈エラー: {e}）"[:400])
        except ValueError as e:
            if "字幕から" in str(e) or "実況なし" in str(e) or "事実" in str(e):
                # 映像直接解析が有効ならフォールバックを試みる
                if yw.ENABLE_VIDEO_ANALYSIS and transcript:
                    print(f"  [フォールバック] 字幕から事実が取れなかったため映像直接解析を試みます: {title_src}")
                    try:
                        source = "映像解析（字幕なしフォールバック）"
                        article = yw.gemini_analyze_video(
                            url, title_src, channel, is_short=is_short,
                            extra_instructions=reanalysis_instructions(reanalysis), model=model,
                        )
                        article.setdefault("analysis_meta", {"prompt_version": yw.VIDEO_PROMPT_VERSION, "model": model})
                        used_model = model
                        break
                    except yw.NonInstructionalVideo as ne:
                        _handle_non_instructional(row, article_id, ne)
                    except Exception as ve:
                        print(f"  [フォールバック失敗] 映像直接解析も失敗: {ve}")

                # 実況がなく記事化不能と確定したため、元の記事を承認待ちから __DELETED__ へ自動退避
                try:
                    old_tags = list(dict.fromkeys((row.get("tags") or []) + ["__DELETED__", "実況なし自動除外"]))
                    yw.sb("PATCH", f"personal_knowledge?id=eq.{article_id}", {
                        "tags": old_tags,
                    })
                    print(f"  [自動退避] 実況・事実なし動画のため元記事 #{article_id} を __DELETED__ に退避しました")
                except Exception as pe:
                    print(f"  [自動退避失敗] {pe}")

                out(False, f"{e}。実況・事実なし動画のため承認待ちから除外（__DELETED__）しました", skipped=True, is_content_issue=True)
            notes.append(f"{model}: ValueError ({str(e)[:80]})")
            if model == models[-1]:
                out(False, f"再解析に失敗しました: {e}"[:400])
        except RuntimeError as e:
            if yw._is_quota_error(e):
                notes.append(f"{model}: 一時過負荷/制限 ({str(e)[:80]})")
                if model == models[-1]:
                    try:
                        yw._set_quota_pause(f"Gemini 一時過負荷/制限: {e}")
                    except Exception:
                        pass
                    out(False, f"Gemini API 一時過負荷（503/429）のため一時見送り（自動再開）: {e}"[:300],
                        skipped=True, is_quota=True)
            notes.append(f"{model}: {str(e)[:120]}")
            if model == models[-1]:
                out(False, f"再解析に失敗しました: {e}"[:400])
        except Exception as e:
            if yw._is_quota_error(e):
                notes.append(f"{model}: 一時過負荷/制限 ({str(e)[:80]})")
                if model == models[-1]:
                    try:
                        yw._set_quota_pause(f"Gemini 一時過負荷/制限: {e}")
                    except Exception:
                        pass
                    out(False, f"Gemini API 一時過負荷（503/429）のため一時見送り（自動再開）: {e}"[:300],
                        skipped=True, is_quota=True)
            # httpx.RemoteProtocolError や接続一時切断も安全に捕捉して次モデルへフェイルオーバー
            notes.append(f"{model}: {type(e).__name__} ({str(e)[:100]})")
            if model == models[-1]:
                out(False, f"再解析に失敗しました: {type(e).__name__} - {e}"[:400])

    title = article.get("title") or row.get("title")
    if (row.get("title") or "").startswith("[旧]") and not title.startswith("[旧]"):
        title = f"[旧] {title}"

    header_m = META_HEADER_RE.match(row.get("content") or "")
    header = sync_meta_header_title(header_m.group(1) if header_m else "", title)
    content = f"{header}{article.get('summary') or ''}"

    old_tags = [t for t in (row.get("tags") or []) if not str(t).startswith("__")]
    tags = list(dict.fromkeys(old_tags + [t for t in (article.get("tags") or []) if isinstance(t, str)] + ["再解析"]))[:10]

    meta = dict(article.get("analysis_meta") or {})
    meta.update({
        "reanalysis": {"reason": reason, "focus": focus, "note": note, "source": source,
                       "requested_model": "high" if use_high else "standard"},
        "model": used_model,
        "fallback_notes": notes or None,
    })
    unique_title = resolve_unique_title(title, article_id)

    new_row = {
        "title": unique_title,
        "content": content,
        "raw_content": row.get("raw_content"),
        "transcript": transcript or row.get("transcript"),
        "source_url": url,
        "genre": article.get("genre") or row.get("genre") or "LoL攻略",
        "tags": tags,
        "champion": row.get("champion") if row.get("champion") and row.get("champion") != "Unknown" else (article.get("champion") or "Unknown"),
        "review_status": "pending",
        "reanalysis_of": article_id,
        "analysis_meta": meta,
    }

    created = None
    for attempt in range(3):
        try:
            created = yw.sb("POST", "personal_knowledge", [new_row], prefer="return=representation")
            break
        except Exception as e:
            if any(k in str(e) for k in ("duplicate key", "23505", "personal_knowledge_title_key")):
                clean = re.sub(r"\s*\(再解析.*?\)$", "", new_row["title"]).strip()
                new_row["title"] = f"{clean} (再解析 #{article_id}-{attempt + 1})"
                continue
            raise
    new_id = created[0].get("id") if created else None

    # 同じ元記事から前に作った、まだ採用されていない再解析版は履歴として隠す（承認画面には最新の版だけ出す）
    olds = yw.sb("GET", f"personal_knowledge?reanalysis_of=eq.{article_id}&review_status=eq.pending"
                        f"&id=neq.{new_id}&select=id,tags") or []
    for o in olds:
        tags_o = list(dict.fromkeys((o.get("tags") or []) + ["__DELETED__", "__SUPERSEDED__"]))
        yw.sb("PATCH", f"personal_knowledge?id=eq.{o['id']}", {"tags": tags_o})
    fc = meta.get("fact_count")
    out(True, f"記事 #{article_id} を再解析しました → 新しい版 #{new_id}"
              + (f"（事実 {fc}件、{source}）" if fc is not None else f"（{source}）"),
        new_id=new_id, article_id=article_id)


if __name__ == "__main__":
    main()
