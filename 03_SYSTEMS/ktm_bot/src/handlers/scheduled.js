import { CONFIG, getPortalUrl, getPilotUrl } from '../config.js';
import { notifyAdminError, notifyAdminNotice, normalizeAlertText } from '../utils/alert.js';
import { fetchSupabase } from '../utils/supabase.js';
import { sendEventUsersNotification, checkCustomStatusAt1930, checkCustomStatusAt2000, checkCustomStatusAt2030, runCombinedFollowupDmJob } from './jobs/eventNotify.js';
import { cleanupStaleAdhocRecruitments } from './jobs/maintenance.js';
import { postWeeklyRecruitment, closeOpenPeriodicCards, migrateLegacyPeriodicCards, resetPeriodicCards } from './jobs/periodicCards.js';
import { sendWeeklyReports } from './jobs/weeklyReports.js';
import { watchPendingIntros } from './jobs/introWatcher.js';
import { runPilotDigestDmJob } from './jobs/pilotDigestDm.js';

// 定期実行（Cloudflare Cron / GitHub Actions のバックアップ）の振り分け。各処理は ./jobs/ にある
// （2026-10-07 に1,441行から分割。処理は分割前と同じ）。他のファイルからの読み込み口として下の2つを再公開する。
export { cleanupOldReminderMessages } from './jobs/periodicCards.js';
export { checkCustomStatusAt1930, checkCustomStatusAt2000, checkCustomStatusAt2030 } from './jobs/eventNotify.js';

/**
 * 定期実行がどの仕事か（記録用）。分岐の条件は下の runScheduledJob と同じ
 */
export function scheduledJobName(cronExpression, mode) {
  if (cronExpression.includes("*/5 * * * *") || mode === "intro_watch") return "intro_watch";
  if (mode === "coach_daily") return "coach_daily";
  if (GITHUB_DISPATCH_JOBS_BY_NAME.has(mode)) return mode;
  if (mode === "pilot_digest_dm") return "pilot_digest_dm";
  if (cronExpression.includes("0 3 * * 4") || mode === "weekly_recruit") return "weekly_recruit";
  if (cronExpression.includes("0 0 * * 2") || mode === "weekly_report") return "weekly_report";
  if (mode === "check_1930" || mode === "check_2030") return mode;
  if (cronExpression.startsWith("0 11 ") || mode === "check_2000") return "check_2000";
  if (mode === "event_notify" || cronExpression.includes("0 10 * * 6") || cronExpression.startsWith("0 8 ")) return "event_notify";
  return mode || cronExpression || "unknown";
}

/**
 * 定期実行の記録（bot_cron_runs、migration 115）。2026-10-20 追加。
 * 以前は記録が無く、Cloudflare の定期実行が空振りしても後から確かめられなかった。
 * Supabase の pg_cron がこの記録を見て、本命が動いていなかった時だけポータル経由で手動実行を呼ぶ（保険）。
 * 記録に失敗しても本来の処理は止めない。
 */
async function recordCronRun(env, row, id = null) {
  try {
    if (id) {
      await fetchSupabase(env, 'bot_cron_runs', `id=eq.${id}`, 'PATCH', row);
      return id;
    }
    const res = await fetchSupabase(env, 'bot_cron_runs', '', 'POST', row);
    return Array.isArray(res) && res[0]?.id ? res[0].id : null;
  } catch (e) {
    console.warn('[Scheduled] 定期実行の記録に失敗（処理は続行）:', e?.message || e);
    return null;
  }
}

// SoloQ Coach Daily (/api/cron/soloq-coach) の処理予算は240秒（Vercel maxDuration 300秒）。
// Worker 側では完了を待つため 270 秒でタイムアウトさせる。
const COACH_DAILY_TIMEOUT_MS = 270_000;

/**
 * 指定時刻を JST 基準の日付・曜日・時刻・当日00:00 JSTのUTC ISO文字列へ変換する
 * dayOfWeek は JST 基準の 0=日曜〜6=土曜（Cloudflare Cron の 1=日曜〜7=土曜 とは独立）
 */
