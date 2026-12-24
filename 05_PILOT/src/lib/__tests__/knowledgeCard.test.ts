import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  aggregateBibleCards,
  applyKnowledgeCardFeedback,
  computeEffectiveScore,
  evaluateKnowledgeCardQualityGate,
  mergeKnowledgeCardCache,
  queryPostGameCards,
  queryPreGameCards,
  summarizeKnowledgeCardQuality,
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

function scoredCard(
  id: string,
  effectiveScore: number,
  overrides: Partial<KnowledgeCard> = {}
): KnowledgeCard {
  const base = makeCard({ id, ...overrides });
  return { ...base, metrics: { ...base.metrics, effectiveScore } };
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

  it('aggregateBibleCards は類似主張を集約し、代表=最高スコア・根拠=全件一覧を返す（別動画は時刻差無関係）', () => {
    const cards = [
      scoredCard('low', 0.7, {
        ruleSummary: 'Lv3リバー戦はミッドのプッシュ確認後に寄るべき',
        source: { videoId: 'vid-1', timestampSec: 210, timestampLabel: '03:30' },
      }),
      scoredCard('high', 0.9, {
        ruleSummary: 'Lv3リバー戦はミッドのプッシュ確認後に寄る',
        source: { videoId: 'vid-2', timestampSec: 600, timestampLabel: '10:00' },
      }),
      scoredCard('other-tag', 0.8, { situationTag: 'gank_response' }),
    ];
    const inputOrder = cards.map((c) => c.id);

    const groups = aggregateBibleCards(cards);

    assert.equal(groups.length, 2);
    assert.equal(groups[0].representative.id, 'high');
    assert.deepEqual(
      groups[0].members.map((c) => c.id),
      ['high', 'low']
    );
    // 根拠は videoId → 時刻順に全件（別動画でも時刻差390秒で弾かれない）
    assert.deepEqual(groups[0].evidence, [
      { cardId: 'low', videoId: 'vid-1', timestampSec: 210, timestampLabel: '03:30' },
      { cardId: 'high', videoId: 'vid-2', timestampSec: 600, timestampLabel: '10:00' },
    ]);
    assert.equal(groups[1].representative.id, 'other-tag');
    // 入力配列は変更しない
    assert.deepEqual(
      cards.map((c) => c.id),
      inputOrder
    );
  });

  it('aggregateBibleCards は同一動画内でのみ120秒の時刻条件を適用する', () => {
    const near = aggregateBibleCards([
      scoredCard('a', 0.9, {
        source: { videoId: 'vid-1', timestampSec: 0, timestampLabel: '00:00' },
      }),
      scoredCard('b', 0.8, {
        source: { videoId: 'vid-1', timestampSec: 120, timestampLabel: '02:00' },
      }),
    ]);
    assert.equal(near.length, 1);

    const far = aggregateBibleCards([
      scoredCard('a', 0.9, {
        source: { videoId: 'vid-1', timestampSec: 0, timestampLabel: '00:00' },
      }),
      scoredCard('b', 0.8, {
        source: { videoId: 'vid-1', timestampSec: 121, timestampLabel: '02:01' },
      }),
    ]);
    assert.equal(far.length, 2);
  });

  it('aggregateBibleCards は champion / situationTag / status 不一致を分け、archived を除外する', () => {
    const groups = aggregateBibleCards([
      scoredCard('base', 0.9),
      scoredCard('other-champ', 0.85, { championId: 'LeeSin' }),
      scoredCard('other-tag', 0.8, { situationTag: 'macro_rotation' }),
      scoredCard('demoted', 0.75, { status: 'demoted' }),
      scoredCard('archived', 0.99, { status: 'archived' }),
    ]);

    assert.equal(groups.length, 4);
    assert.ok(groups.every((g) => g.members.length === 1));
    assert.ok(!groups.some((g) => g.members.some((c) => c.id === 'archived')));
  });

  it('aggregateBibleCards は代表との類似判定のみで推移的連鎖を防ぐ', () => {
    // A≈B、B≈C だが A≉C になるよう、20文字窓を5文字ずつずらす
    const kana = 'あいうえおかきくけこさしすせそたちつてとなにぬねのはひふへほ';
    const groups = aggregateBibleCards([
      scoredCard('a', 0.9, {
        ruleSummary: kana.slice(0, 20),
        actionTrigger: 'あいうえお',
        source: { videoId: 'vid-a', timestampSec: 0, timestampLabel: '00:00' },
      }),
      scoredCard('b', 0.8, {
        ruleSummary: kana.slice(5, 25),
        actionTrigger: 'かきくけこ',
        source: { videoId: 'vid-b', timestampSec: 0, timestampLabel: '00:00' },
      }),
      scoredCard('c', 0.7, {
        ruleSummary: kana.slice(10, 30),
        actionTrigger: 'さしすせそ',
        source: { videoId: 'vid-c', timestampSec: 0, timestampLabel: '00:00' },
      }),
    ]);

    assert.equal(groups.length, 2);
    assert.deepEqual(
      groups[0].members.map((c) => c.id),
      ['a', 'b']
    );
    assert.deepEqual(
      groups[1].members.map((c) => c.id),
      ['c']
    );
  });

  it('mergeKnowledgeCardCache は取得範囲だけを置換し、スコープ外キャッシュを保持する', () => {
    const cached = [
      scoredCard('j4-active-old', 0.5),
      scoredCard('j4-active-stale', 0.5),
      scoredCard('j4-demoted', 0.5, { status: 'demoted' }),
      scoredCard('lee-active', 0.5, { championId: 'LeeSin' }),
      scoredCard('lee-demoted', 0.5, { championId: 'LeeSin', status: 'demoted' }),
    ];
    const fetched = [
      scoredCard('j4-active-old', 0.9),
      scoredCard('j4-active-new', 0.8),
    ];

    // JarvanIV の active のみ取得: 他チャンピオンと JarvanIV の demoted は残り、
    // 取得結果に無い JarvanIV active（降格・削除済み）は除去される
    const merged = mergeKnowledgeCardCache(cached, fetched, {
      championId: 'JarvanIV',
      statuses: ['active'],
    });
    assert.deepEqual(
      merged.map((c) => c.id).sort(),
      ['j4-active-new', 'j4-active-old', 'j4-demoted', 'lee-active', 'lee-demoted']
    );
    assert.equal(merged.find((c) => c.id === 'j4-active-old')?.metrics.effectiveScore, 0.9);

    // 辞典取得（active+demoted）: JarvanIV の demoted も置換範囲に入る
    const mergedBible = mergeKnowledgeCardCache(cached, fetched, {
      championId: 'JarvanIV',
      statuses: ['active', 'demoted'],
    });
    assert.deepEqual(
      mergedBible.map((c) => c.id).sort(),
      ['j4-active-new', 'j4-active-old', 'lee-active', 'lee-demoted']
    );
  });

  // SPEC 62 §3: 品質ゲート
  function demotedUncertainCard(): KnowledgeCard {
    const base = makeCard({ status: 'demoted' });
    const metrics = { ...base.metrics, confidenceScore: 0.3 };
    return { ...base, metrics: { ...metrics, effectiveScore: computeEffectiveScore(metrics) } };
  }

  it('demoted カードは miss / known では昇格しない', () => {
    assert.equal(applyKnowledgeCardFeedback(demotedUncertainCard(), 'miss').status, 'demoted');
    assert.equal(applyKnowledgeCardFeedback(demotedUncertainCard(), 'known').status, 'demoted');
    // helpful 1回でも最小サンプル2件に届かず昇格しない
    assert.equal(applyKnowledgeCardFeedback(demotedUncertainCard(), 'helpful').status, 'demoted');
  });

  it('demoted カードは helpful 2件で昇格する', () => {
    let card = demotedUncertainCard();
    card = applyKnowledgeCardFeedback(card, 'helpful');
    card = applyKnowledgeCardFeedback(card, 'helpful');
    assert.equal(card.status, 'active');
    assert.ok(card.metrics.effectiveScore >= 0.5);
  });

  it('品質ゲートはログ基準でカウントを是正し降格判定する', () => {
    const card = makeCard();
    const result = evaluateKnowledgeCardQualityGate(card, {
      helpfulCount: 0,
      missCount: 3,
      knownCount: 1,
    });
    assert.equal(result.countsReconciled, true);
    assert.equal(result.nextStatus, 'demoted');
    assert.ok(result.reasons.includes('counts_reconciled_from_log'));
    assert.ok(result.reasons.includes('demote_miss_rate'));
    // 入力カードは変更しない
    assert.equal(card.metrics.missCount, 0);
    assert.equal(card.status, 'active');
  });

  it('ログ0件で metrics にカウントがある場合は是正しない', () => {
    const base = makeCard();
    const card = { ...base, metrics: { ...base.metrics, helpfulCount: 2 } };
    const result = evaluateKnowledgeCardQualityGate(card, {
      helpfulCount: 0,
      missCount: 0,
      knownCount: 0,
    });
    assert.equal(result.countsReconciled, false);
    assert.equal(result.nextMetrics.helpfulCount, 2);
    assert.ok(result.reasons.includes('counts_drift_unexplained'));
  });

  it('archived は不変、アーカイブ候補は報告のみ', () => {
    const archived = makeCard({ status: 'archived' });
    const archivedResult = evaluateKnowledgeCardQualityGate(archived, {
      helpfulCount: 5,
      missCount: 0,
      knownCount: 0,
    });
    assert.equal(archivedResult.nextStatus, 'archived');
    assert.equal(archivedResult.changed, false);

    const result = evaluateKnowledgeCardQualityGate(makeCard(), {
      helpfulCount: 0,
      missCount: 5,
      knownCount: 0,
    });
    assert.equal(result.archiveCandidate, true);
    assert.equal(result.nextStatus, 'demoted'); // archived にはしない
  });

  it('summarizeKnowledgeCardQuality は蓄積30件到達と変更内訳を返す', () => {
    const cards = [makeCard({ id: 'a' }), demotedUncertainCard()];
    cards[1] = { ...cards[1], id: 'b' };
    const logs = [
      ...Array.from({ length: 3 }, () => ({ cardId: 'a', feedbackType: 'miss' as const })),
      ...Array.from({ length: 2 }, () => ({ cardId: 'b', feedbackType: 'helpful' as const })),
    ];
    const summary = summarizeKnowledgeCardQuality(cards, logs);
    assert.equal(summary.feedbackLogTotal, 5);
    assert.equal(summary.feedbackLogReady, false);
    assert.equal(summary.changes.length, 2);
    assert.equal(summary.changes.find((c) => c.cardId === 'a')?.result.nextStatus, 'demoted');
    assert.equal(summary.changes.find((c) => c.cardId === 'b')?.result.nextStatus, 'active');

    const ready = summarizeKnowledgeCardQuality(
      cards,
      Array.from({ length: 30 }, () => ({ cardId: 'a', feedbackType: 'known' as const }))
    );
    assert.equal(ready.feedbackLogReady, true);
  });
});
