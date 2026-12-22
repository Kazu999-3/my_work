import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  REVIEW_GROUNDING_THRESHOLDS,
  computeEarlyLaneDeathsBy15m,
  evaluateObjectiveContests,
  analyzeDeathGroundings,
  summarizeDeathQuality,
  buildGroundingPromptSection,
  validateAndCleanPostGameReview,
  evaluateConsecutiveDeathChains,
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

  it('フィクスチャ4（12/18 23:20 ザイラJG戦 21/10/17 勝利）: デス総数10だけで要改善と断定せず、孤立1・連続デス2・直後オブジェクト喪失の質で判定し、総数だけの断定を差し戻すこと', () => {
    const { matchParticipants, timelineParticipants } = makeParticipants();
    const pIdToChamp = new Map<number, string>(matchParticipants.map((p) => [p.participantId, p.championName]));

    // 10デスのタイムスタンプ（17:19 -> 18:35 -> 19:57 が150秒以内の連続デス、27:08 の直後にタワー5本+インヒビター喪失）
    const deathTimestamps = [
      4 * 60_000 + 10_000,   // 4:10 交戦圏内
      8 * 60_000 + 20_000,   // 8:20 孤立デス
      12 * 60_000 + 5_000,   // 12:05 交戦圏内
      17 * 60_000 + 19_000,  // 17:19 交戦圏内
      18 * 60_000 + 35_000,  // 18:35 連続デス1 (+76秒) 交戦圏内
      19 * 60_000 + 57_000,  // 19:57 連続デス2 (+82秒) 交戦圏内
      23 * 60_000 + 15_000,  // 23:15 交戦圏内
      27 * 60_000 + 8_000,   // 27:08 交戦圏内 → 直後にタワー5本+インヒビター喪失
      31 * 60_000 + 40_000,  // 31:40 交戦圏内
      35 * 60_000 + 10_000,  // 35:10 交戦圏内
    ];

    const frames: any[] = Array.from({ length: 37 }, (_, m) => {
      const isIsolatedFrame = m === 8;
      // 12:05 は最寄り味方距離 2800（2500超・3000未満）に配置し、深層分析(ISOLATED>=3000)と一致して交戦圏内扱いになることを検証
      const isFarButInFightFrame = m === 12;
      return {
        timestamp: m * 60_000,
        participantFrames: {
          1: { totalGold: 5000, position: isIsolatedFrame ? { x: 1000, y: 14000 } : isFarButInFightFrame ? { x: 9800, y: 7000 } : { x: 7200, y: 7200 }, championStats: { health: 1500, healthMax: 2000 } },
          2: { totalGold: 6000, position: { x: 7000, y: 7000 }, championStats: { health: 1200, healthMax: 1500 } },
          3: { totalGold: 5500, position: isIsolatedFrame ? { x: 1000, y: 14000 } : isFarButInFightFrame ? { x: 10500, y: 7000 } : { x: 7300, y: 7300 }, championStats: { health: 1400, healthMax: 1800 } },
          4: { totalGold: 5500, position: isIsolatedFrame ? { x: 13000, y: 1000 } : isFarButInFightFrame ? { x: 11000, y: 7000 } : { x: 7400, y: 7400 }, championStats: { health: 1400, healthMax: 1800 } },
          5: { totalGold: 4500, position: isIsolatedFrame ? { x: 13000, y: 1000 } : isFarButInFightFrame ? { x: 11500, y: 7000 } : { x: 7500, y: 7500 }, championStats: { health: 1400, healthMax: 1800 } },
          6: { totalGold: 5000, position: { x: 7000, y: 7000 } },
          7: { totalGold: 5200, position: { x: 7000, y: 7000 } },
          8: { totalGold: 5100, position: { x: 7000, y: 7000 } },
          9: { totalGold: 5300, position: { x: 7000, y: 7000 } },
          10: { totalGold: 4400, position: { x: 7000, y: 7000 } },
        },
        events: [] as any[],
      };
    });

    for (const ts of deathTimestamps) {
      const m = Math.floor(ts / 60_000);
      frames[m].events.push({
        type: 'CHAMPION_KILL',
        timestamp: ts,
        killerId: 7,
        victimId: 2,
        assistingParticipantIds: [8],
        position: { x: 7000, y: 7000 },
      });
    }

    // 27:08 デスの直後90秒以内（27:30〜28:20）にタワー5本 + インヒビター1本喪失
    const lossBase = 27 * 60_000 + 8_000;
    for (let i = 1; i <= 5; i++) {
      frames[27].events.push({
        type: 'BUILDING_KILL',
        timestamp: lossBase + i * 10_000,
        teamId: 100,
        buildingType: 'TOWER_BUILDING',
      });
    }
    frames[28].events.push({
      type: 'BUILDING_KILL',
      timestamp: lossBase + 60_000,
      teamId: 100,
      buildingType: 'INHIBITOR_BUILDING',
    });

    const deathGroundings = analyzeDeathGroundings({
      frames,
      myParticipantId: 2,
      participantIdToChampion: pIdToChamp,
      timelineItemEvents: [],
    });
    const quality = summarizeDeathQuality({
      frames,
      myParticipantId: 2,
      myTeamId: 100,
      deathGroundings,
    });

    assert.equal(quality.totalDeaths, 10);
    assert.equal(quality.isolatedDeaths, 1);
    assert.equal(quality.inFightDeaths, 9);
    assert.equal(quality.consecutiveDeaths150s, 1);
    assert.equal(quality.consecutiveDeathSeverityCounts.severe, 0);
    assert.equal(quality.consecutiveDeathSeverityCounts.moderate, 1);
    assert.equal(quality.consecutiveDeathSeverityCounts.reference, 0);
    assert.equal(quality.objectiveLossesAfterDeath90s, 1);
    assert.equal(quality.soloKillDeaths, 0);
    assert.ok(quality.summaryLine.includes('孤立デス1回'));
    assert.ok(quality.summaryLine.includes('150秒以内連続デス1回(深刻0組・中1組)'));
    assert.ok(quality.summaryLine.includes('直後90秒以内オブジェクト喪失1件'));

    const promptSection = buildGroundingPromptSection({
      earlyLaneDeaths15m: { total: 2, byLane: { TOP: 1, JG: 0, MID: 1, ADC: 0, SUP: 0 }, summaryLine: '15分まで2デス' },
      objectiveContests: [],
      deathGroundings,
      deathQualitySummary: quality,
    });
    assert.ok(promptSection.includes('【デスの質サマリー（決定的判定）】'));
    assert.ok(promptSection.includes('デス総数だけの弱点断定禁止'));

    const validation = validateAndCleanPostGameReview({
      advice: [
        '弱点はデス数10（要改善）です。',
        '17:19→18:35→19:57の150秒以内連続デス2回と、27:08のデス直後にタワー5本+インヒビターを失った場面が改善点です。',
      ].join('\n'),
      rootCauses: ['デス数10（要改善）', '17:19〜19:57の連続デス2回と27:08の直後オブジェクト喪失'],
      actionItems: [
        { action: 'デス数10（要改善）を減らす', why: 'デスが多いため' },
        { action: 'デス復帰後150秒以内の再交戦を控える', why: '連続デス2回と27:08の直後オブジェクト喪失を防ぐため' },
      ],
      weaknesses: ['デス数 10 (要改善)', 'デスの質 (孤立1回・連続デス2回・直後喪失1回)'],
      objectiveContests: [],
      deathGroundings,
    });

    assert.equal(validation.isValid, false);
    assert.ok(validation.violations.some((v) => v.code === 'DEATH_COUNT_ONLY_BLAME'));
    assert.ok(!validation.cleanedAdvice.includes('弱点はデス数10（要改善）'));
    assert.ok(validation.cleanedAdvice.includes('150秒以内連続デス2回'));
    assert.deepEqual(validation.cleanedRootCauses, ['17:19〜19:57の連続デス2回と27:08の直後オブジェクト喪失']);
    assert.equal(validation.cleanedActionItems.length, 1);
    assert.deepEqual(validation.cleanedWeaknesses, ['デスの質 (孤立1回・連続デス2回・直後喪失1回)']);
  });

  it('分の早い時刻にデスし、その後味方が離れるケース: イベント所属フレームではなくデス時刻に最も近いフレームで孤立判定すること', () => {
    const { matchParticipants, timelineParticipants } = makeParticipants();
    const pIdToChamp = new Map<number, string>(matchParticipants.map((p) => [p.participantId, p.championName]));

    // 10:05 にデス（frames[11] 所属だが、最近接は 5秒差の frames[10]）
    // 15:02 にデス（最近接は 2秒差の frames[15]、最寄り味方距離 4200 >= 3000 で孤立）
    const death1Ts = 10 * 60_000 + 5_000; // 10:05
    const death2Ts = 15 * 60_000 + 2_000; // 15:02

    const frames: any[] = Array.from({ length: 17 }, (_, m) => {
      const pFrames: Record<string, any> = {};
      for (let pid = 1; pid <= 10; pid++) {
        // デフォルトは原点付近
        pFrames[String(pid)] = {
          participantId: pid,
          totalGold: 5000,
          position: { x: 5000, y: 5000 },
          championStats: { health: 1500, healthMax: 1500 },
        };
      }
      if (m === 10) {
        // 10:00 スナップショット: 味方(pid=3)が距離 1200 にいる
        pFrames['2'].position = { x: 5000, y: 5000 };
        pFrames['3'].position = { x: 6200, y: 5000 };
      } else if (m === 11) {
        // 11:00 スナップショット（10:05デスが属するフレーム）: 味方全員が 5000 以上離れた
        pFrames['2'].position = { x: 5000, y: 5000 };
        for (const allyPid of [1, 3, 4, 5]) {
          pFrames[String(allyPid)].position = { x: 10000, y: 5000 };
        }
      } else if (m === 15) {
        // 15:00 スナップショット: 味方全員が 4200 以上離れている
        pFrames['2'].position = { x: 5000, y: 5000 };
        for (const allyPid of [1, 3, 4, 5]) {
          pFrames[String(allyPid)].position = { x: 9200, y: 5000 };
        }
      }
      return {
        timestamp: m * 60_000,
        participantFrames: pFrames,
        events:
          m === 11
            ? [
                {
                  type: 'CHAMPION_KILL',
                  timestamp: death1Ts,
                  killerId: 7,
                  victimId: 2,
                  assistingParticipantIds: [8],
                  position: { x: 5000, y: 5000 },
                },
              ]
            : m === 16
              ? [
                  {
                    type: 'CHAMPION_KILL',
                    timestamp: death2Ts,
                    killerId: 7,
                    victimId: 2,
                    assistingParticipantIds: [],
                    position: { x: 5000, y: 5000 },
                  },
                ]
              : [],
      };
    });

    const deathGroundings = analyzeDeathGroundings({
      frames,
      myParticipantId: 2,
      participantIdToChampion: pIdToChamp,
      timelineItemEvents: [],
    });

    const quality = summarizeDeathQuality({
      frames,
      myParticipantId: 2,
      myTeamId: 100,
      deathGroundings,
    });

    assert.equal(quality.totalDeaths, 2);
    assert.equal(quality.inFightDeaths, 1, '10:05のデスは最近接10:00フレームで味方1200のため交戦圏内になること');
    assert.equal(quality.isolatedDeaths, 1, '15:02のデスのみ孤立1回になること');
    assert.deepEqual(quality.isolatedDeathDetails, ['15:02(最寄り味方4200)']);
    assert.ok(quality.summaryLine.includes('孤立デス1回(15:02(最寄り味方4200))'));
  });

  it('連続デス深刻度分類: 21:23(交換あり・交戦圏内)→23:25(交換なし・交戦圏内・直後喪失なし)は深刻0回(中1組)になり、参考のみは減点対象外になること', () => {
    const res = evaluateConsecutiveDeathChains({
      deaths: [
        {
          timestamp: 21 * 60_000 + 23_000,
          timeLabel: '21:23',
          isIsolated: false,
          hasTradeKill: true,
          hasObjectiveLossAfter90s: false,
        },
        {
          timestamp: 23 * 60_000 + 25_000,
          timeLabel: '23:25',
          isIsolated: false,
          hasTradeKill: false,
          hasObjectiveLossAfter90s: false,
        },
      ],
    });
    assert.equal(res.counts.severe, 0);
    assert.equal(res.counts.moderate, 1);
    assert.equal(res.counts.reference, 0);
    assert.equal(res.counts.total, 1);

    const refOnly = evaluateConsecutiveDeathChains({
      deaths: [
        {
          timestamp: 10 * 60_000,
          timeLabel: '10:00',
          isIsolated: false,
          hasTradeKill: true,
          hasObjectiveLossAfter90s: false,
        },
        {
          timestamp: 11 * 60_000 + 30_000,
          timeLabel: '11:30',
          isIsolated: false,
          hasTradeKill: true,
          hasObjectiveLossAfter90s: false,
        },
      ],
    });
    assert.equal(refOnly.counts.severe, 0);
    assert.equal(refOnly.counts.moderate, 0);
    assert.equal(refOnly.counts.reference, 1);
    assert.equal(refOnly.actionableCount, 0);
  });
});
