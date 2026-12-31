import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateSessionBrake } from '../sessionBrake';

test('evaluateSessionBrake: 休憩選択または3連敗以上は30分ストップを返す', () => {
  const tired = evaluateSessionBrake({
    readiness: 'tired',
    lossStreak: 0,
    after2LossesWinRate: 50,
  });
  assert.equal(tired.status, 'stop');
  assert.equal(tired.cooldownMinutes, 30);

  const streak3 = evaluateSessionBrake({
    readiness: 'focused',
    lossStreak: 3,
    after2LossesWinRate: 48,
  });
  assert.equal(streak3.status, 'stop');
  assert.equal(streak3.cooldownMinutes, 30);
});

test('evaluateSessionBrake: 2連敗＋普通状態または2連敗後勝率45%未満は15分ストップを返す', () => {
  const normal2 = evaluateSessionBrake({
    readiness: 'normal',
    lossStreak: 2,
    after2LossesWinRate: 52,
  });
  assert.equal(normal2.status, 'stop');
  assert.equal(normal2.cooldownMinutes, 15);

  const focusedLowWr = evaluateSessionBrake({
    readiness: 'focused',
    lossStreak: 2,
    after2LossesWinRate: 38,
  });
  assert.equal(focusedLowWr.status, 'stop');
  assert.equal(focusedLowWr.cooldownMinutes, 15);
});

test('evaluateSessionBrake: 集中OKかつ1敗以内はそのままGOを返す', () => {
  const go = evaluateSessionBrake({
    readiness: 'focused',
    lossStreak: 1,
    after2LossesWinRate: 42,
  });
  assert.equal(go.status, 'go');
  assert.equal(go.cooldownMinutes, 0);
});
