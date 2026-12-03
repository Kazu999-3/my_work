import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyzeWhatIfTimeline } from '../whatIfAnalyzer';

test('analyzeWhatIfTimeline: タイムラインから最大ゴールド急変点（Turning Point）を特定できること', () => {
  const dummyTimeline = {
    info: {
      participants: [
        { participantId: 1, puuid: 'my-puuid' },
        { participantId: 6, puuid: 'enemy-puuid' }
      ],
      frames: [
        // 0分
        {
          participantFrames: {
            1: { totalGold: 500 },
            6: { totalGold: 500 }
          },
          events: []
        },
        // 1分〜16分 (互角)
        ...Array.from({ length: 15 }).map((_, idx) => ({
          participantFrames: {
            1: { totalGold: 1000 + idx * 300 },
            6: { totalGold: 1000 + idx * 300 }
          },
          events: []
        })),
        // 17分: 自チームが壊滅し -2500G の急変が発生
        {
          participantFrames: {
            1: { totalGold: 6000 }, // 自身は微増
            6: { totalGold: 8500 }  // 敵が爆増
          },
          events: [
            {
              type: 'CHAMPION_KILL',
              victimId: 2, // 味方
              killerId: 6,
              timestamp: 17 * 60 * 1000 + 20000
            },
            {
              type: 'ELITE_MONSTER_KILL',
              monsterType: 'BARON_NASHOR',
              killerId: 6,
              timestamp: 17 * 60 * 1000 + 40000
            }
          ]
        }
      ]
    }
  };

  const dummyMatch = {
    matchId: 'JP1_WHAT_IF_01',
    participants: [
      { participantId: 1, puuid: 'my-puuid', teamId: 100, win: false },
      { participantId: 6, puuid: 'enemy-puuid', teamId: 200, win: true }
    ]
  };

  const report = analyzeWhatIfTimeline({
    timelineData: dummyTimeline,
    targetPuuid: 'my-puuid',
    matchDetails: dummyMatch
  });

  assert.equal(report.isLoss, true);
  assert.ok(report.turningPoint);
  assert.equal(report.turningPoint.minuteEnd, 16); // 16分台〜17分フレーム
  assert.ok(report.turningPoint.goldSwing < -2000);
  assert.equal(report.turningPoint.tradeoffVerdict, 'CRITICAL_SPLIT_FAULT');
  assert.match(report.turningPoint.verdictTitle, /致命的分岐点/);
  // SPEC 45: 位置データが無いときはテンプレによる位置断定を出さずゴールド急落の事実のみを書く
  assert.equal(report.turningPoint.positionVerified, false);
  assert.doesNotMatch(report.turningPoint.verdictTitle, /スプリット判断/);
  assert.doesNotMatch(report.turningPoint.verdictAdvice, /事前のグループ寄り/);
});

test('analyzeWhatIfTimeline: 位置データで不在が裏付けられた場合のみ不在指摘を出し、交戦参加時は不在と断定しないこと', () => {
  const makeFrames = (myPos: { x: number; y: number }) => [
    ...Array.from({ length: 16 }).map((_, idx) => ({
      timestamp: idx * 60_000,
      participantFrames: {
        1: { totalGold: 1000 + idx * 300, position: myPos },
        2: { totalGold: 1000 + idx * 300, position: { x: 9600, y: 4400 } },
        6: { totalGold: 1000 + idx * 300, position: { x: 9700, y: 4400 } },
      },
      events: [],
    })),
    {
      timestamp: 16 * 60_000,
      participantFrames: {
        1: { totalGold: 6000, position: myPos },
        2: { totalGold: 5800, position: { x: 9600, y: 4400 } },
        6: { totalGold: 9200, position: { x: 9700, y: 4400 } },
      },
      events: [
        {
          type: 'CHAMPION_KILL',
          victimId: 2,
          killerId: 6,
          timestamp: 16 * 60_000 - 10_000,
          position: { x: 9650, y: 4400 },
        },
      ],
    },
  ];

  const matchDetails = {
    matchId: 'JP1_WHAT_IF_POS',
    participants: [
      { participantId: 1, puuid: 'my-puuid', teamId: 100, win: false, championName: 'Zyra' },
      { participantId: 2, puuid: 'ally-2', teamId: 100, win: false, championName: 'Ahri' },
      { participantId: 6, puuid: 'enemy-6', teamId: 200, win: true, championName: 'Briar' },
    ],
  };

  // 不在ケース（距離8000以上）
  const absentReport = analyzeWhatIfTimeline({
    timelineData: { info: { participants: matchDetails.participants, frames: makeFrames({ x: 2000, y: 12000 }) } },
    targetPuuid: 'my-puuid',
    matchDetails,
  });
  assert.equal(absentReport.turningPoint?.positionVerified, true);
  assert.equal(absentReport.turningPoint?.positionTag, 'ABSENT');
  assert.match(absentReport.turningPoint?.verdictTitle || '', /ファイト不在/);

  // 参加ケース（交戦圏内）
  const joinedReport = analyzeWhatIfTimeline({
    timelineData: { info: { participants: matchDetails.participants, frames: makeFrames({ x: 9500, y: 4500 }) } },
    targetPuuid: 'my-puuid',
    matchDetails,
  });
  assert.equal(joinedReport.turningPoint?.positionVerified, true);
  assert.equal(joinedReport.turningPoint?.positionTag, 'PARTICIPATED');
  assert.doesNotMatch(joinedReport.turningPoint?.verdictTitle || '', /不在|スプリット/);
});

