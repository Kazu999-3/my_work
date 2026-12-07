import test from 'node:test';
import assert from 'node:assert/strict';
import {
  GITHUB_DISPATCH_JOBS,
  getJstClock,
  runAllGitHubDispatchJobs,
  runGitHubDispatchJob,
  scheduledJobName,
} from '../src/handlers/scheduled.js';

function getJobDef(jobName) {
  const def = GITHUB_DISPATCH_JOBS.find((j) => j.job === jobName);
  assert.ok(def, `Job definition not found: ${jobName}`);
  return def;
}

function makeResponse(status, body = '') {
  return {
    ok: status >= 200 && status < 300,
    status,
    async text() {
      return typeof body === 'string' ? body : JSON.stringify(body);
    },
  };
}

function createSupabaseMock(initialRows = []) {
  const rows = [...initialRows];
  const supabaseFetch = async (_env, table, query, method, body) => {
    assert.equal(table, 'bot_cron_runs');
    if (method === 'GET') {
      const m = query.match(/job=eq\.([^&]+)/);
      const jobName = m ? decodeURIComponent(m[1]) : null;
      return rows.filter((r) => (!jobName || r.job === jobName));
    }
    if (method === 'POST') {
      const row = { id: rows.length + 1, ...body };
      rows.push(row);
      return [row];
    }
    if (method === 'PATCH') {
      const id = Number(query.replace('id=eq.', ''));
      const target = rows.find((r) => r.id === id);
      if (target) Object.assign(target, body);
      return [target];
    }
    return [];
  };
  return { rows, supabaseFetch };
}

test('scheduledJobName が5件の dispatch モード名を正しく返す', () => {
  for (const def of GITHUB_DISPATCH_JOBS) {
    assert.equal(scheduledJobName('manual', def.job), def.job);
  }
});