export function getJstClock(now = new Date()) {
  const jstMs = now.getTime() + 9 * 60 * 60 * 1000;
  const jst = new Date(jstMs);
  const year = jst.getUTCFullYear();
  const month = String(jst.getUTCMonth() + 1).padStart(2, '0');
  const day = String(jst.getUTCDate()).padStart(2, '0');
  const dayOfWeek = jst.getUTCDay();
  const hour = jst.getUTCHours();
  const minute = jst.getUTCMinutes();
  const dateStr = `${year}-${month}-${day}`;
  const timeStr = `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
  const dayStartIso = new Date(`${dateStr}T00:00:00+09:00`).toISOString();
  return { year, month, day, dayOfWeek, hour, minute, dateStr, timeStr, dayStartIso };
}

/**
 * SoloQ Coach Daily の実行枠（JST 05:20〜05:29）かどうかを判定する
 */
export function isCoachDailyWindow(jstClock) {
  return jstClock.hour === 5 && jstClock.minute >= 20 && jstClock.minute <= 29;
}

/**
 * Pilot へ送る Bearer 鍵の選択（指示文47）。
 * Pilot proxy.ts が受け付けるのは PILOT_SECRET_TOKEN / Pilot の CRON_SECRET /
 * SUPABASE_SERVICE_ROLE_KEY。Cloudflare 側の CRON_SECRET は Portal 用の値で
 * Pilot には無いため、後回しにする（先に選ぶと移設先で 401 になる）。
 * 返すのは値と「環境変数名」だけ。名前は記録・アラートに出してよいが値は出さない。
 */
export function selectPilotBearerSecret(env) {
  const candidates = [
    'PILOT_SECRET_TOKEN',
    'SUPABASE_SERVICE_ROLE_KEY',
    'SUPABASE_KEY',
    'CRON_SECRET',
  ];
  for (const name of candidates) {
    const value = String(env?.[name] || '').trim();
    if (value) return { secret: value, source: name };
  }
  return { secret: '', source: null };
}

/**
 * 前日以前の coach_daily 実行記録から、同一エラーの連続日数（今日を含まない）を数える。
 * 記録が読めない場合は null を返し、呼び出し側は抑制せずアラートする（見落とし防止）。
 */
export async function countCoachDailyErrorStreak(supabaseFetch, env, dayStartIso, errMsg) {
  try {
    const rows = await supabaseFetch(
      env,
      'bot_cron_runs',
      `job=eq.coach_daily&started_at=lt.${encodeURIComponent(dayStartIso)}&select=status,detail,started_at&order=started_at.desc&limit=14`,
      'GET'
    );
    if (!Array.isArray(rows)) return null;
    const target = normalizeAlertText(errMsg);
    let streak = 0;
    for (const row of rows) {
      if (row?.status !== 'error') break;
      const prevError = row?.detail?.error || '';
      // 記録側は "HTTP 401: ..." 形式、アラート側は "coach_daily failed: HTTP 401: ..." 形式。
      // どちらで渡されても比べられるよう、接頭辞を落として正規化する。
      const normalizedPrev = normalizeAlertText(String(prevError).replace(/^coach_daily failed:\s*/i, ''));
      const normalizedTarget = target.replace(/^coach_daily failed:\s*/i, '');
      if (normalizedPrev !== normalizedTarget) break;
      streak += 1;
    }
    return streak;
  } catch (e) {
    console.warn('[Scheduled] coach_daily 継続判定の記録読み取りに失敗（抑制せず通知）:', e?.message || e);
    return null;
  }
}

/**
 * 前回の coach_daily が失敗だったか（解消通知の判定用）。読めなければ null。
 */
export async function previousCoachDailyRun(supabaseFetch, env, dayStartIso) {
  try {
    const rows = await supabaseFetch(
      env,
      'bot_cron_runs',
      `job=eq.coach_daily&started_at=lt.${encodeURIComponent(dayStartIso)}&select=status,detail,started_at&order=started_at.desc&limit=14`,
      'GET'
    );
    if (!Array.isArray(rows) || rows.length === 0) return null;
    let errorStreak = 0;
    for (const row of rows) {
      if (row?.status !== 'error') break;
      errorStreak += 1;
    }
    return { status: rows[0]?.status ?? null, errorStreak };
  } catch (e) {
    console.warn('[Scheduled] coach_daily 前回記録の読み取りに失敗:', e?.message || e);
    return null;
  }
}

async function recordCronRunWith(supabaseFetch, env, row, id = null) {
  try {
    if (id) {
      await supabaseFetch(env, 'bot_cron_runs', `id=eq.${id}`, 'PATCH', row);
      return id;
    }
    const res = await supabaseFetch(env, 'bot_cron_runs', '', 'POST', row);
    return Array.isArray(res) && res[0]?.id ? res[0].id : null;
  } catch (e) {
    console.warn('[Scheduled] 定期実行の記録に失敗（処理は続行）:', e?.message || e);
    return null;
  }
}

/**
 * SoloQ Coach Daily 相乗り実行（Pilot 指示文44）。
 * - Cloudflare Free 5本上限のため、5分間隔の intro_watch に相乗りし JST 05:20〜05:29 の回だけ実行する。
 * - bot_cron_runs に当日（JST）レコードが既にあれば二重実行を防ぐためスキップする。
 * - 例外・失敗はすべて捕捉して bot_cron_runs に記録し管理者アラートへ回す（intro_watch 本体を止めない）。
 */
export async function runCoachDailyJob(env, options = {}) {
  const {
    source = 'cloudflare',
    cron = null,
    mode = null,
    now = new Date(),
    ignoreWindow = false,
    skipDedupe = false,
    recordRun = true,
    fetchImpl = fetch,
    supabaseFetch = fetchSupabase,
    notifyError = notifyAdminError,
    notifyNotice = notifyAdminNotice,
    timeoutMs = COACH_DAILY_TIMEOUT_MS,
  } = options;

  const jst = getJstClock(now);
  if (!ignoreWindow && !isCoachDailyWindow(jst)) {
    return { action: 'skipped', reason: 'outside_window', jstDate: jst.dateStr, jstTime: jst.timeStr };
  }

  const startedAtMs = Date.now();
  let runId = null;
  let secretSource = null;

  try {
    // 二重実行防止: 当日（JST 00:00以降）の coach_daily レコードが既にあればスキップ
    if (!skipDedupe) {
      const existing = await supabaseFetch(
        env,
        'bot_cron_runs',
        `job=eq.coach_daily&started_at=gte.${encodeURIComponent(jst.dayStartIso)}&select=id,status,started_at&limit=1`,
        'GET'
      );
      if (Array.isArray(existing) && existing.length > 0) {
        return {
          action: 'skipped',
          reason: 'already_ran_today',
          jstDate: jst.dateStr,
          jstTime: jst.timeStr,
          existingId: existing[0]?.id ?? null,
          existingStatus: existing[0]?.status ?? null,
        };
      }
    }

    if (recordRun) {
      runId = await recordCronRunWith(supabaseFetch, env, {
        job: 'coach_daily',
        source,
        status: 'running',
        cron: cron || null,
        mode: mode || null,
      });
    }

    // 2026-12-24: 裏方API移設により、送信先を 04_PORTAL から 05_PILOT へ移行
    // 2026-12-26: 鍵は Pilot が受け付ける順で選ぶ（Portal用 CRON_SECRET を先に選ぶと 401。指示文47）
    const endpoint = `${getPilotUrl(env)}/api/cron/soloq-coach`;
    const selected = selectPilotBearerSecret(env);
    const secret = selected.secret;
    secretSource = selected.source;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    let res;
    try {
      res = await fetchImpl(endpoint, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${secret}`,
        },
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timer);
    }

    const durationMs = Date.now() - startedAtMs;
    const rawText = await res.text().catch(() => '');
    let parsedBody = rawText.slice(0, 300);
    if (rawText) {
      try {
        parsedBody = JSON.parse(rawText);
      } catch {
        // JSON 以外の応答（プロキシエラー等）は先頭300文字をそのまま記録
      }
    }

    if (res.ok) {
      const detail = {
        httpStatus: res.status,
        jstDate: jst.dateStr,
        jstTime: jst.timeStr,
        durationMs,
        secretSource,
        response: parsedBody,
      };
      if (recordRun) {
        await recordCronRunWith(
          supabaseFetch,
          env,
          { status: 'success', finished_at: new Date().toISOString(), detail },
          runId
        );
      }
      // 前回まで失敗が続いていたら解消を1回だけ知らせる（指示文47）
      const previous = await previousCoachDailyRun(supabaseFetch, env, jst.dayStartIso);
      if (previous?.status === 'error' && previous.errorStreak > 0) {
        await notifyNotice(
          env,
          'coach_daily が解消しました',
          `SoloQ Coach Daily（Pilot /api/cron/soloq-coach）が成功しました。前回まで ${previous.errorStreak} 日連続で失敗していました。`,
          { action: 'coach_daily', streakDays: previous.errorStreak }
        ).catch(() => {});
        detail.recoveredFromStreakDays = previous.errorStreak;
      }
      return { action: 'success', ...detail };
    }

    const bodySummary = typeof parsedBody === 'string' ? parsedBody : JSON.stringify(parsedBody).slice(0, 300);
    const errMsg = `HTTP ${res.status}: ${bodySummary}`;
    const detail = {
      httpStatus: res.status,
      jstDate: jst.dateStr,
      jstTime: jst.timeStr,
      durationMs,
      secretConfigured: Boolean(secret),
      secretSource,
      error: errMsg.slice(0, 500),
    };
    // 同一エラーの継続中は毎日アラートしない。初回と7日ごとのみ通知（指示文47）
    const streakBefore = skipDedupe
      ? 0
      : await countCoachDailyErrorStreak(supabaseFetch, env, jst.dayStartIso, errMsg);
    const streakDays = streakBefore === null ? 1 : streakBefore + 1;
    detail.streakDays = streakDays;
    const shouldAlert = streakBefore === null || streakDays === 1 || streakDays % 7 === 0;
    if (!shouldAlert) detail.alertSuppressed = 'same_error_streak';
    if (recordRun) {
      await recordCronRunWith(
        supabaseFetch,
        env,
        { status: 'error', finished_at: new Date().toISOString(), detail },
        runId
      );
    }
    if (shouldAlert) {
      await notifyError(
        env,
        new Error(`coach_daily failed: ${errMsg}`),
        { action: 'coach_daily', httpStatus: res.status, jstDate: jst.dateStr, jstTime: jst.timeStr, secretSource, streakDays }
      ).catch(() => {});
    }
    return { action: 'error', ...detail };
  } catch (err) {
    const durationMs = Date.now() - startedAtMs;
    const isAbort = err?.name === 'AbortError';
    const errMsg = isAbort
      ? `Request timed out after ${timeoutMs}ms`
      : String(err?.message || err);
    const detail = {
      httpStatus: null,
      jstDate: jst.dateStr,
      jstTime: jst.timeStr,
      durationMs,
      secretConfigured: Boolean(selectPilotBearerSecret(env).secret),
      secretSource,
      error: errMsg.slice(0, 500),
    };
    // 同一エラーの継続中は毎日アラートしない。初回と7日ごとのみ通知（指示文47）
    const streakBefore = skipDedupe
      ? 0
      : await countCoachDailyErrorStreak(supabaseFetch, env, jst.dayStartIso, errMsg);
    const streakDays = streakBefore === null ? 1 : streakBefore + 1;
    detail.streakDays = streakDays;
    const shouldAlert = streakBefore === null || streakDays === 1 || streakDays % 7 === 0;
    if (!shouldAlert) detail.alertSuppressed = 'same_error_streak';
    if (recordRun) {
      if (runId) {
        await recordCronRunWith(
          supabaseFetch,
          env,
          { status: 'error', finished_at: new Date().toISOString(), detail },
          runId
        );
      } else {
        await recordCronRunWith(supabaseFetch, env, {
          job: 'coach_daily',
          source,
          status: 'error',
          cron: cron || null,
          mode: mode || null,
          finished_at: new Date().toISOString(),
          detail,
        });
      }
    }
    if (shouldAlert) {
      await notifyError(
        env,
        new Error(`coach_daily failed: ${errMsg}`, { cause: err }),
        { action: 'coach_daily', jstDate: jst.dateStr, jstTime: jst.timeStr, secretSource, streakDays }
      ).catch(() => {});
    }
    return { action: 'error', ...detail };
  }
}

