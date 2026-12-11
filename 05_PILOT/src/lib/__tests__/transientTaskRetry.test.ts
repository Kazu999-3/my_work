import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { isTransientTaskError, RETRYABLE_TASK_TYPES } from '@/lib/transientTaskRetry';

describe('transientTaskRetry（一時エラー自動リトライ判定）', () => {
  it('429・タイムアウト・503・通信切断を一時エラーとして許可する', () => {
    assert.equal(isTransientTaskError('Gemini 429 RESOURCE_EXHAUSTED'), true);
    assert.equal(isTransientTaskError('Request timed out after 60s'), true);
    assert.equal(isTransientTaskError('HTTP 503 Service Temporarily Unavailable'), true);
    assert.equal(isTransientTaskError('ECONNRESET: connection reset by peer'), true);
    assert.equal(isTransientTaskError('処理がタイムアウトしました'), true);
  });

  it('字幕なし・404・認証エラー・空文字は恒久エラーとして除外する', () => {
    assert.equal(isTransientTaskError('no transcript available (字幕なし)'), false);
    assert.equal(isTransientTaskError('404 Not Found'), false);
    assert.equal(isTransientTaskError('401 Unauthorized'), false);
    assert.equal(isTransientTaskError(''), false);
    assert.equal(isTransientTaskError(null), false);
  });

  it('RETRYABLE_TASK_TYPES に主要なクラウドタスクが含まれる', () => {
    assert.equal(RETRYABLE_TASK_TYPES.has('youtube_channel_monitor'), true);
    assert.equal(RETRYABLE_TASK_TYPES.has('dict_synthesizer'), true);
    assert.equal(RETRYABLE_TASK_TYPES.has('youtube_absorb'), false);
  });
});
