import test from 'node:test';
import assert from 'node:assert/strict';
import {
  HudSessionRecorder,
  computeHudFiveMatchEffect,
  sanitizeHudSessionLog,
  type HudSessionLogEntry,
} from '../hudSessionLog';
import { computeOpeningGankLanes } from '../hudOpeningBrief';

test('HudSessionRecorder: デス直前の未消費G(抱え落ち)とHP%を正確に記録する', () => {
  const rec = new HudSessionRecorder();
  for (let t = 300; t <= 310; t++) {
    rec.recordTick({
      gameTimeSec: t,
      championName: 'JarvanIV',
      enemyChampion: 'LeeSin',
      role: 'JUNGLE',
      isDead: false,
      currentGold: 1350,
      currentHealth: 650,
      maxHealth: 1000,
      activeBanner: null,
    });
  }
  rec.recordTick({
    gameTimeSec: 311,
    championName: 'JarvanIV',
    enemyChampion: 'LeeSin',
    role: 'JUNGLE',
    isDead: true,
    currentGold: 1350,
    currentHealth: 0,
    maxHealth: 1000,
    activeBanner: null,
  });

  const log = rec.finalize('2026-12-31T12:00:00Z');
  assert.ok(log);
  assert.equal(log.totalDeaths, 1);
  assert.equal(log.goldHoardingDeaths, 1);
  assert.equal(log.deathSnapshots[0].unspentGold, 1350);
  assert.equal(log.deathSnapshots[0].hpPercent, 65);
  assert.equal(log.deathSnapshots[0].isGoldHoarding, true);
});

test('HudSessionRecorder: リコール通知後の買い物完了をfollowed、ギブ推奨後のデスをignored_and_diedと判定する', () => {
  const rec = new HudSessionRecorder();

  // 1. ドラ前リコール通知発火（1100G）→ 20秒後に買い物完了（200G）
  rec.recordTick({
    gameTimeSec: 530,
    championName: 'JarvanIV',
    enemyChampion: 'Viego',
    role: 'JUNGLE',
    isDead: false,
    currentGold: 1100,
    currentHealth: 900,
    maxHealth: 1000,
    activeBanner: { id: 'obj_recall', eventKey: 'recall_obj_dragon_3', text: '🔄 ドラ前リコール' },
  });
  rec.recordTick({
    gameTimeSec: 550,
    championName: 'JarvanIV',
    enemyChampion: 'Viego',
    role: 'JUNGLE',
    isDead: false,
    currentGold: 200,
    currentHealth: 1000,
    maxHealth: 1000,
    activeBanner: null,
  });

  // 2. ギブ推奨発火 → 15秒後にデス
  rec.recordTick({
    gameTimeSec: 900,
    championName: 'JarvanIV',
    enemyChampion: 'Viego',
    role: 'JUNGLE',
    isDead: false,
    currentGold: 1200,
    currentHealth: 800,
    maxHealth: 1200,
    activeBanner: { id: 'obj_give', eventKey: 'give_rec_dragon_5', text: '🛑 ドラギブ推奨' },
  });
  rec.recordTick({
    gameTimeSec: 915,
    championName: 'JarvanIV',
    enemyChampion: 'Viego',
    role: 'JUNGLE',
    isDead: true,
    currentGold: 1200,
    currentHealth: 0,
    maxHealth: 1200,
    activeBanner: null,
  });

  const log = rec.finalize('2026-12-31T12:30:00Z');
  assert.ok(log);
  assert.equal(log.summary.recallTriggered, 1);
  assert.equal(log.summary.recallFollowed, 1);
  assert.equal(log.summary.giveTriggered, 1);
  assert.equal(log.summary.giveIgnoredAndDied, 1);
});

test('HudSessionRecorder: 5分未満のリメイク試合は finalize が null を返す', () => {
  const rec = new HudSessionRecorder();
  rec.recordTick({
    gameTimeSec: 180,
    championName: 'Zyra',
    enemyChampion: 'LeeSin',
    role: 'JUNGLE',
    isDead: false,
    currentGold: 500,
    currentHealth: 600,
    maxHealth: 600,
    activeBanner: null,
  });
  assert.equal(rec.finalize(), null);
});

test('computeHudFiveMatchEffect: ギブ無視デス2回以上で再発警告を返す', () => {
  const makeLog = (id: string, hoarding: number, giveIgnored: number): HudSessionLogEntry => ({
    id,
    recordedAt: '2026-12-31T12:00:00Z',
    championName: 'JarvanIV',
    enemyChampion: 'LeeSin',
    role: 'JUNGLE',
    durationSec: 1500,
    totalDeaths: hoarding + giveIgnored,
    goldHoardingDeaths: hoarding,
    deathSnapshots: [],
    adviceOutcomes: [],
    summary: {
      recallTriggered: 2,
      recallFollowed: 1,
      recallIgnoredAndDied: 0,
      giveTriggered: 2,
      giveFollowed: 2 - giveIgnored,
      giveIgnoredAndDied: giveIgnored,
    },
  });

  const eff = computeHudFiveMatchEffect([
    makeLog('1', 2, 1),
    makeLog('2', 1, 1),
    makeLog('3', 0, 0),
  ]);
  assert.equal(eff.recent5Games, 3);
  assert.equal(eff.recentGiveIgnoredCount, 2);
  assert.equal(eff.recentRecallFollowRate, 50);
  assert.match(eff.recurringFocusAlert ?? '', /ギブ無視デス/);
});

test('sanitizeHudSessionLog: 不正入力や5分未満データを安全に弾く', () => {
  assert.equal(sanitizeHudSessionLog(null), null);
  assert.equal(sanitizeHudSessionLog({ championName: 'Vi', durationSec: 200 }), null);
  const ok = sanitizeHudSessionLog({
    championName: 'Vi',
    durationSec: 1200,
    deathSnapshots: [{ gameTimeSec: 600, hpPercent: 120, unspentGold: 1500 }],
    adviceOutcomes: [],
  });
  assert.ok(ok);
  assert.equal(ok.deathSnapshots[0].hpPercent, 100);
  assert.equal(ok.goldHoardingDeaths, 1);
});

test('computeOpeningGankLanes: 味方CC・敵機動力から3レーンのガンク優先度を算出する', () => {
  const lanes = computeOpeningGankLanes({
    myTeam: 'ORDER',
    allPlayers: [
      { championName: 'Nautilus', team: 'ORDER', position: 'UTILITY' },
      { championName: 'Jinx', team: 'ORDER', position: 'BOTTOM' },
      { championName: 'Ashe', team: 'CHAOS', position: 'BOTTOM' },
      { championName: 'Soraka', team: 'CHAOS', position: 'UTILITY' },
    ],
  });
  const bot = lanes.find((l) => l.lane === 'BOT');
  assert.ok(bot);
  assert.equal(bot.status, '狙い目');
});