// Bot 指示文44: GitHub Actions workflow_dispatch 起動の共通定数とジョブ定義表
// Cloudflare Workers Free の Cron 5本上限を維持するため、5分間隔の intro_watch に相乗りし、
// スケジューラ遅延の影響を受けない workflow_dispatch で定刻起動する。
const GITHUB_DISPATCH_REPO = 'Kazu999-3/my_work';
const GITHUB_DISPATCH_REF = 'master';
const GITHUB_DISPATCH_USER_AGENT = 'ktm-os-worker';
const GITHUB_DISPATCH_TIMEOUT_MS = 30_000;

export const GITHUB_DISPATCH_JOBS = [
  {
    job: 'health_report_dispatch',
    workflow: 'health-report.yml',
    inputs: null,
    // 毎日 JST 06:25〜06:34
    isWindow: (jst) => jst.hour === 6 && jst.minute >= 25 && jst.minute <= 34,
  },
  {
    job: 'portal_onboarding_dispatch',
    workflow: 'portal-weekly-crons.yml',
    inputs: { job: 'onboarding-daily' },
    // 毎日 JST 20:00〜20:09
    isWindow: (jst) => jst.hour === 20 && jst.minute >= 0 && jst.minute <= 9,
  },
  {
    job: 'portal_lottery_dispatch',
    workflow: 'portal-weekly-crons.yml',
    inputs: { job: 'lottery' },
    // 日曜 JST 22:00〜22:09（JST dayOfWeek: 0=日曜）
    isWindow: (jst) => jst.dayOfWeek === 0 && jst.hour === 22 && jst.minute >= 0 && jst.minute <= 9,
  },
  {
    job: 'portal_sync_matches_dispatch',
    workflow: 'portal-weekly-crons.yml',
    inputs: { job: 'sync-matches' },
    // 月曜 JST 09:00〜09:09（JST dayOfWeek: 1=月曜）
    isWindow: (jst) => jst.dayOfWeek === 1 && jst.hour === 9 && jst.minute >= 0 && jst.minute <= 9,
  },
  {
    job: 'portal_freshness_dispatch',
    workflow: 'portal-weekly-crons.yml',
    inputs: { job: 'freshness-check' },
    // 火曜 JST 00:00〜00:09（JST dayOfWeek: 2=火曜）
    isWindow: (jst) => jst.dayOfWeek === 2 && jst.hour === 0 && jst.minute >= 0 && jst.minute <= 9,
  },
];

