import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildFightVerification,
  FIGHT_VERIFICATION_THRESHOLDS,
} from '../fightPositionVerifier';

const match = {
  matchId: 'JP1_FIGHT_VERIFY_01',
  participants: [
    { participantId: 1, puuid: 'my-puuid', teamId: 100, championName: 'Zyra', lane: 'JUNGLE' },
    { participantId: 2, puuid: 'ally-2', teamId: 100, championName: 'Garen', lane: 'TOP' },
    { participantId: 3, puuid: 'ally-3', teamId: 100, championName: 'Ahri', lane: 'MIDDLE' },
    { participantId: 6, puuid: 'enemy-6', teamId: 200, championName: 'Briar', lane: 'JUNGLE' },
    { participantId: 7, puuid: 'enemy-7', teamId: 200, championName: 'Lux', lane: 'MIDDLE' },
  ],
};

test('buildFightVerification: 分かれ目(不在)・オブジェクト戦(グラブ束ね)・本人孤立デスを正確に抽出・算出すること', () => {
  const frames: any[] = Array.from({ length: 12 }, (_, m) => ({
    timestamp: m * 60_000,
    participantFrames: {
      1: { position: { x: 2000, y: 12000 } }, // トップ側
      2: { position: { x: 9500, y: 4500 } },  // ドラゴン付近
      3: { position: { x: 9800, y: 4200 } },  // ドラゴン付近
      6: { position: { x: 9700, y: 4400 } },  // ドラゴン付近
      7: { position: { x: 9900, y: 4300 } },  // ドラゴン付近
    },
    events: [],
  }));

  // 8分台：ヴォイドグラブ3体連続獲得＋直近キルあり（オブジェクト戦として1件に束ねられる）
  frames[9].participantFrames = {
    1: { position: { x: 4600, y: 10400 } },
    2: { position: { x: 4800, y: 10200 } },
    3: { position: { x: 7500, y: 7500 } },
    6: { position: { x: 4900, y: 10500 } },
    7: { position: { x: 7600, y: 7400 } },
  };
  frames[9].events = [
    { type: 'ELITE_MONSTER_KILL', monsterType: 'HORDE', killerId: 1, killerTeamId: 100, timestamp: 510_000, position: { x: 4800, y: 10300 } },
    { type: 'ELITE_MONSTER_KILL', monsterType: 'HORDE', killerId: 1, killerTeamId: 100, timestamp: 520_000, position: { x: 4800, y: 10300 } },
    { type: 'ELITE_MONSTER_KILL', monsterType: 'HORDE', killerId: 1, killerTeamId: 100, timestamp: 530_000, position: { x: 4800, y: 10300 } },
    { type: 'CHAMPION_KILL', killerId: 1, victimId: 6, assistingParticipantIds: [2], timestamp: 525_000, position: { x: 4900, y: 10400 } },
  ];

  // 10分台：分かれ目（ドラゴン付近で味方2人がデス、本人はトップ側で距離10000以上離れ未関与）
  frames[10].events = [
    { type: 'CHAMPION_KILL', killerId: 6, victimId: 2, assistingParticipantIds: [7], timestamp: 590_000, position: { x: 9600, y: 4400 } },
    { type: 'CHAMPION_KILL', killerId: 7, victimId: 3, assistingParticipantIds: [6], timestamp: 595_000, position: { x: 9800, y: 4300 } },
  ];

  // 11分台：本人の孤立デス（最寄り味方から4000以上離れている）
  frames[11].participantFrames = {
    1: { position: { x: 11000, y: 11000 } },
    2: { position: { x: 6000, y: 7000 } },
    3: { position: { x: 3000, y: 3000 } },
    6: { position: { x: 11200, y: 11100 } },
    7: { position: { x: 11300, y: 10900 } },
  };
  frames[11].events = [
    { type: 'CHAMPION_KILL', killerId: 6, victimId: 1, assistingParticipantIds: [7], timestamp: 655_000, position: { x: 11000, y: 11000 } },
  ];

  const report = buildFightVerification({
    match,
    timeline: { info: { participants: match.participants, frames } },
    puuid: 'my-puuid',
    turningPoint: { minuteStart: 9, minuteEnd: 10 },
  });

  assert.ok(report);
  assert.equal(report.thresholds.FIGHT_PRESENCE_RADIUS, FIGHT_VERIFICATION_THRESHOLDS.FIGHT_PRESENCE_RADIUS);

  // 先頭は分かれ目
  const tp = report.items[0];
  assert.equal(tp.kind, 'turning_point');
  assert.equal(tp.positionVerified, true);
  assert.equal(tp.positionTag, 'ABSENT');
  assert.equal(tp.selfInvolved, false);
  assert.ok((tp.selfDistance ?? 0) > 4500);
  assert.equal(tp.alliesInRadius, 2);
  assert.equal(tp.enemiesInRadius, 2);

  // オブジェクト戦はグラブ3体が1件に束ねられている
  const objFights = report.items.filter((i) => i.kind === 'objective_fight');
  assert.equal(objFights.length, 1);
  assert.match(objFights[0].title, /ヴォイドグラブ×3/);
  assert.equal(objFights[0].selfInvolved, true);
  assert.equal(objFights[0].positionTag, 'PARTICIPATED');

  // 本人デスは孤立判定＋最寄り味方距離算出
  const deaths = report.items.filter((i) => i.kind === 'self_death');
  assert.equal(deaths.length, 1);
  assert.equal(deaths[0].positionTag, 'ISOLATED');
  assert.equal(deaths[0].nearestAllyChampion, 'Garen');
  assert.ok((deaths[0].nearestAllyDistance ?? 0) >= 3000);
});
