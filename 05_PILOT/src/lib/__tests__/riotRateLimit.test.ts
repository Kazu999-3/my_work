// ============================================================================
// AUTO-GENERATED FROM packages/shared/src/lib/__tests__/riotRateLimit.test.ts
// このファイルを直接編集しないでください。
// 修正は packages/shared/src/lib/__tests__/riotRateLimit.test.ts を編集後、npm run sync:shared を実行してください。
// ============================================================================

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  fetchPuuidByRiotId,
  fetchRankedSoloMatchIds,
  RiotRateLimitError,
} from '../riot';

// 2026-12-08 の SoloQ History Sync 失敗（fetchPuuidByRiotId が1回目の 429 で即死）の再発防止。

test('fetchPuuidByRiotId は一時的な 429 を Retry-After 秒数待機してリトライし成功する', async () => {
  let calls = 0;
  const sleptMs: number[] = [];
  const fakeFetch: typeof fetch = async () => {
    calls++;
    if (calls === 1) {
      return new Response('Too Many Requests', {
        status: 429,
        statusText: 'Too Many Requests',
        headers: { 'retry-after': '3' },
      });
    }
    return new Response(JSON.stringify({ puuid: 'test-puuid-123' }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  };

  const puuid = await fetchPuuidByRiotId('Kazurin', '4036', 'dummy-key', {
    fetchFn: fakeFetch,
    sleepFn: async (ms) => {
      sleptMs.push(ms);
    },
  });

  assert.strictEqual(puuid, 'test-puuid-123');
  assert.strictEqual(calls, 2);
  assert.deepStrictEqual(sleptMs, [3000]);
});

test('fetchPuuidByRiotId はリトライ上限を超えても 429 なら RiotRateLimitError を投げる', async () => {
  let calls = 0;
  const sleptMs: number[] = [];
  const fakeFetch: typeof fetch = async () => {
    calls++;
    return new Response('Too Many Requests', {
      status: 429,
      statusText: 'Too Many Requests',
      headers: { 'retry-after': '20' }, // maxWaitSec(15) にクランプされることを検証
    });
  };

  await assert.rejects(
    () =>
      fetchPuuidByRiotId('Kazurin', '4036', 'dummy-key', {
        maxRetries: 2,
        maxWaitSec: 15,
        fetchFn: fakeFetch,
        sleepFn: async (ms) => {
          sleptMs.push(ms);
        },
      }),
    (err: unknown) => {
      assert.ok(err instanceof RiotRateLimitError);
      assert.strictEqual(err.retryAfterSec, 20);
      return true;
    },
  );

  assert.strictEqual(calls, 3);
  assert.deepStrictEqual(sleptMs, [15000, 15000]);
});

test('fetchPuuidByRiotId は 404 等の非 429 エラーではリトライせず即座に Error を投げる', async () => {
  let calls = 0;
  const sleptMs: number[] = [];
  const fakeFetch: typeof fetch = async () => {
    calls++;
    return new Response('Not Found', { status: 404, statusText: 'Not Found' });
  };

  await assert.rejects(
    () =>
      fetchPuuidByRiotId('Unknown', '0000', 'dummy-key', {
        fetchFn: fakeFetch,
        sleepFn: async (ms) => {
          sleptMs.push(ms);
        },
      }),
    (err: unknown) => {
      assert.ok(err instanceof Error);
      assert.ok(!(err instanceof RiotRateLimitError));
      return true;
    },
  );

  assert.strictEqual(calls, 1);
  assert.deepStrictEqual(sleptMs, []);
});

test('fetchRankedSoloMatchIds は 429 上限超過時に空配列へ握りつぶさず RiotRateLimitError を伝播する', async () => {
  const fakeFetch: typeof fetch = async () =>
    new Response('Too Many Requests', {
      status: 429,
      statusText: 'Too Many Requests',
      headers: { 'retry-after': '5' },
    });

  await assert.rejects(
    () =>
      fetchRankedSoloMatchIds('test-puuid', 'dummy-key', 20, 0, {
        maxRetries: 1,
        fetchFn: fakeFetch,
        sleepFn: async () => {},
      }),
    (err: unknown) => err instanceof RiotRateLimitError,
  );
});
