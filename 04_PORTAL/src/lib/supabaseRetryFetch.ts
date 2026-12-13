/**
 * Supabase (Cloudflare 経由) への読み取りリクエスト用リトライ付き fetch。
 * 一時的な 5xx / Cloudflare HTML エラー / ネットワーク瞬断時に
 * 副作用のない GET / HEAD のみ指数バックオフ＋ジッターでリトライする。
 */

const RETRYABLE_STATUS_CODES = new Set([500, 502, 503, 504, 520, 521, 522, 523, 524]);
const DEFAULT_MAX_RETRIES = 2;
const DEFAULT_BASE_DELAY_MS = 300;

export interface RetryFetchOptions {
  maxRetries?: number;
  baseDelayMs?: number;
  fetchImpl?: typeof fetch;
  sleepImpl?: (ms: number) => Promise<void>;
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function resolveMethod(input: RequestInfo | URL, init?: RequestInit): string {
  if (init?.method) return init.method.toUpperCase();
  if (typeof Request !== 'undefined' && input instanceof Request) {
    return input.method.toUpperCase();
  }
  return 'GET';
}

function isAbortError(err: unknown): boolean {
  return err instanceof Error && err.name === 'AbortError';
}

export async function fetchWithReadRetry(
  input: RequestInfo | URL,
  init?: RequestInit,
  retryOptions?: RetryFetchOptions
): Promise<Response> {
  const fetchImpl = retryOptions?.fetchImpl ?? fetch;
  const sleepImpl = retryOptions?.sleepImpl ?? defaultSleep;
  const maxRetries = retryOptions?.maxRetries ?? DEFAULT_MAX_RETRIES;
  const baseDelayMs = retryOptions?.baseDelayMs ?? DEFAULT_BASE_DELAY_MS;

  const method = resolveMethod(input, init);
  const canRetry = method === 'GET' || method === 'HEAD';

  if (!canRetry) {
    return fetchImpl(input, init);
  }

  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const res = await fetchImpl(input, init);
      if (!RETRYABLE_STATUS_CODES.has(res.status) || attempt === maxRetries) {
        return res;
      }
      // レスポンスボディを解放してからリトライする
      try {
        await res.body?.cancel();
      } catch {}
    } catch (err) {
      if (isAbortError(err) || attempt === maxRetries) {
        throw err;
      }
      lastError = err;
    }

    const jitter = Math.floor(Math.random() * 150);
    const delayMs = baseDelayMs * Math.pow(2, attempt) + jitter;
    await sleepImpl(delayMs);
  }

  throw lastError;
}
