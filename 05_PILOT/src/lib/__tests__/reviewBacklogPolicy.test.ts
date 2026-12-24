import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateAutoArchiveEligibility,
  computeReviewPriority,
  AUTO_ARCHIVED_TAG,
} from '@/lib/reviewBacklogPolicy';

const NOW = new Date('2026-12-24T00:00:00Z');
const BODY = 'Lv3の02:55スカトル前に先着し、E > AA > QのバーストでHP40%を削る。'.repeat(20);

function row(overrides: Record<string, any> = {}) {
  return {
    id: 1,
    title: 'パッチ26.23対応：ナミの序盤トレード',
    content: BODY,
    tags: [] as string[],
    is_atomic: false,
    analysis_meta: { fact_count: 10 },
    created_at: '2026-08-01T00:00:00Z', // NOWから145日前
    ...overrides,
  };
}

describe('reviewBacklogPolicy（自動アーカイブ判定・SPEC 58）', () => {
  it('90日超かつtriage=skipなら対象（理由はtriage_skipのみ）', () => {
    const res = evaluateAutoArchiveEligibility(row({ analysis_meta: { fact_count: 1 } }), {
      now: NOW,
      currentCalendarPatch: '26.23',
    });
    assert.equal(res.eligible, true);
    assert.deepEqual(res.reasons, ['triage_skip']);
    assert.ok(res.ageDays > 90);
  });

  it('90日超かつ旧パッチなら対象（理由はold_patchのみ）', () => {
    const res = evaluateAutoArchiveEligibility(row({ title: 'パッチ26.1対応：ナミの序盤トレード' }), {
      now: NOW,
      currentCalendarPatch: '26.23',
    });
    assert.equal(res.eligible, true);
    assert.deepEqual(res.reasons, ['old_patch']);
  });

  it('両方に当てはまれば理由が2つ付く', () => {
    const res = evaluateAutoArchiveEligibility(
      row({ title: 'パッチ26.1対応：ナミの序盤トレード', analysis_meta: { fact_count: 1 } }),
      { now: NOW, currentCalendarPatch: '26.23' }
    );
    assert.equal(res.eligible, true);
    assert.deepEqual(res.reasons, ['triage_skip', 'old_patch']);
  });

  it('90日以内は理由があっても対象外（ちょうど90日も対象外）', () => {
    const recent = evaluateAutoArchiveEligibility(
      row({ created_at: '2026-12-01T00:00:00Z', analysis_meta: { fact_count: 1 } }),
      { now: NOW, currentCalendarPatch: '26.23' }
    );
    assert.equal(recent.eligible, false);
    assert.equal(recent.skipReason, 'not_old_enough');

    const exactly90 = evaluateAutoArchiveEligibility(
      row({ created_at: '2026-09-25T00:00:00Z', analysis_meta: { fact_count: 1 } }),
      { now: NOW, currentCalendarPatch: '26.23' }
    );
    assert.equal(exactly90.ageDays, 90);
    assert.equal(exactly90.eligible, false);

    const day91 = evaluateAutoArchiveEligibility(
      row({ created_at: '2026-09-24T00:00:00Z', analysis_meta: { fact_count: 1 } }),
      { now: NOW, currentCalendarPatch: '26.23' }
    );
    assert.equal(day91.ageDays, 91);
    assert.equal(day91.eligible, true);
  });

  it('古くてもtriageがskipでなく旧パッチでもなければ対象外', () => {
    const res = evaluateAutoArchiveEligibility(row(), { now: NOW, currentCalendarPatch: '26.23' });
    assert.equal(res.eligible, false);
    assert.equal(res.skipReason, 'no_archive_reason');
  });

  it('分割知見・アーカイブ済み・削除済みタグは対象外', () => {
    const opts = { now: NOW, currentCalendarPatch: '26.23' };
    assert.equal(
      evaluateAutoArchiveEligibility(row({ is_atomic: true, analysis_meta: { fact_count: 1 } }), opts).skipReason,
      'atomic_item'
    );
    assert.equal(
      evaluateAutoArchiveEligibility(row({ tags: [AUTO_ARCHIVED_TAG], analysis_meta: { fact_count: 1 } }), opts).skipReason,
      'already_archived'
    );
    assert.equal(
      evaluateAutoArchiveEligibility(row({ tags: ['__DELETED__'], analysis_meta: { fact_count: 1 } }), opts).skipReason,
      'superseded_or_deleted'
    );
  });
});

describe('computeReviewPriority（優先度ソート・SPEC 58）', () => {
  it('triage＞鮮度＞経過日数の順で効き、下位軸が上位軸を逆転させない', () => {
    const approveFresh = computeReviewPriority({ triage: 'approve', freshness: 'fresh', created_at: '2026-12-24T00:00:00Z', now: NOW });
    const checkFreshOld = computeReviewPriority({ triage: 'check', freshness: 'fresh', created_at: '2026-08-01T00:00:00Z', now: NOW });
    const skipStaleOld = computeReviewPriority({ triage: 'skip', freshness: 'stale', created_at: '2026-08-01T00:00:00Z', now: NOW });
    assert.ok(approveFresh > checkFreshOld);
    assert.ok(checkFreshOld > skipStaleOld);

    // 経過日数は上限40: approve×stale×古い(340) < approve×moderate×新しい(350)
    const approveStaleOld = computeReviewPriority({ triage: 'approve', freshness: 'stale', created_at: '2026-08-01T00:00:00Z', now: NOW });
    const approveModerateNew = computeReviewPriority({ triage: 'approve', freshness: 'moderate', created_at: '2026-12-24T00:00:00Z', now: NOW });
    assert.equal(approveStaleOld, 340);
    assert.ok(approveStaleOld < approveModerateNew);

    // 同条件では古い方が先
    const older = computeReviewPriority({ triage: 'check', freshness: 'moderate', created_at: '2026-12-01T00:00:00Z', now: NOW });
    const newer = computeReviewPriority({ triage: 'check', freshness: 'moderate', created_at: '2026-12-20T00:00:00Z', now: NOW });
    assert.ok(older > newer);
  });
});
