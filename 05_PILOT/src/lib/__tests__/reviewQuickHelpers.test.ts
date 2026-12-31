import test from 'node:test';
import assert from 'node:assert/strict';
import {
  resolveEffectiveChampion,
  canQuickApproveItem,
  rotateDeferredItem,
  shouldAutoRefillAfterRemoval,
} from '../../app/admin/review/_review/reviewQuickHelpers';

test('resolveEffectiveChampion - prefers valid edited champion and ignores unknown', () => {
  assert.equal(resolveEffectiveChampion('JarvanIV', 'Unknown'), 'JarvanIV');
  assert.equal(resolveEffectiveChampion('  LeeSin  ', 'JarvanIV'), 'LeeSin');
  assert.equal(resolveEffectiveChampion('unknown', 'Zyra'), 'Zyra');
  assert.equal(resolveEffectiveChampion('', 'Unknown'), '');
  assert.equal(resolveEffectiveChampion(null, undefined), '');
});

test('canQuickApproveItem - allows edited champion or multi-champion decomposition', () => {
  assert.equal(canQuickApproveItem({ isMultiChampion: false, editChampion: '', itemChampion: 'Unknown' }), false);
  assert.equal(canQuickApproveItem({ isMultiChampion: false, editChampion: 'Viego', itemChampion: 'Unknown' }), true);
  assert.equal(canQuickApproveItem({ isMultiChampion: false, editChampion: '', itemChampion: 'Graves' }), true);
  assert.equal(canQuickApproveItem({ isMultiChampion: true, editChampion: '', itemChampion: 'Unknown' }), true);
});

test('rotateDeferredItem - moves deferred item to the end without mutating original', () => {
  const original = [{ id: 1 }, { id: 2 }, { id: 3 }];
  const rotated = rotateDeferredItem(original, 1);
  assert.deepEqual(rotated.map((x) => x.id), [2, 3, 1]);
  assert.deepEqual(original.map((x) => x.id), [1, 2, 3]);

  // 1件のみ・未検出ID・既に末尾は安全に同じ順序のコピーを返す
  assert.deepEqual(rotateDeferredItem([{ id: 1 }], 1).map((x) => x.id), [1]);
  assert.deepEqual(rotateDeferredItem(original, 999).map((x) => x.id), [1, 2, 3]);
  assert.deepEqual(rotateDeferredItem(original, 3).map((x) => x.id), [1, 2, 3]);
});

test('shouldAutoRefillAfterRemoval - only refills when visible is empty and server has more', () => {
  assert.equal(
    shouldAutoRefillAfterRemoval({ remainingVisibleCount: 0, remainingServerTotal: 12, isLoading: false, isBusy: false }),
    true,
  );
  assert.equal(
    shouldAutoRefillAfterRemoval({ remainingVisibleCount: 1, remainingServerTotal: 12, isLoading: false, isBusy: false }),
    false,
  );
  assert.equal(
    shouldAutoRefillAfterRemoval({ remainingVisibleCount: 0, remainingServerTotal: 0, isLoading: false, isBusy: false }),
    false,
  );
  assert.equal(
    shouldAutoRefillAfterRemoval({ remainingVisibleCount: 0, remainingServerTotal: 12, isLoading: true, isBusy: false }),
    false,
  );
  assert.equal(
    shouldAutoRefillAfterRemoval({ remainingVisibleCount: 0, remainingServerTotal: 12, isLoading: false, isBusy: true }),
    false,
  );
});
