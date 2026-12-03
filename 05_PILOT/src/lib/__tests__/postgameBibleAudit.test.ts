import { test } from 'node:test';
import assert from 'node:assert/strict';
import { auditTacticalBible } from '../postgameBibleAudit';

const baseMatch = {
  matchId: 'JP1_D14_TEST',
  participants: [
    { participantId: 1, puuid: 'my-puuid', teamId: 100 },
    { participantId: 2, puuid: 'ally-puuid', teamId: 100 },
    { participantId: 6, puuid: 'enemy-puuid', teamId: 200 },
  ],
};

function makeTimeline(events: any[]) {
  return {
    info: {
      frames: [{ events }],
    },
  };
}

test('auditTacticalBible D14: monsterType=HORDEで味方が3体獲得するとpassed・獲得数3体になること', () => {
  // 1体目はkillerTeamIdのみ、2体目はkillerId（自分）のみ、3体目はkillerId（味方）のみで判定
  const timeline = makeTimeline([
    { type: 'ELITE_MONSTER_KILL', monsterType: 'HORDE', killerTeamId: 100, timestamp: 508_000 }, // 8:28
    { type: 'ELITE_MONSTER_KILL', monsterType: 'HORDE', killerId: 1, timestamp: 525_000 },       // 8:45
    { type: 'ELITE_MONSTER_KILL', monsterType: 'HORDE', killerId: 2, timestamp: 540_000 },       // 9:00
  ]);

  const report = auditTacticalBible(baseMatch, timeline, 'my-puuid', null);
  assert.ok(report);
  const d14 = report.items.find((i) => i.code === 'D14');
  assert.ok(d14);
  assert.equal(d14.status, 'passed');
  assert.equal(d14.scoreText, '獲得数: 3体');
});

test('auditTacticalBible D14: 1〜2体獲得はwarning、0体（敵獲得や誤フィールド）はmissedになること', () => {
  const partialTimeline = makeTimeline([
    { type: 'ELITE_MONSTER_KILL', monsterType: 'HORDE', killerId: 1, killerTeamId: 100, timestamp: 480_000 }, // 窓下限ちょうど
    { type: 'ELITE_MONSTER_KILL', monsterType: 'HORDE', killerId: 6, killerTeamId: 200, timestamp: 500_000 }, // 敵獲得
    { type: 'ELITE_MONSTER_KILL', monsterType: 'HORDE', killerId: 2, killerTeamId: 100, timestamp: 840_000 }, // 窓上限ちょうど
  ]);
  const partialReport = auditTacticalBible(baseMatch, partialTimeline, 'my-puuid', null);
  const d14Partial = partialReport?.items.find((i) => i.code === 'D14');
  assert.equal(d14Partial?.status, 'warning');
  assert.equal(d14Partial?.scoreText, '獲得数: 2体');

  const missedTimeline = makeTimeline([
    // monsterSubTypeのみ・窓外・敵獲得はカウントされない
    { type: 'ELITE_MONSTER_KILL', monsterSubType: 'HORDE', killerId: 1, killerTeamId: 100, timestamp: 510_000 },
    { type: 'ELITE_MONSTER_KILL', monsterType: 'HORDE', killerId: 1, killerTeamId: 100, timestamp: 479_000 },
    { type: 'ELITE_MONSTER_KILL', monsterType: 'HORDE', killerId: 1, killerTeamId: 100, timestamp: 841_000 },
    { type: 'ELITE_MONSTER_KILL', monsterType: 'HORDE', killerId: 6, killerTeamId: 200, timestamp: 520_000 },
  ]);
  const missedReport = auditTacticalBible(baseMatch, missedTimeline, 'my-puuid', null);
  const d14Missed = missedReport?.items.find((i) => i.code === 'D14');
  assert.equal(d14Missed?.status, 'missed');
  assert.equal(d14Missed?.scoreText, '獲得数: 0体');
});