const GITHUB_DISPATCH_JOBS_BY_NAME = new Map(
  GITHUB_DISPATCH_JOBS.map((def) => [def.job, def])
);

/**
 * GitHub Actions workflow_dispatch を1件送信し、結果を bot_cron_runs に記録する（Bot 指示文44）。
 * 例外・非204・トークン未設定はすべて捕捉して記録・管理者通知し、相乗り本体を止めない。
 */
export async function runGitHubDispatchJob(env, jobDef, options = {}) {
  const {
    source = 'cloudflare',
    cron = null,
    mode = null,
    now = new Date(),
    ignoreWindow = false,
    skipDedupe = false,
    recordRun = true,
    fetchImpl = fetch,
    supabaseFetch = fetchSupabase,
    notifyError = notifyAdminError,
    timeoutMs = GITHUB_DISPATCH_TIMEOUT_MS,
  } = options;

  const jst = getJstClock(now);
  if (!ignoreWindow && !jobDef.isWindow(jst)) {
    return {
      action: 'skipped',
      reason: 'outside_window',
      job: jobDef.job,
      jstDate: jst.dateStr,
      jstTime: jst.timeStr,
    };
  }

  const startedAtMs = Date.now();
  let runId = null;

  try {
    // 二重実行防止: 当日（JST 00:00以降）の同 job レコードが既にあればスキップ
    if (!skipDedupe) {
      const existing = await supabaseFetch(
        env,
        'bot_cron_runs',
        `job=eq.${encodeURIComponent(jobDef.job)}&started_at=gte.${encodeURIComponent(jst.dayStartIso)}&select=id,status,started_at&limit=1`,
        'GET'
      );
      if (Array.isArray(existing) && existing.length > 0) {
        return {
          action: 'skipped',
          reason: 'already_ran_today',
          job: jobDef.job,
          jstDate: jst.dateStr,
          jstTime: jst.timeStr,
          existingId: existing[0]?.id ?? null,
          existingStatus: existing[0]?.status ?? null,
        };
      }
    }

    const token = env?.GITHUB_ACTIONS_TOKEN || '';
    const secretConfigured = Boolean(token);

    if (!secretConfigured) {
      const durationMs = Date.now() - startedAtMs;
      const errMsg = 'GITHUB_ACTIONS_TOKEN is not configured';
      const detail = {
        httpStatus: null,
        secretConfigured: false,
        workflow: jobDef.workflow,
        inputs: jobDef.inputs,
        jstDate: jst.dateStr,
        jstTime: jst.timeStr,
        durationMs,
        error: errMsg,
      };
      if (recordRun) {
        await recordCronRunWith(supabaseFetch, env, {
          job: jobDef.job,
          source,
          status: 'error',
          cron: cron || null,
          mode: mode || null,
          finished_at: new Date().toISOString(),
          detail,
        });
      }
      await notifyError(
        env,
        new Error(`${jobDef.job} failed: ${errMsg}`),
        { action: jobDef.job, workflow: jobDef.workflow, jstDate: jst.dateStr, jstTime: jst.timeStr }
      ).catch(() => {});
      return { action: 'error', ...detail };
    }

    if (recordRun) {
      runId = await recordCronRunWith(supabaseFetch, env, {
        job: jobDef.job,
        source,
        status: 'running',
        cron: cron || null,
        mode: mode || null,
      });
    }

    const endpoint = `https://api.github.com/repos/${GITHUB_DISPATCH_REPO}/actions/workflows/${encodeURIComponent(jobDef.workflow)}/dispatches`;
    const payload = jobDef.inputs
      ? { ref: GITHUB_DISPATCH_REF, inputs: jobDef.inputs }
      : { ref: GITHUB_DISPATCH_REF };

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    let res;
    try {
      res = await fetchImpl(endpoint, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/vnd.github+json',
          'Content-Type': 'application/json',
          'User-Agent': GITHUB_DISPATCH_USER_AGENT,
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timer);
    }

    const durationMs = Date.now() - startedAtMs;
    if (res.status === 204) {
      const detail = {
        httpStatus: res.status,
        secretConfigured: true,
        workflow: jobDef.workflow,
        inputs: jobDef.inputs,
        jstDate: jst.dateStr,
        jstTime: jst.timeStr,
        durationMs,
      };
      if (recordRun) {
        await recordCronRunWith(
          supabaseFetch,
          env,
          { status: 'success', finished_at: new Date().toISOString(), detail },
          runId
        );
      }
      return { action: 'success', ...detail };
    }

    const rawText = await res.text().catch(() => '');
    const errMsg = `HTTP ${res.status}: ${rawText.slice(0, 300)}`;
    const detail = {
      httpStatus: res.status,
      secretConfigured: true,
      workflow: jobDef.workflow,
      inputs: jobDef.inputs,
      jstDate: jst.dateStr,
      jstTime: jst.timeStr,
      durationMs,
      error: errMsg.slice(0, 500),
    };
    if (recordRun) {
      await recordCronRunWith(
        supabaseFetch,
        env,
        { status: 'error', finished_at: new Date().toISOString(), detail },
        runId
      );
    }
    await notifyError(
      env,
      new Error(`${jobDef.job} failed: ${errMsg}`),
      { action: jobDef.job, workflow: jobDef.workflow, httpStatus: res.status, jstDate: jst.dateStr, jstTime: jst.timeStr }
    ).catch(() => {});
    return { action: 'error', ...detail };
  } catch (err) {
    const durationMs = Date.now() - startedAtMs;
    const isAbort = err?.name === 'AbortError';
    const errMsg = isAbort
      ? `Request timed out after ${timeoutMs}ms`
      : String(err?.message || err);
    const detail = {
      httpStatus: null,
      secretConfigured: Boolean(env?.GITHUB_ACTIONS_TOKEN),
      workflow: jobDef.workflow,
      inputs: jobDef.inputs,
      jstDate: jst.dateStr,
      jstTime: jst.timeStr,
      durationMs,
      error: errMsg.slice(0, 500),
    };
    if (recordRun) {
      if (runId) {
        await recordCronRunWith(
          supabaseFetch,
          env,
          { status: 'error', finished_at: new Date().toISOString(), detail },
          runId
        );
      } else {
        await recordCronRunWith(supabaseFetch, env, {
          job: jobDef.job,
          source,
          status: 'error',
          cron: cron || null,
          mode: mode || null,
          finished_at: new Date().toISOString(),
          detail,
        });
      }
    }
    await notifyError(
      env,
      err,
      { action: jobDef.job, workflow: jobDef.workflow, jstDate: jst.dateStr, jstTime: jst.timeStr }
    ).catch(() => {});
    return { action: 'error', ...detail };
  }
}

