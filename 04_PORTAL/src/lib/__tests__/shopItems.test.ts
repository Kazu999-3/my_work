import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  SHOP_ITEM_LIST,
  SHOP_ITEMS,
  isShopItemAvailable,
  getActiveCosmetics,
} from '../shopItems';

test('期間限定の称号・プロフィール装飾がショップに定義されている', () => {
  const cosmetics = SHOP_ITEM_LIST.filter((it) => it.category === 'cosmetic');
  assert.ok(cosmetics.length >= 2);
  for (const item of cosmetics) {
    assert.ok(item.price > 0);
    assert.ok(item.durationDays && item.durationDays > 0);
    assert.ok(item.availableUntil);
    assert.equal(item.maxHold, 1);
  }
});

test('isShopItemAvailable: 販売期限内はtrue、期限後はfalseを返す', () => {
  const item = SHOP_ITEMS['title_winter_legend_2026'];
  assert.ok(item);
  assert.equal(isShopItemAvailable(item, new Date('2026-12-25T12:00:00+09:00')), true);
  assert.equal(isShopItemAvailable(item, new Date('2027-02-01T00:00:00+09:00')), false);
});

test('getActiveCosmetics: 有効期限内の称号・装飾のみを抽出し期限切れを除外する', () => {
  const now = new Date('2026-12-19T12:00:00Z');
  const active = getActiveCosmetics(
    [
      { id: 'lottery_ticket', name: '宝くじ', icon: '🎟️', boughtAt: '2026-12-18T00:00:00Z' },
      {
        id: 'title_winter_legend_2026',
        name: '❄️ 称号「冬将軍の覇者」',
        icon: '❄️',
        boughtAt: '2026-12-18T00:00:00Z',
        expiresAt: '2027-01-17T00:00:00Z',
        category: 'cosmetic',
        cosmeticType: 'title',
      },
      {
        id: 'frame_golden_aurora_2026',
        name: '✨ 装飾「黄金オーロラ枠」',
        icon: '✨',
        boughtAt: '2026-10-01T00:00:00Z',
        expiresAt: '2026-10-31T00:00:00Z',
        category: 'cosmetic',
        cosmeticType: 'frame',
      },
    ],
    now
  );
  assert.equal(active.length, 1);
  assert.equal(active[0].id, 'title_winter_legend_2026');
});
