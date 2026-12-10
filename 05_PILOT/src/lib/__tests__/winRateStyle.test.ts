import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { getWinRateTextClass, getWinRateBadgeClass, formatWinRate } from '../winRateStyle';

describe('winRateStyle (SPEC 53)', () => {
  it('50%以上は緑、50%未満は赤、無効値は灰を返す', () => {
    assert.match(getWinRateTextClass(50), /emerald/);
    assert.match(getWinRateTextClass(52.4), /emerald/);
    assert.match(getWinRateTextClass(49.9), /rose/);
    assert.match(getWinRateTextClass(37.2), /rose/);
    assert.match(getWinRateTextClass(null), /zinc/);

    assert.match(getWinRateBadgeClass(50.9), /emerald/);
    assert.match(getWinRateBadgeClass(44.1), /rose/);
    assert.match(getWinRateBadgeClass(undefined), /zinc/);
  });

  it('formatWinRateは小数桁を統一して整形する', () => {
    assert.equal(formatWinRate(50.94, 1), '50.9%');
    assert.equal(formatWinRate(50, 1), '50.0%');
    assert.equal(formatWinRate(null, 1), '—');
  });
});
