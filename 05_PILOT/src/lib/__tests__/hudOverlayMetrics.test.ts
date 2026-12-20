import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getEnemyJgSightingTone,
  computeObjectiveCountdown,
  formatFlashRemaining,
  formatMinWardRemaining,
  computeMissionProgress,
} from '../hudOverlayMetrics.ts';

test('1. 敵JG最終目撃の経過時間で色トーンが変化する（直近=recent/赤, 古い=stale/灰色）', () => {
  assert.equal(getEnemyJgSightingTone(100, 110), 'recent');
  assert.equal(getEnemyJgSightingTone(100, 145), 'mid');
  assert.equal(getEnemyJgSightingTone(100, 200), 'stale');
  assert.equal(getEnemyJgSightingTone(null, 200), 'none');
});

test('2. ドラゴン・バロン湧きまでのカウントダウンとデータなし表示', () => {
  // 初回湧き前
  const dragonInitial = computeObjectiveCountdown({
    type: 'dragon',
    gameTimeSec: 180,
    events: [],
  });
  assert.equal(dragonInitial.status, 'ready');
  assert.equal(dragonInitial.label, '2:00');

  // キルイベントあり
  const baronRespawn = computeObjectiveCountdown({
    type: 'baron',
    gameTimeSec: 1500,
    events: [{ EventName: 'BaronKill', EventTime: 1320 }],
  });
  assert.equal(baronRespawn.status, 'ready');
  assert.equal(baronRespawn.label, '3:00');

  // 湧き時刻以降でイベントなし -> データなし（推測しない）
  const dragonNoData = computeObjectiveCountdown({
    type: 'dragon',
    gameTimeSec: 600,
    events: [],
  });
  assert.equal(dragonNoData.status, 'no_data');
  assert.equal(dragonNoData.label, 'データなし');
});

test('3. 自分のフラッシュ残り時間とデータなし表示', () => {
  assert.equal(formatFlashRemaining(125).label, '2:05');
  assert.equal(formatFlashRemaining(0).label, '使用可能');
  assert.equal(formatFlashRemaining(null).label, 'データなし');
  assert.equal(formatFlashRemaining(undefined).label, 'データなし');
});

test('4. ワード残り時間の最小値とデータなし表示', () => {
  assert.equal(formatMinWardRemaining([85, 42, 110]).label, '0:42');
  assert.equal(formatMinWardRemaining([]).label, 'データなし');
  assert.equal(formatMinWardRemaining(null).label, 'データなし');
});

test('5. ミッション達成率のバー表示計算とデータなし表示', () => {
  const ready = computeMissionProgress({ current: 3, target: 4 });
  assert.equal(ready.status, 'ready');
  assert.equal(ready.percent, 75);
  assert.equal(ready.label, '75%');

  const noData = computeMissionProgress(null);
  assert.equal(noData.status, 'no_data');
  assert.equal(noData.label, 'データなし');
});
