import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  detectAlliesTroll,
  detectEnemyTroll,
  type RawParticipant,
} from '../trollDetector';
import {
  MATCH_CLASSIFICATION_THRESHOLDS,
  MATCH_CLASSIFICATION_WEIGHTS,
  classificationLabel,
  classifyMatch,
  classifyMatchFromMatchData,
  extractTeamGoldDiffsAtMinute,
  getClassificationReviewGuidance,
  getClassificationVodGuidance,
  resolveClassificationForAnalysisRow,
  summarizeClassificationDistribution,
} from '../matchClassification';
import { computeTrendAggregates, formatMatchClassificationBlock } from '../coachTrends';
import { summarizeRecurringHabits } from '../coachTimelineAudit';
import { auditPlayerHabits } from '../coachHabitBreaker';
import { analyzeLaneBreakdown } from '../laneDiffAnalyzer';
import { verifyMatchTactics } from '../tacticVerifier';
import { analyzePostgameJgMetrics } from '../postgameJgMetrics';
import { formatRegeneratedAnalysis } from '../coachReviewRegenerate';

function makeParticipant(overrides: Partial<RawParticipant & { win?: boolean; participantId?: number }> = {}) {
  const lane = overrides.lane ?? overrides.teamPosition ?? 'JUNGLE';
  const teamPosition = 'teamPosition' in overrides ? overrides.teamPosition : lane;
  return {
    participantId: 1,
    puuid: 'puuid-default',
    teamId: 100,
    championName: 'JarvanIV',
    win: true,
    kills: 4,
    deaths: 3,
    assists: 6,
    damageDealtToChampions: 16000,
    totalMinionsKilled: 20,
    neutralMinionsKilled: 140,
    champLevel: 14,
    item0: 3047,
    item1: 3071,
    item2: 0,
    item3: 0,
    item4: 0,
    item5: 0,
    ...overrides,
    lane,
    teamPosition,
  };
}

describe('trollDetector: detectEnemyTroll', () => {
  it('敵チームのAFK/トロールを検出し、味方トロールには反応しない', () => {
    const me = makeParticipant({ puuid: 'me', teamId: 100, lane: 'JUNGLE' });
    const allyTroll = makeParticipant({
      puuid: 'ally-troll',
      teamId: 100,
      lane: 'TOP',
      championName: 'Teemo',
      item0: 3006,
      item1: 3009,
    });
    const enemyNormal = makeParticipant({ puuid: 'e1', teamId: 200, lane: 'JUNGLE', championName: 'LeeSin' });
    const enemyAfk = makeParticipant({
      puuid: 'e2',
      teamId: 200,
      lane: 'TOP',
      championName: 'Yasuo',
      champLevel: 5,
      damageDealtToChampions: 400,
    });

    const enemyRes = detectEnemyTroll([me, allyTroll, enemyNormal, enemyAfk], 'me', 1500);
    assert.equal(enemyRes.detected, true);
    assert.equal(enemyRes.severity, 'severe');
    assert.equal(enemyRes.trollPlayer?.championName, 'Yasuo');

    const enemyCleanRes = detectEnemyTroll([me, allyTroll, enemyNormal], 'me', 1500);
    assert.equal(enemyCleanRes.detected, false);
  });
});