/**
 * 登録済みの GitHub dispatch ジョブ5件を順に評価・実行する（各ジョブは独立して例外捕捉される）
 */
export async function runAllGitHubDispatchJobs(env, options = {}) {
  const results = [];
  for (const jobDef of GITHUB_DISPATCH_JOBS) {
    const res = await runGitHubDispatchJob(env, jobDef, options);
    results.push({ job: jobDef.job, ...res });
  }
  return results;
}

// 2026-12-24 確定判断（Bot cron統合）:
// 週末定期カスタム4枠（水12:00 / 金19:00 / 土日17:00 / 土日20:00）を 5分間隔（*/5 * * * *）の
// 相乗りへ統合し Cloudflare Cron 枠を空ける。
// 各ジョブは JST 10分窓（XX:00〜XX:09）＋ bot_cron_runs の当日冪等（running/success 済みスキップ）
// により1回のみ実行し、pg_cron 保険・見張り互換の job 名で bot_cron_runs へ個別記録する。
export const PERIODIC_CUSTOM_PIGGYBACK_JOBS = [
  {
    job: 'weekly_recruit',
    // 毎週水曜 12:00〜12:09 JST（JST dayOfWeek: 3=水曜）
    isWindow: (jst) => jst.dayOfWeek === 3 && jst.hour === 12 && jst.minute >= 0 && jst.minute <= 9,
    run: (env) => postWeeklyRecruitment(env, { isBackupKick: false }),
  },
  {
    job: 'event_notify',
    // 毎週金曜 19:00〜19:09 JST（dayOfWeek: 5）または 毎週土日 17:00〜17:09 JST（dayOfWeek: 6, 0）
    isWindow: (jst) =>
      (jst.dayOfWeek === 5 && jst.hour === 19 && jst.minute >= 0 && jst.minute <= 9) ||
      ((jst.dayOfWeek === 6 || jst.dayOfWeek === 0) && jst.hour === 17 && jst.minute >= 0 && jst.minute <= 9),
    run: (env) => sendEventUsersNotification(env, { lookaheadHours: 72 }),
  },
  {
    job: 'check_1930',
    // SPEC 48: 毎週土日 19:30〜19:39 JST（8〜9名なら管理者通知＋助っ人募集を自動投稿）
    isWindow: (jst) =>
      (jst.dayOfWeek === 6 || jst.dayOfWeek === 0) && jst.hour === 19 && jst.minute >= 30 && jst.minute <= 39,
    run: (env) => checkCustomStatusAt1930(env),
  },
  {
    job: 'check_2000',
    // 毎週土日 20:00〜20:09 JST（dayOfWeek: 6=土曜, 0=日曜）
    isWindow: (jst) =>
      (jst.dayOfWeek === 6 || jst.dayOfWeek === 0) && jst.hour === 20 && jst.minute >= 0 && jst.minute <= 9,
    run: (env) => checkCustomStatusAt2000(env),
  },
  {
    job: 'check_2030',
    // SPEC 48: 毎週土日 20:30〜20:39 JST（判定延長の対象だけ最終判定。対象なしの日は何も投稿しない）
    isWindow: (jst) =>
      (jst.dayOfWeek === 6 || jst.dayOfWeek === 0) && jst.hour === 20 && jst.minute >= 30 && jst.minute <= 39,
    run: (env) => checkCustomStatusAt2030(env),
  },
];

/**
 * 週末定期カスタムの相乗りジョブ1件を評価・実行し、bot_cron_runs へ個別記録する。
 * 失敗・例外はすべて捕捉して記録＆管理者通知し、intro_watch 本体および他の相乗りジョブを止めない。
 */
