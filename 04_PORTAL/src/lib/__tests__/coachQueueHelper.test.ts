import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  selectUnanalyzedMatchIds,
  getQueueDisplayLabel,
  isNormalSrQueue,
  parseNormalCoachRiotIds,
  QUEUE_SOLO_DUO,
  QUEUE_FLEX,
  QUEUE_NORMAL_DRAFT,
  QUEUE_NORMAL_BLIND,
  QUEUE_SWIFTPLAY,
  QUEUE_QUICKPLAY,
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
  it('420・null・undefinedはソロQ、440はフレックス、ノーマル系はノーマルを返す', () => {
    assert.equal(getQueueDisplayLabel(QUEUE_SOLO_DUO), 'ソロQ');
    assert.equal(getQueueDisplayLabel(QUEUE_FLEX), 'フレックス');
    assert.equal(getQueueDisplayLabel(QUEUE_NORMAL_DRAFT), 'ノーマル');
    assert.equal(getQueueDisplayLabel(QUEUE_NORMAL_BLIND), 'ノーマル');
    assert.equal(getQueueDisplayLabel(QUEUE_SWIFTPLAY), 'ノーマル');
    assert.equal(getQueueDisplayLabel(QUEUE_QUICKPLAY), 'ノーマル');
    assert.equal(getQueueDisplayLabel(null), 'ソロQ');
    assert.equal(getQueueDisplayLabel(undefined), 'ソロQ');
  });
});

describe('isNormalSrQueue', () => {
  it('サモナーズリフトのノーマル4種のみ true を返し、ランクやARAMは false を返す', () => {
    assert.equal(isNormalSrQueue(400), true);
    assert.equal(isNormalSrQueue(430), true);
    assert.equal(isNormalSrQueue(480), true);
    assert.equal(isNormalSrQueue(490), true);
    assert.equal(isNormalSrQueue(420), false);
    assert.equal(isNormalSrQueue(440), false);
    assert.equal(isNormalSrQueue(450), false); // ARAM
    assert.equal(isNormalSrQueue(null), false);
    assert.equal(isNormalSrQueue(undefined), false);
  });
});

describe('parseNormalCoachRiotIds', () => {
  it('未指定時は既定値 Kazu#4036 を返す', () => {
    assert.deepEqual(parseNormalCoachRiotIds(undefined), [
      { riotId: 'Kazu#4036', gameName: 'Kazu', tagLine: '4036' },
    ]);
    assert.deepEqual(parseNormalCoachRiotIds(''), [
      { riotId: 'Kazu#4036', gameName: 'Kazu', tagLine: '4036' },
    ]);
  });

  it('カンマ区切り・重複排除・不正形式除外に対応する', () => {
    assert.deepEqual(parseNormalCoachRiotIds('Kazu#4036, kazu#4036, invalid, Sub#JP1'), [
      { riotId: 'Kazu#4036', gameName: 'Kazu', tagLine: '4036' },
      { riotId: 'Sub#JP1', gameName: 'Sub', tagLine: 'JP1' },
    ]);
  });

  it('none 指定時は空配列を返す', () => {
    assert.deepEqual(parseNormalCoachRiotIds('none'), []);
  });
});