test('analyzeWhatIfTimeline: データが空のとき安全にフォールバックすること', () => {
  const report = analyzeWhatIfTimeline({
    timelineData: null,
    targetPuuid: 'my-puuid'
  });

  assert.equal(report.turningPoint, null);
  assert.equal(report.turningPoints.length, 0);
  assert.equal(report.goldHistoryByMinute.length, 0);
});

test('analyzeWhatIfTimeline (SPEC 47): -2000G以下の急落を前後1分統合して最大3件・急落順に抽出すること', () => {
  // 毎分のチームゴールド差を手動設計（5分以降の swing を制御）
  // m=10: -2500, m=11: -2100 (m=10と前後1分重複のため除外), m=20: -4000 (第1), m=25: -2000 (4位で上限除外), m=30: -2200 (第3)
  const diffs: number[] = Array(32).fill(0);
  const swings: Record<number, number> = { 10: -2500, 11: -2100, 20: -4000, 25: -2000, 30: -2200 };
  for (let m = 1; m < diffs.length; m++) {
    diffs[m] = diffs[m - 1] + (swings[m] ?? 0);
  }

  const frames = diffs.map((d, m) => ({
    timestamp: m * 60_000,
    participantFrames: {
      1: { totalGold: 10000 + d, position: { x: 5000, y: 5000 } },
      6: { totalGold: 10000, position: { x: 5200, y: 5100 } },
    },
    events: [],
  }));

  const matchDetails = {
    matchId: 'JP1_SPEC47_MULTI',
    participants: [
      { participantId: 1, puuid: 'my-puuid', teamId: 100, win: false, championName: 'Zyra' },
      { participantId: 6, puuid: 'enemy-6', teamId: 200, win: true, championName: 'Briar' },
    ],
  };

  const report = analyzeWhatIfTimeline({
    timelineData: { info: { participants: matchDetails.participants, frames } },
    targetPuuid: 'my-puuid',
    matchDetails,
  });

  assert.equal(report.turningPoints.length, 3);
  assert.equal(report.turningPoints[0].minuteEnd, 20);
  assert.equal(report.turningPoints[0].goldSwing, -4000);
  assert.equal(report.turningPoints[0].rankLabel, '第1分岐点');

  assert.equal(report.turningPoints[1].minuteEnd, 10);
  assert.equal(report.turningPoints[1].goldSwing, -2500);
  assert.equal(report.turningPoints[1].rankLabel, '第2分岐点');

  assert.equal(report.turningPoints[2].minuteEnd, 30);
  assert.equal(report.turningPoints[2].goldSwing, -2200);
  assert.equal(report.turningPoints[2].rankLabel, '第3分岐点');

  // 既存互換: turningPoint は第1分岐点と一致
  assert.equal(report.turningPoint?.minuteEnd, 20);
});

test('analyzeWhatIfTimeline (SPEC 48): 離れた場所で自軍ネクサスタワーが落ちた分岐点は集団戦敗北ではなくバックドアと表示されること', () => {
  const frames = Array.from({ length: 42 }, (_, m) => ({
    timestamp: m * 60_000,
    participantFrames: {
      1: { totalGold: 15000, position: { x: 9600, y: 4400 } },
      6: { totalGold: m >= 41 ? 21000 : 15000, position: { x: 1600, y: 1600 } },
    },
    events:
      m === 41
        ? [
            { type: 'CHAMPION_KILL', killerId: 6, victimId: 1, timestamp: 40 * 60_000 + 20_000, position: { x: 9600, y: 4400 } },
            {
              type: 'BUILDING_KILL',
              teamId: 100,
              buildingType: 'TOWER_BUILDING',
              towerType: 'NEXUS_TURRET',
              laneType: 'MID_LANE',
              killerId: 6,
              timestamp: 40 * 60_000 + 40_000,
              position: { x: 1700, y: 1800 },
            },
          ]
        : [],
  }));

  const matchDetails = {
    matchId: 'JP1_SPEC48_BACKDOOR',
    participants: [
      { participantId: 1, puuid: 'my-puuid', teamId: 100, win: false, championName: 'Zyra' },
      { participantId: 6, puuid: 'enemy-6', teamId: 200, win: true, championName: 'Evelynn' },
    ],
  };

  const report = analyzeWhatIfTimeline({
    timelineData: { info: { participants: matchDetails.participants, frames } },
    targetPuuid: 'my-puuid',
    matchDetails,
  });

  assert.ok(report.turningPoint);
  assert.equal(report.turningPoint.positionTag, 'BACKDOOR_LOSS');
  assert.match(report.turningPoint.verdictTitle, /バックドア/);
  assert.doesNotMatch(report.turningPoint.verdictTitle, /交戦敗北/);
  assert.match(report.turningPoint.verdictAdvice, /帰還|視界|防衛/);
});
