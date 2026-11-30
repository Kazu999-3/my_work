import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractKeyMatchupPoints,
  getEarlyJunglePlan,
  evaluateGankLanes,
  getEnemyJgAlertTiming,
  getMyBuildSummary,
  getRelatedIntelArticles,
  assignParticipantsToLanes,
} from '../../app/pregame/_pregame/pregameHelpers';

test('extractKeyMatchupPoints - extracts up to 3 priority items', () => {
  const points = extractKeyMatchupPoints('JarvanIV', 'LeeSin', '・Lv3タイマンは回避する\n・スカトル視界を先取する\n・味方寄りを待つ\n・4点目は無視');
  assert.equal(points.length, 3);
  assert.ok(points[0].includes('Lv3タイマン'));
  assert.ok(points[1].includes('スカトル視界'));
  assert.ok(points[2].includes('味方寄り'));
});

test('extractKeyMatchupPoints - fallback when empty', () => {
  const points = extractKeyMatchupPoints('NonExistent1', 'NonExistent2', '');
  assert.equal(points.length, 1);
  assert.ok(points[0].includes('対面固有の登録メモはありません'));
});

test('getEarlyJunglePlan - returns plan object with summary and steps', () => {
  const plan = getEarlyJunglePlan('JarvanIV', 'LeeSin', 195, 205);
  assert.ok(plan.planType);
  assert.ok(plan.badge);
  assert.ok(plan.summary);
  assert.ok(plan.steps.length >= 3);
});

test('evaluateGankLanes - safely stops and reports missing data notes without inventing logic', () => {
  const lanes = evaluateGankLanes([
    { lane: 'TOP', ally: 'Darius', enemy: 'Aatrox' },
    { lane: 'MID', ally: 'Ahri', enemy: 'Zed', enemyParticipant: { isTilted: true, consecutiveLosses: 3 } },
    { lane: 'BOT', ally: 'Jinx', enemy: 'Lucian' },
  ]);

  assert.equal(lanes.length, 3);
  // TOP: データ不足のため未判定
  assert.equal(lanes[0].status, 'データ不足（未判定）');
  assert.equal(lanes[0].statusColor, 'gray');
  assert.ok(lanes[0].missingDataNotes.length >= 3);

  // MID: 敵ティルト実測があるため「狙い目」
  assert.equal(lanes[1].status, '狙い目');
  assert.equal(lanes[1].statusColor, 'green');
  assert.ok(lanes[1].reason.includes('連敗中'));

  // BOT: データ不足のため未判定
  assert.equal(lanes[2].status, 'データ不足（未判定）');
});

test('getEnemyJgAlertTiming - retrieves alert spikes and key skills', () => {
  const alert = getEnemyJgAlertTiming('LeeSin');
  assert.ok(alert.spikes.length > 0);
  assert.ok(alert.invadeRisk);
  assert.ok(Array.isArray(alert.keySkills));
});

test('getMyBuildSummary - retrieves first core, runes, and skill order', () => {
  const build = getMyBuildSummary('JarvanIV');
  assert.ok(build.firstCore);
  assert.ok(build.runes);
  assert.ok(build.skillOrder);
});

test('assignParticipantsToLanes - properly separates ally and enemy roster', () => {
  const roster = [
    { champion: 'JarvanIV', isEnemy: false, isJungle: true },
    { champion: 'Darius', isEnemy: false, isJungle: false },
    { champion: 'Ahri', isEnemy: false, isJungle: false },
    { champion: 'Jinx', isEnemy: false, isJungle: false },
    { champion: 'Thresh', isEnemy: false, isJungle: false },
    { champion: 'LeeSin', isEnemy: true, isJungle: true },
    { champion: 'Aatrox', isEnemy: true, isJungle: false },
    { champion: 'Zed', isEnemy: true, isJungle: false },
    { champion: 'Lucian', isEnemy: true, isJungle: false },
    { champion: 'Nautilus', isEnemy: true, isJungle: false },
  ];

  const preferredRoles = {
    Darius: 'TOP',
    Ahri: 'MID',
    Jinx: 'BOT',
    Thresh: 'SUP',
    Aatrox: 'TOP',
    Zed: 'MID',
    Lucian: 'BOT',
    Nautilus: 'SUP',
  };

  const { ally, enemy } = assignParticipantsToLanes(roster, preferredRoles);
  assert.equal(ally.JG, 'JarvanIV');
  assert.equal(ally.TOP, 'Darius');
  assert.equal(ally.MID, 'Ahri');
  assert.equal(ally.BOT, 'Jinx');
  assert.equal(ally.SUP, 'Thresh');

  assert.equal(enemy.JG, 'LeeSin');
  assert.equal(enemy.TOP, 'Aatrox');
  assert.equal(enemy.MID, 'Zed');
  assert.equal(enemy.BOT, 'Lucian');
  assert.equal(enemy.SUP, 'Nautilus');
});
