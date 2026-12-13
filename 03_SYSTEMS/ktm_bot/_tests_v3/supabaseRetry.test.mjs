import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchSupabase } from '../src/utils/supabase.js';

const dummyEnv = {
  SUPABASE_URL: 'https://example.supabase.co',
  SUPABASE_SERVICE_ROLE_KEY: 'dummy-key',
};
const noopSleep = async () => {};

test('fetchSupabase: GET で TimeoutError が起きた場合、リトライして成功する', async () => {
  let calls = 0;
  const mockFetch = async () => {
    calls += 1;
    if (calls === 1) {
      const err = new Error('The operation was aborted due to timeout');
      err.name = 'TimeoutError';
      throw err;
    }
    return new Response(JSON.stringify([{ id: 1 }]), { status: 200 });
  };

  const data = await fetchSupabase(dummyEnv, 'bot_cron_runs', 'limit=1', 'GET', null, {}, {
    fetchImpl: mockFetch,
    sleepImpl: noopSleep,
  });

  assert.equal(calls, 2);
  assert.deepEqual(data, [{ id: 1 }]);
});

test('fetchSupabase: GET で 502 HTML エラーが起きた場合、リトライして成功する', async () => {
  let calls = 0;
  const mockFetch = async () => {
    calls += 1;
    if (calls <= 2) {
      return new Response('<!DOCTYPE html><title>502 Bad Gateway</title>', { status: 502 });
    }
    return new Response(JSON.stringify([]), { status: 200 });
  };

  const data = await fetchSupabase(dummyEnv, 'bot_cron_runs', '', 'GET', null, {}, {
    fetchImpl: mockFetch,
    sleepImpl: noopSleep,
  });

  assert.equal(calls, 3);
  assert.deepEqual(data, []);
});

test('fetchSupabase: GET で 400 エラーはリトライせず即座に例外を投げる', async () => {
  let calls = 0;
  const mockFetch = async () => {
    calls += 1;
    return new Response('Bad Request', { status: 400 });
  };

  await assert.rejects(
    () =>
      fetchSupabase(dummyEnv, 'bot_cron_runs', '', 'GET', null, {}, {
        fetchImpl: mockFetch,
        sleepImpl: noopSleep,
      }),
    /Supabase Error \(GET bot_cron_runs\): 400 Bad Request/
  );
  assert.equal(calls, 1);
});

test('fetchSupabase: POST で TimeoutError が起きてもリトライしない（二重登録防止）', async () => {
  let calls = 0;
  const mockFetch = async () => {
    calls += 1;
    const err = new Error('The operation was aborted due to timeout');
    err.name = 'TimeoutError';
    throw err;
  };

  await assert.rejects(
    () =>
      fetchSupabase(dummyEnv, 'bot_cron_runs', '', 'POST', { job: 'test' }, {}, {
        fetchImpl: mockFetch,
        sleepImpl: noopSleep,
      }),
    { name: 'TimeoutError' }
  );
  assert.equal(calls, 1);
});
