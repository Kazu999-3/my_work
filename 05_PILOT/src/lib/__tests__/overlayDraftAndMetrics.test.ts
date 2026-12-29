import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeObjectiveCountdown,
  computeObjectiveBuffRemaining,
  computeKillParticipation,
  computeEffectiveGoldPerMin,
  computeScoreboardGoldDiff,
  BARON_BUFF_DURATION_SEC,
  ELDER_BUFF_DURATION_SEC,
} from '../hudOverlayMetrics';
import {
  analyzeTeamComposition,
  buildDraftRecommendations,
  parseLolalyticsTierToLaneMeta,
  resolvePoolForRole,
} from '../draftAdvisor';
import { evaluateMinimalHudState } from '../overlayNativeBridge';

test('境界値分析: バロンバフ(180秒)とエルダーバフ(150秒)の残り時間と取得チームを算出する', () => {
  const players = [
    { summonerName: 'Kazurin#JP1', team: 'ORDER', position: 'JUNGLE', kills: 3, deaths: 1, assists: 4, cs: 120, itemGold: 6200 },
    { summonerName: 'EnemyJG#JP1', team: 'CHAOS', position: 'JUNGLE', kills: 1, deaths: 3, assists: 2, cs: 105, itemGold: 4800 },
  ];
  const events = [
    { EventName: 'BaronKill', EventTime: 1300, KillerName: 'Kazurin#JP1' },
    { EventName: 'DragonKill', EventTime: 1350, DragonType: 'Elder', KillerName: 'EnemyJG#JP1' },
  ];

  const baronBuff = computeObjectiveBuffRemaining({
    type: 'baron',
    gameTimeSec: 1360,
    events,
    allPlayers: players,
    myTeam: 'ORDER',
  });
  assert.ok(baronBuff);
  assert.equal(baronBuff.owner, 'ally');
  assert.equal(baronBuff.remainingSec, BARON_BUFF_DURATION_SEC - 60);
  assert.equal(baronBuff.label, '2:00');

  const elderBuff = computeObjectiveBuffRemaining({
    type: 'elder',
    gameTimeSec: 1400,
    events,
    allPlayers: players,
    myTeam: 'ORDER',
  });
  assert.ok(elderBuff);
  assert.equal(elderBuff.owner, 'enemy');
  assert.equal(elderBuff.remainingSec, ELDER_BUFF_DURATION_SEC - 50);
  assert.equal(elderBuff.label, '1:40');

  // 持続終了ちょうどで null
  assert.equal(
    computeObjectiveBuffRemaining({
      type: 'baron',
      gameTimeSec: 1300 + BARON_BUFF_DURATION_SEC,
      events,
      allPlayers: players,
      myTeam: 'ORDER',
    }),
    null,
  );
});

test('境界値分析: エルダーキル後の次出現リスポーンは360秒(6:00)かつ isElder=true、初回湧き後未討伐は「湧き中」になる', () => {
  const cd = computeObjectiveCountdown({
    type: 'dragon',
    gameTimeSec: 1600,
    events: [{ EventName: 'DragonKill', EventTime: 1500, DragonType: 'Elder' }],
  });
  assert.equal(cd.status, 'ready');
  assert.equal(cd.isElder, true);
  assert.equal(cd.remainingSec, 260);

  // 5:00以降にGameStart等のイベントはあるがDragonKill0件 -> 湧き中
  const aliveDragon = computeObjectiveCountdown({
    type: 'dragon',
    gameTimeSec: 360,
    events: [{ EventName: 'GameStart', EventTime: 0 }],
  });
  assert.equal(aliveDragon.status, 'ready');
  assert.equal(aliveDragon.label, '湧き中');
  assert.equal(aliveDragon.remainingSec, 0);
});

test('同値分割・境界値: キル関与率(KP%)・実効GPM・スコアボードゴールド差を算出する', () => {
  const players = [
    { championName: 'JarvanIV', team: 'ORDER', position: 'JUNGLE', kills: 3, deaths: 1, assists: 5, cs: 100, itemGold: 6000 },
    { championName: 'Ahri', team: 'ORDER', position: 'MIDDLE', kills: 7, deaths: 2, assists: 2, cs: 130, itemGold: 7200 },
    { championName: 'LeeSin', team: 'CHAOS', position: 'JUNGLE', kills: 2, deaths: 4, assists: 1, cs: 90, itemGold: 4500 },
    { championName: 'Zed', team: 'CHAOS', position: 'MIDDLE', kills: 3, deaths: 3, assists: 0, cs: 115, itemGold: 5700 },
  ];

  assert.equal(
    computeKillParticipation({ myKills: 3, myAssists: 5, allPlayers: players, myTeam: 'ORDER' }),
    80,
  );
  // 味方0キル時のゼロ除算安全
  assert.equal(
    computeKillParticipation({
      myKills: 0,
      myAssists: 0,
      allPlayers: [{ team: 'ORDER', kills: 0, deaths: 0, assists: 0, cs: 0 }],
      myTeam: 'ORDER',
    }),
    0,
  );

  assert.equal(computeEffectiveGoldPerMin({ itemGold: 6000, currentGold: 1200, gameTimeSec: 900 }), 480);

  const goldDiff = computeScoreboardGoldDiff({ allPlayers: players, myTeam: 'ORDER' });
  assert.equal(goldDiff.hasData, true);
  assert.equal(goldDiff.teamGoldDiff, 3000);
  assert.equal(goldDiff.laneGoldDiffs.length, 2);
  assert.equal(goldDiff.laneGoldDiffs[0].lane, 'JUNGLE');
  assert.equal(goldDiff.laneGoldDiffs[0].goldDiff, 1500);
  assert.equal(goldDiff.laneGoldDiffs[1].lane, 'MID');
  assert.equal(goldDiff.laneGoldDiffs[1].goldDiff, 1500);
});