test('枠判定5件: 曜日・時刻の内側と外側（日曜22:00・火曜00:00の日付境界を含む）', () => {
  // 1. health_report_dispatch: 毎日 JST 06:25〜06:34
  const health = getJobDef('health_report_dispatch');
  assert.equal(health.isWindow(getJstClock(new Date('2026-12-07T06:24:00+09:00'))), false);
  assert.equal(health.isWindow(getJstClock(new Date('2026-12-07T06:25:00+09:00'))), true);
  assert.equal(health.isWindow(getJstClock(new Date('2026-12-07T06:34:00+09:00'))), true);
  assert.equal(health.isWindow(getJstClock(new Date('2026-12-07T06:35:00+09:00'))), false);

  // 2. portal_onboarding_dispatch: 毎日 JST 20:00〜20:09
  const onboarding = getJobDef('portal_onboarding_dispatch');
  assert.equal(onboarding.isWindow(getJstClock(new Date('2026-12-07T19:59:00+09:00'))), false);
  assert.equal(onboarding.isWindow(getJstClock(new Date('2026-12-07T20:00:00+09:00'))), true);
  assert.equal(onboarding.isWindow(getJstClock(new Date('2026-12-07T20:09:00+09:00'))), true);
  assert.equal(onboarding.isWindow(getJstClock(new Date('2026-12-07T20:10:00+09:00'))), false);

  // 3. portal_lottery_dispatch: 日曜 JST 22:00〜22:09（2026-12-13 は日曜、2026-12-12 は土曜、2026-12-14 は月曜）
  const lottery = getJobDef('portal_lottery_dispatch');
  assert.equal(getJstClock(new Date('2026-12-13T22:00:00+09:00')).dayOfWeek, 0);
  assert.equal(lottery.isWindow(getJstClock(new Date('2026-12-12T22:00:00+09:00'))), false); // 土曜
  assert.equal(lottery.isWindow(getJstClock(new Date('2026-12-13T21:59:00+09:00'))), false); // 日曜 21:59
  assert.equal(lottery.isWindow(getJstClock(new Date('2026-12-13T22:00:00+09:00'))), true);  // 日曜 22:00 (UTC 13:00 日曜)
  assert.equal(lottery.isWindow(getJstClock(new Date('2026-12-13T22:09:00+09:00'))), true);  // 日曜 22:09
  assert.equal(lottery.isWindow(getJstClock(new Date('2026-12-13T22:10:00+09:00'))), false); // 日曜 22:10
  assert.equal(lottery.isWindow(getJstClock(new Date('2026-12-14T22:00:00+09:00'))), false); // 月曜

  // 4. portal_sync_matches_dispatch: 月曜 JST 09:00〜09:09（2026-12-07 は月曜）
  const syncMatches = getJobDef('portal_sync_matches_dispatch');
  assert.equal(getJstClock(new Date('2026-12-07T09:00:00+09:00')).dayOfWeek, 1);
  assert.equal(syncMatches.isWindow(getJstClock(new Date('2026-12-06T09:00:00+09:00'))), false); // 日曜
  assert.equal(syncMatches.isWindow(getJstClock(new Date('2026-12-07T08:59:00+09:00'))), false); // 月曜 08:59
  assert.equal(syncMatches.isWindow(getJstClock(new Date('2026-12-07T09:00:00+09:00'))), true);  // 月曜 09:00
  assert.equal(syncMatches.isWindow(getJstClock(new Date('2026-12-07T09:09:00+09:00'))), true);  // 月曜 09:09
  assert.equal(syncMatches.isWindow(getJstClock(new Date('2026-12-07T09:10:00+09:00'))), false); // 月曜 09:10
  assert.equal(syncMatches.isWindow(getJstClock(new Date('2026-12-08T09:00:00+09:00'))), false); // 火曜

  // 5. portal_freshness_dispatch: 火曜 JST 00:00〜00:09（UTC では月曜 15:00〜15:09 の日付境界）
  const freshness = getJobDef('portal_freshness_dispatch');
  const tue0000 = getJstClock(new Date('2026-12-07T15:00:00.000Z')); // JST 2026-12-08 00:00 (火曜)
  assert.equal(tue0000.dateStr, '2026-12-08');
  assert.equal(tue0000.dayOfWeek, 2);
  assert.equal(freshness.isWindow(getJstClock(new Date('2026-12-07T14:59:00.000Z'))), false); // 月曜 23:59 JST
  assert.equal(freshness.isWindow(tue0000), true);                                             // 火曜 00:00 JST
  assert.equal(freshness.isWindow(getJstClock(new Date('2026-12-07T15:09:00.000Z'))), true);  // 火曜 00:09 JST
  assert.equal(freshness.isWindow(getJstClock(new Date('2026-12-07T15:10:00.000Z'))), false); // 火曜 00:10 JST
  assert.equal(freshness.isWindow(getJstClock(new Date('2026-12-08T15:00:00.000Z'))), false); // 水曜 00:00 JST
});

test('204 応答時の成功記録（inputs なし: health_report_dispatch / inputs あり: portal_onboarding_dispatch）', async () => {
  const fetchCalls = [];
  const notifyCalls = [];
  const { rows, supabaseFetch } = createSupabaseMock();
  const env = { GITHUB_ACTIONS_TOKEN: 'ghp_dummy_test_token' };

  const fetchImpl = async (url, init) => {
    fetchCalls.push({ url, init });
    return makeResponse(204);
  };

  // inputs なし
  const resHealth = await runGitHubDispatchJob(env, getJobDef('health_report_dispatch'), {
    now: new Date('2026-12-07T06:30:00+09:00'),
    fetchImpl,
    supabaseFetch,
    notifyError: async (...args) => notifyCalls.push(args),
  });
  assert.equal(resHealth.action, 'success');
  assert.equal(resHealth.httpStatus, 204);
  assert.equal(resHealth.secretConfigured, true);
  assert.equal(fetchCalls[0].url, 'https://api.github.com/repos/Kazu999-3/my_work/actions/workflows/health-report.yml/dispatches');
  assert.equal(fetchCalls[0].init.method, 'POST');
  assert.equal(fetchCalls[0].init.headers['Accept'], 'application/vnd.github+json');
  assert.equal(fetchCalls[0].init.headers['User-Agent'], 'ktm-os-worker');
  assert.deepEqual(JSON.parse(fetchCalls[0].init.body), { ref: 'master' });
  assert.equal(rows[0].job, 'health_report_dispatch');
  assert.equal(rows[0].status, 'success');
  assert.equal(rows[0].detail.httpStatus, 204);
  assert.equal(rows[0].detail.secretConfigured, true);

  // inputs あり
  const resOnboarding = await runGitHubDispatchJob(env, getJobDef('portal_onboarding_dispatch'), {
    now: new Date('2026-12-07T20:00:00+09:00'),
    fetchImpl,
    supabaseFetch,
    notifyError: async (...args) => notifyCalls.push(args),
  });
  assert.equal(resOnboarding.action, 'success');
  assert.equal(resOnboarding.httpStatus, 204);
  assert.equal(fetchCalls[1].url, 'https://api.github.com/repos/Kazu999-3/my_work/actions/workflows/portal-weekly-crons.yml/dispatches');
  assert.deepEqual(JSON.parse(fetchCalls[1].init.body), {
    ref: 'master',
    inputs: { job: 'onboarding-daily' },
  });
  assert.equal(rows[1].job, 'portal_onboarding_dispatch');
  assert.equal(rows[1].status, 'success');
  assert.equal(notifyCalls.length, 0);
});