describe('matchClassification: 決定的分類ロジック', () => {
  it('味方事故検知（trollDetector）がある敗北は不可抗力負け（重み0.35）になる', () => {
    const me = makeParticipant({ puuid: 'me', teamId: 100, win: false, kills: 5, deaths: 2, assists: 4 });
    const intingAlly = makeParticipant({
      puuid: 'ally-1',
      teamId: 100,
      win: false,
      championName: 'Nunu',
      lane: 'TOP',
      kills: 0,
      deaths: 14,
      assists: 1,
      damageDealtToChampions: 1100,
    });
    const alliesTroll = detectAlliesTroll([me, intingAlly], 'me', 1200);
    assert.equal(alliesTroll.detected, true);

    const res = classifyMatch({
      win: false,
      alliesTroll,
      teamGoldDiff15m: -2100,
      otherLanesGoldDiff15m: -2400,
      selfGoldDiff15m: 300,
    });

    assert.equal(res.category, 'unavoidable_loss');
    assert.equal(res.label, '不可抗力負け');
    assert.equal(res.weaknessWeight, MATCH_CLASSIFICATION_WEIGHTS.unavoidable_loss);
    assert.ok(res.reasons.some((r) => r.includes('Nunu') && r.includes('0/14/1')));
    assert.ok(res.evidenceBadges.some((b) => b.includes('-2,100G')));
  });

  it('15分チームG差-3500以下かつ他4レーン-3000以下で自分が主因でない敗北は不可抗力負けになる', () => {
    // 12/16 ジャーヴァン戦相当（TOP-1668G / MID-1333G 等、他4レーン大崩壊）
    const res = classifyMatch({
      win: false,
      snapshotMinute: 15,
      teamGoldDiff15m: -3501,
      otherLanesGoldDiff15m: -3201,
      selfGoldDiff15m: -300,
      earlyAllyNonSelfDeaths15m: 10,
    });

    assert.equal(res.category, 'unavoidable_loss');
    assert.equal(res.weaknessWeight, 0.35);
    assert.ok(res.reasons[0].includes('-3,501G'));
    assert.ok(res.reasons[0].includes('-3,201G'));
  });

  it('チームが大きく負けていても自分の負け分が他4レーンの2/3超なら勝負試合扱いになる', () => {
    // 自分-1800 / 他-2400 = 75%（自分が主因寄り）
    const res = classifyMatch({
      win: false,
      snapshotMinute: 15,
      teamGoldDiff15m: -4200,
      otherLanesGoldDiff15m: -2400,
      selfGoldDiff15m: -1800,
    });

    assert.equal(res.category, 'contested');
    assert.equal(res.label, '勝負負け');
    assert.equal(res.weaknessWeight, 1.0);
    assert.ok(res.reasons[0].includes('-1,800G'));
    assert.ok(res.reasons[0].includes('75%'));
  });

  it('全体崩壊の中で自分も負けた大差敗北3件は割合ガードで不可抗力負けになる（2026-12-25較正の実試合）', () => {
    // SPEC 61: 絶対値-1500では勝負試合に残っていたが、自分の負け分はチーム合計の23.8〜34.5%
    const cases = [
      { teamGoldDiff15m: -5624, otherLanesGoldDiff15m: -3682, selfGoldDiff15m: -1942 },
      { teamGoldDiff15m: -6673, otherLanesGoldDiff15m: -5087, selfGoldDiff15m: -1586 },
      { teamGoldDiff15m: -6232, otherLanesGoldDiff15m: -4449, selfGoldDiff15m: -1783 },
    ];
    for (const c of cases) {
      const res = classifyMatch({ win: false, snapshotMinute: 15, ...c });
      assert.equal(res.category, 'unavoidable_loss', JSON.stringify(c));
      assert.equal(res.weaknessWeight, 0.35);
    }
  });

  it('自己ガードは絶対値でなく割合で効く（同じ自分-1800でも他レーン崩壊が大きければ不可抗力）', () => {
    const res = classifyMatch({
      win: false,
      snapshotMinute: 15,
      teamGoldDiff15m: -6300,
      otherLanesGoldDiff15m: -4500,
      selfGoldDiff15m: -1800, // 他4レーンの40%
    });
    assert.equal(res.category, 'unavoidable_loss');
    assert.ok(res.reasons[0].includes('40%'));
  });

  it('敵チーム事故検知がある勝利は拾い勝ちになる', () => {
    const me = makeParticipant({ puuid: 'me', teamId: 100, win: true });
    const enemyTroll = makeParticipant({
      puuid: 'e1',
      teamId: 200,
      win: false,
      championName: 'Sion',
      lane: 'TOP',
      item0: 1001,
      item1: 3006,
      kills: 0,
      deaths: 12,
      assists: 0,
    });
    const enemyTrollRes = detectEnemyTroll([me, enemyTroll], 'me', 1400);

    const res = classifyMatch({
      win: true,
      enemyTroll: enemyTrollRes,
      teamGoldDiff15m: 2200,
      otherLanesGoldDiff15m: 1800,
      selfGoldDiff15m: 400,
    });

    assert.equal(res.category, 'free_win');
    assert.equal(res.label, '拾い勝ち');
    assert.equal(res.weaknessWeight, 1.0);
    assert.ok(res.reasons.some((r) => r.includes('Sion')));
  });

  it('他4レーンが15分で圧倒的リードし自分がビハインドまたは低関与の勝利は拾い勝ちになる', () => {
    const res = classifyMatch({
      win: true,
      snapshotMinute: 15,
      teamGoldDiff15m: 3800,
      otherLanesGoldDiff15m: 4100,
      selfGoldDiff15m: -300,
      selfKillParticipationPct: 35,
      selfDamageSharePct: 12,
    });

    assert.equal(res.category, 'free_win');
    assert.ok(res.reasons[0].includes('+3,800G'));
    assert.ok(res.reasons[0].includes('+4,100G'));
  });

  it('他レーン圧倒・自分低関与ならチーム+2833でも拾い勝ちになる（2026-12-25較正の実試合）', () => {
    // JP1_614753959: チームG差は他レーン+自分で二重に厳しくなるため下限は+2500（SPEC 61）
    const res = classifyMatch({
      win: true,
      snapshotMinute: 15,
      teamGoldDiff15m: 2833,
      otherLanesGoldDiff15m: 3066,
      selfGoldDiff15m: -233,
      selfKillParticipationPct: 28,
      selfDamageSharePct: 8,
    });

    assert.equal(res.category, 'free_win');
  });

  it('自分ゴールド負けでもKP50%以上なら拾い勝ちにしない（2026-12-25本人判断の実試合）', () => {
    // JP1_608006396: JarvanIV JG、チーム+4337/他+4829・自分-492・KP55%・与ダメ11%（SPEC 61）
    const res = classifyMatch({
      win: true,
      snapshotMinute: 15,
      teamGoldDiff15m: 4337,
      otherLanesGoldDiff15m: 4829,
      selfGoldDiff15m: -492,
      selfKillParticipationPct: 55,
      selfDamageSharePct: 11,
    });

    assert.equal(res.category, 'contested');
    assert.ok(res.reasons[0].includes('KP 55%'));
    assert.ok(res.reasons[0].includes('高関与'));
  });

  it('KP41%・与ダメ3%・自分-972GのSUPは拾い勝ちのまま（高関与50%未満）', () => {
    // JP1_607019163: Leona SUP、チーム+4710/他+5682（SPEC 61）
    const res = classifyMatch({
      win: true,
      snapshotMinute: 15,
      teamGoldDiff15m: 4710,
      otherLanesGoldDiff15m: 5682,
      selfGoldDiff15m: -972,
      selfKillParticipationPct: 41,
      selfDamageSharePct: 3,
    });

    assert.equal(res.category, 'free_win');
  });

  it('高関与ガードの境界はKP50%ちょうどから効く', () => {
    const base = {
      win: true,
      snapshotMinute: 15,
      teamGoldDiff15m: 4337,
      otherLanesGoldDiff15m: 4829,
      selfGoldDiff15m: -492,
      selfDamageSharePct: 11,
    };
    assert.equal(
      classifyMatch({ ...base, selfKillParticipationPct: 49 }).category,
      'free_win',
    );
    assert.equal(
      classifyMatch({ ...base, selfKillParticipationPct: 50 }).category,
      'contested',
    );
    // KP不明なら高関与を証明できないため従来どおり自分ゴールドのみで判定
    assert.equal(
      classifyMatch({ ...base, selfKillParticipationPct: null }).category,
      'free_win',
    );
  });

  it('大差勝ちでも自分が対面リードかつ高関与で主導した場合は拾い勝ちにせず勝負試合になる', () => {
    const res = classifyMatch({
      win: true,
      snapshotMinute: 15,
      teamGoldDiff15m: 4500,
      otherLanesGoldDiff15m: 3100,
      selfGoldDiff15m: 1400,
      selfKillParticipationPct: 68,
      selfDamageSharePct: 27,
    });

    assert.equal(res.category, 'contested');
    assert.equal(res.label, '勝負勝ち');
    assert.ok(res.reasons[0].includes('+1,400G'));
  });

  it('タイムライン未取得かつ事故未検知のときは根拠なし断定を避け勝負試合扱いになる', () => {
    const res = classifyMatch({
      win: false,
      hasTimelineData: false,
    });

    assert.equal(res.category, 'contested');
    assert.equal(res.weaknessWeight, 1.0);
    assert.ok(res.evidenceBadges.includes('15分タイムライン未取得'));
    assert.ok(res.reasons[0].includes('15分タイムライン未取得'));
  });

  it('Match-V5のmatch+timelineからextractTeamGoldDiffsAtMinuteとclassifyMatchFromMatchDataが一貫動作する', () => {
    const participants = [
      makeParticipant({ participantId: 1, puuid: 'a-top', teamId: 100, lane: 'TOP', win: false }),
      makeParticipant({ participantId: 2, puuid: 'me', teamId: 100, lane: 'JUNGLE', win: false }),
      makeParticipant({ participantId: 3, puuid: 'a-mid', teamId: 100, lane: 'MIDDLE', win: false }),
      makeParticipant({ participantId: 4, puuid: 'a-adc', teamId: 100, lane: 'BOTTOM', win: false }),
      makeParticipant({ participantId: 5, puuid: 'a-sup', teamId: 100, lane: 'UTILITY', win: false }),
      makeParticipant({ participantId: 6, puuid: 'e-top', teamId: 200, lane: 'TOP', win: true }),
      makeParticipant({ participantId: 7, puuid: 'e-jg', teamId: 200, lane: 'JUNGLE', win: true }),
      makeParticipant({ participantId: 8, puuid: 'e-mid', teamId: 200, lane: 'MIDDLE', win: true }),
      makeParticipant({ participantId: 9, puuid: 'e-adc', teamId: 200, lane: 'BOTTOM', win: true }),
      makeParticipant({ participantId: 10, puuid: 'e-sup', teamId: 200, lane: 'UTILITY', win: true }),
    ];

    const frames = Array.from({ length: 16 }, (_, m) => ({
      timestamp: m * 60_000,
      participantFrames: {
        1: { totalGold: 3000 },
        2: { totalGold: 3400 }, // 自分
        3: { totalGold: 3000 },
        4: { totalGold: 3000 },
        5: { totalGold: 2200 },
        6: { totalGold: 4700 }, // TOP -1700
        7: { totalGold: 3600 }, // 自分対面 -200
        8: { totalGold: 4350 }, // MID -1350
        9: { totalGold: 3500 }, // ADC -500
        10: { totalGold: 2400 }, // SUP -200
      },
    }));

    const timeline = {
      info: {
        participants: participants.map((p) => ({ participantId: p.participantId, puuid: p.puuid })),
        frames,
      },
    };

    const snap = extractTeamGoldDiffsAtMinute({ participants }, timeline, 'me', 15);
    assert.equal(snap.snapshotMinute, 15);
    assert.equal(snap.teamGoldDiff, -3950);
    assert.equal(snap.selfGoldDiff, -200);
    assert.equal(snap.otherLanesGoldDiff, -3750);

    const res = classifyMatchFromMatchData({
      match: { gameDuration: 1500, participants },
      timeline,
      myPuuid: 'me',
    });
    assert.equal(res.category, 'unavoidable_loss');
    assert.equal(res.evidence.teamGoldDiff15m, -3950);
    assert.equal(res.evidence.otherLanesGoldDiff15m, -3750);
    assert.equal(res.evidence.selfGoldDiff15m, -200);
  });

  it('summarizeClassificationDistribution: 複数試合の分類割合を算出できる', () => {
    const samples = [
      // 12/16 ジャーヴァン戦相当（不可抗力負け）
      classifyMatch({ win: false, teamGoldDiff15m: -3501, otherLanesGoldDiff15m: -3201, selfGoldDiff15m: -300, earlyAllyNonSelfDeaths15m: 10 }),
      // 12/17 ザイラ戦相当（序盤ソロキル負け・接戦＝勝負試合）
      classifyMatch({ win: false, teamGoldDiff15m: -1200, otherLanesGoldDiff15m: -600, selfGoldDiff15m: -600 }),
      // 12/11 エリス戦相当（10/5/18 自己主導勝利＝勝負試合）
      classifyMatch({ win: true, teamGoldDiff15m: 2100, otherLanesGoldDiff15m: 900, selfGoldDiff15m: 1200, selfKillParticipationPct: 70, selfDamageSharePct: 26 }),
      // 他レーン圧倒勝利（拾い勝ち）
      classifyMatch({ win: true, teamGoldDiff15m: 4100, otherLanesGoldDiff15m: 4300, selfGoldDiff15m: -200, selfKillParticipationPct: 32, selfDamageSharePct: 14 }),
    ];
    const dist = summarizeClassificationDistribution(samples);
    assert.equal(dist.total, 4);
    assert.equal(dist.counts.free_win, 1);
    assert.equal(dist.counts.unavoidable_loss, 1);
    assert.equal(dist.counts.contested, 2);
    assert.equal(dist.ratesPct.free_win, 25);
    assert.equal(dist.ratesPct.unavoidable_loss, 25);
    assert.equal(dist.ratesPct.contested, 50);
    // 勝負試合2件の勝敗内訳（SPEC 61・2026-12-25本人指摘）
    assert.equal(dist.contestedWin, 1);
    assert.equal(dist.contestedLoss, 1);
    assert.equal(dist.contestedUnknown, 0);
    assert.match(dist.summaryLine, /勝負試合2戦\(50%\)（勝ち1・負け1）/);
  });

  it('classificationLabel: 勝負試合だけ勝敗で分け、勝敗不明は断定しない', () => {
    assert.equal(classificationLabel('contested', true).label, '勝負勝ち');
    assert.equal(classificationLabel('contested', false).label, '勝負負け');
    assert.equal(classificationLabel('contested', null).label, '勝負試合');
    assert.equal(classificationLabel('contested').label, '勝負試合');
    assert.equal(classificationLabel('free_win', true).label, '拾い勝ち');
    assert.equal(classificationLabel('unavoidable_loss', false).label, '不可抗力負け');
    const dist = summarizeClassificationDistribution([
      { category: 'contested', win: true },
      { category: 'contested' },
    ]);
    assert.equal(dist.contestedWin, 1);
    assert.equal(dist.contestedUnknown, 1);
    assert.match(dist.summaryLine, /勝敗不明1/);
  });
});

