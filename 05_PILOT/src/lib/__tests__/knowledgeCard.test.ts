import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  applyKnowledgeCardFeedback,
  computeEffectiveScore,
  queryPostGameCards,
  queryPreGameCards,
  type KnowledgeCard,
} from '../knowledgeCard';

function makeCard(overrides: Partial<KnowledgeCard> = {}): KnowledgeCard {
  const baseMetrics = {
    confidenceScore: 0.8,
    helpfulCount: 0,
    missCount: 0,
    knownCount: 0,
    recurrenceBeforeRate: null,
    recurrenceAfterRate: null,
  };
  return {
    id: 'card-1',
    category: 'decision_reason',
    championId: 'JarvanIV',
    enemyChampionId: null,
    role: 'JUNGLE',
    situationTag: 'early_death',
    targetEntities: ['Red_Buff'],
    timePhase: 'early',
    ruleSummary: 'Lv3リバー戦はミッドのプッシュ確認後に寄る',
    condition: 'ミッドが押し込まれている時は寄らない',
    exception: '敵JGのHPが半分以下ならキャッチ狙い可',
    actionTrigger: 'リバーへ入る前にミッドのミニオン位置を見る',
    source: {
      videoId: 'vid-1',
      timestampSec: 210,
      timestampLabel: '03:30',
    },
    metrics: {
      ...baseMetrics,
      effectiveScore: computeEffectiveScore(baseMetrics),
    },
    status: 'active',
    updatedAt: '2026-12-23T00:00:00Z',
    ...overrides,
  };
}

describe('knowledgeCard', () => {
  it('1クリック評価で effectiveScore が更新され、miss 3回以上で自動降格する', () => {
    let card = makeCard();
    const initialScore = card.metrics.effectiveScore;

    card = applyKnowledgeCardFeedback(card, 'helpful');
    assert.ok(card.metrics.effectiveScore > initialScore);
    assert.equal(card.status, 'active');

    card = applyKnowledgeCardFeedback(card, 'miss');
    card = applyKnowledgeCardFeedback(card, 'miss');
    card = applyKnowledgeCardFeedback(card, 'miss');
    // helpful=1, miss=3 => helpful率 25% (>= 20%) なのでまだ active
    assert.equal(card.status, 'active');

    // もう2回 miss => helpful=1, miss=5 => helpful率 16.6% (< 20%) で demoted
    card = applyKnowledgeCardFeedback(card, 'miss');
    card = applyKnowledgeCardFeedback(card, 'miss');
    assert.equal(card.status, 'demoted');
  });

  it('queryPostGameCards は厳格AND条件で最大2件・同一 situationTag 1件に制限する', () => {
    const cards = [
      makeCard({ id: 'c1', situationTag: 'early_death' }),
      makeCard({ id: 'c2', situationTag: 'early_death' }),
      makeCard({ id: 'c3', situationTag: 'gank_response' }),
      makeCard({ id: 'c4', situationTag: 'object_setup', timePhase: 'mid' }),
    ];

    const res = queryPostGameCards(cards, {
      championId: 'JarvanIV',
      situationTags: ['early_death', 'gank_response', 'object_setup'],
      timePhase: 'early',
    });

    assert.equal(res.length, 2);
    assert.deepEqual(
      res.map((c) => c.situationTag),
      ['early_death', 'gank_response']
    );
  });

  it('queryPreGameCards は3軸から各1件（最大3件）を返し、対面完全一致を優先する', () => {
    const cards = [
      makeCard({ id: 'm-generic', category: 'matchup', enemyChampionId: null }),
      makeCard({ id: 'm-exact', category: 'matchup', enemyChampionId: 'LeeSin' }),
      makeCard({ id: 'b-1', category: 'build', enemyChampionId: null }),
      makeCard({ id: 'd-1', category: 'decision_reason', enemyChampionId: null }),
    ];

    const res = queryPreGameCards(cards, {
      championId: 'JarvanIV',
      enemyChampionId: 'LeeSin',
    });

    assert.equal(res.length, 3);
    assert.equal(res.find((c) => c.category === 'matchup')?.id, 'm-exact');
  });
});
