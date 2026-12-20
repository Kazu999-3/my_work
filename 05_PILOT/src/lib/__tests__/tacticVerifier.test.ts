import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { verifyMatchTactics } from '../tacticVerifier';

describe('Tactic Verifier Tests', () => {
  const myPuuid = 'puuid-me';

  function createTimeline(events: any[] = [], csAt10 = 70) {
    const frames = [];
    for (let m = 0; m <= 14; m++) {
      frames.push({
        timestamp: m * 60_000,
        participantFrames: {
          '2': {
            participantId: 2,
            minionsKilled: 0,
            jungleMinionsKilled: m === 10 ? csAt10 : m * 7,
          },
        },
        events: events.filter((e) => e.timestamp > (m - 1) * 60_000 && e.timestamp <= m * 60_000),
      });
    }
    return {
      info: {
        participants: [
          { participantId: 1, puuid: 'p1' },
          { participantId: 2, puuid: myPuuid },
        ],
        frames,
      },
    };
  }

  test('fetchMatchDetails() のフラットな MatchResult 形式でも正常に解析できること（422回帰テスト）', () => {
    const flatMatch = {
      matchId: 'JP1_617014052',
      gameDuration: 1500, // 25分
      participants: [
        { puuid: 'p1', teamId: 100, lane: 'TOP', championName: 'Yorick', win: false, visionScore: 10 },
        { puuid: myPuuid, teamId: 100, lane: 'JUNGLE', championName: 'Zyra', win: false, visionScore: 25 },
      ],
    };
    const timeline = createTimeline([
      { type: 'WARD_PLACED', creatorId: 2, timestamp: 120_000 },
    ], 81);

    const report = verifyMatchTactics(flatMatch, timeline, myPuuid);
    assert.ok(report);
    assert.equal(report.championName, 'Zyra');
    assert.equal(report.totalScore, 100);
    assert.equal(report.rating, 'PERFECT');
  });

  test('サポートロール（lane: UTILITY）は10分CS基準が免除されること', () => {
    const flatMatch = {
      matchId: 'JP1_617037216',
      gameDuration: 1200,
      participants: [
        { puuid: 'p1', teamId: 100, lane: 'TOP', championName: 'Ambessa', win: false, visionScore: 10 },
        { puuid: myPuuid, teamId: 100, lane: 'UTILITY', championName: 'Swain', win: false, visionScore: 30 },
      ],
    };
    const timeline = createTimeline([
      { type: 'WARD_PLACED', creatorId: 2, timestamp: 90_000 },
    ], 15);

    const report = verifyMatchTactics(flatMatch, timeline, myPuuid);
    assert.ok(report);
    const farmRule = report.rules.find((r) => r.id === 'farming_discipline');
    assert.ok(farmRule);
    assert.equal(farmRule.complied, true);
    assert.match(farmRule.evidence, /サポートロール/);
  });

  test('ジャングルロールでオブジェクト前の視界準備と勝ち側反対ファームが判定されること', () => {
    const flatMatch = {
      matchId: 'JP1_617099999',
      gameDuration: 1500,
      participants: [
        { puuid: 'p1', teamId: 200, lane: 'JUNGLE', championName: 'LeeSin', win: false, visionScore: 15 },
        { puuid: myPuuid, teamId: 100, lane: 'JUNGLE', championName: 'JarvanIV', win: true, visionScore: 30 },
      ],
    };

    const frames = [];
    for (let m = 0; m <= 16; m++) {
      frames.push({
        timestamp: m * 60_000,
        participantFrames: {
          '1': { participantId: 1, totalGold: m * 400, jungleMinionsKilled: m * 5, position: { x: 5000, y: 10000 } },
          '2': {
            participantId: 2,
            totalGold: m * 500,
            jungleMinionsKilled: m * 6,
            position: m === 14 ? { x: 4000, y: 11000 } : { x: 10000, y: 4000 }, // 14分のみTop側、15分以降はBot側
          },
        },
        events: m === 15 ? [
          { type: 'WARD_PLACED', creatorId: 2, timestamp: 14 * 60_000 + 30_000 }, // 30秒前ワード
          { type: 'ELITE_MONSTER_KILL', monsterType: 'DRAGON', timestamp: 15 * 60_000, position: { x: 9866, y: 4414 } }, // Bot側ドラゴン
        ] : (m === 2 ? [{ type: 'WARD_PLACED', creatorId: 2, timestamp: 120_000 }] : []),
      });
    }

    const timeline = {
      info: {
        participants: [
          { participantId: 1, puuid: 'p1' },
          { participantId: 2, puuid: myPuuid },
        ],
        frames,
      },
    };

    const report = verifyMatchTactics(flatMatch, timeline, myPuuid);
    assert.ok(report);
    const objRule = report.rules.find((r) => r.id === 'jg_objective_vision_prep');
    const winSideRule = report.rules.find((r) => r.id === 'jg_winning_side_discipline');
    assert.ok(objRule);
    assert.equal(objRule.complied, true);
    assert.ok(winSideRule);
    assert.equal(winSideRule.complied, true); // 反対側ファームは1分のみ（2分以下）
  });

  test('空入力では null を返すこと', () => {
    assert.equal(verifyMatchTactics(null, null, myPuuid), null);
    assert.equal(verifyMatchTactics({}, {}, myPuuid), null);
  });
});