describe('弱点集計の重み付け（coachTrends & coachTimelineAudit）', () => {
  it('computeTrendAggregates: 不可抗力負け2戦の弱点より勝負試合1戦の弱点が上位になる', () => {
    const analyses = [
      // 不可抗力負け1（death_timeline 12分時点で -4000G）
      {
        win: false,
        role: 'JUNGLE',
        cs_per_min: 5.5,
        vision_per_min: 0.7,
        weaknesses: ['低CS (5.5/分)'],
        death_timeline: [{ min: 12, phase: '序盤', killer: 'LeeSin', teamGoldDiffAtDeath: -4000 }],
      },
      // 不可抗力負け2（明示分類）
      {
        win: false,
        role: 'JUNGLE',
        cs_per_min: 5.4,
        vision_per_min: 0.8,
        weaknesses: ['低CS (5.4/分)'],
        matchClassification: { category: 'unavoidable_loss', weaknessWeight: 0.35 },
        death_timeline: [{ min: 14, phase: '序盤', killer: 'Syndra', teamGoldDiffAtDeath: -3800 }],
      },
      // 勝負試合（重み 1.0）
      {
        win: false,
        role: 'JUNGLE',
        cs_per_min: 6.5,
        vision_per_min: 0.5,
        weaknesses: ['視界不足 (0.5/分)'],
        death_timeline: [{ min: 11, phase: '序盤', killer: 'Viego', teamGoldDiffAtDeath: -400 }],
      },
    ];

    const agg = computeTrendAggregates(analyses);
    assert.equal(agg.classificationBreakdown.unavoidableLoss, 2);
    assert.equal(agg.classificationBreakdown.contested, 1);
    assert.equal(agg.classificationBreakdown.contestedWin, 0);
    assert.equal(agg.classificationBreakdown.contestedLoss, 1);
    assert.equal(agg.classificationBreakdown.freeWin, 0);

    // 視界不足: 重み1.0 (生1回) > 低CS: 重み0.7 (生2回)
    assert.equal(agg.topWeaknesses[0].label, '視界不足');
    assert.equal(agg.topWeaknesses[0].weightedScore, 1);
    assert.equal(agg.topWeaknesses[0].rawCount, 1);
    assert.equal(agg.topWeaknesses[1].label, '低CS');
    assert.equal(agg.topWeaknesses[1].weightedScore, 0.7);
    assert.equal(agg.topWeaknesses[1].rawCount, 2);

    const block = formatMatchClassificationBlock(agg);
    assert.match(block, /勝負試合1戦（勝ち0・負け1）/);
    assert.match(block, /不可抗力負け2戦/);
    assert.match(block, /×0\.35/);
  });

  it('summarizeRecurringHabits: 不可抗力負け2戦のみの課題は反復悪癖に採用せず、勝負試合2戦の課題を採用する', () => {
    const summary = summarizeRecurringHabits([
      {
        win: false,
        weaknesses: ['低CS (5.0)', '視界不足 (0.4)'],
        death_timeline: [{ min: 13, teamGoldDiffAtDeath: MATCH_CLASSIFICATION_THRESHOLDS.FALLBACK_EARLY_DEATH_TEAM_GOLD_DIFF - 500 }],
      },
      {
        win: false,
        weaknesses: ['低CS (5.1)'],
        matchClassification: { category: 'unavoidable_loss' },
      },
      {
        win: false,
        weaknesses: ['視界不足 (0.5)'],
        death_timeline: [{ min: 10, teamGoldDiffAtDeath: -500 }],
      },
      {
        win: true,
        weaknesses: ['視界不足 (0.5)'],
        death_timeline: [{ min: 12, teamGoldDiffAtDeath: 300 }],
      },
    ]);

    assert.ok(summary);
    assert.equal(summary.unavoidableLossCount, 2);
    // 低CSは不可抗力負け2戦のみ(重み0.7 < 1.5)なので除外、視界不足(重み2.35 >= 1.5)のみ採用
    assert.equal(summary.topWeaknesses.length, 1);
    assert.equal(summary.topWeaknesses[0].label, '視界不足');
    assert.equal(summary.topWeaknesses[0].weightedScore, 2.35);
    assert.match(summary.summaryText, /不可抗力負け2戦は重み×0\.35で軽減/);
  });

  it('resolveClassificationForAnalysisRow: 根拠不足の軽量行は断定せず勝負試合(重み1.0)へフォールバックする', () => {
    const res = resolveClassificationForAnalysisRow({ win: false, death_timeline: [] });
    assert.equal(res.category, 'contested');
    assert.equal(res.weaknessWeight, 1.0);
  });

  it('resolveClassificationForAnalysisRow: death_timeline に記録された matchClassification タグを復元する', () => {
    // 15分チームG差は-2000Gだが味方トロール等で不可抗力負け確定済みの行
    const res = resolveClassificationForAnalysisRow({
      win: false,
      death_timeline: [
        { min: 18, teamGoldDiffAtDeath: -2000, matchClassification: 'unavoidable_loss' },
      ],
    });
    assert.equal(res.category, 'unavoidable_loss');
    assert.equal(res.weaknessWeight, MATCH_CLASSIFICATION_WEIGHTS.unavoidable_loss);
  });

  it('auditPlayerHabits: 不可抗力負け2戦のオブジェクト前デス(重み0.7)ではCRITICALにならず、勝負試合2戦(重み2.0)でCRITICALになる', () => {
    const unavoidableOnly = auditPlayerHabits([
      { timestampSec: 280, weight: MATCH_CLASSIFICATION_WEIGHTS.unavoidable_loss }, // ドラゴン湧き20秒前
      { timestampSec: 460, weight: MATCH_CLASSIFICATION_WEIGHTS.unavoidable_loss }, // グラブ湧き20秒前
    ]);
    assert.equal(unavoidableOnly.objectiveThrowDeaths.length, 2);
    assert.equal(unavoidableOnly.objectiveThrowWeightedScore, 0.7);
    assert.equal(unavoidableOnly.primaryHabitTrap.severity, 'CLEAN');

    const contestedTwo = auditPlayerHabits([
      { timestampSec: 280, weight: 1.0 },
      { timestampSec: 460, weight: 1.0 },
    ]);
    assert.equal(contestedTwo.objectiveThrowWeightedScore, 2.0);
    assert.equal(contestedTwo.primaryHabitTrap.severity, 'CRITICAL');
  });
});