export async function runPeriodicCustomPiggybackJob(env, jobDef, options = {}) {
  const {
    source = 'cloudflare',
    cron = '*/5 * * * *',
    mode = null,
    now = new Date(),
    ignoreWindow = false,
    skipDedupe = false,
    recordRun = true,
    supabaseFetch = fetchSupabase,
    notifyError = notifyAdminError,
    runner = jobDef.run,
  } = options;

  const jst = getJstClock(now);
  if (!ignoreWindow && !jobDef.isWindow(jst)) {
    return {
      action: 'skipped',
      reason: 'outside_window',
      job: jobDef.job,
      jstDate: jst.dateStr,
      jstTime: jst.timeStr,
    };
  }

  let runId = null;
  try {
    // 二重実行防止: 当日（JST 00:00以降）に running または success が既にあればスキップ。
    // ※ 前回が error だった場合は同一10分窓内の次ティック（+5分）で自動リトライできるようスキップしない。
    if (!skipDedupe) {
      const existing = await supabaseFetch(
        env,
        'bot_cron_runs',
        `job=eq.${encodeURIComponent(jobDef.job)}&status=in.(running,success)&started_at=gte.${encodeURIComponent(jst.dayStartIso)}&select=id,status,started_at&limit=1`,
        'GET'
      );
      if (Array.isArray(existing) && existing.length > 0) {
        return {
          action: 'skipped',
          reason: 'already_ran_today',
          job: jobDef.job,
          jstDate: jst.dateStr,
          jstTime: jst.timeStr,
          existingId: existing[0]?.id ?? null,
          existingStatus: existing[0]?.status ?? null,
        };
      }
    }

    if (recordRun) {
      runId = await recordCronRunWith(supabaseFetch, env, {
        job: jobDef.job,
        source,
        status: 'running',
        cron: cron || null,
        mode: mode || null,
      });
    }

    const result = await runner(env);
    const finalStatus = result?.action === 'error' ? 'error' : 'success';
    if (recordRun) {
      await recordCronRunWith(
        supabaseFetch,
        env,
        {
          status: finalStatus,
          finished_at: new Date().toISOString(),
          detail: result || null,
        },
        runId
      );
    }
    return {
      job: jobDef.job,
      jstDate: jst.dateStr,
      jstTime: jst.timeStr,
      ...(result || { action: 'success' }),
    };
  } catch (err) {
    const errMsg = String(err?.message || err).slice(0, 500);
    if (recordRun) {
      if (runId) {
        await recordCronRunWith(
          supabaseFetch,
          env,
          {
            status: 'error',
            finished_at: new Date().toISOString(),
            detail: { message: errMsg, jstDate: jst.dateStr, jstTime: jst.timeStr },
          },
          runId
        );
      } else {
        await recordCronRunWith(supabaseFetch, env, {
          job: jobDef.job,
          source,
          status: 'error',
          cron: cron || null,
          mode: mode || null,
          finished_at: new Date().toISOString(),
          detail: { message: errMsg, jstDate: jst.dateStr, jstTime: jst.timeStr },
        });
      }
    }
    await notifyError(env, err, { action: jobDef.job, jstDate: jst.dateStr, jstTime: jst.timeStr }).catch(() => {});
    return { action: 'error', job: jobDef.job, reason: errMsg, jstDate: jst.dateStr, jstTime: jst.timeStr };
  }
}

/**
 * 週末定期カスタム3ジョブ（4時刻枠）を順に評価・実行する
 */
export async function runAllPeriodicCustomPiggybackJobs(env, options = {}) {
  const results = [];
  for (const jobDef of PERIODIC_CUSTOM_PIGGYBACK_JOBS) {
    const res = await runPeriodicCustomPiggybackJob(env, jobDef, options);
    results.push(res);
  }
  return results;
}

export async function handleScheduledEvent(event, env, ctx) {
  const cronExpression = (event.cron || "").trim();
  const mode = event.mode || "";
  const job = scheduledJobName(cronExpression, mode);
  const source = cronExpression === "manual" ? (event.source || "manual") : "cloudflare";
  // 2026-12-24: mode=check_1930|check_2000|check_2030 手動キックも bot_cron_runs 当日冪等を通す。
  // 親側で先に running 行を作ると、相乗り冪等チェックが自分の running を
  // 「当日実行済み」と誤認して常にスキップするため、この mode だけ親記録をせず、
  // runPeriodicCustomPiggybackJob 側の記録（running→success/error）に一本化する。
  if (mode === "check_1930" || mode === "check_2000" || mode === "check_2030") {
    const result = await runScheduledJob(event, env, ctx);
    if (result?.reason === 'already_ran_today' && result?.existingStatus === 'success') {
      // 当日 success 済みでスキップした手動キック自体も履歴に残す
      // （判定は当日分が完了しているので status は success、detail で区別する。
      //   existing が running の場合は、その実行が error で終わったときの
      //   再実行をこの行で止めないよう記録しない）
      await recordCronRun(env, {
        job,
        source,
        status: 'success',
        cron: cronExpression || null,
        mode,
        finished_at: new Date().toISOString(),
        detail: result,
      });
    }
    return result;
  }
  const runId = await recordCronRun(env, { job, source, status: 'running', cron: cronExpression || null, mode: mode || null });
  try {
    // 各処理は { action: 'posted' | 'skipped' | 'error', reason } を返す（返さない処理は記録だけ成功にする）。
    // 内部で失敗を握りつぶす処理でも error を返せば記録は error になり、pg_cron の保険がやり直す
    const result = await runScheduledJob(event, env, ctx);
    await recordCronRun(env, {
      status: result?.action === 'error' ? 'error' : 'success',
      finished_at: new Date().toISOString(),
      detail: result || null,
    }, runId);
  } catch (err) {
    await recordCronRun(env, { status: 'error', finished_at: new Date().toISOString(), detail: { message: String(err?.message || err).slice(0, 500) } }, runId);
    throw err;
  }
}

