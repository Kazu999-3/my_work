import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateObjectiveConversion,
  aggregateObjectiveConversions,
} from '../objectiveConversion';

test('calculateObjectiveConversion: キル関与後2分以内の自チームオブジェクト取得を接続成功として集計する', () => {
  const timeline = {
    info: {
      participants: [
        { participantId: 1, puuid: 'me-puuid' },
        { participantId: 6, puuid: 'enemy-puuid' },
      ],
      frames: [
        {
          events: [
            // 5:00 キル関与 -> 6:10 ドラゴン確保（70秒後: 成功）
            { type: 'CHAMPION_KILL', timestamp: 300_000, killerId: 1, victimId: 6, assistingParticipantIds: [] },
            { type: 'ELITE_MONSTER_KILL', timestamp: 370_000, killerId: 2, killerTeamId: 100, monsterType: 'DRAGON' },
            // 10:00 アシスト関与 -> 13:00 タワー破壊（180秒後: 2分超のため対象外）
            { type: 'CHAMPION_KILL', timestamp: 600_000, killerId: 2, victimId: 6, assistingParticipantIds: [1] },
            { type: 'BUILDING_KILL', timestamp: 780_000, buildingType: 'TOWER_BUILDING', teamId: 200 },
            // 15:00 敵チームのドラゴンは対象外
            { type: 'CHAMPION_KILL', timestamp: 900_000, killerId: 1, victimId: 6, assistingParticipantIds: [] },
            { type: 'ELITE_MONSTER_KILL', timestamp: 930_000, killerId: 6, killerTeamId: 200, monsterType: 'DRAGON' },
          ],
        },
      ],
    },
  };

  const res = calculateObjectiveConversion({ timelineData: timeline, targetPuuid: 'me-puuid' });
  assert.equal(res.totalKillInvolvements, 3);
  assert.equal(res.convertedCount, 1);
  assert.equal(res.conversionRate, 33);
  assert.equal(res.hits[0].objectiveLabel, 'ドラゴン');
  assert.equal(res.hits[0].delaySec, 70);
});

test('aggregateObjectiveConversions: 複数試合を合算できる', () => {
  const agg = aggregateObjectiveConversions([
    { totalKillInvolvements: 4, convertedCount: 2, conversionRate: 50, windowSec: 120, definition: '', hits: [] },
    { totalKillInvolvements: 6, convertedCount: 3, conversionRate: 50, windowSec: 120, definition: '', hits: [] },
  ]);
  assert.equal(agg.sampleMatches, 2);
  assert.equal(agg.totalKillInvolvements, 10);
  assert.equal(agg.convertedCount, 5);
  assert.equal(agg.conversionRate, 50);
});
