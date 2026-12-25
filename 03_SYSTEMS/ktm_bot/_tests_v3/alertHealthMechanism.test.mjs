import test from 'node:test';
import assert from 'node:assert/strict';
import {
  runCoachDailyJob,
  selectPilotBearerSecret,
} from '../src/handlers/scheduled.js';
import { runPilotDigestDmJob } from '../src/handlers/jobs/pilotDigestDm.js';
import { fetchWithRetry } from '../src/utils/api.js';

// 指示文47: 例外アラート・健康診断の仕組み修正

test('鍵選択: Portal用CRON_SECRETよりSUPABASE_SERVICE_ROLE_KEYを優先する', () => {
  const env = { CRON_SECRET: 'portal-value', SUPABASE_SERVICE_ROLE_KEY: 'service-value' };
  assert.deepEqual(selectPilotBearerSecret(env), {
    secret: 'service-value',
    source: 'SUPABASE_SERVICE_ROLE_KEY',
  });
  // PILOT_SECRET_TOKEN があれば最優先
  assert.equal(
    selectPilotBearerSecret({ ...env, PILOT_SECRET_TOKEN: 'pilot-value' }).source,
    'PILOT_SECRET_TOKEN'
  );
  // CRON_SECRET しか無ければそれを使う（Pilot側に設定された場合の後方互換）
  assert.equal(selectPilotBearerSecret({ CRON_SECRET: 'x' }).source, 'CRON_SECRET');
  assert.deepEqual(selectPilotBearerSecret({}), { secret: '', source: null });
});

function coachDailyHarness({ previousRows, responseStatus = 401 }) {
  const notifyCalls = [];
  const noticeCalls = [];
  const fetchCalls = [];
  const supabaseFetch = async (env, table, query, method, body) => {
    if (method === 'GET' && query.includes('started_at=gte.')) return []; // 当日未実行
    if (method === 'GET' && query.includes('started_at=lt.')) return previousRows;
    if (method === 'POST') return [{ id: 1 }];
    return [];
  };
  const fetchImpl = async (url, options) => {
    fetchCalls.push({ url, options });
    return {
      ok: responseStatus >= 200 && responseStatus < 300,
      status: responseStatus,
      async text() {
        return responseStatus === 200
          ? JSON.stringify({ success: true })
          : JSON.stringify({ error: '認証が必要です。/login から合言葉を入力してください。' });
      },
    };
  };
  return {
    notifyCalls,
    noticeCalls,
    fetchCalls,
    options: {
      now: new Date('2026-12-26T20:20:00.000Z'), // JST 12/27 05:20
      fetchImpl,
      supabaseFetch,
      notifyError: async (env, err, context) => { notifyCalls.push({ err, context }); },
      notifyNotice: async (env, title, message, context) => { noticeCalls.push({ title, message, context }); },
    },
  };
}

const errorRow = (error) => ({ status: 'error', detail: { error } });
const ERR401 = 'HTTP 401: {"error":"認証が必要です。/login から合言葉を入力してください。"}';

test('coach_daily: SERVICE_ROLE鍵でPilotを呼び、初回失敗はアラートする', async () => {
  const h = coachDailyHarness({ previousRows: [{ status: 'success', detail: {} }] });
  const env = { CRON_SECRET: 'portal-value', SUPABASE_SERVICE_ROLE_KEY: 'service-value' };
  const result = await runCoachDailyJob(env, h.options);
  assert.equal(result.action, 'error');
  assert.equal(h.fetchCalls[0].options.headers.Authorization, 'Bearer service-value');
  assert.equal(result.secretSource, 'SUPABASE_SERVICE_ROLE_KEY');
  assert.equal(result.streakDays, 1);
  assert.equal(h.notifyCalls.length, 1);
  assert.equal(h.notifyCalls[0].context.secretSource, 'SUPABASE_SERVICE_ROLE_KEY');
});

test('coach_daily: 同一エラーの2日目はアラート抑制、7日目は再通知', async () => {
  const env = { SUPABASE_SERVICE_ROLE_KEY: 'service-value' };

  const day2 = coachDailyHarness({ previousRows: [errorRow(ERR401), { status: 'success', detail: {} }] });
  const r2 = await runCoachDailyJob(env, day2.options);
  assert.equal(r2.streakDays, 2);
  assert.equal(r2.alertSuppressed, 'same_error_streak');
  assert.equal(day2.notifyCalls.length, 0);

  const day7 = coachDailyHarness({
    previousRows: Array.from({ length: 6 }, () => errorRow(ERR401)),
  });
  const r7 = await runCoachDailyJob(env, day7.options);
  assert.equal(r7.streakDays, 7);
  assert.equal(day7.notifyCalls.length, 1);
  assert.equal(day7.notifyCalls[0].context.streakDays, 7);
});

