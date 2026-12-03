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
  assert.equal(deaths[0].allyDeathIsolations.length, 0);
});

test('buildFightVerification (SPEC 46): 分かれ目・オブジェクト戦で死んだ味方の孤立とカバー圏内を正確に判定すること', () => {
  const frames: any[] = Array.from({ length: 26 }, (_, m) => ({
    timestamp: m * 60_000,
    participantFrames: {
      1: { position: { x: 5000, y: 5000 } },   // 本人 (Zyra)
      2: { position: { x: 5400, y: 5100 } },   // 味方 (Garen) - 本人の近く
      3: { position: { x: 11500, y: 11000 } }, // 味方 (Ahri) - 孤立（最寄り味方から約8500）
      6: { position: { x: 11400, y: 10900 } }, // 敵 (Briar)
      7: { position: { x: 5500, y: 5200 } },   // 敵 (Lux)
    },
    events: [],
  }));

  // 24:00〜25:00 の分かれ目：Ahriが24:51に孤立デス、Garenが24:55に本人の近くでデス
  frames[25].events = [
    { type: 'CHAMPION_KILL', killerId: 6, victimId: 3, timestamp: 24 * 60_000 + 51_000, position: { x: 11500, y: 11000 } },
    { type: 'CHAMPION_KILL', killerId: 7, victimId: 2, timestamp: 24 * 60_000 + 55_000, position: { x: 5400, y: 5100 } },
  ];

  // 15分台のドラゴン戦：Ahriが孤立してデス（ドラゴン地点から3000以内だが他味方はさらに離れている想定）
  frames[15].participantFrames = {
    1: { position: { x: 4000, y: 8000 } },
    2: { position: { x: 4200, y: 8200 } },
    3: { position: { x: 10500, y: 4000 } }, // Ahri
    6: { position: { x: 9800, y: 4400 } },
    7: { position: { x: 10400, y: 4100 } },
  };
  frames[15].events = [
    { type: 'ELITE_MONSTER_KILL', monsterType: 'DRAGON', killerId: 6, killerTeamId: 200, timestamp: 15 * 60_000, position: { x: 9800, y: 4400 } },
    { type: 'CHAMPION_KILL', killerId: 7, victimId: 3, timestamp: 15 * 60_000 + 5_000, position: { x: 10500, y: 4000 } },
  ];

  const report = buildFightVerification({
    match,
    timeline: { info: { participants: match.participants, frames } },
    puuid: 'my-puuid',
    turningPoint: { minuteStart: 24, minuteEnd: 25 },
  });

  assert.ok(report);

  const tp = report.items.find((i) => i.kind === 'turning_point');
  assert.ok(tp);
  assert.equal(tp.allyDeathIsolations.length, 2);

  const ahriIso = tp.allyDeathIsolations.find((a) => a.championName === 'Ahri');
  assert.ok(ahriIso);
  assert.equal(ahriIso.timeFormatted, '24:51');
  assert.equal(ahriIso.isIsolated, true);
  assert.equal(ahriIso.alliesInRadius, 0);
  assert.ok((ahriIso.nearestAllyDistance ?? 0) >= 3000);
  assert.match(ahriIso.summaryText, /孤立していた/);

  const garenCover = tp.allyDeathIsolations.find((a) => a.championName === 'Garen');
  assert.ok(garenCover);
  assert.equal(garenCover.isIsolated, false);
  assert.equal(garenCover.nearestAllyIsMe, true);
  assert.ok((garenCover.nearestAllyDistance ?? 9999) < 1000);
  assert.match(garenCover.summaryText, /カバー圏内だった/);

  const objFight = report.items.find((i) => i.kind === 'objective_fight');
  assert.ok(objFight);
  assert.equal(objFight.allyDeathIsolations.length, 1);
  assert.equal(objFight.allyDeathIsolations[0].championName, 'Ahri');
  assert.equal(objFight.allyDeathIsolations[0].isIsolated, true);
});

