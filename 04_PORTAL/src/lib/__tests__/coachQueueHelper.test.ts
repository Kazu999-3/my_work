import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  selectUnanalyzedMatchIds,
  getQueueDisplayLabel,
  QUEUE_SOLO_DUO,
  QUEUE_FLEX,
} from '../coachQueueHelper';

describe('selectUnanalyzedMatchIds', () => {
  it('空配列なら空配列を返す', () => {
    assert.deepEqual(selectUnanalyzedMatchIds([], null), []);
    assert.deepEqual(selectUnanalyzedMatchIds([], 'JP1_100'), []);
  });

  it('初回（マーカー未設定）は直近リスト全件を古い順で返す', () => {
    const ids = ['JP1_103', 'JP1_102', 'JP1_101'];
    assert.deepEqual(selectUnanalyzedMatchIds(ids, null), ['JP1_101', 'JP1_102', 'JP1_103']);
  });

  it('最新試合がすでに分析済みなら空配列を返す', () => {
    const ids = ['JP1_103', 'JP1_102', 'JP1_101'];
    assert.deepEqual(selectUnanalyzedMatchIds(ids, 'JP1_103'), []);
  });

  it('途中の試合まで分析済みなら、それより新しい試合を古い順で返す（翌日再開シミュレーション）', () => {
    const ids = ['JP1_105', 'JP1_104', 'JP1_103', 'JP1_102', 'JP1_101'];
    // 前日に JP1_102 まで分析完了していた場合
    assert.deepEqual(selectUnanalyzedMatchIds(ids, 'JP1_102'), ['JP1_103', 'JP1_104', 'JP1_105']);
  });

  it('マーカーが直近10件に含まれないほど古い場合は直近リスト全件を古い順で返す', () => {
    const ids = ['JP1_210', 'JP1_209', 'JP1_208'];
    assert.deepEqual(selectUnanalyzedMatchIds(ids, 'JP1_001'), ['JP1_208', 'JP1_209', 'JP1_210']);
  });

  it('元のmatchIds配列を破壊しない', () => {
    const ids = ['JP1_103', 'JP1_102', 'JP1_101'];
    selectUnanalyzedMatchIds(ids, null);
    assert.deepEqual(ids, ['JP1_103', 'JP1_102', 'JP1_101']);
  });
});

describe('getQueueDisplayLabel', () => {
  it('420・null・undefinedはソロQ、440はフレックスを返す', () => {
    assert.equal(getQueueDisplayLabel(QUEUE_SOLO_DUO), 'ソロQ');
    assert.equal(getQueueDisplayLabel(QUEUE_FLEX), 'フレックス');
    assert.equal(getQueueDisplayLabel(null), 'ソロQ');
    assert.equal(getQueueDisplayLabel(undefined), 'ソロQ');
  });
});