test('coach_daily: 別エラーに変わったら継続扱いにせずアラートする', async () => {
  const h = coachDailyHarness({ previousRows: [errorRow('HTTP 500: boom')] });
  const result = await runCoachDailyJob({ SUPABASE_SERVICE_ROLE_KEY: 's' }, h.options);
  assert.equal(result.streakDays, 1);
  assert.equal(h.notifyCalls.length, 1);
});

test('coach_daily: 失敗継続後の成功で解消通知を1回送る', async () => {
  const h = coachDailyHarness({
    previousRows: [errorRow(ERR401), errorRow(ERR401), { status: 'success', detail: {} }],
    responseStatus: 200,
  });
  const result = await runCoachDailyJob({ SUPABASE_SERVICE_ROLE_KEY: 's' }, h.options);
  assert.equal(result.action, 'success');
  assert.equal(result.recoveredFromStreakDays, 2);
  assert.equal(h.noticeCalls.length, 1);
  assert.match(h.noticeCalls[0].title, /解消/);
});

test('fetchWithRetry: 呼び出し側signalがabort済みなら再試行しない', async () => {
  const controller = new AbortController();
  controller.abort();
  let attempts = 0;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    attempts += 1;
    const e = new Error('The operation was aborted');
    e.name = 'AbortError';
    throw e;
  };
  try {
    await assert.rejects(
      fetchWithRetry('https://example.invalid/', { signal: controller.signal }, 3, 1),
      /aborted/
    );
    assert.equal(attempts, 1);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

function digestHarness({ nowIso, env }) {
  const notifyCalls = [];
  const supabaseFetch = async (envArg, table, query, method) => {
    if (method === 'GET') return [];
    if (method === 'POST') return [{ id: 1 }];
    return [];
  };
  const fetchImpl = async () => {
    const e = new Error('The operation was aborted');
    e.name = 'AbortError';
    throw e;
  };
  return {
    notifyCalls,
    options: {
      now: new Date(nowIso),
      fetchImpl,
      supabaseFetch,
      notifyError: async (envArg, err, context) => { notifyCalls.push({ err, context }); },
      timeoutMs: 65000,
    },
    env,
  };
}

test('ダイジェスト: 初回タイムアウト（06:00）はアラートせず記録のみ', async () => {
  const h = digestHarness({
    nowIso: '2026-12-25T21:00:00.000Z', // JST 12/26 06:00
    env: { DISCORD_TOKEN: 't', PILOT_DIGEST_SECRET: 's' },
  });
  const result = await runPilotDigestDmJob(h.env, h.options);
  assert.equal(result.action, 'error');
  assert.equal(result.alertSuppressed, 'retry_pending');
  assert.match(result.error, /timed out after 65000ms/);
  assert.equal(h.notifyCalls.length, 0);
});

test('ダイジェスト: 最終再試行枠（08:55）の失敗は意味のある文面でアラートする', async () => {
  const h = digestHarness({
    nowIso: '2026-12-25T23:55:00.000Z', // JST 12/26 08:55
    env: { DISCORD_TOKEN: 't', PILOT_DIGEST_SECRET: 's' },
  });
  const result = await runPilotDigestDmJob(h.env, h.options);
  assert.equal(result.action, 'error');
  assert.equal(h.notifyCalls.length, 1);
  assert.match(h.notifyCalls[0].err.message, /pilot_digest_dm failed: Pilot \/api\/digest timed out/);
});

test('ダイジェスト: 設定不備は初回でも即アラートする', async () => {
  const h = digestHarness({
    nowIso: '2026-12-25T21:00:00.000Z', // JST 06:00
    env: { DISCORD_TOKEN: 't' }, // PILOT_DIGEST_SECRET 未設定
  });
  const result = await runPilotDigestDmJob(h.env, h.options);
  assert.equal(result.action, 'error');
  assert.equal(h.notifyCalls.length, 1);
  assert.match(h.notifyCalls[0].err.message, /PILOT_DIGEST_SECRET が未設定/);
});
