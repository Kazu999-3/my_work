import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  FLASH_BASE_CD_SEC,
  SMITE_BASE_CD_SEC,
  findEnemyJungler,
  resolveUltBaseCooldownSec,
  computeCooldownStatus,
  formatGameClock,
  formatElapsedSinceSighting,
} from '../hudEnemyJgTracker';

describe('hudEnemyJgTracker (Pilot 指示文38)', () => {
  it('findEnemyJungler: allPlayers から敵チームのJUNGLEを正しく特定する', () => {
    const players = [
      { championName: 'Zyra', team: 'ORDER', position: 'JUNGLE', level: 7 },
      { championName: 'Darius', team: 'ORDER', position: 'TOP', level: 8 },
      { championName: 'LeeSin', team: 'CHAOS', position: 'JUNGLE', level: 11 },
      { championName: 'Ahri', team: 'CHAOS', position: 'MIDDLE', level: 10 },
    ];
    assert.deepEqual(findEnemyJungler(players, 'Zyra'), {
      championName: 'LeeSin',
      level: 11,
    });
  });

  it('resolveUltBaseCooldownSec: 敵レベルに応じてDataDragonのウルトCD配列を参照する', () => {
    const cds = [120, 100, 80];
    assert.equal(resolveUltBaseCooldownSec(cds, 6), 120);
    assert.equal(resolveUltBaseCooldownSec(cds, 10), 120);
    assert.equal(resolveUltBaseCooldownSec(cds, 11), 100);
    assert.equal(resolveUltBaseCooldownSec(cds, 15), 100);
    assert.equal(resolveUltBaseCooldownSec(cds, 16), 80);
    assert.equal(resolveUltBaseCooldownSec(cds, 18), 80);
    assert.equal(resolveUltBaseCooldownSec(null, 6), null);
  });

  it('computeCooldownStatus: 残り時間・10秒以下の強調・終了後の使用可能判定を正確に計算する', () => {
    // 開始直後（フラッシュ300秒）
    const s1 = computeCooldownStatus(100, FLASH_BASE_CD_SEC, 100);
    assert.equal(s1.remainingSec, 300);
    assert.equal(s1.isRunning, true);
    assert.equal(s1.isAlmostUp, false);
    assert.equal(s1.isReady, false);

    // 残り8秒（10秒以下で強調）
    const s2 = computeCooldownStatus(100, SMITE_BASE_CD_SEC, 182);
    assert.equal(s2.remainingSec, 8);
    assert.equal(s2.isRunning, true);
    assert.equal(s2.isAlmostUp, true);

    // CD終了（使用可能目安）
    const s3 = computeCooldownStatus(100, SMITE_BASE_CD_SEC, 195);
    assert.equal(s3.remainingSec, 0);
    assert.equal(s3.isRunning, false);
    assert.equal(s3.isReady, true);
  });

  it('formatGameClock & formatElapsedSinceSighting: ゲーム内時刻と経過時間を整形する', () => {
    assert.equal(formatGameClock(195), '3:15');
    assert.equal(formatElapsedSinceSighting(180, 205), '25秒前');
    assert.equal(formatElapsedSinceSighting(180, 250), '1分10秒前');
  });
});
