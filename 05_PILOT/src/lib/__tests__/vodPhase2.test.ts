import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  SITUATION_TAGS,
  isValidSituationTag,
  isBoundaryDuplicate,
  mergeBoundaryDuplicateInsights,
  summarizeReviewLogs,
  type ExtractedVodInsight,
  type InsightReviewLog,
} from '../vodPhase2';

function makeInsight(overrides: Partial<ExtractedVodInsight> = {}): ExtractedVodInsight {
  return {
    id: 'ins-1',
    videoId: 'vid-1',
    chunkId: 'chunk-1',
    category: 'decision_reason',
    championId: 'JarvanIV',
    enemyChampionId: 'LeeSin',
    role: 'JUNGLE',
    situationTag: 'object_setup',
    targetEntities: ['Grubs'],
    timestampSec: 1790,
    timestampLabel: '29:50',
    ruleSummary: 'グラブ湧き30秒前にトップウェーブを押し切る',
    condition: '味方トップが主導権を持っている場合',
    exception: null,
    actionTrigger: '湧き30秒前にトップのウェーブ位置を確認',
    confidenceScore: 0.85,
    ...overrides,
  };
}

describe('vodPhase2', () => {
  it('SITUATION_TAGS は固定10語彙であり、それ以外は無効判定になる', () => {
    assert.equal(SITUATION_TAGS.length, 10);
    assert.equal(isValidSituationTag('early_death'), true);
    assert.equal(isValidSituationTag('macro_rotation'), true);
    assert.equal(isValidSituationTag('unknown_tag'), false);
  });

  it('境界重複を判定し、情報量が濃い方を正として補足条件をマージする', () => {
    const a = makeInsight({
      id: 'ins-a',
      timestampSec: 1790,
      condition: '味方トップが主導権あり',
      exception: null,
    });
    const b = makeInsight({
      id: 'ins-b',
      chunkId: 'chunk-2',
      timestampSec: 1810,
      condition: '味方トップが主導権あり、かつ敵JGがBot見え',
      exception: '味方トップのHPが3割以下なら見送る',
    });

    assert.equal(isBoundaryDuplicate(a, b), true);

    const merged = mergeBoundaryDuplicateInsights([a, b]);
    assert.equal(merged.length, 1);
    assert.equal(merged[0].id, 'ins-b');
    assert.deepEqual(merged[0].mergedFromIds, ['ins-a', 'ins-b']);
    assert.ok(merged[0].supplementalConditions.includes('味方トップが主導権あり'));
  });

  it('承認・却下ログが30件以上で閾値調整準備完了となる', () => {
    const logs: InsightReviewLog[] = Array.from({ length: 30 }, (_, i) => ({
      id: `log-${i}`,
      insightId: `ins-${i}`,
      videoId: 'vid-1',
      category: 'build',
      situationTag: 'build_choice',
      confidenceScore: 0.8,
      decision: i < 24 ? 'approved' : 'rejected',
      reviewedAt: '2026-12-23T00:00:00Z',
    }));

    const summary = summarizeReviewLogs(logs);
    assert.equal(summary.totalCount, 30);
    assert.equal(summary.approvedCount, 24);
    assert.equal(summary.rejectedCount, 6);
    assert.equal(summary.readyForThresholdTuning, true);
  });
});
