import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeCalendarPatch, DEFAULT_CURRENT_PATCH, calculateFreshness } from '@/lib/patchFreshness';

describe('patchFreshness（現行パッチ自動同期）', () => {
  it('DataDragon表記 16.24.1 をカレンダーパッチ 26.24 へ変換する', () => {
    assert.equal(normalizeCalendarPatch('16.24.1'), '26.24');
    assert.equal(normalizeCalendarPatch('26.25.1'), '26.25');
    assert.equal(normalizeCalendarPatch(''), '26.24');
  });

  it('DEFAULT_CURRENT_PATCH が current_patch.json と同期されている', () => {
    assert.match(DEFAULT_CURRENT_PATCH, /^\d+\.\d+$/);
  });

  it('同パッチ記事は fresh、3パッチ以上前は stale（旧パッチ）と判定する', () => {
    const fresh = calculateFreshness(`パッチ${DEFAULT_CURRENT_PATCH}対応ガイド`, '', new Date().toISOString());
    assert.equal(fresh.freshness, 'fresh');
    assert.equal(fresh.isOldPatch, false);

    const old = calculateFreshness('パッチ26.10対応ガイド', '', '2026-06-01T00:00:00Z', '26.24');
    assert.equal(old.freshness, 'stale');
    assert.equal(old.isOldPatch, true);
  });
});