test('MinimalHudState: 5本マイクロバー(CS/GPM/KP/視界/デス)とバロン・エルダーバフバッジを生成する', () => {
  const hud = evaluateMinimalHudState({
    gameTimeSec: 1200,
    level: 13,
    currentGold: 1400,
    cs: 140,
    wardScore: 22,
    deaths: 1,
    isDead: false,
    isJungle: true,
    items: [2055],
    lastVisionChangeSec: 1150,
    goldPerMin: 450,
    killParticipation: 70,
    baronBuff: { remainingSec: 120, owner: 'ally' },
    elderBuff: { remainingSec: 90, owner: 'enemy' },
  });
  assert.deepEqual(hud.microBars.map((b) => b.id), ['cs', 'gold', 'kp', 'vision', 'deaths']);
  assert.ok(hud.badges.some((b) => b.id === 'baron_buff'));
  assert.ok(hud.badges.some((b) => b.id === 'elder_buff'));
});

test('draftAdvisor: 構成診断・対面カウンター・味方シナジーを統合して上位候補を返す', () => {
  const diag = analyzeTeamComposition(['Yasuo', 'Jinx', 'Caitlyn']);
  assert.equal(diag.apCount, 0);
  assert.equal(diag.hasFrontline, false);
  assert.ok(diag.warnings.includes('AP不足（全員AD寄り）'));
  assert.ok(diag.warnings.includes('前衛・タンク不足'));

  const res = buildDraftRecommendations({
    myRole: 'JUNGLE',
    allyChampions: ['Yasuo', 'Jinx', 'Thresh'],
    enemyChampions: ['Ornn', 'Sejuani', 'Orianna'],
    bannedChampions: ['Kindred'],
    matchupMemos: {
      Lillia: { Sejuani: '序盤フルクリアから中盤の集団戦カイトで圧倒' },
    },
  });
  assert.equal(res.recommendations.length, 3);
  const lillia = res.recommendations.find((r) => r.championId === 'Lillia');
  assert.ok(lillia);
  assert.ok(lillia.counterReasons.some((r) => r.includes('タンク') || r.includes('セジュアニ')));
  assert.ok(lillia.matchupMemo?.includes('序盤フルクリア'));

  const j4 = res.recommendations.find((r) => r.championId === 'JarvanIV');
  if (j4) {
    assert.ok(j4.synergyReasons.some((r) => r.includes('ヤスオ')));
  }
});

test('draftAdvisor: バン済み・ピック済みのチャンピオンは候補から除外され、OP.GGメタ×天敵からBAN候補TOP3を返す', () => {
  const res = buildDraftRecommendations({
    myRole: 'JUNGLE',
    allyChampions: ['JarvanIV'],
    enemyChampions: ['Lillia'],
    bannedChampions: ['MonkeyKing', 'Vi'],
    laneMeta: {
      Kindred: { championName: 'Kindred', winRate: 52.0, pickRate: 6.0, banRate: 12.0, tier: 'Tier 1', tierNum: 1 },
      Khazix: { championName: 'Khazix', winRate: 51.5, pickRate: 8.0, banRate: 15.0, tier: 'Tier 1', tierNum: 1 },
      Amumu: { championName: 'Amumu', winRate: 50.5, pickRate: 4.0, banRate: 2.0, tier: 'Tier 2', tierNum: 2 },
      Zyra: { championName: 'Zyra', winRate: 53.0, pickRate: 5.0, banRate: 5.0, tier: 'Tier 1', tierNum: 1 },
    },
  });
  const ids = res.recommendations.map((r) => r.championId);
  assert.ok(!ids.includes('JarvanIV'));
  assert.ok(!ids.includes('Lillia'));
  assert.ok(!ids.includes('MonkeyKing'));
  assert.ok(!ids.includes('Vi'));

  // 自プール(Zyra)やバン済みはBAN候補から除外され、メタTier1＋天敵(Kindred/Khazix)が上位になる
  const banIds = res.banRecommendations.map((b) => b.championId);
  assert.ok(!banIds.includes('Zyra'));
  assert.ok(banIds.includes('Kindred'));
  assert.ok(banIds.includes('Khazix'));
});

test('draftAdvisor: 全ロール自動プール切替 ＆ Lolalytics tier パースが正しく機能する', () => {
  const topPool = resolvePoolForRole('TOP');
  assert.ok(topPool.includes('Aatrox'));
  assert.ok(!topPool.includes('Zyra'));

  const midPool = resolvePoolForRole('MID');
  assert.ok(midPool.includes('Ahri'));
  assert.ok(midPool.includes('Orianna'));

  const keyMap = new Map<number, string>([
    [120, 'Hecarim'],
    [104, 'Graves'],
  ]);
  const parsed = parseLolalyticsTierToLaneMeta(
    {
      tier: {
        '2': {
          lane: {
            jungle: {
              cid: {
                '120': { rank: 4, wr: 52.3, pr: 6.1, br: 11.4 },
                '104': { rank: 15, wr: 50.8, pr: 7.2, br: 6.5 },
              },
            },
          },
        },
      },
    },
    'jungle',
    keyMap,
  );
  assert.equal(parsed.Hecarim.tier, 'S+');
  assert.equal(parsed.Hecarim.tierNum, 1);
  assert.equal(parsed.Hecarim.winRate, 52.3);
  assert.equal(parsed.Graves.tierNum, 2);
});
