import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getPupilListingExpiryStatus,
  formatPupilFreshnessLabel,
  buildConfirmExtensionPayload,
  buildRepublishPayload,
  buildReopenFromMatchPayload,
} from '../mentorshipListingExpiry';

const DAY_MS = 24 * 60 * 60 * 1000;

function daysAgo(days: number, now: Date): string {
  return new Date(now.getTime() - days * DAY_MS).toISOString();
}

test('境界テスト: 29日経過は有効かつリマインダー対象', () => {
  const now = new Date('2026-12-23T00:00:00.000Z');
  const status = getPupilListingExpiryStatus(
    { role_type: 'PUPIL', status: 'OPEN', updated_at: daysAgo(29, now) },
    now
  );
  assert.equal(status.isTarget, true);
  assert.equal(status.isExpired, false);
  assert.equal(status.needsReminder, true);
  assert.equal(status.remainingDays, 1);
});

test('境界テスト: 30日ちょうどは有効', () => {
  const now = new Date('2026-12-23T00:00:00.000Z');
  const status = getPupilListingExpiryStatus(
    { role_type: 'PUPIL', status: 'OPEN', updated_at: daysAgo(30, now) },
    now
  );
  assert.equal(status.isTarget, true);
  assert.equal(status.isExpired, false);
  assert.equal(status.needsReminder, true);
  assert.equal(status.remainingDays, 0);
});

test('境界テスト: 31日経過は期限切れ', () => {
  const now = new Date('2027-02-01T00:00:00.000Z');
  const status = getPupilListingExpiryStatus(
    { role_type: 'PUPIL', status: 'OPEN', updated_at: daysAgo(31, now) },
    now
  );
  assert.equal(status.isTarget, true);
  assert.equal(status.isExpired, true);
  assert.equal(status.needsReminder, false);
});

test('延長（「まだ探してます」）で期限がリセットされる', () => {
  const now = new Date('2026-12-23T00:00:00.000Z');
  const payload = buildConfirmExtensionPayload(now);
  const status = getPupilListingExpiryStatus(
    { role_type: 'PUPIL', ...payload },
    now
  );
  assert.equal(payload.status, 'OPEN');
  assert.equal(status.isExpired, false);
  assert.equal(status.remainingDays, 30);
});

test('PAUSED化後は判定対象外になり、再掲載でOPEN＋期限リセットされる', () => {
  const now = new Date('2026-12-23T00:00:00.000Z');
  const pausedStatus = getPupilListingExpiryStatus(
    { role_type: 'PUPIL', status: 'PAUSED', updated_at: daysAgo(31, now) },
    now
  );
  assert.equal(pausedStatus.isTarget, false);
  assert.equal(pausedStatus.isExpired, false);

  const republishPayload = buildRepublishPayload(now);
  const reopenedStatus = getPupilListingExpiryStatus(
    { role_type: 'PUPIL', ...republishPayload },
    now
  );
  assert.equal(republishPayload.status, 'OPEN');
  assert.equal(reopenedStatus.isTarget, true);
  assert.equal(reopenedStatus.isExpired, false);
  assert.equal(reopenedStatus.remainingDays, 30);
});

test('ペア解散・卒業によるOPEN復帰直後に即期限切れにならない', () => {
  const now = new Date('2026-12-23T00:00:00.000Z');
  const reopenPayload = buildReopenFromMatchPayload(now);
  const status = getPupilListingExpiryStatus(
    { role_type: 'PUPIL', ...reopenPayload },
    now
  );
  assert.equal(status.isTarget, true);
  assert.equal(status.isExpired, false);
  assert.equal(status.remainingDays, 30);
});

test('師匠側（MENTOR）は31日経過でも対象外', () => {
  const now = new Date('2026-12-23T00:00:00.000Z');
  const status = getPupilListingExpiryStatus(
    { role_type: 'MENTOR', status: 'OPEN', updated_at: daysAgo(31, now) },
    now
  );
  assert.equal(status.isTarget, false);
  assert.equal(status.isExpired, false);
  assert.equal(
    formatPupilFreshnessLabel({ role_type: 'MENTOR', status: 'OPEN', updated_at: daysAgo(10, now) }, now),
    null
  );
});

test('鮮度表示ラベルが経過日数・残り日数に応じて正しく生成される', () => {
  const now = new Date('2026-12-23T00:00:00.000Z');
  assert.equal(
    formatPupilFreshnessLabel({ role_type: 'PUPIL', status: 'OPEN', updated_at: now.toISOString() }, now),
    '今日確認'
  );
  assert.equal(
    formatPupilFreshnessLabel({ role_type: 'PUPIL', status: 'OPEN', updated_at: daysAgo(10, now) }, now),
    '10日前に確認'
  );
  assert.equal(
    formatPupilFreshnessLabel({ role_type: 'PUPIL', status: 'OPEN', updated_at: daysAgo(25, now) }, now),
    'あと5日で掲載終了'
  );
});

test('移行猶予期間内は31日経過でも期限切れにならない', () => {
  const now = new Date('2026-12-23T00:00:00.000Z');
  const graceUntil = new Date(now.getTime() + 14 * DAY_MS).toISOString();
  const status = getPupilListingExpiryStatus(
    {
      role_type: 'PUPIL',
      status: 'OPEN',
      updated_at: daysAgo(31, now),
      migration_grace_until: graceUntil,
    },
    now
  );
  assert.equal(status.isExpired, false);
});
