import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  extractEarlyJungleRoute,
  auditObjectivePrep,
  summarizeRecurringHabits,
} from '../coachTimelineAudit';
import { getModernFallbackPhasesByLane } from '../matchupBlueprintSynthesizer';

describe('coachTimelineAudit & blueprint', () => {
  it('extractEarlyJungleRoute: 1分〜4分フレームから開始サイド・3分位置・4分CSを復元する', () => {
    const frames = [
      {},
      { participantFrames: { '1': { position: { x: 7760, y: 4020 }, jungleMinionsKilled: 0 } } }, // Blue側赤バフ
      {},
      { participantFrames: { '1': { position: { x: 4500, y: 10200 }, jungleMinionsKilled: 16 } } }, // トップ側リバー
      { participantFrames: { '1': { position: { x: 4600, y: 9800 }, jungleMinionsKilled: 24 } } },
    ];
    const res = extractEarlyJungleRoute(frames, 1, 100);
    assert.ok(res);
    assert.equal(res.startSide, '自陣赤側');
    assert.equal(res.minute3Location, 'トップ側リバー・スカトル周辺');
    assert.equal(res.jungleCsAt4Min, 24);
  });

  it('auditObjectivePrep: 60秒前フレームの未消費ゴールド過多と低HPを検知する', () => {
    const frames = [
      {},
      {},
      {},
      {},
      {
        participantFrames: {
          '1': { currentGold: 1650, championStats: { health: 900, healthMax: 1000 } },
        },
        events: [],
      },
      {
        participantFrames: {
          '1': { currentGold: 1700, championStats: { health: 400, healthMax: 1000 } },
        },
        events: [{ type: 'ELITE_MONSTER_KILL', monsterType: 'DRAGON', killerTeamId: 200, timestamp: 320000 }],
      },
    ];
    const events = auditObjectivePrep(frames, 1, 100);
    assert.equal(events.length, 1);
    assert.equal(events[0].objectiveName, 'ドラゴン');
    assert.equal(events[0].killerTeam, '敵');
    assert.match(events[0].warning || '', /1,650G未消費/);
  });

  it('summarizeRecurringHabits: 直近試合から2回以上反復する課題を抽出する', () => {
    const summary = summarizeRecurringHabits([
      { win: false, weaknesses: ['デス数 8 (要改善)', 'Vision/min 0.45 (目標: 0.8以上)'] },
      { win: true, weaknesses: ['Vision/min 0.52 (目標: 0.8以上)'] },
      { win: false, weaknesses: ['デス数 7 (要改善)', 'CS/min 4.5 (目標: 5以上)'] },
    ]);
    assert.ok(summary);
    assert.equal(summary.sampleCount, 3);
    assert.equal(summary.topWeaknesses.length, 2);
  });

  it('getModernFallbackPhasesByLane: JGフォールバックに旧リーシュ前提文言が含まれないこと', () => {
    const phases = getModernFallbackPhasesByLane('JUNGLE');
    assert.equal(phases.length, 3);
    const joined = phases.map((p) => `${p.title} ${p.action}`).join('\n');
    assert.equal(joined.includes('リーシュを受けて'), false);
    assert.match(joined, /リーシュ不要/);
  });
});
