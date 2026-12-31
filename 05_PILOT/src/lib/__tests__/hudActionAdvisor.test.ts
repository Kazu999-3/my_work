import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeToRiotRole,
  normalizeToDisplayRole,
  normalizeToHudLane,
  isJungleRole,
} from '../roleNormalizer';
import {
  countDragonsByTeam,
  evaluateHudActionAdvice,
} from '../hudActionAdvisor';
import { HudSoundCooldownTracker } from '../hudSoundNotifier';
import { CONTROL_WARD_ITEM_ID } from '../seasonConstants';
import type { MacroPriorityReport } from '../lanePriorityCalculator';

function makePrioReport(statuses: Partial<Record<'TOP' | 'MID' | 'BOT', 'ally_prio' | 'enemy_prio' | 'even'>>): MacroPriorityReport {
  return {
    lanes: (['TOP', 'MID', 'BOT'] as const).map((lane) => ({
      lane,
      laneLabel: lane,
      allyChamp: 'Ally',
      enemyChamp: 'Enemy',
      allyLevel: 6,
      enemyLevel: 6,
      csDiff: 0,
      prio: statuses[lane] ?? 'even',
      spike: null,
      advice: '',
    })),
    overallAdvice: '',
    topSidePrio: statuses.TOP === 'ally_prio',
    botSidePrio: statuses.BOT === 'ally_prio',
  };
}

test('roleNormalizer: 全レイヤーの表記ゆれを統一正規化できる', () => {
  assert.equal(normalizeToRiotRole('JG'), 'JUNGLE');
  assert.equal(normalizeToRiotRole('adc'), 'BOTTOM');
  assert.equal(normalizeToRiotRole('SUP'), 'UTILITY');
  assert.equal(normalizeToDisplayRole('BOTTOM'), 'ADC');
  assert.equal(normalizeToDisplayRole('JUNGLE'), 'JG');
  assert.equal(normalizeToHudLane('UTILITY'), 'SUP');
  assert.equal(normalizeToHudLane('ADC'), 'BOT');
  assert.equal(isJungleRole('jg'), true);
  assert.equal(isJungleRole('MIDDLE'), false);
  assert.equal(normalizeToRiotRole('unknown'), null);
});

test('hudActionAdvisor: ドラ65秒前＋700G所持でオブジェクト前リコール通知が発火する', () => {
  const res = evaluateHudActionAdvice({
    gameTimeSec: 535,
    isDead: false,
    currentGold: 750,
    myLevel: 6,
    enemyJgLevel: 6,
    items: [CONTROL_WARD_ITEM_ID],
    dragonRemainingSec: 65,
    baronRemainingSec: null,
    allyDragonCount: 0,
    enemyDragonCount: 0,
    teamGoldDiff: 0,
    prioReport: makePrioReport({}),
  });

  assert.equal(res.recallAlert?.kind, 'objective_prep');
  assert.equal(res.recallAlert?.targetObjective, 'dragon');
  assert.match(res.recallAlert?.label ?? '', /ドラ前リコール/);
  assert.equal(res.primaryBanner?.id, 'obj_recall');
});

test('hudActionAdvisor: ドラ65秒前でも所持Gが少なくピンク所持済みなら通知しない', () => {
  const res = evaluateHudActionAdvice({
    gameTimeSec: 535,
    isDead: false,
    currentGold: 450,
    myLevel: 6,
    enemyJgLevel: 6,
    items: [CONTROL_WARD_ITEM_ID],
    dragonRemainingSec: 65,
    baronRemainingSec: null,
    allyDragonCount: 0,
    enemyDragonCount: 0,
    teamGoldDiff: 0,
    prioReport: makePrioReport({}),
  });

  assert.equal(res.recallAlert, null);
  assert.equal(res.primaryBanner, null);
});

test('hudActionAdvisor: ドラ65秒前で所持Gが少なくてもピンク未所持ならリコール通知が発火する', () => {
  const res = evaluateHudActionAdvice({
    gameTimeSec: 535,
    isDead: false,
    currentGold: 300,
    myLevel: 6,
    enemyJgLevel: 6,
    items: [],
    dragonRemainingSec: 65,
    baronRemainingSec: null,
    allyDragonCount: 0,
    enemyDragonCount: 0,
    teamGoldDiff: 0,
    prioReport: makePrioReport({}),
  });

  assert.equal(res.recallAlert?.kind, 'objective_prep');
  assert.match(res.recallAlert?.label ?? '', /ピンク未所持/);
});

test('hudActionAdvisor: 通常時は1,200G以上で買い物ライン通知（音声なし）が発火する', () => {
  const res = evaluateHudActionAdvice({
    gameTimeSec: 420,
    isDead: false,
    currentGold: 1250,
    myLevel: 6,
    enemyJgLevel: 6,
    items: [CONTROL_WARD_ITEM_ID],
    dragonRemainingSec: 180,
    baronRemainingSec: null,
    allyDragonCount: 0,
    enemyDragonCount: 0,
    teamGoldDiff: 0,
    prioReport: makePrioReport({}),
  });

  assert.equal(res.recallAlert?.kind, 'normal_gold');
  assert.equal(res.recallAlert?.voiceText, null);
  assert.equal(res.primaryBanner?.id, 'normal_recall');
});

