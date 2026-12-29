#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
production_health_report.py - 本番の毎朝の健康診断（2026-10-04 新設）

【なぜ作ったか】
2026-10-04 の点検で「止まっているのに誰も気づかない」状態が次々に見つかった。
  - DBバックアップが 9/22〜10/04 の12日間、毎日失敗（パスワード不一致）
  - 辞典の統合が統合済みの記事を3時間おきに統合し直していた
  - 動画解析が文字起こしの時間切れで40分ごとに強制終了を繰り返していた
  - Sovereign DB Sync が鍵の未登録で毎日「成功」扱いのまま何もしていなかった
  - 公開キーで師弟データを誰でも書き換えられるRLSポリシーが残っていた
どれも記録（DB・GitHub Actions）を見れば初日に分かるものだったため、毎朝それを実測して知らせる。

【方針】
- 実測値だけで判定し、数字をそのまま出す（推測で「正常」と書かない。.claude/rules/llm-health.md）
- 結果は毎朝必ず Discord の #エラーログ へ出す（04の受付API経由）。異常が無くても出すので、
  「通知が来ない＝この健康診断自体が止まった」と気づける
  （2026-10-19 ユーザー指示で 05 の通知ベルから移した。Discord へ送れなかった日だけ通知ベルへ退避する）
- 異常(FAIL)があれば GitHub Issue を立てる（同じIssueが開いていれば追記）
- 保守: 変更履歴(knowledge_revisions)の間引きも同じ実行で行う（--no-maintenance で無効化）