test('当日レコードが既にある場合は重複スキップし fetch を呼ばない', async () => {
  let fetchCount = 0;
  const { supabaseFetch } = createSupabaseMock([
    { id: 10, job: 'health_report_dispatch', status: 'success', started_at: '2026-12-07T06:25:00+09:00' },
  ]);

  const res = await runGitHubDispatchJob(
    { GITHUB_ACTIONS_TOKEN: 'ghp_dummy' },
    getJobDef('health_report_dispatch'),
    {
      now: new Date('2026-12-07T06:30:00+09:00'),
      fetchImpl: async () => {
        fetchCount += 1;
        return makeResponse(204);
      },
      supabaseFetch,
      notifyError: async () => {},
    }
  );

  assert.equal(res.action, 'skipped');
  assert.equal(res.reason, 'already_ran_today');
  assert.equal(res.existingId, 10);
  assert.equal(fetchCount, 0);
});

test('401 等の非204応答時は error 記録＋管理者アラートを出し、例外を投げない', async () => {
  const { rows, supabaseFetch } = createSupabaseMock();
  const notifyCalls = [];

  const res = await runGitHubDispatchJob(
    { GITHUB_ACTIONS_TOKEN: 'ghp_expired' },
    getJobDef('portal_sync_matches_dispatch'),
    {
      now: new Date('2026-12-07T09:05:00+09:00'),
      fetchImpl: async () => makeResponse(401, { message: 'Bad credentials' }),
      supabaseFetch,
      notifyError: async (...args) => notifyCalls.push(args),
    }
  );

  assert.equal(res.action, 'error');
  assert.equal(res.httpStatus, 401);
  assert.equal(res.secretConfigured, true);
  assert.equal(rows[0].status, 'error');
  assert.equal(rows[0].detail.httpStatus, 401);
  assert.equal(rows[0].detail.secretConfigured, true);
  assert.equal(notifyCalls.length, 1);
  assert.match(String(notifyCalls[0][1]?.message || ''), /HTTP 401/);
});

test('トークン未設定時は fetch せず error 記録＋管理者アラートを出し、相乗り全体を止めない', async () => {
  let fetchCount = 0;
  const { rows, supabaseFetch } = createSupabaseMock();
  const notifyCalls = [];

  // 日曜 22:00 JST 実行 → portal_lottery_dispatch だけ枠内、他4件は枠外スキップ
  const results = await runAllGitHubDispatchJobs(
    {},
    {
      now: new Date('2026-12-13T22:00:00+09:00'),
      fetchImpl: async () => {
        fetchCount += 1;
        return makeResponse(204);
      },
      supabaseFetch,
      notifyError: async (...args) => notifyCalls.push(args),
    }
  );

  assert.equal(fetchCount, 0);
  assert.equal(results.length, 5);
  const lotteryRes = results.find((r) => r.job === 'portal_lottery_dispatch');
  assert.equal(lotteryRes.action, 'error');
  assert.equal(lotteryRes.secretConfigured, false);
  assert.equal(lotteryRes.httpStatus, null);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].job, 'portal_lottery_dispatch');
  assert.equal(rows[0].status, 'error');
  assert.equal(rows[0].detail.secretConfigured, false);
  assert.equal(notifyCalls.length, 1);
});
