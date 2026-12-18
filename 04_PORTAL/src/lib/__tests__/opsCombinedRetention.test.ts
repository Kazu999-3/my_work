import test from 'node:test';
import assert from 'node:assert/strict';
import { summarizeCombinedPromotions } from '../opsCombinedRetention';

test('summarizeCombinedPromotions: 4週間(28日)以内の再参加表明を決定的に集計する', () => {
  const logs = [
    // UserA: 12/01 繰上 → 12/15 再参加（14日後 = 4週以内）
    { id: '1', user_id: 'u-a', user_name: 'Alice', action: 'COMBINED_PROMOTE', message_id: 'm1', created_at: '2026-12-01T11:00:00Z' },
    { id: '2', user_id: 'u-a', user_name: 'Alice', action: 'JOIN', message_id: 'm2', created_at: '2026-12-15T10:00:00Z' },
    // UserB: 11/01 繰上 → 11/30 再参加（29日後 = 4週超えのため未達）
    { id: '3', user_id: 'u-b', user_name: 'Bob', action: 'COMBINED_PROMOTE', message_id: 'm0', created_at: '2026-11-01T11:00:00Z' },
    { id: '4', user_id: 'u-b', user_name: 'Bob', action: 'JOIN', message_id: 'm3', created_at: '2026-11-30T11:00:01Z' },
    // 重複した COMBINED_PROMOTE ログは 1件に集約
    { id: '5', user_id: 'u-a', user_name: 'Alice', action: 'COMBINED_PROMOTE', message_id: 'm1', created_at: '2026-12-01T11:01:00Z' },
  ];

  const forward = summarizeCombinedPromotions(logs);
  const reversed = summarizeCombinedPromotions([...logs].reverse());

  assert.equal(forward.total, 2);
  assert.equal(forward.rejoinedCount, 1);
  assert.equal(forward.retentionPct, 50);
  assert.equal(forward.items[0].userId, 'u-a');
  assert.equal(forward.items[0].rejoinedWithin4Weeks, true);
  assert.equal(forward.items[1].userId, 'u-b');
  assert.equal(forward.items[1].rejoinedWithin4Weeks, false);

  // 入力順が変わっても同一結果
  assert.deepEqual(
    forward.items.map(({ userId, rejoinedWithin4Weeks }) => ({ userId, rejoinedWithin4Weeks })),
    reversed.items.map(({ userId, rejoinedWithin4Weeks }) => ({ userId, rejoinedWithin4Weeks })),
  );
});
