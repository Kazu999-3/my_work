import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { fetchWithReadRetry } from '../supabaseRetryFetch';

const noopSleep = async () => {};

describe('fetchWithReadRetry', () => {
  it('GET リクエストで一時的な 502 HTML エラーが発生した場合、リトライして 200 を返す', async () => {
    let calls = 0;
    const mockFetch = (async () => {
      calls += 1;
      if (calls === 1) {
        return new Response('<!DOCTYPE html><html><title>502 Bad Gateway</title></html>', { status: 502 });
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }) as typeof fetch;

    const res = await fetchWithReadRetry('https://example.supabase.co/rest/v1/ktm_players', { method: 'GET' }, {
      fetchImpl: mockFetch,
      sleepImpl: noopSleep,
    });

    assert.equal(calls, 2);
    assert.equal(res.status, 200);
  });

  it('GET リクエストで通信例外が発生した場合、リトライして回復する', async () => {
    let calls = 0;
    const mockFetch = (async () => {
      calls += 1;
      if (calls <= 2) {
        throw new TypeError('fetch failed');
      }
      return new Response('ok', { status: 200 });
    }) as typeof fetch;

    const res = await fetchWithReadRetry('https://example.supabase.co/rest/v1/ktm_players', undefined, {
      fetchImpl: mockFetch,
      sleepImpl: noopSleep,
    });

    assert.equal(calls, 3);
    assert.equal(res.status, 200);
  });

  it('GET リクエストで全試行 522 の場合、最大リトライ後に 522 レスポンスを返す', async () => {
    let calls = 0;
    const mockFetch = (async () => {
      calls += 1;
      return new Response('<!DOCTYPE html><html><title>522 Connection timed out</title></html>', { status: 522 });
    }) as typeof fetch;

    const res = await fetchWithReadRetry('https://example.supabase.co/rest/v1/ktm_players', { method: 'GET' }, {
      maxRetries: 2,
      fetchImpl: mockFetch,
      sleepImpl: noopSleep,
    });

    assert.equal(calls, 3);
    assert.equal(res.status, 522);
  });

  it('POST リクエストは 502 でもリトライしない', async () => {
    let calls = 0;
    const mockFetch = (async () => {
      calls += 1;
      return new Response('Bad Gateway', { status: 502 });
    }) as typeof fetch;

    const res = await fetchWithReadRetry('https://example.supabase.co/rest/v1/ktm_players', { method: 'POST' }, {
      fetchImpl: mockFetch,
      sleepImpl: noopSleep,
    });

    assert.equal(calls, 1);
    assert.equal(res.status, 502);
  });

  it('AbortError の場合はリトライせず即座にスローする', async () => {
    let calls = 0;
    const mockFetch = (async () => {
      calls += 1;
      const err = new Error('The operation was aborted');
      err.name = 'AbortError';
      throw err;
    }) as typeof fetch;

    await assert.rejects(
      () =>
        fetchWithReadRetry('https://example.supabase.co/rest/v1/ktm_players', { method: 'GET' }, {
          fetchImpl: mockFetch,
          sleepImpl: noopSleep,
        }),
      { name: 'AbortError' }
    );
    assert.equal(calls, 1);
  });
});
