import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzePostgameJgMetrics } from '../postgameJgMetrics';
import type { fetchMatchDetails } from '../riot';

type MatchResult = Awaited<ReturnType<typeof fetchMatchDetails>>;

function makeParticipant(over: Partial<MatchResult['participants'][number]> = {}) {
  return {
    puuid: 'p1',
    summonerName: 'Player',
    championName: 'JarvanIV',
    teamId: 100,
    lane: 'JUNGLE',
    teamPosition: 'JUNGLE',
    win: true,
    kills: 5,
    deaths: 2,
    assists: 8,
    totalMinionsKilled: 30,
    neutralMinionsKilled: 140,
    visionScore: 30,
    damageDealtToChampions: 18000,
    goldEarned: 12000,
    champLevel: 14,
    timePlayed: 1800,
    ...over,
  } as MatchResult['participants'][number];
}

test('analyzePostgameJgMetrics - タイムライン欠損でもクラッシュせず安全に返す', () => {
  const match = {
    matchId: 'JP1_EMPTY',
    gameDuration: 1800,
    gameCreation: 1700000000000,
    gameStartTimestamp: 1700000000000,
    participants: [
      makeParticipant({ puuid: 'me', teamId: 100, championName: 'JarvanIV' }),
      makeParticipant({ puuid: 'ejg', teamId: 200, championName: 'LeeSin', win: false }),
    ],
  } as unknown as MatchResult;

  const res = analyzePostgameJgMetrics(match, null, 'me');
  assert.equal(res.isJungleMatch, true);
  assert.equal(res.myChampion, 'JarvanIV');
  assert.equal(res.enemyJgChampion, 'LeeSin');
  assert.equal(res.tenMinSnapshot, null);
  assert.equal(res.fifteenMinSnapshot, null);
  assert.deepEqual(res.history15m, []);
});

test('analyzePostgameJgMetrics - タイムライン10分/15分フレームからスナップショットを算出する', () => {
  const match = {
    matchId: 'JP1_OK',
    gameDuration: 1800,
    gameCreation: 1700000000000,
    gameStartTimestamp: 1700000000000,
    participants: [
      makeParticipant({ puuid: 'me', teamId: 100, championName: 'JarvanIV' }),
      makeParticipant({ puuid: 'ejg', teamId: 200, championName: 'LeeSin', win: false }),
    ],
  } as unknown as MatchResult;

  const makeFrame = (min: number, myGold: number, ejgGold: number, myJcs: number, ejgJcs: number) => ({
    timestamp: min * 60_000,
    participantFrames: {
      '1': { totalGold: myGold, minionsKilled: 5, jungleMinionsKilled: myJcs, xp: min * 500, level: Math.min(18, Math.max(1, min - 1)), position: { x: 5000, y: 5000 } },
      '2': { totalGold: ejgGold, minionsKilled: 4, jungleMinionsKilled: ejgJcs, xp: min * 450, level: Math.min(18, Math.max(1, min - 2)), position: { x: 9000, y: 9000 } },
    },
    events: [],
  });

  const timeline = {
    info: {
      frames: Array.from({ length: 16 }, (_, min) =>
        makeFrame(min, 500 + min * 420, 500 + min * 360, min * 6, min * 5),
      ),
    },
  };

  const res = analyzePostgameJgMetrics(match, timeline, 'me');
  assert.ok(res.tenMinSnapshot);
  assert.ok(res.fifteenMinSnapshot);
  assert.equal(res.history15m.length, 16);
  assert.ok((res.tenMinSnapshot?.diff.goldDiff ?? 0) > 0, '10分時点でゴールド優位');
  assert.ok((res.fifteenMinSnapshot?.diff.goldDiff ?? 0) > 0, '15分時点でゴールド優位');
});
