import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  REVIEW_GROUNDING_THRESHOLDS,
  computeEarlyLaneDeathsBy15m,
  evaluateObjectiveContests,
  analyzeDeathGroundings,
  buildGroundingPromptSection,
  validateAndCleanPostGameReview,
} from '../coachReviewGrounding';
import { BARON_PIT_CENTER, DRAGON_PIT_CENTER } from '../mapCoordinates';

function makeParticipants() {
  const defs = [
    { participantId: 1, puuid: 'ally-top', teamId: 100, lane: 'TOP', championName: 'Aatrox' },
    { participantId: 2, puuid: 'ally-jg', teamId: 100, lane: 'JUNGLE', championName: 'JarvanIV' },
    { participantId: 3, puuid: 'ally-mid', teamId: 100, lane: 'MIDDLE', championName: 'Orianna' },
    { participantId: 4, puuid: 'ally-adc', teamId: 100, lane: 'BOTTOM', championName: 'Jinx' },
    { participantId: 5, puuid: 'ally-sup', teamId: 100, lane: 'UTILITY', championName: 'Thresh' },
    { participantId: 6, puuid: 'enemy-top', teamId: 200, lane: 'TOP', championName: 'Darius' },
    { participantId: 7, puuid: 'enemy-jg', teamId: 200, lane: 'JUNGLE', championName: 'MonkeyKing' },
    { participantId: 8, puuid: 'enemy-mid', teamId: 200, lane: 'MIDDLE', championName: 'Syndra' },
    { participantId: 9, puuid: 'enemy-adc', teamId: 200, lane: 'BOTTOM', championName: 'Caitlyn' },
    { participantId: 10, puuid: 'enemy-sup', teamId: 200, lane: 'UTILITY', championName: 'Lux' },
  ];
  return {
    matchParticipants: defs,
    timelineParticipants: defs.map((d) => ({ participantId: d.participantId, puuid: d.puuid })),
  };
}