async function runScheduledJob(event, env, ctx) {
  console.log("Scheduled event triggered:", JSON.stringify(event));
  const cronExpression = (event.cron || "").trim();
  const mode = event.mode || "";

  // ⚠️ 以下のcron文字列はwrangler.tomlの[triggers]crons設定と完全に一致させる必要がある。
  // Cloudflare Workers Cron Triggersの曜日フィールドは「1=日曜〜7=土曜」(標準Unix cronの
  // 「0=日曜〜6=土曜」とは異なる)。2026-09-21、wrangler.toml側で標準Unix流の数字が
  // 誤って使われ続けていた再発バグを修正した際に、ここのマッチング文字列も合わせて更新した。

  // 1. 毎週水曜 12:00 JST (UTC 3:00 水曜 / CF dow=4): 週末定期カスタム募集（土日分）自動投稿
  if (cronExpression.includes("0 3 * * 4") || mode === "weekly_recruit") {
    console.log("[Scheduled] Executing weekly recruitment posting (Wednesday 12:00 JST)...");
    // mode指定で来た場合 = GitHub Actionsのバックアップ経由。そこで実際に投稿が発生したら、
    // Cloudflare側の本命cron(水曜12:00 JST)が空振りしたということなので、無言で済ませず
    // 管理者へ通知する。2026-09-23に本命が不発し、GitHub Actions側も5時間20分遅延した結果、
    // 募集が水曜17:35に飛ぶ事故が起きたが、誰も気づける仕組みが無かった。
    return await postWeeklyRecruitment(env, { isBackupKick: mode === "weekly_recruit" });
  } else if (mode === "weekly_recruit_reset") {
    // 移行が途中で失敗したときの立て直し。手動キック専用。
    console.log("[Scheduled] Executing periodic card reset...");
    await resetPeriodicCards(env);
  } else if (mode === "weekly_recruit_migrate") {
    // 旧形式(1枚に土日同居)カードから新形式(2枚)への一度きりの移行。手動キック専用。
    console.log("[Scheduled] Executing legacy periodic card migration...");
    await migrateLegacyPeriodicCards(env);
  } else if (cronExpression.includes("0 0 * * 2") || mode === "weekly_report") {
    // 毎週月曜 9:00 JST (UTC 0:00 月曜 / CF dow=2): 個人週間レポート配信 ＆ 前週末カスタムカードの受付終了
    // ⚠️ 2026-10-26: 個人週間レポート配信はユーザー判断により停止（通知不要のため）
    // await sendWeeklyReports(env);
    try {
      await closeOpenPeriodicCards(env);
    } catch (e) {
      console.warn('[WeeklyReport] 月曜の定期カスタム締め切りに失敗:', e);
    }
    // 放置された古いアドホック募集（6時間以上経過）も静かに受付終了にする
    await cleanupStaleAdhocRecruitments(env);
    return { action: 'closed', reason: '前週末カード受付終了' };
  } else if (mode === "check_1930" || mode === "check_2000" || mode === "check_2030") {
    // 手動キック（pg_cron 保険含む）も相乗りジョブと同じ当日冪等を通す（2026-12-24）。
    // 当日 running/success 済みはスキップ、error 時は再実行可。記録もヘルパー側で残す。
    // 時刻窓は相乗り側ではなく判定本体の段階別窓に委ねるため ignoreWindow: true
    // （保険キックが窓の後半に来ても判定できるように）。
    console.log(`[Scheduled] Executing ${mode} Custom Check (manual, idempotent)...`);
    const jobDef = PERIODIC_CUSTOM_PIGGYBACK_JOBS.find((def) => def.job === mode);
    return await runPeriodicCustomPiggybackJob(env, jobDef, {
      source: event.source || "manual",
      cron: cronExpression || "manual",
      mode,
      ignoreWindow: true,
      skipDedupe: false,
      recordRun: true,
      runner: async (runnerEnv) => {
        const result = await jobDef.run(runnerEnv);
        // 枠外・平日・カード無し等の skipped を success 記録すると、
        // 本来の20:00判定（相乗り）まで当日冪等で止めてしまう。
        // そのため再実行可能な error として記録する（detail に元の skipped 理由を残す）。
        // 例外は「直近30分に判定メッセージがある」= 判定投稿済みなので success 扱い。
        const isCompletedSkip =
          result?.reason === '直近30分に判定メッセージがある' ||
          // SPEC 48: 助っ人募集・判定延長の対象なしは、その段階の確認完了として success 扱い
          result?.reason?.includes('対象なし');
        if (result?.action === 'skipped' && !isCompletedSkip) {
          return { ...result, action: 'error', skippedReason: result.reason };
        }
        return result;
      },
    });
  } else if (
    cronExpression.includes("0 11 * * 7,1") || cronExpression.includes("0 11 * * 7") ||
    cronExpression.includes("0 11 * * 1")
  ) {
    // 毎週土日 20:00 JST (UTC 11:00 土日 / CF dow=7,1): 開催可否判定 ＆ 中止時クイック代替募集
    // （現行 wrangler は */5 相乗りのみでこの cron は来ないが、旧経路として残す）
    console.log("[Scheduled] Executing 20:00 Custom Check & Substitute Handler...");
    return await checkCustomStatusAt2000(env);
  } else if (
    cronExpression.includes("*/5 * * * *") ||
    mode === "intro_watch"
  ) {
    // 5分間隔: 自己紹介ウォッチャー (新着自己紹介の検知とオンボーディング自動処理)
    console.log("[Scheduled] Executing intro watcher (5min check)...");
    const introResult = await watchPendingIntros(env);
    // Pilot 指示文44 & 2026-12-24 Bot cron統合:
    // Cloudflare Cron を */5 * * * * の1本に統合（残り4枠を解放）し、
    // 週末定期カスタム4枠・SoloQ Coach Daily・Pilot Digest DM・GitHub dispatch 等を JST 時刻窓＋冪等ガードで相乗り実行する。
    if (cronExpression.includes("*/5 * * * *")) {
      // 週末定期カスタム4枠（水12:00 weekly_recruit / 金19:00・土日17:00 event_notify / 土日20:00 check_2000）
      await runAllPeriodicCustomPiggybackJobs(env, {
        source: "cloudflare",
        cron: cronExpression,
        mode: null,
        ignoreWindow: false,
        skipDedupe: false,
        recordRun: true,
      });
      // JST 05:20〜05:29 の回だけ SoloQ Coach Daily（05_PILOT）を実行
      await runCoachDailyJob(env, {
        source: "cloudflare",
        cron: cronExpression,
        mode: null,
        ignoreWindow: false,
        skipDedupe: false,
        recordRun: true,
      });
      // Bot 指示文43: 同じ 5分間隔の intro_watch に相乗りし、JST 06:00〜08:59 の間に
      // 前日分のパイロット新着ダイジェストを管理者本人へ DM 送信する（失敗しても intro_watch は止めない）
      await runPilotDigestDmJob(env, {
        source: "cloudflare",
        cron: cronExpression,
        mode: null,
        ignoreWindow: false,
        skipDedupe: false,
        recordRun: true,
      });
      // Bot 指示文44: 同じ 5分間隔の intro_watch に相乗りし、ヘルスレポートおよび Portal 定期ジョブ4件を
      // GitHub Actions workflow_dispatch で定刻起動する（失敗しても intro_watch 等は止めない）
      await runAllGitHubDispatchJobs(env, {
        source: "cloudflare",
        cron: cronExpression,
        mode: null,
        ignoreWindow: false,
        skipDedupe: false,
        recordRun: true,
      });
      // 日曜 JST 11:00〜11:59 の相乗り枠で前日合同卓繰り上げ参加者へ感想ワンクリックDMを送信（冪等）
      await runCombinedFollowupDmJob(env).catch((e) => console.warn('[Scheduled] Combined followup DM error:', e));
      // 月曜 JST 09:00〜09:09 の相乗り枠で前週末カードの自動締切＆期限切れ募集掃除を実行（wrangler cron 5本上限対策）
      try {
        const jstNow = new Date(Date.now() + 9 * 60 * 60 * 1000);
        if (jstNow.getUTCDay() === 1 && jstNow.getUTCHours() === 9 && jstNow.getUTCMinutes() < 10) {
          await closeOpenPeriodicCards(env);
        }
      } catch (monErr) {
        console.warn('[Scheduled] 月曜相乗りクローズ失敗:', monErr);
      }
      // 5分ごとの相乗り処理: 開始予定(または投稿)+3時間経過の都度募集を静かに受付終了にする
      await cleanupStaleAdhocRecruitments(env);
    }
    return introResult;
  } else if (mode === "coach_daily") {
    // 手動トリガー用（/trigger-scheduled?mode=coach_daily）。bot_cron_runs は handleScheduledEvent 側で記録する。
    console.log("[Scheduled] Executing SoloQ Coach Daily (manual trigger)...");
    return await runCoachDailyJob(env, {
      source: event.source || "manual",
      cron: cronExpression || "manual",
      mode,
      ignoreWindow: true,
      skipDedupe: true,
      recordRun: false,
    });
  } else if (mode === "pilot_digest_dm") {
    // 手動トリガー用（/trigger-scheduled?mode=pilot_digest_dm）。bot_cron_runs は handleScheduledEvent 側で記録する。
    console.log("[Scheduled] Executing Pilot Digest DM (manual trigger)...");
    return await runPilotDigestDmJob(env, {
      source: event.source || "manual",
      cron: cronExpression || "manual",
      mode,
      ignoreWindow: true,
      skipDedupe: true,
      recordRun: false,
    });
  } else if (GITHUB_DISPATCH_JOBS_BY_NAME.has(mode)) {
    // 手動トリガー用（/trigger-scheduled?mode=<job名>）。bot_cron_runs は handleScheduledEvent 側で記録する。
    const jobDef = GITHUB_DISPATCH_JOBS_BY_NAME.get(mode);
    console.log(`[Scheduled] Executing GitHub dispatch job (${mode}, manual trigger)...`);
    return await runGitHubDispatchJob(env, jobDef, {
      source: event.source || "manual",
      cron: cronExpression || "manual",
      mode,
      ignoreWindow: true,
      skipDedupe: true,
      recordRun: false,
    });
  } else if (
    mode === "event_notify" ||
    cronExpression.includes("0 10 * * 6") || // 金曜 19:00 JST (UTC 10:00 / CF dow=6)
    cronExpression.includes("0 8 * * 7,1") || cronExpression.includes("0 8 * * 7") || cronExpression.includes("0 8 * * 1") // 土曜・日曜 17:00 JST (UTC 08:00 / CF dow=7,1)
  ) {
    // 金曜 19:00 JST, 土曜 17:00 JST, 日曜 17:00 JST: 中間アナウンス＆リマインド通知
    console.log("[Scheduled] Executing intermediate custom reminder & status notification...");
    return await sendEventUsersNotification(env, { lookaheadHours: 72 });
  } else {
    console.log("[Scheduled] No matching handler for this trigger:", cronExpression || mode);
    return { action: 'skipped', reason: '該当する処理が無い' };
  }
}

// ⚠️ 2026-09-29: `sendRecruitmentReminders`（開始15分前のメンションリマインド）と
// その専用ヘルパー `markReminded` をここから削除した。
//
// 削除理由:
//  1. 定義だけで**呼び出し元が一度も存在しなかった**（2026-09-23発見。以来ずっと死んだコード）。
//  2. 復活させる先が無い。15分の窓を狙うには時刻の正確なcronが必要だが、
//     Cloudflareの無料枠cronは**5本上限で既に満杯**。GitHub Actionsは枠が無限だが
//     実測で毎回1〜5時間遅れて発火するため、-5〜+15分の窓にはほぼ入らない。
//     配線しても「動いているように見えて実際は発火しない」状態になり、
//     [[project-orphaned-automation-pattern]] を別の形で作るだけになる。
//  3. 役割は代替できた。**punctualな土日20:00のCloudflare cron**（開催判定）で
//     開催確定時に参加者メンションを出すようにした（上記 checkCustomStatusAt2000 の分岐A）。
//     開始1時間前になるが、確実に届く方が15分前で届かないより価値が高い。
//
// `recruitments.reminded` 列はこれで未使用になるが、DBからは消していない
// （他から参照されておらず害は無く、将来punctualな枠が確保できたら再利用できる）。
