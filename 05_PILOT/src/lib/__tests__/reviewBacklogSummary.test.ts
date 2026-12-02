import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyReviewItemCategory,
  summarizeReviewBacklog,
  groupItemsByChampionOldestFirst,
} from '../../app/admin/review/_review/backlogSummary';
import type { ReviewItem } from '../../app/admin/review/_review/types';

function makeItem(partial: Partial<ReviewItem> & { id: number; created_at: string }): ReviewItem {
  return {
    title: `記事#${partial.id}`,
    content: '本文テスト',
    champion: null,
    tags: null,
    source_url: null,
    is_atomic: false,
    review_status: 'pending',
    isLaneGeneral: true,
    isMultiChampion: false,
    ...partial,
  } as ReviewItem;
}

describe('reviewBacklogSummary (Pilot 指示文39・42)', () => {
  it('summarizeReviewBacklog: 絞り込み側と同一の3区分を集計し、合計が必ず総数と一致する (SPEC 42)', () => {
    const now = new Date('2026-12-02T05:00:00Z');
    const items = [
      // チャンプ確定（2件: ザイラ2件）
      makeItem({ id: 1, created_at: '2026-11-22T05:00:00Z', isLaneGeneral: false, currentChampNamesJa: 'ザイラ' }),
      makeItem({ id: 2, created_at: '2026-11-30T05:00:00Z', isLaneGeneral: true, detectedChampionsJa: 'ザイラ', currentChampNamesJa: 'ザイラ' }),
      // 複数チャンプ（2件）
      makeItem({ id: 3, created_at: '2026-12-01T05:00:00Z', isMultiChampion: true }),
      makeItem({ id: 4, created_at: '2026-12-01T06:00:00Z', isMultiChampion: true, isLaneGeneral: false }),
      // チャンプ未定（1件）
      makeItem({ id: 5, created_at: '2026-12-01T10:00:00Z', isLaneGeneral: true, isMultiChampion: false }),
    ];

    const summary = summarizeReviewBacklog(items, now);
    assert.equal(summary.totalPending, 5);
    assert.equal(summary.oldestDays, 10);
    assert.equal(summary.oldestDate, '2026-11-22');
    assert.deepEqual(summary.breakdown, { determined: 2, multi: 2, unknown: 1 });
    assert.equal(
      summary.breakdown.determined + summary.breakdown.multi + summary.breakdown.unknown,
      summary.totalPending,
    );
    assert.equal(summary.determinedByChampion.length, 1);
    assert.equal(summary.determinedByChampion[0].label, 'ザイラ');
    assert.equal(summary.determinedByChampion[0].count, 2);
  });

  it('classifyReviewItemCategory: チャンプ確定0・複数123・未定68のケースでも正確に3区分される', () => {
    assert.equal(classifyReviewItemCategory({ isMultiChampion: true, isLaneGeneral: true }), 'multi');
    assert.equal(classifyReviewItemCategory({ isMultiChampion: false, isLaneGeneral: true, detectedChampionsJa: '' }), 'unknown');
    assert.equal(classifyReviewItemCategory({ isMultiChampion: false, isLaneGeneral: false }), 'determined');
  });

  it('summarizeReviewBacklog: 0件時はnull・0件内訳を返す', () => {
    const summary = summarizeReviewBacklog([], new Date('2026-12-02T05:00:00Z'));
    assert.equal(summary.totalPending, 0);
    assert.equal(summary.oldestDays, null);
    assert.deepEqual(summary.breakdown, { determined: 0, multi: 0, unknown: 0 });
    assert.deepEqual(summary.determinedByChampion, []);
  });

  it('groupItemsByChampionOldestFirst: 同一チャンピオンをまとめ、グループ内もグループ順も古い順にする', () => {
    const items = [
      makeItem({ id: 1, created_at: '2026-11-30T00:00:00Z', isLaneGeneral: false, currentChampNamesJa: 'ザイラ' }),
      makeItem({ id: 2, created_at: '2026-11-25T00:00:00Z', isLaneGeneral: false, currentChampNamesJa: 'ヴァイ' }),
      makeItem({ id: 3, created_at: '2026-11-20T00:00:00Z', isLaneGeneral: false, currentChampNamesJa: 'ザイラ' }),
    ];

    const groups = groupItemsByChampionOldestFirst(items);
    assert.equal(groups.length, 2);
    assert.equal(groups[0].champLabel, 'ザイラ');
    assert.deepEqual(groups[0].items.map((i) => i.id), [3, 1]);
    assert.equal(groups[1].champLabel, 'ヴァイ');
    assert.deepEqual(groups[1].items.map((i) => i.id), [2]);
  });
});
