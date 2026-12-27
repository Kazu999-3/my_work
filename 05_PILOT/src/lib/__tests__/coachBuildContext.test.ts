// ============================================================================
// AUTO-GENERATED FROM packages/shared/src/lib/__tests__/coachBuildContext.test.ts
// このファイルを直接編集しないでください。
// 修正は packages/shared/src/lib/__tests__/coachBuildContext.test.ts を編集後、npm run sync:shared を実行してください。
// ============================================================================

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  getDefensiveItemsAtTimestamp,
  calcHpPercent,
  buildBuildAuditBlock,
  type TimelineItemEvent,
} from '../coachBuildContext';

describe('coachBuildContext', () => {
  it('指定時刻時点の耐久アイテムのみを抽出し、売却・UNDO・時刻超過を正確に反映する', () => {
    const events: TimelineItemEvent[] = [
      { type: 'ITEM_PURCHASED', timestamp: 600_000, participantId: 2, itemId: 3111 }, // マーキュリー
      { type: 'ITEM_PURCHASED', timestamp: 1_200_000, participantId: 2, itemId: 6673 }, // シールドボウ
      { type: 'ITEM_PURCHASED', timestamp: 1_250_000, participantId: 2, itemId: 3157 }, // ゾーニャ購入
      { type: 'ITEM_UNDO', timestamp: 1_255_000, participantId: 2, beforeId: 3157, afterId: 0 }, // UNDO取消
      { type: 'ITEM_PURCHASED', timestamp: 2_100_000, participantId: 2, itemId: 6333 }, // 35分購入（範囲外）
    ];

    const at31Min = getDefensiveItemsAtTimestamp(events, 2, 1_863_000);
    assert.deepEqual(at31Min, ['マーキュリー ブーツ', 'イモータル シールドボウ']);
  });

  it('calcHpPercentは0〜100に正規化し、無効値時はnullを返す', () => {
    assert.equal(calcHpPercent(1543, 2262), 68);
    assert.equal(calcHpPercent(1875, 2367), 79);
    assert.equal(calcHpPercent(0, 2000), 0);
    assert.equal(calcHpPercent(100, 0), null);
    assert.equal(calcHpPercent(undefined, 2000), null);
  });

  it('buildBuildAuditBlockは自分の購入順と敵の耐久装備一覧を正しく整形する', () => {
    const itemNames = new Map<number, string>([
      [3100, 'リッチ ベイン'],
      [4646, 'ストームサージ'],
      [4645, 'シャドウフレイム'],
      [3111, 'マーキュリー ブーツ'],
      [6673, 'イモータル シールドボウ'],
      [6333, 'デス ダンス'],
    ]);
    const block = buildBuildAuditBlock({
      me: {
        championName: 'Elise',
        kills: 10,
        deaths: 5,
        assists: 18,
        item0: 3100,
        item1: 4646,
        item2: 4645,
      },
      enemyLaner: {
        championName: 'Viego',
        kills: 9,
        deaths: 11,
        assists: 11,
        item0: 3111,
        item1: 6673,
        item2: 6333,
      },
      enemies: [
        {
          championName: 'Viego',
          kills: 9,
          deaths: 11,
          assists: 11,
          item0: 3111,
          item1: 6673,
          item2: 6333,
        },
      ],
      myItemPurchases: [
        { timestamp: 586_000, sec: 586, min: 9, itemId: 3100, itemName: 'リッチ ベイン' },
        { timestamp: 1_176_000, sec: 1176, min: 19, itemId: 4646, itemName: 'ストームサージ' },
      ],
      itemNames,
    });

    assert.match(block, /9:46 リッチ ベイン → 19:36 ストームサージ/);
    assert.match(block, /敵 Viego\[対面\]/);
    assert.match(block, /耐久: マーキュリー ブーツ, イモータル シールドボウ, デス ダンス/);
  });
});
