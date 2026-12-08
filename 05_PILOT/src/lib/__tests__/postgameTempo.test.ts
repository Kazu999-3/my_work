import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { analyzePostgameTempo, type ItemMeta } from '../postgameTempo';

describe('Postgame Tempo: 重傷判定改善・味方デス・カジャ検知テスト', () => {
  const itemMeta = new Map<number, ItemMeta>([
    [3075, { name: 'ソーンメイル', bootsTier: 0, armor: 75, magicResist: 0, appliesWounds: true }],
    [3047, { name: 'プレート スチールキャップ', bootsTier: 2, armor: 25, magicResist: 0, appliesWounds: false }],
  ]);

  function buildBaseMatch(enemyOverrides: Partial<any>[] = []) {
    const basePart = (overrides: Partial<any>) => ({
      puuid: 'p',
      riotIdName: 'n',
      riotIdTagline: 'JP1',
      championName: 'Dummy',
      teamId: 100,
      kills: 2,
      deaths: 2,
      assists: 5,
      visionScore: 20,
      totalMinionsKilled: 100,
      neutralMinionsKilled: 0,
      damageDealtToChampions: 10000,
      totalDamageTaken: 15000,
      damageDealtToObjectives: 3000,
      totalHeal: 3000,
      rawTotalHeal: 3000,
      damageSelfMitigated: 5000,
      physicalDamageDealtToChampions: 5000,
      magicDamageDealtToChampions: 5000,
      trueDamageDealtToChampions: 0,
      goldEarned: 10000,
      win: false,
      lane: 'TOP',
      ...overrides,
    });

    const allies = [
      basePart({ puuid: 'me', championName: 'Sion', teamId: 100, lane: 'JUNGLE', rawTotalHeal: 12000 }),
      basePart({ puuid: 'ally-top', championName: 'Yorick', teamId: 100, lane: 'TOP', rawTotalHeal: 4000 }),
      basePart({ puuid: 'ally-mid', championName: 'Ryze', teamId: 100, lane: 'MIDDLE', rawTotalHeal: 3000 }),
      basePart({ puuid: 'ally-adc', championName: 'Jhin', teamId: 100, lane: 'BOTTOM', rawTotalHeal: 2500 }),
      basePart({ puuid: 'ally-sup', championName: 'Thresh', teamId: 100, lane: 'UTILITY', rawTotalHeal: 2000 }),
    ];

    const defaultEnemies = [
      basePart({ puuid: 'enemy-jg', championName: 'Khazix', teamId: 200, lane: 'JUNGLE', rawTotalHeal: 17333 }),
      basePart({ puuid: 'enemy-top', championName: 'KSante', teamId: 200, lane: 'TOP', rawTotalHeal: 5000 }),
      basePart({ puuid: 'enemy-mid', championName: 'Vex', teamId: 200, lane: 'MIDDLE', rawTotalHeal: 3500 }),
      basePart({ puuid: 'enemy-adc', championName: 'Zeri', teamId: 200, lane: 'BOTTOM', rawTotalHeal: 15726 }),
      basePart({ puuid: 'enemy-sup', championName: 'Leona', teamId: 200, lane: 'UTILITY', rawTotalHeal: 3000 }),
    ];

    const enemies = defaultEnemies.map((e, i) => ({ ...e, ...(enemyOverrides[i] || {}) }));

    return {
      matchId: 'JP1_TEST',
      gameDuration: 2043, // 34分03秒
      gameStartTimestamp: Date.now(),
      participants: [...allies, ...enemies],
    };
  }

  function buildTimeline(opts: { events?: any[]; enemyJgPositions?: Record<number, { x: number; y: number; jgCs: number }> } = {}) {
    const participants = [
      { participantId: 1, puuid: 'me' },
      { participantId: 2, puuid: 'ally-top' },
      { participantId: 3, puuid: 'ally-mid' },
      { participantId: 4, puuid: 'ally-adc' },
      { participantId: 5, puuid: 'ally-sup' },
      { participantId: 6, puuid: 'enemy-jg' },
      { participantId: 7, puuid: 'enemy-top' },
      { participantId: 8, puuid: 'enemy-mid' },
      { participantId: 9, puuid: 'enemy-adc' },
      { participantId: 10, puuid: 'enemy-sup' },
    ];
    const frames = [];
    for (let m = 0; m <= 16; m++) {
      const eOverride = opts.enemyJgPositions?.[m];
      frames.push({
        timestamp: m * 60_000,
        participantFrames: {
          1: { participantId: 1, totalGold: 500 + m * 350, currentGold: 400, minionsKilled: 0, jungleMinionsKilled: m * 6, xp: m * 400, position: { x: 4000, y: 7000 } },
          6: {
            participantId: 6,
            totalGold: 500 + m * 350,
            currentGold: 400,
            minionsKilled: 0,
            jungleMinionsKilled: eOverride ? eOverride.jgCs : m * 6,
            xp: m * 400,
            position: eOverride ? { x: eOverride.x, y: eOverride.y } : { x: 11000, y: 8000 }, // デフォルトは敵陣(Red)森
          },
        },
        events: (opts.events || []).filter((e) => e.timestamp > (m - 1) * 60_000 && e.timestamp <= m * 60_000),
      });
    }
    return { info: { participants, frames } };
  }

  test('Khazix(JG 509/分) と Zeri(ADC 462/分) のみの試合では重傷不要と判定されること', () => {
    const match = buildBaseMatch();
    const timeline = buildTimeline();
    const report = analyzePostgameTempo(match as any, timeline, 'me', itemMeta);

    assert.equal(report.buildAudit.grievousWounds.status, 'good');
    assert.match(report.buildAudit.grievousWounds.verdict, /不要/);
  });

  test('Aatrox(TOP 752/分) のような明確な戦闘中回復主体がいる場合は重傷が必要と判定されること', () => {
    const match = buildBaseMatch([
      {},
      { championName: 'Aatrox', rawTotalHeal: 25600 }, // 約752/分
    ]);
    const timeline = buildTimeline();
    const report = analyzePostgameTempo(match as any, timeline, 'me', itemMeta);

    assert.equal(report.buildAudit.grievousWounds.status, 'warn');
    assert.match(report.buildAudit.grievousWounds.verdict, /Aatrox/);
  });

  test('15分テンポ逆再生に味方デス（エリア・敵JG関与）と敵JGの自陣森侵入（カジャ疑い）が記録されること', () => {
    const match = buildBaseMatch();
    const timeline = buildTimeline({
      events: [
        {
          type: 'CHAMPION_KILL',
          timestamp: 6 * 60_000 - 20_000, // 5:40 (6分行)
          victimId: 2, // 味方Yorick
          killerId: 7, // 敵TOP
          assistingParticipantIds: [6], // 敵JG関与
          position: { x: 1800, y: 13200 }, // TOPレーン
        },
      ],
      enemyJgPositions: {
        6: { x: 4200, y: 7800, jgCs: 36 }, // Blue自陣森 (x+y=12000 < 14870) で前分30→36 (+6CS)
      },
    });

    const report = analyzePostgameTempo(match as any, timeline, 'me', itemMeta);
    const min6 = report.replay.rows.find((r) => r.minute === 6);
    assert.ok(min6);
    assert.ok(min6.events.some((e) => e.includes('味方Yorickデス（TOP・敵JG関与）')));
    assert.ok(min6.events.some((e) => e.includes('敵JG自陣TOP森侵入（カジャ疑い: +6CS）')));
    assert.equal(report.replay.invadeEvents?.length, 1);
    assert.equal(report.replay.invadeEvents?.[0].minute, 6);
    assert.equal(report.replay.invadeEvents?.[0].side, 'TOP');
    const cj = report.prescriptions?.find((p) => p.id === 'counter_jungle');
    assert.ok(cj);
    assert.match(cj.title, /縦割り/);
  });

  test('カジャ時に逆サイド(BOT)で直前味方デスがあった場合は「無理な縦割り禁止」へ分岐すること', () => {
    const match = buildBaseMatch();
    const timeline = buildTimeline({
      events: [
        {
          type: 'CHAMPION_KILL',
          timestamp: 14 * 60_000 - 30_000, // 13:30 味方ADC(pid=4)デス
          victimId: 4,
          killerId: 9,
          assistingParticipantIds: [],
          position: { x: 13200, y: 1800 },
        },
      ],
      enemyJgPositions: {
        14: { x: 4200, y: 7800, jgCs: 88 }, // 自陣TOP森 (y > x) で前分78→88 (+10CS)
      },
    });

    const report = analyzePostgameTempo(match as any, timeline, 'me', itemMeta);
    const cj = report.prescriptions?.find((p) => p.id === 'counter_jungle');
    assert.ok(cj);
    assert.match(cj.title, /割り切り対象/);
    assert.match(cj.triggerEvidence, /13:30に味方デス/);
  });

  test('細切れリコール直前に対人ダメージ発生がある場合は「小競り合い被弾→強制帰還」へ分岐すること', () => {
    const match = buildBaseMatch();
    const timeline = buildTimeline({
      events: [
        { type: 'ITEM_PURCHASED', participantId: 1, itemId: 3047, timestamp: 6 * 60_000 + 36_000 },
        { type: 'ITEM_PURCHASED', participantId: 1, itemId: 2055, timestamp: 7 * 60_000 + 49_000 },
      ],
    });
    // 6分時点で対人ダメージ +400 を付与
    (timeline.info.frames[5].participantFrames as any)[1].damageStats = { totalDamageDoneToChampions: 100 };
    (timeline.info.frames[6].participantFrames as any)[1].damageStats = { totalDamageDoneToChampions: 500 };

    const report = analyzePostgameTempo(match as any, timeline, 'me', itemMeta);
    const lr = report.prescriptions?.find((p) => p.id === 'low_gold_recall');
    assert.ok(lr);
    assert.match(lr.title, /対人交戦→強制帰還/);
    assert.match(lr.triggerEvidence, /対人交戦あり/);
    assert.match(lr.actionRule, /仕掛けたか／襲われたか/);
  });

  test('所持金500G未満の細切れリコール・20分以降のCW空白・序盤味方8デス以上で各処方箋が生成されること', () => {
    const match = buildBaseMatch();
    const allyDeathEvents = Array.from({ length: 8 }, (_, idx) => ({
      type: 'CHAMPION_KILL',
      timestamp: (idx + 2) * 60_000 + 10_000,
      victimId: 2,
      killerId: 7,
      assistingParticipantIds: [],
      position: { x: 1800, y: 13200 },
    }));
    const lowGoldRecalls = [
      { type: 'ITEM_PURCHASED', participantId: 1, itemId: 3047, timestamp: 6 * 60_000 + 36_000 }, // 6:36 (6:00時点400G)
      { type: 'ITEM_PURCHASED', participantId: 1, itemId: 2055, timestamp: 7 * 60_000 + 49_000 }, // 7:49 (7:00時点400G)
    ];
    const timeline = buildTimeline({ events: [...allyDeathEvents, ...lowGoldRecalls] });

    const report = analyzePostgameTempo(match as any, timeline, 'me', itemMeta);
    const ids = (report.prescriptions || []).map((p) => p.id);
    assert.ok(ids.includes('low_gold_recall'), '細切れリコール処方箋が生成されること');
    assert.ok(ids.includes('late_cw_gap'), '20分以降CW空白処方箋が生成されること');
    assert.ok(ids.includes('ally_collapse_vision'), '味方序盤崩壊処方箋が生成されること');
  });
});