describe('詳細スコア・VODタブ・AIレビュー生成側での分類判定共有', () => {
  it('laneDiffAnalyzer / tacticVerifier / postgameJgMetrics / classifyMatchFromMatchData が同一試合で完全一致する分類を返す', () => {
    const participants = [
      makeParticipant({ participantId: 1, puuid: 'a-top', teamId: 100, lane: 'TOP', teamPosition: 'TOP', win: false, championName: 'Aatrox' }),
      makeParticipant({ participantId: 2, puuid: 'me', teamId: 100, lane: 'JUNGLE', teamPosition: 'JUNGLE', win: false, championName: 'JarvanIV' }),
      makeParticipant({ participantId: 3, puuid: 'a-mid', teamId: 100, lane: 'MIDDLE', teamPosition: 'MIDDLE', win: false, championName: 'Orianna' }),
      makeParticipant({ participantId: 4, puuid: 'a-adc', teamId: 100, lane: 'BOTTOM', teamPosition: 'BOTTOM', win: false, championName: 'Jinx' }),
      makeParticipant({ participantId: 5, puuid: 'a-sup', teamId: 100, lane: 'UTILITY', teamPosition: 'UTILITY', win: false, championName: 'Thresh' }),
      makeParticipant({ participantId: 6, puuid: 'e-top', teamId: 200, lane: 'TOP', teamPosition: 'TOP', win: true, championName: 'Darius' }),
      makeParticipant({ participantId: 7, puuid: 'e-jg', teamId: 200, lane: 'JUNGLE', teamPosition: 'JUNGLE', win: true, championName: 'LeeSin' }),
      makeParticipant({ participantId: 8, puuid: 'e-mid', teamId: 200, lane: 'MIDDLE', teamPosition: 'MIDDLE', win: true, championName: 'Syndra' }),
      makeParticipant({ participantId: 9, puuid: 'e-adc', teamId: 200, lane: 'BOTTOM', teamPosition: 'BOTTOM', win: true, championName: 'Caitlyn' }),
      makeParticipant({ participantId: 10, puuid: 'e-sup', teamId: 200, lane: 'UTILITY', teamPosition: 'UTILITY', win: true, championName: 'Lux' }),
    ];

    const frames = Array.from({ length: 16 }, (_, m) => ({
      timestamp: m * 60_000,
      participantFrames: {
        1: { totalGold: 500 + m * 200, minionsKilled: m * 5, jungleMinionsKilled: 0, level: 1 + Math.floor(m * 0.6) },
        2: { totalGold: 500 + m * 240, minionsKilled: 0, jungleMinionsKilled: m * 7, level: 1 + Math.floor(m * 0.7) },
        3: { totalGold: 500 + m * 200, minionsKilled: m * 5, jungleMinionsKilled: 0, level: 1 + Math.floor(m * 0.6) },
        4: { totalGold: 500 + m * 210, minionsKilled: m * 6, jungleMinionsKilled: 0, level: 1 + Math.floor(m * 0.6) },
        5: { totalGold: 500 + m * 150, minionsKilled: m, jungleMinionsKilled: 0, level: 1 + Math.floor(m * 0.5) },
        6: { totalGold: 500 + m * 320, minionsKilled: m * 8, jungleMinionsKilled: 0, level: 1 + Math.floor(m * 0.75) },
        7: { totalGold: 500 + m * 250, minionsKilled: 0, jungleMinionsKilled: m * 7, level: 1 + Math.floor(m * 0.7) },
        8: { totalGold: 500 + m * 300, minionsKilled: m * 8, jungleMinionsKilled: 0, level: 1 + Math.floor(m * 0.75) },
        9: { totalGold: 500 + m * 260, minionsKilled: m * 7, jungleMinionsKilled: 0, level: 1 + Math.floor(m * 0.65) },
        10: { totalGold: 500 + m * 170, minionsKilled: m, jungleMinionsKilled: 0, level: 1 + Math.floor(m * 0.55) },
      },
      events: [],
    }));

    const timeline = {
      info: {
        participants: participants.map((p) => ({ participantId: p.participantId, puuid: p.puuid })),
        frames,
      },
    };
    const flatMatch: any = { matchId: 'JP1_SHARED_TEST', gameDuration: 1500, participants };
    const rawMatch: any = { metadata: { matchId: 'JP1_SHARED_TEST' }, info: { gameDuration: 1500, participants } };

    const directFlat = classifyMatchFromMatchData({ match: flatMatch, timeline, myPuuid: 'me' });
    const directRaw = classifyMatchFromMatchData({ match: rawMatch, timeline, myPuuid: 'me' });
    const laneReport = analyzeLaneBreakdown(rawMatch, timeline, 'me');
    const tacticReport = verifyMatchTactics(flatMatch, timeline, 'me');
    const jgReport = analyzePostgameJgMetrics(flatMatch, timeline, 'me');

    assert.equal(directFlat.category, 'unavoidable_loss');
    assert.equal(directRaw.category, directFlat.category);
    assert.equal(directRaw.evidence.teamGoldDiff15m, directFlat.evidence.teamGoldDiff15m);
    assert.equal(laneReport?.matchClassification?.category, directFlat.category);
    assert.equal(laneReport?.matchClassification?.weaknessWeight, directFlat.weaknessWeight);
    assert.equal(tacticReport?.matchClassification?.category, directFlat.category);
    assert.equal(tacticReport?.matchClassification?.evidence.teamGoldDiff15m, directFlat.evidence.teamGoldDiff15m);
    assert.equal(jgReport.matchClassification?.category, directFlat.category);
    assert.equal(jgReport.matchClassification?.weaknessWeight, directFlat.weaknessWeight);
  });

  it('formatRegeneratedAnalysis と分類別ガイダンスが3分類を正しく引き継ぐ', () => {
    const cls = classifyMatch({
      win: false,
      snapshotMinute: 15,
      teamGoldDiff15m: -3800,
      otherLanesGoldDiff15m: -3500,
      selfGoldDiff15m: -300,
    });
    const formatted = formatRegeneratedAnalysis({
      result: {
        win: false,
        champion: 'JarvanIV',
        enemyChampion: 'LeeSin',
        role: 'JUNGLE',
        queueId: 420,
        kda: '3/2/5',
        kdaRatio: '4.00',
        csPerMin: '6.2',
        visionPerMin: '0.90',
        damage: 14000,
        gameDuration: '25分',
      },
      weaknesses: [],
      deathTimeline: [],
      advice: 'テスト振り返り',
      focus: null,
      focusAchieved: null,
      matchId: 'JP1_REGEN_1',
      champion: 'JarvanIV',
      matchClassification: cls,
    });

    assert.equal(formatted.matchClassification?.category, 'unavoidable_loss');
    assert.equal(formatted.matchClassification?.label, '不可抗力負け');
    assert.equal(formatted.matchClassification?.weaknessWeight, 0.35);
    assert.ok((formatted.matchClassification?.evidenceBadges?.length ?? 0) > 0);
    assert.match(getClassificationReviewGuidance(cls), /不可抗力負け/);
    assert.match(getClassificationVodGuidance(cls), /不可抗力負け/);
  });
});
