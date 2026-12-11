import test from 'node:test';
import assert from 'node:assert/strict';
import { INSIGHT_POOL, getDailyInsight, getInsightByIndex } from '../insightPool';
import { MISSION_METRICS } from '../missionLoop';

test('INSIGHT_POOL: 8〜10件の気づきが定義され、既存MISSION_METRICSのfocusと完全重複しない', () => {
  assert.ok(INSIGHT_POOL.length >= 8 && INSIGHT_POOL.length <= 10);
  const existingFocuses = new Set(MISSION_METRICS.map((m) => m.focus));
  for (const item of INSIGHT_POOL) {
    assert.ok(item.title.length > 0);
    assert.ok(item.detail.length > 0);
    assert.equal(existingFocuses.has(item.detail), false);
  }
});

test('getDailyInsight / getInsightByIndex: 負数や範囲外インデックスでも安全に循環する', () => {
  const daily = getDailyInsight(new Date('2026-12-11T04:00:00Z'));
  assert.ok(daily.index >= 0 && daily.index < INSIGHT_POOL.length);
  assert.equal(getInsightByIndex(-1).index, INSIGHT_POOL.length - 1);
  assert.equal(getInsightByIndex(INSIGHT_POOL.length).index, 0);
});
