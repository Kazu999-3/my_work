import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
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
    ...partial,
  } as ReviewItem;
}

describe('reviewBacklogSummary (Pilot 指示文39)', () => {
  it('summarizeReviewBacklog: 総数・最古日数・チャンピオン別内訳を正しく集計する', () => {
    const now = new Date('2026-12-02T05:00:00Z');
    const items = [
      makeItem({ id: 1, created_at: '2026-11-22T05:00:00Z', currentChampNamesJa: 'ザイラ' }), // 10日前
      makeItem({ id: 2, created_at: '2026-11-30T05:00:00Z', currentChampNamesJa: 'ザイラ' }), // 2日前
      makeItem({ id: 3, created_at: '2026-12-01T05:00:00Z', currentChampNamesJa: 'ヴァイ' }), // 1日前
      makeItem({ id: 4, created_at: '2026-12-01T10:00:00Z', isMultiChampion: true }),
    ];

    const summary = summarizeReviewBacklog(items, now);
    assert.equal(summary.totalPending, 4);
    assert.equal(summary.oldestDays, 10);
    assert.equal(summary.oldestDate, '2026-11-22');
    assert.equal(summary.byChampion[0].label, 'ザイラ');
    assert.equal(summary.byChampion[0].count, 2);
    assert.equal(summary.byChampion[0].searchTerm, 'ザイラ');
  });

  it('summarizeReviewBacklog: 0件時はnull・空配列を返す', () => {
    const summary = summarizeReviewBacklog([], new Date('2026-12-02T05:00:00Z'));
    assert.equal(summary.totalPending, 0);
    assert.equal(summary.oldestDays, null);
    assert.deepEqual(summary.byChampion, []);
  });

  it('groupItemsByChampionOldestFirst: 同一チャンピオンをまとめ、グループ内もグループ順も古い順にする', () => {
    const items = [
      makeItem({ id: 1, created_at: '2026-11-30T00:00:00Z', currentChampNamesJa: 'ザイラ' }),
      makeItem({ id: 2, created_at: '2026-11-25T00:00:00Z', currentChampNamesJa: 'ヴァイ' }),
      makeItem({ id: 3, created_at: '2026-11-20T00:00:00Z', currentChampNamesJa: 'ザイラ' }),
    ];

    const groups = groupItemsByChampionOldestFirst(items);
    assert.equal(groups.length, 2);
    // 最古記事(11/20)を持つザイラグループが先頭
    assert.equal(groups[0].champLabel, 'ザイラ');
    assert.deepEqual(groups[0].items.map((i) => i.id), [3, 1]);
    assert.equal(groups[1].champLabel, 'ヴァイ');
    assert.deepEqual(groups[1].items.map((i) => i.id), [2]);
  });
});
