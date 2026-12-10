import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeHighResMatch, extractHighResSnapshot, aggregateHighResTrends } from '../coachHighResAnalytics';
import { fetchMatchDetails } from '../riot';

type MatchResult = Awaited<ReturnType<typeof fetchMatchDetails>>;

function makeFixture() {
  const match: MatchResult = {
    matchId: 'JP1_777777',
    gameStartTimestamp: Date.now(),
    gameDuration: 1800,
    participants: [
      {
        puuid: 'ME',
        participantId: 1,
        teamId: 100,
        championName: 'Zyra',
        lane: 'JUNGLE',
        kills: 3,
        deaths: 2,
        assists: 5,
        win: true,
        totalMinionsKilled: 10,
        neutralMinionsKilled: 150,
        goldEarned: 11000,
        visionScore: 30,
        damageDealtToChampions: 18000,
        totalDamageTaken: 15000,
        totalHeal: 5000,
        timeCCingOthers: 25,
        wardsPlaced: 12,
        wardsKilled: 4,
        visionWardsBoughtInGame: 3,
        items: [],
      } as any,
      {
        puuid: 'ALLY1',
        participantId: 2,
        teamId: 100,
        championName: 'Garen',
        lane: 'TOP',
        kills: 2,
        deaths: 1,
        assists: 2,
        win: true,
        totalMinionsKilled: 150,
        neutralMinionsKilled: 0,
        goldEarned: 10000,
        visionScore: 15,
        damageDealtToChampions: 15000,
        totalDamageTaken: 20000,
        totalHeal: 3000,
        timeCCingOthers: 10,
        wardsPlaced: 6,
        wardsKilled: 1,
        visionWardsBoughtInGame: 1,
        items: [],
      } as any,
      {
        puuid: 'ENEMY_JG',
        participantId: 6,
        teamId: 200,
        championName: 'Viego',
        lane: 'JUNGLE',
        kills: 4,
        deaths: 2,
        assists: 3,
        win: false,
        totalMinionsKilled: 12,
        neutralMinionsKilled: 140,
        goldEarned: 10500,
        visionScore: 22,
        damageDealtToChampions: 16000,
        totalDamageTaken: 16000,
        totalHeal: 4000,
        timeCCingOthers: 15,
        wardsPlaced: 8,
        wardsKilled: 3,
        visionWardsBoughtInGame: 2,
        items: [],
      } as any,
    ],
  };

  const frames: any[] = [];
  for (let m = 0; m <= 10; m++) {
    frames.push({
      timestamp: m * 60000,
      participantFrames: {
        1: {
          position: { x: 3000, y: 11000 }, // TOP側
          jungleMinionsKilled: m === 3 ? 20 : m === 4 ? 24 : m * 6,
          minionsKilled: 0,
          level: m >= 4 ? 4 : 3,
          totalGold: m * 400,
        },
        2: { position: { x: 12000, y: 2000 } }, // 遠くのBOT側
        6: {
          position: { x: 11000, y: 3000 }, // 敵JGはBOT側
          jungleMinionsKilled: m * 5,
          minionsKilled: 0,
          level: m >= 4 ? 4 : 3,
          totalGold: m * 380,
        },
      },
      events: [],
    });
  }

  // 5:20 に敵JGがBOT側で味方Garenをキル → 5:50 に自分がグラブ獲得（カウンター成功！）
  frames[6].events.push(
    {
      type: 'CHAMPION_KILL',
      timestamp: 320_000,
      killerId: 6,
      victimId: 2,
      position: { x: 12000, y: 2500 },
    },
    {
      type: 'ITEM_PURCHASED',
      timestamp: 300_000,
      participantId: 1,
      itemId: 1001,
    },
    {
      type: 'WARD_PLACED',
      timestamp: 330_000,
      creatorId: 1,
    },
    {
      type: 'ELITE_MONSTER_KILL',
      timestamp: 350_000,
      killerId: 1,
      killerTeamId: 100,
      monsterType: 'HORDE',
      position: { x: 4500, y: 10000 },
    },
  );

  // 8:10 に自分がタワーダイブ事故デス（タワー被ダメ 50%）
  frames[9].events.push({
    type: 'CHAMPION_KILL',
    timestamp: 490_000,
    killerId: 6,
    victimId: 1,
    assistingParticipantIds: [7],
    position: { x: 4000, y: 12000 },
    victimDamageReceived: [
      { type: 'TOWER', name: 'Turret', physicalDamage: 500, magicDamage: 0, trueDamage: 0 },
      { type: 'OTHER', name: 'Viego', spellSlot: 3, physicalDamage: 500, magicDamage: 0, trueDamage: 0 },
    ],
  });

  return { match, timeline: { info: { frames } } };
}

test('高解像度5機能（デス解剖・カウンター採点・4:00通信簿・オブジェクト準備・ミニマップ動線）を正確に算出する', () => {
  const { match, timeline } = makeFixture();
  const res = analyzeHighResMatch(match, timeline, 'ME');

  // 1. デス解剖
  assert.equal(res.deathAutopsies.length, 1);
  assert.equal(res.deathAutopsies[0].category, 'tower_dive');
  assert.equal(res.deathAutopsies[0].towerDamagePct, 50);

  // 2. カウンターアクション採点（5:20 BOT露出 → 5:50 グラブ獲得で 1/1 = 100%）
  assert.equal(res.counterActionAudit.opportunities, 1);
  assert.equal(res.counterActionAudit.succeeded, 1);
  assert.equal(res.counterActionAudit.ratePct, 100);

  // 3. 序盤 4:00 通信簿（中立24・Lv4・0デス → S評価）
  assert.ok(res.earlyFourMin);
  assert.equal(res.earlyFourMin!.grade, 'S');
  assert.equal(res.earlyFourMin!.min4Cs, 24);

  // 4. オブジェクト60秒前準備（先行購入○・ワード○・無死○ → 3/3）
  assert.equal(res.objectivePreps.length, 1);
  assert.equal(res.objectivePreps[0].prepScore, 3);
  assert.equal(res.objectivePreps[0].preBought, true);
  assert.equal(res.objectivePreps[0].preWarded, true);

  // 5. ミニマップ動線データ
  assert.equal(res.minimap.myPath.length, 10);
  assert.equal(res.minimap.enemyPath.length, 10);
  assert.ok(res.minimap.pins.length >= 2);
});

test('複数試合まとめ診断がデス内訳・カウンター率・オブジェクト弱点軸を正確に集計する', () => {
  const { match, timeline } = makeFixture();
  const single = analyzeHighResMatch(match, timeline, 'ME');
  const snap1 = extractHighResSnapshot('JP1_1', 'Zyra', single);
  const snap2 = {
    ...snap1,
    matchId: 'JP1_2',
    objCount: 2,
    objScoreSum: 3,
    objPreBoughtCount: 2,
    objPreWardedCount: 0,
    objNoPreDeathCount: 1,
  };
  const trend = aggregateHighResTrends([snap1, snap2]);
  assert.equal(trend.sampleSize, 2);
  assert.equal(trend.totalDeaths, 2);
  assert.equal(trend.objCount, 3);
  assert.equal(trend.objWeakestAxis, 'ward');
  assert.ok(trend.focusHeadline.length > 10);
});
