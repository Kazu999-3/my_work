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

  test('空入力では null を返すこと', () => {
    assert.equal(verifyMatchTactics(null, null, myPuuid), null);
    assert.equal(verifyMatchTactics({}, {}, myPuuid), null);
  });
});