test('hudActionAdvisor: ドラ1本目＋チーム-2,000G以下は単独でギブ推奨ブレーキが発火する', () => {
  const res = evaluateHudActionAdvice({
    gameTimeSec: 360,
    isDead: false,
    currentGold: 400,
    myLevel: 5,
    enemyJgLevel: 5,
    items: [],
    dragonRemainingSec: 30,
    baronRemainingSec: null,
    allyDragonCount: 0,
    enemyDragonCount: 0,
    teamGoldDiff: -2200,
    prioReport: makePrioReport({}),
  });

  assert.equal(res.objectiveGiveAlert?.severity, 'give');
  assert.match(res.objectiveGiveAlert?.oneLineText ?? '', /ギブ推奨/);
  assert.equal(res.primaryBanner?.id, 'obj_give');
});

test('hudActionAdvisor: 未消費1,000G＋敵JG Lv6先行の2条件でギブ推奨、1条件のみなら注意止まり', () => {
  const twoReasons = evaluateHudActionAdvice({
    gameTimeSec: 400,
    isDead: false,
    currentGold: 1100,
    myLevel: 5,
    enemyJgLevel: 6,
    items: [],
    dragonRemainingSec: 25,
    baronRemainingSec: null,
    allyDragonCount: 0,
    enemyDragonCount: 1,
    teamGoldDiff: -500,
    prioReport: makePrioReport({}),
  });
  assert.equal(twoReasons.objectiveGiveAlert?.severity, 'give');
  assert.equal(twoReasons.objectiveGiveAlert?.reasons.length, 2);

  const oneReason = evaluateHudActionAdvice({
    gameTimeSec: 400,
    isDead: false,
    currentGold: 400,
    myLevel: 5,
    enemyJgLevel: 6,
    items: [],
    dragonRemainingSec: 25,
    baronRemainingSec: null,
    allyDragonCount: 0,
    enemyDragonCount: 1,
    teamGoldDiff: 0,
    prioReport: makePrioReport({}),
  });
  assert.equal(oneReason.objectiveGiveAlert?.severity, 'caution');
  assert.equal(oneReason.objectiveGiveAlert?.voiceText, null);
});

test('hudActionAdvisor: ソウル戦・バロン時はギブ断定せず劣勢警告トーンへ切り替わる', () => {
  const soulGame = evaluateHudActionAdvice({
    gameTimeSec: 1350,
    isDead: false,
    currentGold: 1300,
    myLevel: 11,
    enemyJgLevel: 13,
    items: [],
    dragonRemainingSec: 20,
    baronRemainingSec: 180,
    allyDragonCount: 1,
    enemyDragonCount: 3,
    teamGoldDiff: -3000,
    prioReport: makePrioReport({ BOT: 'enemy_prio' }),
  });

  assert.equal(soulGame.objectiveGiveAlert?.isHighStakes, true);
  assert.equal(soulGame.objectiveGiveAlert?.severity, 'high_stakes_warn');
  assert.match(soulGame.objectiveGiveAlert?.headline ?? '', /劣勢警告/);
});

test('countDragonsByTeam: 味方・敵の通常ドラゴンのみ集計しエルダーは除外する', () => {
  const summary = countDragonsByTeam({
    myTeam: 'ORDER',
    allPlayers: [
      { summonerName: 'Kazuki#JP1', team: 'ORDER' },
      { summonerName: 'EnemyJg#JP1', team: 'CHAOS' },
    ],
    events: [
      { EventName: 'DragonKill', DragonType: 'Fire', KillerName: 'Kazuki' },
      { EventName: 'DragonKill', DragonType: 'Ocean', KillerName: 'EnemyJg#JP1' },
      { EventName: 'DragonKill', DragonType: 'Earth', KillerName: 'EnemyJg' },
      { EventName: 'DragonKill', DragonType: 'Elder', KillerName: 'EnemyJg' },
    ],
  });

  assert.deepEqual(summary, { allyDragons: 1, enemyDragons: 2 });
});

test('HudSoundCooldownTracker: クールダウン内の重複再生を抑制し経過後に再許可する', () => {
  const tracker = new HudSoundCooldownTracker(45);
  assert.equal(tracker.shouldTrigger('recall_obj_dragon_1', 1000), true);
  assert.equal(tracker.shouldTrigger('recall_obj_dragon_1', 20000), false);
  assert.equal(tracker.shouldTrigger('recall_obj_dragon_1', 46000), true);
  tracker.reset();
  assert.equal(tracker.shouldTrigger('recall_obj_dragon_1', 46500), true);
});