GitHub Actions(.github/workflows/health-report.yml) から毎朝実行する。
必要な環境変数: DATABASE_URL, GITHUB_TOKEN, GITHUB_REPOSITORY, PORTAL_BOT_SECRET
"""
import argparse
import json
import os
import sys
import urllib.error
import urllib.request
from datetime import datetime, timedelta, timezone

import psycopg

OK, WARN, FAIL = "OK", "WARN", "FAIL"
ICON = {OK: "✅", WARN: "⚠️", FAIL: "🚨"}
JST = timezone(timedelta(hours=9))
LOCAL_DAEMON_HEARTBEAT_ID = "00000000-0000-0000-0000-000000000005"
DB_LIMIT_MB = 500  # Supabase 無料プランの上限

# 日次履歴を保存する ktm_settings のキー
SETTINGS_KEY_PENDING_STATS = "health_report_pending_stats"
SETTINGS_KEY_DB_STATS = "health_report_db_stats"
SETTINGS_KEY_DB_ACTIVITY = "health_report_db_activity"

# 失敗していないかを見る定期ワークフロー（ファイル名: 表示名）
WATCHED_WORKFLOWS = {
    "ktm-cloud-worker.yml": "辞典統合・動画発掘",
    # soloq-coach-poll.yml は 2026-10-20 に定期実行を外した（pg_cron の poll-soloq-coach と二重だった）。pg_cron 側は「DBの定期実行」で見る
    "soloq-history-sync.yml": "ソロQ戦績同期",
    "edge-cloud-worker.yml": "クラウドワーカー",
    "youtube-monitor.yml": "YouTube新着監視",
    "patch-watchdog.yml": "パッチ番犬",
    "migrate.yml": "マイグレーション自動適用",
    "sentinel.yml": "Sentinel",
    "champ-dict-update.yml": "辞典一括更新(週次)",
    "lane-role-update.yml": "レーン所属更新(週次)",
    "riot-jungle-timing-update.yml": "JG周回タイム更新(週次)",
    # 2026-10-15 追加: 監視対象から漏れていた。CI は @/ import の lint エラーで 10/14〜15 に
    # 約2日落ち続けていたが誰も気づかず、目標ランク平均の収集も3日連続失敗していた。
    "ci.yml": "CI（型・lint・テスト）",
    "rank-benchmark-update.yml": "目標ランク平均の収集",
    "ktm-bot-cron-backup.yml": "Bot定期実行のバックアップ経路",
    "ktm-bot-deploy.yml": "Botデプロイ",
    "smoke-test.yml": "本番画面のスモークテスト",
    "tactics-db-sync.yml": "対面メモのDB→Git同期",
}
# 「成功」扱いでも、ログにこの文言があれば実際には何もしていない（鍵の未登録など）。
# 2026-10-04: sync.yml（Sovereign DB Sync）が「同期スキップ」のまま毎日成功していたのを検出→ユーザー判断で削除。
# 同じ型の黙ったスキップを持つワークフローが見つかったら、ここへ { "ファイル名": "ログの文言" } で追加する。
SILENT_SKIP_MARKERS = {}


class Report:
    def __init__(self):
        self.items = []

    def add(self, status, title, detail):
        self.items.append((status, title, detail))

    @property
    def worst(self):
        if any(s == FAIL for s, _, _ in self.items):
            return FAIL
        if any(s == WARN for s, _, _ in self.items):
            return WARN
        return OK

    def counts(self):
        return {k: sum(1 for s, _, _ in self.items if s == k) for k in (FAIL, WARN, OK)}

    def markdown(self):
        order = {FAIL: 0, WARN: 1, OK: 2}
        lines = []
        for s, t, d in sorted(self.items, key=lambda x: order[x[0]]):
            lines.append(f"- {ICON[s]} **{t}**: {d}")
        return "\n".join(lines)


# ---------------------------------------------------------------- GitHub
def gh_get(path):
    token = os.environ.get("GITHUB_TOKEN", "")
    repo = os.environ.get("GITHUB_REPOSITORY", "Kazu999-3/my_work")
    req = urllib.request.Request(f"https://api.github.com/repos/{repo}{path}")
    req.add_header("Accept", "application/vnd.github+json")
    if token:
        req.add_header("Authorization", f"Bearer {token}")
    with urllib.request.urlopen(req, timeout=30) as res:
        return json.loads(res.read().decode())


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def gh_get_text(path):
    """ログ系APIはストレージ(Azure Blob)の署名付きURLへ302で転送される。標準の転送処理は
    GitHubの認証ヘッダーを転送先にも付けて拒否されるため、転送先へは認証なしで取りに行く。"""
    token = os.environ.get("GITHUB_TOKEN", "")
    repo = os.environ.get("GITHUB_REPOSITORY", "Kazu999-3/my_work")
    req = urllib.request.Request(f"https://api.github.com/repos/{repo}{path}")
    if token:
        req.add_header("Authorization", f"Bearer {token}")
    opener = urllib.request.build_opener(_NoRedirect)
    try:
        with opener.open(req, timeout=60) as res:
            return res.read().decode("utf-8", errors="replace")
    except urllib.error.HTTPError as e:
        if e.code not in (301, 302, 303, 307, 308):
            raise
        location = e.headers.get("Location")
    with urllib.request.urlopen(location, timeout=60) as res:
        return res.read().decode("utf-8", errors="replace")


def parse_ts(s):
    return datetime.fromisoformat(s.replace("Z", "+00:00"))


def fmt_age(dt):
    if dt is None:
        return "記録なし"
    sec = (datetime.now(timezone.utc) - dt).total_seconds()
    if sec < 3600:
        return f"{int(sec // 60)}分前"
    if sec < 86400:
        return f"{sec / 3600:.1f}時間前"
    return f"{sec / 86400:.1f}日前"


def check_backup(r: Report):
    runs = gh_get("/actions/workflows/db-backup.yml/runs?per_page=30&status=completed").get("workflow_runs", [])
    success = [x for x in runs if x.get("conclusion") == "success"]
    last_ok = parse_ts(success[0]["created_at"]) if success else None
    fails = 0
    for x in runs:
        if x.get("conclusion") == "success":
            break
        fails += 1
    # 2026-10-12 に db-backup.yml を毎日→週1回（egress 節約）へ変えたため、7日＋余裕1日で判定する。
    # 30時間のままだと週の大半で FAIL が出続けていた（2026-10-16 #エラーログ）。
    if last_ok and datetime.now(timezone.utc) - last_ok <= timedelta(days=8):
        r.add(OK, "DBバックアップ", f"最終成功 {fmt_age(last_ok)}")
    else:
        r.add(FAIL, "DBバックアップ",
              f"最終成功 {fmt_age(last_ok)}・その後の失敗 {fails}回。バックアップは30日で失効するため要対応"
              "（よくある原因: Secrets の DATABASE_URL のパスワード不一致）")


def check_workflows(r: Report):
    problems, checked = [], 0
    for wf, label in WATCHED_WORKFLOWS.items():
        try:
            runs = gh_get(f"/actions/workflows/{wf}/runs?per_page=5&status=completed&branch=master").get("workflow_runs", [])
        except Exception as e:
            problems.append(f"{label}: 実行履歴を取得できず（{e}）")
            continue
        if not runs:
            continue
        checked += 1
        latest = runs[0]
        if latest.get("conclusion") not in ("success", "skipped"):
            problems.append(f"{label}: 直近の実行が {latest.get('conclusion')}（{fmt_age(parse_ts(latest['created_at']))}）")
            continue
        marker = SILENT_SKIP_MARKERS.get(wf)
        if marker:
            # 実行単位のログはzipで返るため、ジョブ単位のログAPI（テキスト）で読む
            try:
                jobs = gh_get(f"/actions/runs/{latest['id']}/jobs").get("jobs", [])
                log = "".join(gh_get_text(f"/actions/jobs/{j['id']}/logs") for j in jobs)
            except Exception as e:
                # 読めなかったことを黙って「問題なし」にしない
                problems.append(f"{label}: ログを読めず「何もしていない」かを判定できない（{e}）")
                continue
            if marker in log:
                problems.append(f"{label}: 「成功」だがログに「{marker}」＝実際には何もしていない")
    if problems:
        r.add(FAIL, f"定期ワークフロー（{checked}本を確認）", " / ".join(problems))
    else:
        r.add(OK, f"定期ワークフロー（{checked}本を確認）", "直近の実行はすべて成功")


# ---------------------------------------------------------------- DB
def q1(cur, sql, params=None):
    cur.execute(sql, params or ())
    return cur.fetchone()


def check_pc_daemon(r: Report, cur):
    row = q1(cur, "select updated_at, payload->>'status' from edge_tasks where id = %s", (LOCAL_DAEMON_HEARTBEAT_ID,))
    last = row[0] if row else None
    if last and datetime.now(timezone.utc) - last <= timedelta(hours=6):
        r.add(OK, "PCデーモン", f"最終ハートビート {fmt_age(last)}（{row[1] or '状態不明'}）")
    elif not last or datetime.now(timezone.utc) - last > timedelta(hours=24):
        # 2026-10-12〜15: Advanced SystemCare がスタートアップ登録を消し、約3日止まっていたのに
        # WARN のまま埋もれて気づけなかった。丸1日止まっていたら FAIL（#エラーログ通知・Issue起票）にする。
        r.add(FAIL, "PCデーモン",
              f"最終ハートビート {fmt_age(last)}。24時間以上止まっている（動画解析が止まる）。"
              "スタートアップの Sovereign_Edge_Worker.lnk が消えていないか確認し、/dev-edge で起動する")
    else:
        r.add(WARN, "PCデーモン",
              f"最終ハートビート {fmt_age(last)}。PCが止まっているか、デーモンが落ちている（動画解析が止まる）")


def check_edge_tasks(r: Report, cur):
    cur.execute("""
        select task_type,
               count(*) filter (where status = 'failed') failed,
               count(*) filter (where status = 'completed') done
        from edge_tasks
        where created_at > now() - interval '24 hours'
          and id not in ('00000000-0000-0000-0000-000000000000', %s)
        group by task_type
    """, (LOCAL_DAEMON_HEARTBEAT_ID,))
    rows = cur.fetchall()
    failed = [(t, f, d) for t, f, d in rows if f > 0]
    total_f = sum(f for _, f, _ in rows)
    total_d = sum(d for _, _, d in rows)
    if not failed:
        r.add(OK, "タスク実行（24時間）", f"完了 {total_d}件・失敗 0件")
        return
    latest = q1(cur, """
        select task_type, left(coalesce(error_message, ''), 120) from edge_tasks
        where status = 'failed' and created_at > now() - interval '24 hours'
        order by updated_at desc limit 1
    """)
    detail = ", ".join(f"{t} {f}件" for t, f, _ in failed)
    status = FAIL if total_f >= 3 else WARN
    r.add(status, "タスク実行（24時間）",
          f"完了 {total_d}件・失敗 {total_f}件（{detail}）。最新の失敗: {latest[0]}「{latest[1]}」")


def check_youtube_queue(r: Report, cur):
    pending, done48 = q1(cur, """
        select count(*) filter (where status = 'pending'),
               count(*) filter (where status = 'completed' and updated_at > now() - interval '48 hours')
        from youtube_queue
    """)
    if pending > 0 and done48 == 0:
        r.add(WARN, "動画解析キュー", f"待ち {pending}本だが、48時間で1本も完了していない")
    else:
        r.add(OK, "動画解析キュー", f"待ち {pending}本・48時間の完了 {done48}本")


def check_pending_articles(r: Report, cur, dry_run: bool = False):
    """未承認記事数と前日との差分を算出し、健康診断に表示・記録する。"""
    row = q1(cur, "select count(*) from personal_knowledge where review_status = 'pending'")
    pending_count = row[0] if row else 0

    # ktm_settings から過去の統計と履歴を取得
    setting_row = q1(cur, "select value from ktm_settings where key = %s", (SETTINGS_KEY_PENDING_STATS,))
    stats_data = {}
    if setting_row and setting_row[0]:
        val = setting_row[0]
        stats_data = val if isinstance(val, dict) else (json.loads(val) if isinstance(val, str) else {})
    history = stats_data.get("history", []) if isinstance(stats_data, dict) else []

    today_str = datetime.now(JST).strftime("%Y-%m-%d")

    # 履歴が空の場合、直近の実測既知値（2026-10-27: 478件）を初期シードとして認識
    if not history:
        history = [{"date": "2026-10-27", "count": 478}]

    past_entries = [h for h in history if isinstance(h, dict) and h.get("date") and h.get("date") < today_str and "count" in h]
    past_entries.sort(key=lambda x: x["date"])

    if past_entries:
        last_entry = past_entries[-1]
        last_date = last_entry["date"]
        last_count = last_entry["count"]
        diff = pending_count - last_count
        if diff > 0:
            diff_text = f"前日比 +{diff}件"
        elif diff < 0:
            diff_text = f"前日比 {diff}件"
        else:
            diff_text = "前日比 ±0件"
        detail = f"{pending_count}件（{diff_text} / 昨日 {last_count}件）"
    else:
        detail = f"{pending_count}件（基準値を記録）"

    r.add(OK, "記事の承認待ち", detail)

    if not dry_run:
        new_history = [h for h in history if isinstance(h, dict) and h.get("date") != today_str]
        new_history.append({"date": today_str, "count": pending_count})
        new_history = sorted(new_history, key=lambda x: x["date"])[-30:]

        new_data = {
            "count": pending_count,
            "recorded_at": datetime.now(JST).isoformat(),
            "history": new_history,
        }
        cur.execute("""
            insert into ktm_settings (key, value, updated_at)
            values (%s, %s::jsonb, now())
            on conflict (key) do update
            set value = excluded.value, updated_at = now()
        """, (SETTINGS_KEY_PENDING_STATS, json.dumps(new_data, ensure_ascii=False)))


INTEGRATION_EXCLUDED_TAGS = (
    "__DELETED__",
    "__INTEGRATED__",
    "__MERGED__",
    "__DECOMPOSED__",
    "__SUPERSEDED__",
)


def check_integration_backlog(r: Report, cur):
    backlog = q1(cur, """
        select count(*) filter (where review_status = 'approved'
                                  and coalesce(champion, '') not in ('', 'Unknown', 'UNKNOWN', 'GENERAL', 'null')
                                  and (tags is null or not (tags && %s::text[]))
                                  and created_at < now() - interval '6 hours')
        from personal_knowledge
    """, (list(INTEGRATION_EXCLUDED_TAGS),))[0]
    if backlog > 0:
        r.add(WARN, "辞典への統合", f"承認済みで未統合の記事 {backlog}件（6時間以上前のもの）。dict-sync が動いていない可能性")
    else:
        r.add(OK, "辞典への統合", "未統合の承認済み記事 0件（同期完了）")


def check_soloq_coach(r: Report, cur):
    # 2026-11-02: poll-soloq-coach は Vercel無料枠保護のため停止（migration 124適用済）。
    # 定期自動ポーリングではなくオンデマンド運用のため、最新試合との日数差によるWARNを廃止。
    # SPEC 76: ノーマル最新分析の経過日数を表示し、直近実行のノーマル取得エラーと
    # ノーマル残りありの時間予算打ち切りをWARNにする。プレイしていない期間は
    # ノーマル分析が古くなるのが正常なため、経過日数だけでは警告しない。
    newest_game, newest_analysis, newest_normal_analysis = q1(cur, """
        select (select max(game_start_timestamp) from soloq_match_history),
               (select max(created_at) from coach_analyses),
               (select max(created_at) from coach_analyses
                 where queue_id in (400, 430, 480, 490))
    """)
    last_run_row = q1(cur, "select value from ktm_settings where key = %s",
                      ("soloq_coach_last_run",))
    last_run = last_run_row[0] if last_run_row else None
    if isinstance(last_run, str):
        try:
            last_run = json.loads(last_run)
        except (ValueError, TypeError):
            last_run = None
    problems = []
    if isinstance(last_run, dict):
        fetch_errors = last_run.get("normalFetchErrors") or []
        if fetch_errors:
            targets = "、".join(str(e.get("riotId", "?")) for e in fetch_errors
                                 if isinstance(e, dict))
            problems.append(f"直近実行でノーマル取得エラー {len(fetch_errors)}件"
                            f"（{targets}）。新試合なしと区別できていない可能性")
        remaining = last_run.get("remaining") or {}
        normal_remaining = remaining.get("normal") or 0
        if last_run.get("truncated") and normal_remaining > 0:
            problems.append(f"直近実行が時間予算で打ち切られ、ノーマル未解析が"
                            f"{normal_remaining}件残っている（最新試合は先行処理済みのはず）")
    detail = (f"最新試合 {fmt_age(newest_game)}・最新分析 {fmt_age(newest_analysis)}"
              f"・ノーマル最新分析 {fmt_age(newest_normal_analysis)}"
              f" (定期実行は停止中・オンデマンド運用)")
    if problems:
        r.add(WARN, "ソロQ振り返り", detail + " / " + " / ".join(problems))
    else:
        r.add(OK, "ソロQ振り返り", detail)


# pg_cron（migration 93）で動かしている定期呼び出し。消えた・止まった・呼び出し先がエラーを返す、を検知する。
# 2026-10-07: 6月に手で登録された pg_cron 2本が毎回「0件」「見つからない」を返したまま数か月誰にも気づかれていなかった。
# 2026-11-02: poll-soloq-coach は Vercel無料枠（CPU時間）保護のため停止（migration 124適用済）。監視対象から除外。
EXPECTED_CRON_JOBS = ("dispatch-edge-cloud-worker",)


def check_pg_cron(r: Report, cur):
    cur.execute("select jobid, jobname, schedule, active from cron.job order by jobid")
    job_rows = cur.fetchall()
    jobs = {name: active for _, name, _, active in job_rows}
    missing = [j for j in EXPECTED_CRON_JOBS if not jobs.get(j)]
    failed_runs, last_fail = q1(cur, """
        select count(*) filter (where d.status <> 'succeeded'),
               max(left(d.return_message, 120)) filter (where d.status <> 'succeeded')
        from cron.job_run_details d
        where d.start_time > now() - interval '24 hours'
    """)
    cur.execute("""
        select coalesce(j.jobname, 'job#' || d.jobid::text) as jobname,
               count(*) as fail_count,
               max(d.start_time) as last_fail_at,
               max(left(d.return_message, 80)) as sample_msg
        from cron.job_run_details d
        left join cron.job j on j.jobid = d.jobid
        where d.start_time > now() - interval '24 hours'
          and d.status <> 'succeeded'
        group by 1
        order by fail_count desc, last_fail_at desc
    """)
    fail_by_job = cur.fetchall()

    # 調査・検証用: 稼働中のジョブと直近48時間の失敗明細を標準出力へ出す
    print("[pg_cron] 登録ジョブ一覧:")
    for jid, jname, jsched, jactive in job_rows:
        print(f"  - id={jid} name={jname} schedule={jsched} active={jactive}")
    cur.execute("""
        select coalesce(j.jobname, 'job#' || d.jobid::text) as jobname,
               d.status,
               d.start_time,
               d.end_time,
               left(coalesce(d.return_message, ''), 160) as msg
        from cron.job_run_details d
        left join cron.job j on j.jobid = d.jobid
        where d.start_time > now() - interval '48 hours'
          and d.status <> 'succeeded'
        order by d.start_time desc
        limit 30
    """)
    recent_fails = cur.fetchall()
    if recent_fails:
        print("[pg_cron] 直近48時間の失敗明細:")
        for jname, st, st_at, en_at, msg in recent_fails:
            st_jst = st_at.astimezone(JST).strftime("%Y-%m-%d %H:%M:%S") if st_at else "?"
            print(f"  - {st_jst} JST | {jname} | {st} | {msg}")

    # pg_net の応答は約6時間しか残らないため、残っている分で判定する
    bad_http, total_http, sample = q1(cur, """
        select count(*) filter (where status_code is null or status_code >= 300),
               count(*),
               max(coalesce(status_code::text, 'timeout') || ' ' || left(coalesce(content::text, error_msg, ''), 80))
                 filter (where status_code is null or status_code >= 300)
        from net._http_response
    """)
    problems = []
    if missing:
        problems.append(f"登録が無い・停止中: {', '.join(missing)}")
    if failed_runs:
        detail_parts = []
        for jname, cnt, last_at, _ in fail_by_job[:5]:
            last_jst = last_at.astimezone(JST).strftime("%m/%d %H:%M") if last_at else "?"
            detail_parts.append(f"{jname}×{cnt}(最終{last_jst})")
        detail_str = ", ".join(detail_parts) if detail_parts else ""
        msg_str = f"{last_fail}; {detail_str}" if detail_str else f"{last_fail}"
        problems.append(f"24時間の実行失敗 {failed_runs}件（{msg_str}）")
    if bad_http:
        problems.append(f"呼び出し先がエラー {bad_http}/{total_http}件（{sample}）")
    if problems:
        r.add(WARN, "DBの定期実行（pg_cron）", " / ".join(problems))
    else:
        r.add(OK, "DBの定期実行（pg_cron）", f"{len(EXPECTED_CRON_JOBS)}本とも稼働・直近の呼び出し {total_http}件すべて正常")


def db_size_status(pct, prev_pct, days_to_limit):
    """DB容量の判定（指示文47）。

    70%を超えた日から毎日注意にすると見出しが形骸化するため、
    注意は「85%以上」「70%を初めて超えた日」「上限到達まで30日未満」のときだけ。
    70〜85%の継続日は正常扱い（数値とペースは本文に毎日出す）。
    異常（90%以上）は従来どおり毎日。
    """
    if pct >= 90:
        return FAIL
    if pct >= 85:
        return WARN
    if pct >= 70 and (prev_pct is None or prev_pct < 70):
        return WARN
    if days_to_limit is not None and days_to_limit < 30:
        return WARN
    return OK


def db_growth_pace(past_entries, today_str, size_mb):
    """履歴から増加ペース（MB/日）と上限到達までの日数を出す。

    直近14日に最も近い過去記録を基準にし、3日未満の間隔では推定しない。
    戻り値: (pace_mb_per_day or None, days_to_limit or None)
    """
    if not past_entries:
        return None, None
    today = datetime.strptime(today_str, "%Y-%m-%d").date()
    best = None
    for entry in past_entries:
        try:
            d = datetime.strptime(str(entry["date"]), "%Y-%m-%d").date()
        except (ValueError, KeyError):
            continue
        span = (today - d).days
        if span < 3:
            continue
        # 14日に近いものを優先（同点なら古い方）
        score = abs(span - 14)
        if best is None or score < best[0]:
            best = (score, span, float(entry["size_mb"]))
    if best is None:
        return None, None
    _, span, past_size = best
    pace = (size_mb - past_size) / span
    if pace <= 0:
        return pace, None
    return pace, (DB_LIMIT_MB - size_mb) / pace


def check_db_size(r: Report, cur, dry_run: bool = False):
    raw_size = q1(cur, "select pg_database_size(current_database()) / 1048576.0")[0]
    raw_rev = q1(cur, "select pg_total_relation_size('public.knowledge_revisions') / 1048576.0")[0]
    size_mb = float(raw_size) if raw_size is not None else 0.0
    rev_mb = float(raw_rev) if raw_rev is not None else 0.0
    pct = size_mb / DB_LIMIT_MB * 100

    # ktm_settings から前日の容量データを取得
    setting_row = q1(cur, "select value from ktm_settings where key = %s", (SETTINGS_KEY_DB_STATS,))
    stats_data = {}
    if setting_row and setting_row[0]:
        val = setting_row[0]
        stats_data = val if isinstance(val, dict) else (json.loads(val) if isinstance(val, str) else {})
    history = stats_data.get("history", []) if isinstance(stats_data, dict) else []

    today_str = datetime.now(JST).strftime("%Y-%m-%d")

    # 初期シード（2026-10-27 実測値: 176MB, 変更履歴: 66MB）
    if not history:
        history = [{"date": "2026-10-27", "size_mb": 176.0, "rev_mb": 66.0}]

    past_entries = [h for h in history if isinstance(h, dict) and h.get("date") and h.get("date") < today_str and "size_mb" in h]
    past_entries.sort(key=lambda x: x["date"])

    diff_str = ""
    prev_pct = None
    if past_entries:
        last = past_entries[-1]
        diff_size = size_mb - float(last.get("size_mb", 0.0))
        diff_str = f" / 前日比 {diff_size:+.1f}MB"
        prev_pct = float(last.get("size_mb", 0.0)) / DB_LIMIT_MB * 100

    pace, days_to_limit = db_growth_pace(past_entries, today_str, size_mb)
    pace_str = ""
    if pace is not None:
        pace_str = f"・増加ペース {pace:+.1f}MB/日"
        if days_to_limit is not None:
            pace_str += f"・上限到達まで約{days_to_limit:.0f}日"

    status = db_size_status(pct, prev_pct, days_to_limit)
    # 70〜85%の継続日は見出しを注意にしない代わりに、継続中であることを本文に明記する
    continuing_str = "（注意継続中）" if pct >= 70 and status == OK else ""

    top_tables_str = ""
    if pct >= 70:
        try:
            cur.execute("""
                select relname, pg_total_relation_size(oid) / 1048576.0
                from pg_class
                where relkind = 'r' and relnamespace = 'public'::regnamespace
                order by pg_total_relation_size(oid) desc
                limit 5
            """)
            rows = cur.fetchall()
            if rows:
                top_tables_str = "・上位: " + "、".join(
                    f"{name} {float(mb):.0f}MB" for name, mb in rows
                )
        except Exception:
            top_tables_str = ""

    r.add(status, "DB容量", f"{size_mb:.0f}MB / {DB_LIMIT_MB}MB（{pct:.0f}%{diff_str}）{continuing_str}・うち変更履歴 {rev_mb:.0f}MB{pace_str}{top_tables_str}")

    if not dry_run:
        new_history = [h for h in history if isinstance(h, dict) and h.get("date") != today_str]
        new_history.append({"date": today_str, "size_mb": round(size_mb, 2), "rev_mb": round(rev_mb, 2)})
        new_history = sorted(new_history, key=lambda x: x["date"])[-30:]

        new_data = {
            "size_mb": round(size_mb, 2),
            "rev_mb": round(rev_mb, 2),
            "recorded_at": datetime.now(JST).isoformat(),
            "history": new_history,
        }
        cur.execute("""
            insert into ktm_settings (key, value, updated_at)
            values (%s, %s::jsonb, now())
            on conflict (key) do update
            set value = excluded.value, updated_at = now()
        """, (SETTINGS_KEY_DB_STATS, json.dumps(new_data, ensure_ascii=False)))


def check_db_activity(r: Report, cur, dry_run: bool = False):
    """PostgreSQL の読み出し行数・コミット数の推移（Egress急増予兆）を監視"""
    row = q1(cur, """
        select tup_returned, tup_fetched, xact_commit
        from pg_stat_database
        where datname = current_database()
    """)
    if not row:
        return

    cur_returned, cur_fetched, cur_commits = row[0], row[1], row[2]

    setting_row = q1(cur, "select value from ktm_settings where key = %s", (SETTINGS_KEY_DB_ACTIVITY,))
    stats_data = {}
    if setting_row and setting_row[0]:
        val = setting_row[0]
        stats_data = val if isinstance(val, dict) else (json.loads(val) if isinstance(val, str) else {})
    history = stats_data.get("history", []) if isinstance(stats_data, dict) else []

    today_str = datetime.now(JST).strftime("%Y-%m-%d")

    past_entries = [h for h in history if isinstance(h, dict) and h.get("date") and h.get("date") < today_str and "tup_returned" in h]
    past_entries.sort(key=lambda x: x["date"])

    if past_entries:
        last = past_entries[-1]
        delta_returned = cur_returned - last.get("tup_returned", 0)
        delta_commits = cur_commits - last.get("xact_commit", 0)

        if delta_returned < 0:
            delta_returned = cur_returned
        if delta_commits < 0:
            delta_commits = cur_commits

        ret_k = delta_returned / 10000.0
        com_k = delta_commits / 10000.0

        if delta_returned > 20_000_000:
            status = WARN
            pace_note = "⚠️ 読出行数が突出（Egress急増に注意）"
        else:
            status = OK
            pace_note = "正常ペース"

        detail = f"24時間で {ret_k:.1f}万行読出・{com_k:.1f}万コミット（{pace_note}）"
    else:
        detail = "初回計測（次回より24時間の活動量を表示）"
        status = OK

    r.add(status, "DB読み出し活動量", detail)

    if not dry_run:
        new_history = [h for h in history if isinstance(h, dict) and h.get("date") != today_str]
        new_history.append({
            "date": today_str,
            "tup_returned": cur_returned,
            "tup_fetched": cur_fetched,
            "xact_commit": cur_commits,
        })
        new_history = sorted(new_history, key=lambda x: x["date"])[-30:]

        new_data = {
            "tup_returned": cur_returned,
            "tup_fetched": cur_fetched,
            "xact_commit": cur_commits,
            "recorded_at": datetime.now(JST).isoformat(),
            "history": new_history,
        }
        cur.execute("""
            insert into ktm_settings (key, value, updated_at)
            values (%s, %s::jsonb, now())
            on conflict (key) do update
            set value = excluded.value, updated_at = now()
        """, (SETTINGS_KEY_DB_ACTIVITY, json.dumps(new_data, ensure_ascii=False)))


def check_rls_regressions(r: Report, cur):
    # 2026-10-04 に撤去した「誰でも書ける」「ログイン済みなら許可」のポリシーが再び入っていないか
    cur.execute("""
        select tablename || ':' || policyname from pg_policies
        where schemaname = 'public'
          and (roles::text like '%%authenticated%%'
               or (roles::text in ('{public}', '{anon}') and cmd in ('ALL', 'INSERT', 'UPDATE', 'DELETE')))
    """)
    rows = [x[0] for x in cur.fetchall()]
    if rows:
        r.add(FAIL, "RLS（書き込みの穴）",
              f"公開キー/自己登録ユーザーが書き込めるポリシーが {len(rows)}個: {', '.join(rows[:6])}"
              "（サーバーはサービスロールで書くので通常は不要。migration 86/87 参照）")
    else:
        r.add(OK, "RLS（書き込みの穴）", "公開キー・ログイン済みロール向けの書き込みポリシー 0個")


# ---------------------------------------------------------------- 保守
VACUUM_TARGET_TABLES = (
    "public.matchup_sentinel",
    "public.knowledge_revisions",
    "public.champion_build_samples",
    "public.knowledge_usage_log",
    "public.rank_benchmark_samples",
)


def run_vacuum_full(r: Report):
    """手動実行専用（--vacuum）: パージ済みテーブルの物理領域を VACUUM FULL で回収する。
    VACUUM FULL はトランザクションブロック内で実行できないため autocommit=True の別接続で行う。"""
    details = []
    total_before = 0.0
    total_after = 0.0
    with psycopg.connect(os.environ["DATABASE_URL"], autocommit=True) as vconn:
        with vconn.cursor() as vcur:
            vcur.execute("SET statement_timeout = '300s'")
            for tbl in VACUUM_TARGET_TABLES:
                before_mb = float(q1(vcur, "select pg_total_relation_size(%s) / 1048576.0", (tbl,))[0] or 0.0)
                vcur.execute(f"VACUUM FULL {tbl}")
                after_mb = float(q1(vcur, "select pg_total_relation_size(%s) / 1048576.0", (tbl,))[0] or 0.0)
                total_before += before_mb
                total_after += after_mb
                short_name = tbl.split(".")[-1]
                details.append(f"{short_name}: {before_mb:.1f}→{after_mb:.1f}MB")
                print(f"🧹 VACUUM FULL {tbl}: {before_mb:.1f}MB -> {after_mb:.1f}MB ({after_mb - before_mb:+.1f}MB)")
            # 参考: 圧縮後の上位テーブル容量をログ出力
            vcur.execute("""
                select c.relname, round((pg_total_relation_size(c.oid) / 1048576.0)::numeric, 1) as mb
                from pg_class c
                join pg_namespace n on n.oid = c.relnamespace
                where c.relkind = 'r' and n.nspname = 'public'
                order by pg_total_relation_size(c.oid) desc
                limit 10
            """)
            print("📊 圧縮後テーブル容量 TOP10:")
            for name, mb in vcur.fetchall():
                print(f"  - {name}: {mb}MB")
    saved = total_before - total_after
    r.add(OK, "保守: VACUUM FULL", f"{total_before:.1f}MB → {total_after:.1f}MB（-{saved:.1f}MB回収 / {', '.join(details)}）")


def prune_revisions(r: Report, cur, keep_old=1, older_than_days=90, keep_mid=3, mid_days=30):
    """変更履歴は変更のたびに本文全体の前後を保存するため容量を食う。
    2026-12-03見直し: 従来の「90日超・最新5件残し」では1対象5件以下の履歴が多く0件削除が続いていたため、
    90日超は対象(target_type, target_key, field)ごとに最新 keep_old 件(既定1件)、
    30日超は最新 keep_mid 件(既定3件)だけ残して削除する。"""
    cur.execute("""
        with ranked as (
          select id, row_number() over (partition by target_type, target_key, field order by created_at desc) rn
          from knowledge_revisions
        )
        delete from knowledge_revisions k
        using ranked
        where k.id = ranked.id
          and (
            (ranked.rn > %s and k.created_at < now() - make_interval(days => %s))
            or (ranked.rn > %s and k.created_at < now() - make_interval(days => %s))
          )
    """, (keep_old, older_than_days, keep_mid, mid_days))
    deleted = cur.rowcount
    r.add(OK, "保守: 変更履歴の間引き",
          f"{older_than_days}日超(最新{keep_old}件残し)・{mid_days}日超(最新{keep_mid}件残し)で {deleted}件を削除")


# ---------------------------------------------------------------- 出力
def report_title(report: Report):
    c = report.counts()
    head = {OK: "✅ 異常なし", WARN: f"⚠️ 注意 {c[WARN]}件", FAIL: f"🚨 異常 {c[FAIL]}件"}[report.worst]
    return f"🩺 毎朝の健康診断: {head}"


def send_report_to_error_log(report: Report):
    """結果を毎朝 Discord の #エラーログ へ送る（異常が無くても送る）。送れたら True。
    このワークフローは Discord の鍵を持たないため 04 の受付API（/api/logs/error, kind=health_report）経由。
    2026-10-19: 05 の通知ベル（admin_notifications）へ出していたのを、ユーザー指示でこちらへ移した。"""
    secret = os.environ.get("PORTAL_BOT_SECRET", "").strip()
    if not secret:
        print("PORTAL_BOT_SECRET 未設定のため #エラーログ へ送れません")
        return False
    portal = os.environ.get("PORTAL_URL", "https://my-work-8jbd.vercel.app").rstrip("/")
    body = json.dumps({
        "kind": "health_report",
        "app": "health",
        "worst": report.worst,
        "counts": report.counts(),
        "body": report.markdown()[:3900],
    }, ensure_ascii=False).encode()
    req = urllib.request.Request(f"{portal}/api/logs/error", data=body, method="POST",
                                 headers={"Content-Type": "application/json", "x-bot-secret": secret})
    try:
        with urllib.request.urlopen(req, timeout=20) as res:
            return 200 <= res.status < 300
    except Exception as e:
        print(f"#エラーログ への送信に失敗: {e}")
        return False


def notify_bell_fallback(cur, report: Report):
    """Discord へ送れなかった日だけ、結果が消えないよう通知ベルへ退避する。"""
    c = report.counts()
    title = report_title(report) + "（Discordへ送れなかったため通知ベルに表示）"
    cur.execute(
        "insert into admin_notifications (type, title, body, url, data) values (%s, %s, %s, %s, %s)",
        ("system_health", title, report.markdown().replace("**", "")[:4000], "/admin/dashboard",
         json.dumps({"counts": c, "worst": report.worst}, ensure_ascii=False)),
    )
    return title


def open_issue(report: Report):
    """FAIL があれば GitHub Issue を立てる（同じタイトルが開いていれば追記）"""
    token = os.environ.get("GITHUB_TOKEN")
    repo = os.environ.get("GITHUB_REPOSITORY")
    if not token or not repo:
        return
    title = "🩺 毎朝の健康診断で異常があります"
    body = report.markdown() + f"\n\n（{datetime.now(JST):%Y-%m-%d %H:%M} JST）"

    def call(method, path, payload=None):
        req = urllib.request.Request(f"https://api.github.com/repos/{repo}{path}", method=method,
                                     data=json.dumps(payload).encode() if payload else None)
        req.add_header("Authorization", f"Bearer {token}")
        req.add_header("Accept", "application/vnd.github+json")
        with urllib.request.urlopen(req, timeout=30) as res:
            return json.loads(res.read().decode() or "{}")

    issues = call("GET", "/issues?state=open&per_page=50")
    existing = next((i for i in issues if i.get("title") == title and "pull_request" not in i), None)
    if existing:
        call("POST", f"/issues/{existing['number']}/comments", {"body": body})
    else:
        call("POST", "/issues", {"title": title, "body": body})


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--no-maintenance", action="store_true", help="変更履歴の間引きをしない")
    ap.add_argument("--dry-run", action="store_true", help="通知・Issue・削除を行わず結果だけ表示する")
    ap.add_argument("--vacuum", action="store_true", help="手動保守用: 対象4テーブルに VACUUM FULL を実行して物理領域を回収する")
    args = ap.parse_args()

    report = Report()
    for fn in (check_backup, check_workflows):
        try:
            fn(report)
        except Exception as e:
            report.add(WARN, fn.__name__, f"確認自体に失敗: {e}")

    if args.vacuum:
        try:
            run_vacuum_full(report)
        except Exception as e:
            report.add(WARN, "保守: VACUUM FULL", f"失敗: {e}")

    with psycopg.connect(os.environ["DATABASE_URL"], autocommit=False) as conn:
        with conn.cursor() as cur:
            db_checks = [
                check_pc_daemon,
                check_edge_tasks,
                check_youtube_queue,
                check_pending_articles,
                check_integration_backlog,
                check_soloq_coach,
                check_pg_cron,
                check_db_size,
                check_db_activity,
                check_rls_regressions,
            ]
            for fn in db_checks:
                try:
                    if fn in (check_pending_articles, check_db_size, check_db_activity):
                        fn(report, cur, dry_run=args.dry_run)
                    else:
                        fn(report, cur)
                    conn.commit()
                except Exception as e:
                    conn.rollback()
                    report.add(WARN, fn.__name__, f"確認自体に失敗: {e}")
            if not args.no_maintenance and not args.dry_run:
                try:
                    prune_revisions(report, cur)
                    conn.commit()
                except Exception as e:
                    conn.rollback()
                    report.add(WARN, "保守: 変更履歴の間引き", f"失敗: {e}")
            if not args.dry_run:
                if send_report_to_error_log(report):
                    print(f"#エラーログ へ送信: {report_title(report)}")
                else:
                    title = notify_bell_fallback(cur, report)
                    conn.commit()
                    print(f"通知ベルへ退避: {title}")

    md = report.markdown()
    print(md)
    summary = os.environ.get("GITHUB_STEP_SUMMARY")
    if summary:
        with open(summary, "a", encoding="utf-8") as f:
            f.write(f"## 🩺 毎朝の健康診断\n\n{md}\n")
    if report.worst == FAIL and not args.dry_run:
        try:
            open_issue(report)
        except Exception as e:
            print(f"Issueの作成に失敗: {e}", file=sys.stderr)


if __name__ == "__main__":
    main()