test('buildFightVerification (SPEC 48): バックドア検出（建造物喪失）とスプリットプッシュ確定・推定を正確に判定すること', () => {
  const frames: any[] = Array.from({ length: 42 }, (_, m) => ({
    timestamp: m * 60_000,
    participantFrames: {
      1: { position: { x: 9600, y: 4400 }, minionsKilled: 100 }, // ドラゴン付近
      2: { position: { x: 2200, y: 12800 }, minionsKilled: m >= 41 ? 158 : m === 40 ? 154 : 150 }, // TOPで+8CS -> スプリット確定
      3: { position: { x: 13800, y: 9500 }, minionsKilled: m >= 41 ? 124 : 120 }, // BOTレーン上で+4CS・距離約6540 -> スプリット推定
      6: { position: { x: 1600, y: 1600 }, minionsKilled: 50 },  // 自軍ベースでイブリン相当がバックドア
      7: { position: { x: 9700, y: 4500 }, minionsKilled: 120 }, // ドラゴン付近
    },
    events: [],
  }));

  // 40:00〜41:00: ドラゴン付近で1キル起きつつ、離れた自軍ネクサスタワーが破壊される（バックドア単独主因）
  frames[41].events = [
    { type: 'CHAMPION_KILL', killerId: 7, victimId: 1, timestamp: 40 * 60_000 + 20_000, position: { x: 9650, y: 4450 } },
    {
      type: 'BUILDING_KILL',
      teamId: 100, // 自軍建造物
      buildingType: 'TOWER_BUILDING',
      towerType: 'NEXUS_TURRET',
      laneType: 'MID_LANE',
      killerId: 6,
      timestamp: 40 * 60_000 + 40_000,
      position: { x: 1700, y: 1800 },
    },
  ];

  const report = buildFightVerification({
    match,
    timeline: { info: { participants: match.participants, frames } },
    puuid: 'my-puuid',
    turningPoints: [{ minuteStart: 40, minuteEnd: 41, rank: 2 }],
  });

  assert.ok(report);
  const tp = report.items.find((i) => i.kind === 'turning_point');
  assert.ok(tp);
  assert.equal(tp.backdoorDetected, true);
  assert.equal(tp.backdoorAndFight, false);
  assert.equal(tp.positionTag, 'BACKDOOR_LOSS');
  assert.equal(tp.buildingEvents.length, 1);
  assert.equal(tp.buildingEvents[0].isBackdoor, true);
  assert.match(tp.buildingEvents[0].label, /自軍ネクサスタワー/);

  // スプリットプッシュ検知：Garen(確定)とAhri(推定)が検出される
  const garenSplit = tp.splitPushers.find((s) => s.championName === 'Garen');
  assert.ok(garenSplit);
  assert.equal(garenSplit.confidence, 'confirmed');
  assert.match(garenSplit.summaryText, /スプリットプッシュ中/);

  const ahriSplit = tp.splitPushers.find((s) => s.championName === 'Ahri');
  assert.ok(ahriSplit);
  assert.equal(ahriSplit.confidence, 'estimated');
  assert.match(ahriSplit.summaryText, /スプリットプッシュ（推定）/);
});

test('buildFightVerification (SPEC 49): 14:00未満のイベントではスプリットプッシュ検知を出さず、14:00以降は従来どおり出すこと', () => {
  const frames: any[] = Array.from({ length: 16 }, (_, m) => ({
    timestamp: m * 60_000,
    participantFrames: {
      1: { position: { x: 4800, y: 10300 }, minionsKilled: 30 },
      2: { position: { x: 13800, y: 9500 }, minionsKilled: 50 + m * 8 }, // BOTで毎分+8CS（距離>4500）
      3: { position: { x: 7400, y: 7400 }, minionsKilled: 50 + m * 6 },
      6: { position: { x: 4900, y: 10400 }, minionsKilled: 30 },
      7: { position: { x: 13500, y: 2600 }, minionsKilled: 50 + m * 8 },
    },
    events: [],
  }));

  // 8:28（508秒）のヴォイドグラブ戦：14:00未満なので splitPushers は空になる
  frames[9].events = [
    { type: 'ELITE_MONSTER_KILL', monsterType: 'HORDE', killerId: 1, killerTeamId: 100, timestamp: 508_000, position: { x: 4800, y: 10300 } },
    { type: 'CHAMPION_KILL', killerId: 1, victimId: 6, timestamp: 510_000, position: { x: 4900, y: 10400 } },
  ];

  // 13:59（839秒）の分かれ目：14:00未満なので splitPushers は空になる
  frames[14].events = [
    { type: 'CHAMPION_KILL', killerId: 6, victimId: 1, timestamp: 839_000, position: { x: 4800, y: 10300 } },
  ];

  // 14:00（840秒）のドラゴン戦：14:00ちょうどなので splitPushers が検出される
  frames[15].events = [
    { type: 'ELITE_MONSTER_KILL', monsterType: 'DRAGON', killerId: 6, killerTeamId: 200, timestamp: 840_000, position: { x: 9800, y: 4400 } },
    { type: 'CHAMPION_KILL', killerId: 6, victimId: 1, timestamp: 842_000, position: { x: 9700, y: 4500 } },
  ];

  const report = buildFightVerification({
    match,
    timeline: { info: { participants: match.participants, frames } },
    puuid: 'my-puuid',
    turningPoints: [{ minuteStart: 13, minuteEnd: 14, rank: 1 }],
  });

  assert.ok(report);

  const grubFight = report.items.find((i) => i.kind === 'objective_fight' && i.title.includes('ヴォイドグラブ'));
  assert.ok(grubFight);
  assert.equal(grubFight.splitPushers.length, 0);

  const tpBefore14 = report.items.find((i) => i.kind === 'turning_point');
  assert.ok(tpBefore14);
  assert.equal(tpBefore14.splitPushers.length, 0);

  const dragonAt14 = report.items.find((i) => i.kind === 'objective_fight' && i.title.includes('ドラゴン'));
  assert.ok(dragonAt14);
  assert.ok(dragonAt14.splitPushers.length > 0);
});
