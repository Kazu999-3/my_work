// ============================================================================
// AUTO-GENERATED FROM packages/shared/src/lib/__tests__/coachQueueHelper.test.ts
// このファイルを直接編集しないでください。
// 修正は packages/shared/src/lib/__tests__/coachQueueHelper.test.ts を編集後、npm run sync:shared を実行してください。
// ============================================================================

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  selectUnanalyzedMatchIds,
  getQueueDisplayLabel,
  isNormalSrQueue,
  parseNormalCoachRiotIds,
  buildNormalCoachTargets,
  coachQueueGroupOf,
  orderUnanalyzedForProcessing,
  contiguousMarkerAfter,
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

describe('buildNormalCoachTargets (SPEC 65)', () => {
  it('メインアカウントのノーマルを先頭に追加し、サブアカウントも残す', () => {
    assert.deepEqual(buildNormalCoachTargets('Kazurin#4036', 'Kazu#4036'), [
      { riotId: 'Kazurin#4036', gameName: 'Kazurin', tagLine: '4036' },
      { riotId: 'Kazu#4036', gameName: 'Kazu', tagLine: '4036' },
    ]);
  });

  it('未指定時はメイン＋既定値 Kazu#4036 になる', () => {
    assert.deepEqual(buildNormalCoachTargets('Kazurin#4036', undefined).map((t) => t.riotId), [
      'Kazurin#4036',
      'Kazu#4036',
    ]);
  });

  it('メインがサブ一覧に含まれていても重複しない（大文字小文字無視）', () => {
    assert.deepEqual(buildNormalCoachTargets('Kazurin#4036', 'kazurin#4036, Kazu#4036').map((t) => t.riotId), [
      'Kazurin#4036',
      'Kazu#4036',
    ]);
    assert.deepEqual(buildNormalCoachTargets('Kazu#4036', undefined).map((t) => t.riotId), ['Kazu#4036']);
  });

  it('明示無効化 none / - ではメインも含めて対象なし', () => {
    assert.deepEqual(buildNormalCoachTargets('Kazurin#4036', 'none'), []);
    assert.deepEqual(buildNormalCoachTargets('Kazurin#4036', '-'), []);
  });

  it('メインが不正形式・空ならサブ一覧だけを返す', () => {
    assert.deepEqual(buildNormalCoachTargets('invalid', 'Kazu#4036').map((t) => t.riotId), ['Kazu#4036']);
    assert.deepEqual(buildNormalCoachTargets('', 'Kazu#4036').map((t) => t.riotId), ['Kazu#4036']);
    assert.deepEqual(buildNormalCoachTargets(null, undefined).map((t) => t.riotId), ['Kazu#4036']);
  });
});

describe('coachQueueGroupOf (SPEC 65)', () => {
  it('ソロQ／フレックス／ノーマル／その他を分ける。nullはソロQ扱い', () => {
    assert.equal(coachQueueGroupOf(420), 'solo');
    assert.equal(coachQueueGroupOf(null), 'solo');
    assert.equal(coachQueueGroupOf(undefined), 'solo');
    assert.equal(coachQueueGroupOf(440), 'flex');
    assert.equal(coachQueueGroupOf(400), 'normal');
    assert.equal(coachQueueGroupOf(430), 'normal');
    assert.equal(coachQueueGroupOf(480), 'normal');
    assert.equal(coachQueueGroupOf(490), 'normal');
    assert.equal(coachQueueGroupOf(450), 'other'); // ARAM
  });
});

describe('orderUnanalyzedForProcessing (SPEC 76)', () => {
  it('最新1件を先にし、残りは古い順のままにする', () => {
    assert.deepEqual(
      orderUnanalyzedForProcessing(['JP1_101', 'JP1_102', 'JP1_103', 'JP1_104']),
      ['JP1_104', 'JP1_101', 'JP1_102', 'JP1_103'],
    );
  });

  it('0件・1件はそのまま返す。元の配列を破壊しない', () => {
    assert.deepEqual(orderUnanalyzedForProcessing([]), []);
    const one = ['JP1_101'];
    assert.deepEqual(orderUnanalyzedForProcessing(one), ['JP1_101']);
    const ids = ['JP1_101', 'JP1_102'];
    orderUnanalyzedForProcessing(ids);
    assert.deepEqual(ids, ['JP1_101', 'JP1_102']);
  });
});

describe('contiguousMarkerAfter (SPEC 76)', () => {
  const unanalyzed = ['JP1_101', 'JP1_102', 'JP1_103', 'JP1_104'];

  it('最新1件だけ先行完了してもマーカーは進めない', () => {
    assert.equal(contiguousMarkerAfter(unanalyzed, new Set(['JP1_104']), 'JP1_100'), 'JP1_100');
    assert.equal(contiguousMarkerAfter(unanalyzed, new Set(['JP1_104']), null), null);
  });

  it('古い側から連続完了した範囲の末尾まで進める', () => {
    assert.equal(
      contiguousMarkerAfter(unanalyzed, new Set(['JP1_104', 'JP1_101', 'JP1_102']), 'JP1_100'),
      'JP1_102',
    );
  });

  it('途中の1件が未完了ならその手前で止める（失敗分を飛び越えない）', () => {
    assert.equal(
      contiguousMarkerAfter(unanalyzed, new Set(['JP1_101', 'JP1_103', 'JP1_104']), 'JP1_100'),
      'JP1_101',
    );
  });

  it('全件完了なら最新試合を返す', () => {
    assert.equal(contiguousMarkerAfter(unanalyzed, new Set(unanalyzed), 'JP1_100'), 'JP1_104');
  });
});