describe('Pilot SPEC 57: coachReviewGrounding 回帰テスト', () => {
  it('フィクスチャ1（12/16ジャーヴァン戦）: TOP-1668G・MID-1333G・15分味方12デスでグラブ/ドラゴン/ヘラルドが「争えなかった」になり責任表現が除去されること', () => {
    const { matchParticipants, timelineParticipants } = makeParticipants();

    // 0分〜15分のフレームを構築
    const frames: any[] = Array.from({ length: 16 }, (_, m) => ({
      timestamp: m * 60_000,
      participantFrames: {
        1: { totalGold: 3000, position: { x: 1500, y: 13000 } },
        2: { totalGold: 3200, position: { x: 4800, y: 10200 } },
        3: { totalGold: 3000, position: { x: 7500, y: 7500 } },
        4: { totalGold: 3000, position: { x: 13000, y: 2000 } },
        5: { totalGold: 2000, position: { x: 13000, y: 2200 } },
        6: { totalGold: 3000 + 1668, position: { x: BARON_PIT_CENTER.x + 200, y: BARON_PIT_CENTER.y } },
        7: { totalGold: 3500, position: { x: BARON_PIT_CENTER.x, y: BARON_PIT_CENTER.y } },
        8: { totalGold: 3000 + 1333, position: { x: BARON_PIT_CENTER.x - 200, y: BARON_PIT_CENTER.y } },
        9: { totalGold: 3200, position: { x: 13000, y: 2000 } },
        10: { totalGold: 2200, position: { x: 13000, y: 2200 } },
      },
      events: [],
    }));

    // 15分までに味方12デス (TOP 4 / JG 2 / MID 3 / ADC 2 / SUP 1)
    const earlyDeathVictims = [1, 1, 1, 1, 2, 2, 3, 3, 3, 4, 4, 5];
    earlyDeathVictims.forEach((vId, idx) => {
      const m = Math.min(14, idx + 2);
      frames[m].events.push({
        type: 'CHAMPION_KILL',
        timestamp: m * 60_000 + 10_000,
        killerId: 7,
        victimId: vId,
      });
    });

    // 6:20 グラブ（敵獲得）: 直前60秒以内に味方デスあり＋TOP/MID合計-3001G＋ピット味方1 vs 敵3
    frames[7].events.push({
      type: 'CHAMPION_KILL',
      timestamp: 6 * 60_000 + 5_000,
      killerId: 6,
      victimId: 1,
    });
    frames[7].events.push({
      type: 'ELITE_MONSTER_KILL',
      timestamp: 6 * 60_000 + 20_000,
      monsterType: 'HORDE',
      killerTeamId: 200,
    });

    // 10:15 ドラゴン（敵獲得）: 直前60秒以内に味方2デス
    frames[10].participantFrames[9].position = { x: DRAGON_PIT_CENTER.x, y: DRAGON_PIT_CENTER.y };
    frames[10].participantFrames[10].position = { x: DRAGON_PIT_CENTER.x + 200, y: DRAGON_PIT_CENTER.y };
    frames[11].events.push(
      { type: 'CHAMPION_KILL', timestamp: 9 * 60_000 + 40_000, killerId: 9, victimId: 4 },
      { type: 'CHAMPION_KILL', timestamp: 9 * 60_000 + 50_000, killerId: 10, victimId: 5 },
      {
        type: 'ELITE_MONSTER_KILL',
        timestamp: 10 * 60_000 + 15_000,
        monsterType: 'DRAGON',
        killerTeamId: 200,
      },
    );

    // 14:20 ヘラルド（敵獲得）: TOP-1668G + MID-1333G = -3001G
    frames[15].events.push({
      type: 'ELITE_MONSTER_KILL',
      timestamp: 14 * 60_000 + 20_000,
      monsterType: 'RIFTHERALD',
      killerTeamId: 200,
    });

    const earlyDeaths = computeEarlyLaneDeathsBy15m(frames, matchParticipants, timelineParticipants, 100);
    // earlyDeathVictims(12件) + グラブ前1件 + ドラゴン前2件 = 15件（15分以内）
    assert.ok(earlyDeaths.total >= 12);
    assert.ok(earlyDeaths.byLane.TOP >= 4);
    assert.ok(earlyDeaths.byLane.MID >= 3);

    const contests = evaluateObjectiveContests({
      frames,
      matchParticipants,
      timelineParticipants,
      myTeamId: 100,
    });

    assert.equal(contests.length, 3);
    for (const c of contests) {
      assert.equal(c.verdict, '争えなかった', `${c.objectiveName} は争えなかった判定になるべき`);
      assert.ok(c.reasonWithNumbers.includes('近接レーン'), '根拠数値が含まれるべき');
    }
    const herald = contests.find((c) => c.monsterType === 'RIFTHERALD')!;
    assert.equal(herald.nearbyLaneGoldDiffSum, -3001);

    const promptBlock = buildGroundingPromptSection({
      earlyLaneDeaths15m: earlyDeaths,
      objectiveContests: contests,
      deathGroundings: [],
    });
    assert.ok(promptBlock.includes('争えなかったオブジェクトの免責'));
    assert.ok(promptBlock.includes('-3,001G'));

    // 生成後バリデーションで矛盾表現を除去できること
    const validation = validateAndCleanPostGameReview({
      advice:
        '序盤のグラブとヘラルドでは視界不足が致命的でした。ドラゴンの位置取りが悪くセットアップ不足でした。一方でTOP-1668Gの不利な時間帯はファームに徹するべきでした。',
      rootCauses: ['グラブ前の視界不足', '他レーン大幅不利(-3001G)'],
      actionItems: [
        { action: 'ヘラルド前に視界確保を徹底する', why: 'オブジェクトを奪われないため' },
        { action: '不利時は反対側でファームする', why: '無理なファイトを避けるため' },
      ],
      objectiveContests: contests,
      deathGroundings: [],
    });

    assert.equal(validation.isValid, false);
    assert.ok(validation.violations.some((v) => v.code === 'UNCONTESTABLE_BLAME'));
    assert.ok(!validation.cleanedAdvice.includes('視界不足が致命的'));
    assert.ok(!validation.cleanedAdvice.includes('セットアップ不足'));
    assert.ok(validation.cleanedAdvice.includes('TOP-1668G'));
    assert.equal(validation.cleanedRootCauses.length, 1);
    assert.equal(validation.cleanedActionItems.length, 1);
  });

  it('フィクスチャ2（12/17ザイラ戦）: 8:16ウーコンのソロキル・7:23帰還購入記録を明示し、HP管理助言と複数人表現を除去すること', () => {
    const pidToChamp = new Map<number, string>([
      [2, 'Zyra'],
      [7, 'MonkeyKing'],
      [8, 'Syndra'],
    ]);

    const frames: any[] = Array.from({ length: 10 }, (_, m) => ({
      timestamp: m * 60_000,
      participantFrames: {
        2: {
          championStats: { health: 950, healthMax: 1000 }, // 8:00スナップショットはHP 95%
        },
      },
      events: [],
    }));

    // 8:16 デス（ウーコンのソロキル、assistingParticipantIds 空）
    frames[9].events.push({
      type: 'CHAMPION_KILL',
      timestamp: 8 * 60_000 + 16_000,
      killerId: 7,
      victimId: 2,
      assistingParticipantIds: [],
    });

    // 直前 7:23 に帰還購入記録
    const timelineItemEvents = [
      {
        type: 'ITEM_PURCHASED',
        timestamp: 7 * 60_000 + 23_000,
        participantId: 2,
        itemId: 3157, // ゾーニャの砂時計
      },
    ];

    const deathGroundings = analyzeDeathGroundings({
      frames,
      myParticipantId: 2,
      participantIdToChampion: pidToChamp,
      timelineItemEvents,
    });

    assert.equal(deathGroundings.length, 1);
    const d = deathGroundings[0];
    assert.equal(d.timeLabel, '8:16');
    assert.equal(d.isSoloKill, true);
    assert.equal(d.involvedEnemyCount, 1);
    assert.equal(d.hpFreshnessSec, 16);
    assert.equal(d.myHpPct, 95);
    assert.equal(d.hpStatus, 'HIGH');
    assert.equal(d.recentPurchases.length, 1);
    assert.equal(d.recentPurchases[0].timeLabel, '7:23');
    assert.ok(d.summaryLine.includes('ソロキル(関与1人: MonkeyKing)'));
    assert.ok(d.summaryLine.includes('16秒前の8:00スナップショット'));
    assert.ok(d.summaryLine.includes('7:23'));

    // 生成後バリデーション: HP管理助言や複数人表現を除去
    const validation = validateAndCleanPostGameReview({
      advice:
        '8:16のデスではHPを最大維持できておらず倒されました。また8:16は複数人に囲まれてしまいました。直前7:23に帰還購入していたためスキルの当て合いが課題でした。',
      rootCauses: ['低HPでのファイト', '1v1判断ミス'],
      actionItems: [
        { action: 'HP管理を徹底する', why: 'HPが低い状態で戦わないため' },
        { action: 'ウーコンのE射程外から牽制する', why: '1v1で先手を取られないため' },
      ],
      objectiveContests: [],
      deathGroundings,
    });

    assert.equal(validation.isValid, false);
    assert.ok(validation.violations.some((v) => v.code === 'UNGROUNDED_HP_ADVICE'));
    assert.ok(validation.violations.some((v) => v.code === 'SOLO_AS_MULTI'));
    assert.ok(!validation.cleanedAdvice.includes('HPを最大維持'));
    assert.ok(!validation.cleanedAdvice.includes('複数人に囲まれて'));
    assert.ok(validation.cleanedAdvice.includes('7:23に帰還購入'));
    assert.equal(validation.cleanedActionItems.length, 1);
  });

  it('スナップショット後に帰還購入を挟んだデスは「HP不明（UNKNOWN_RECALLED）」になること', () => {
    const pidToChamp = new Map<number, string>([
      [2, 'Zyra'],
      [7, 'MonkeyKing'],
    ]);
    const frames: any[] = Array.from({ length: 10 }, (_, m) => ({
      timestamp: m * 60_000,
      participantFrames: {
        2: { championStats: { health: 300, healthMax: 1000 } }, // 8:00時点では30%だった
      },
      events: [],
    }));
    // 8:05 帰還購入 → 8:16 デス
    frames[9].events.push({
      type: 'CHAMPION_KILL',
      timestamp: 8 * 60_000 + 16_000,
      killerId: 7,
      victimId: 2,
      assistingParticipantIds: [],
    });
    const timelineItemEvents = [
      { type: 'ITEM_PURCHASED', timestamp: 8 * 60_000 + 5_000, participantId: 2, itemId: 3111 },
    ];

    const res = analyzeDeathGroundings({
      frames,
      myParticipantId: 2,
      participantIdToChampion: pidToChamp,
      timelineItemEvents,
    });

    assert.equal(res[0].recalledAfterSnapshot, true);
    assert.equal(res[0].myHpPct, null);
    assert.equal(res[0].hpStatus, 'UNKNOWN_RECALLED');
    assert.ok(res[0].summaryLine.includes('直前HP: 不明'));
  });

  it('交換妥当・争えたの判定が閾値通りに決定的計算されること', () => {
    const { matchParticipants, timelineParticipants } = makeParticipants();
    const frames: any[] = Array.from({ length: 10 }, (_, m) => ({
      timestamp: m * 60_000,
      participantFrames: {
        1: { totalGold: 3000, position: { x: 2000, y: 12000 } },
        2: { totalGold: 3200, position: { x: DRAGON_PIT_CENTER.x, y: DRAGON_PIT_CENTER.y } },
        3: { totalGold: 3200, position: { x: DRAGON_PIT_CENTER.x + 100, y: DRAGON_PIT_CENTER.y } },
        4: { totalGold: 3500, position: { x: DRAGON_PIT_CENTER.x + 200, y: DRAGON_PIT_CENTER.y } },
        5: { totalGold: 2200, position: { x: 12000, y: 2000 } },
        6: { totalGold: 3000, position: { x: 2000, y: 12000 } },
        7: { totalGold: 3000, position: { x: DRAGON_PIT_CENTER.x, y: DRAGON_PIT_CENTER.y } },
        8: { totalGold: 3000, position: { x: DRAGON_PIT_CENTER.x - 100, y: DRAGON_PIT_CENTER.y } },
        9: { totalGold: 3000, position: { x: DRAGON_PIT_CENTER.x - 200, y: DRAGON_PIT_CENTER.y } },
        10: { totalGold: 2200, position: { x: 12000, y: 2000 } },
      },
      events: [],
    }));

    // 6:10 敵ドラゴン、直後 6:40 味方グラブ → 交換妥当
    frames[7].events.push(
      { type: 'ELITE_MONSTER_KILL', timestamp: 6 * 60_000 + 10_000, monsterType: 'DRAGON', killerTeamId: 200 },
      { type: 'ELITE_MONSTER_KILL', timestamp: 6 * 60_000 + 40_000, monsterType: 'HORDE', killerTeamId: 100 },
    );
    // 9:10 敵ドラゴン（交換なし・近接レーンリード+700G・ピット3vs3・デス0） → 争えた
    frames[9].events.push({
      type: 'ELITE_MONSTER_KILL',
      timestamp: 9 * 60_000 + 10_000,
      monsterType: 'DRAGON',
      killerTeamId: 200,
    });

    const contests = evaluateObjectiveContests({
      frames,
      matchParticipants,
      timelineParticipants,
      myTeamId: 100,
    });

    const firstDragon = contests.find((c) => c.min === 6 && c.monsterType === 'DRAGON')!;
    assert.equal(firstDragon.verdict, '交換妥当');
    assert.ok(firstDragon.tradeObjective?.includes('ヴォイドグラブ'));

    const secondDragon = contests.find((c) => c.min === 9 && c.monsterType === 'DRAGON')!;
    assert.equal(secondDragon.verdict, '争えた');
    assert.equal(REVIEW_GROUNDING_THRESHOLDS.HIGH_HP_PCT, 70);
  });

  it('交換の二重カウント防止: 16:35味方タワーは最も近い16:59ドラゴン(24秒差)にのみ割り当てられ、16:06ヘラルド(29秒差)は近接レーン-4082Gで「争えなかった」になること', () => {
    const { matchParticipants, timelineParticipants } = makeParticipants();
    const frames: any[] = Array.from({ length: 18 }, (_, m) => ({
      timestamp: m * 60_000,
      participantFrames: {
        1: { totalGold: 4000, position: { x: 2000, y: 12000 } },
        2: { totalGold: 4200, position: { x: 5000, y: 5000 } },
        3: { totalGold: 4000, position: { x: 7500, y: 7500 } },
        4: { totalGold: 5000, position: { x: 13000, y: 2000 } },
        5: { totalGold: 3000, position: { x: 13000, y: 2200 } },
        // TOP -2500G, MID -1582G -> 合計 -4082G
        6: { totalGold: 6500, position: { x: BARON_PIT_CENTER.x, y: BARON_PIT_CENTER.y } },
        7: { totalGold: 5000, position: { x: BARON_PIT_CENTER.x + 100, y: BARON_PIT_CENTER.y } },
        8: { totalGold: 5582, position: { x: BARON_PIT_CENTER.x - 100, y: BARON_PIT_CENTER.y } },
        9: { totalGold: 5000, position: { x: DRAGON_PIT_CENTER.x, y: DRAGON_PIT_CENTER.y } },
        10: { totalGold: 3000, position: { x: DRAGON_PIT_CENTER.x + 100, y: DRAGON_PIT_CENTER.y } },
      },
      events: [],
    }));

    // 16:06 敵ヘラルド (16:35まで29秒)
    // 16:35 味方による敵タワー破壊 (BUILDING_KILL teamId=200)
    // 16:59 敵ドラゴン (16:35から24秒)
    frames[17].events.push(
      { type: 'ELITE_MONSTER_KILL', timestamp: 16 * 60_000 + 6_000, monsterType: 'RIFTHERALD', killerTeamId: 200 },
      { type: 'BUILDING_KILL', timestamp: 16 * 60_000 + 35_000, buildingType: 'TOWER_BUILDING', teamId: 200 },
      { type: 'ELITE_MONSTER_KILL', timestamp: 16 * 60_000 + 59_000, monsterType: 'DRAGON', killerTeamId: 200 },
    );

    const contests = evaluateObjectiveContests({
      frames,
      matchParticipants,
      timelineParticipants,
      myTeamId: 100,
    });

    const herald = contests.find((c) => c.monsterType === 'RIFTHERALD')!;
    const dragon = contests.find((c) => c.monsterType === 'DRAGON')!;

    assert.equal(dragon.verdict, '交換妥当');
    assert.ok(dragon.tradeObjective?.includes('16:35'));
    assert.equal(herald.tradeObjective, null);
    assert.equal(herald.nearbyLaneGoldDiffSum, -4082);
    assert.equal(herald.verdict, '争えなかった');
  });

  it('数値根拠のない評価語（テンポ・最適・重要・慎重等）を検出し、定量根拠付き表現や見出し行は保持すること', () => {
    const validation = validateAndCleanPostGameReview({
      advice: [
        '【勝因・テンポの分析】',
        'CS/min 8.1（JG基準5.5〜6.5）を記録しファームテンポは優れていました。',
        '4分2秒にキルしてテンポを掴みました。',
        'もっと楽に勝つためには、序盤のゴールド差を縮めるテンポ管理が必要でした。',
        '2ndコアのシャドウフレイム遅延（21:29）を解消し、貫通ビルドへの移行が最適でした。',
        '敵耐久装備3個に対し35:15にクリプトブルーム（魔法防御貫通30%）を購入した判断は有効でした。',
        '位置取りを慎重に行うことが重要でした。',
      ].join('\n'),
      rootCauses: ['テンポ管理の失敗', '15分対面ゴールド差 -560G'],
      actionItems: [
        { action: '2ndコア遅延を防ぐためテンポを維持する', why: 'ファーム効率を落とさないため' },
        { action: '8:16のような1v1インベード被弾を防ぐ', why: '青バフ周辺の視界とスキル温存でデスを減らすため' },
      ],
      objectiveContests: [],
      deathGroundings: [],
    });

    assert.equal(validation.isValid, false);
    const evalViolations = validation.violations.filter((v) => v.code === 'UNGROUNDED_EVALUATION');
    assert.equal(evalViolations.length, 6);

    assert.ok(validation.cleanedAdvice.includes('【勝因・テンポの分析】'));
    assert.ok(validation.cleanedAdvice.includes('CS/min 8.1'));
    assert.ok(validation.cleanedAdvice.includes('魔法防御貫通30%'));
    assert.ok(!validation.cleanedAdvice.includes('テンポを掴みました'));
    assert.ok(!validation.cleanedAdvice.includes('テンポ管理が必要でした'));
    assert.ok(!validation.cleanedAdvice.includes('移行が最適でした'));
    assert.ok(!validation.cleanedAdvice.includes('慎重に行うことが重要でした'));

    assert.deepEqual(validation.cleanedRootCauses, ['15分対面ゴールド差 -560G']);
    assert.equal(validation.cleanedActionItems.length, 1);
    assert.ok(validation.cleanedActionItems[0].action.includes('8:16'));
  });
});
