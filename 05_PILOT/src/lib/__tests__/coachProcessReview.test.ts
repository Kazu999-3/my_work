import test from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateProcessScorecard,
  extractProcessHighlights,
  buildDecisionDrills,
  recommendYunikaArticles,
  evaluateHabitGraduation,
  type HabitHistoryEntry,
} from '../coachProcessReview';
import { TEMPO_THRESHOLDS, type PostgameTempoReport } from '../postgameTempo';

function makeMockReport(overrides: Partial<PostgameTempoReport> = {}): PostgameTempoReport {
  return {
    matchId: 'JP1_999999',
    myChampion: 'Zyra',
    opponentChampion: 'Viego',
    position: 'JUNGLE',
    isWin: false,
    durationStr: '28:10',
    kdaStr: '4/3/8',
    analyzedUntilMin: 15,
    replay: {
      rows: [],
      lossSegments: [{ minute: 7, dCsDiff: -6, dGoldDiff: -450, cause: 'recall', events: [] }],
      breakdown: [
        { cause: 'death', minutes: 0, csDiff: 0, goldDiff: 0 },
        { cause: 'recall', minutes: 2, csDiff: -6, goldDiff: -450 },
        { cause: 'lane', minutes: 13, csDiff: 4, goldDiff: 200 },
      ],
      final: { csDiff: -2, goldDiff: -250, xpDiff: -100 },
      invadeEvents: [{ minute: 14, enemyJgCsDelta: 4, side: 'BOT' }],
    },
    recalls: [
      {
        kind: 'recall',
        startMs: 360000,
        timeStr: '6:00',
        items: ['ブーツ'],
        goldBefore: 620,
        goldBeforeAtMin: 6,
        relCs: -4,
        relGold: -200,
        windowStr: '6:00-8:00',
        opponentAlsoBacked: false,
      },
      {
        kind: 'recall',
        startMs: 600000,
        timeStr: '10:00',
        items: ['ロングソード'],
        goldBefore: 550,
        goldBeforeAtMin: 10,
        relCs: -2,
        relGold: -150,
        windowStr: '10:00-12:00',
        opponentAlsoBacked: false,
      },
    ],
    buildAudit: {
      boots: { status: 'good', verdict: '良好', details: [] },
      grievousWounds: { status: 'na', verdict: '不要', details: [] },
    },
    prescriptions: [
      {
        id: 'low_gold_recall',
        severity: 'high',
        title: '細切れリコール統合',
        triggerEvidence: '低ゴールド帰還2回',
        actionRule: '900G以上貯めてから帰還する',
      },
      {
        id: 'counter_jungle',
        severity: 'high',
        title: 'カジャ時の縦割りJG判断',
        triggerEvidence: '14:00に自陣森侵入(+4CS)',
        actionRule: '逆サイドレーン主導権を見て縦割り交換する',
      },
    ],
    thresholds: TEMPO_THRESHOLDS,
    ...overrides,
  };
}

test('プロセス通信簿は勝敗に依存せず5項目100点満点で採点する', () => {
  const report = makeMockReport({ isWin: false });
  const card = evaluateProcessScorecard(report);
  assert.equal(card.items.length, 5);
  assert.ok(card.totalScore >= 0 && card.totalScore <= 100);
  // 細切れリコールとカジャ処方箋があるため満点ではない
  assert.ok(card.totalScore < 85);

  // 処方箋ゼロ・ミスゼロの負け試合でも高評価（S/A）になる
  const cleanLoss = makeMockReport({
    isWin: false,
    prescriptions: [],
    recalls: [],
    replay: {
      rows: [],
      lossSegments: [],
      breakdown: [
        { cause: 'death', minutes: 0, csDiff: 0, goldDiff: 0 },
        { cause: 'recall', minutes: 0, csDiff: 0, goldDiff: 0 },
        { cause: 'lane', minutes: 15, csDiff: 12, goldDiff: 600 },
      ],
      final: { csDiff: 12, goldDiff: 600, xpDiff: 400 },
      invadeEvents: [],
    },
    buildAudit: {
      boots: { status: 'good', verdict: '良好', details: [] },
      grievousWounds: { status: 'na', verdict: '不要', details: [] },
    },
  });
  const cleanCard = evaluateProcessScorecard(cleanLoss);
  assert.equal(cleanCard.totalScore, 100);
  assert.equal(cleanCard.grade, 'S');
});

test('勝ち試合の隠れミスと負け試合の好判断を抽出できる', () => {
  const winWithMistake = makeMockReport({ isWin: true });
  const hl = extractProcessHighlights(winWithMistake);
  assert.match(hl.hiddenMistake.badge, /勝ったけど危なかった/);
  assert.equal(hl.hiddenMistake.title, '細切れリコール統合');

  const lossWithGood = makeMockReport({ isWin: false });
  const hlLoss = extractProcessHighlights(lossWithGood);
  assert.match(hlLoss.reproducibleGoodPlay.badge, /負けても再現すべき/);
});

test('実戦盤面ドリルとゆにか記事TOP3レコメンドを生成できる', () => {
  const report = makeMockReport();
  const drills = buildDecisionDrills(report);
  assert.equal(drills.length, 2);
  assert.equal(drills[0].options.length, 3);
  assert.match(drills[0].studyUrl, /\/library\?channel=/);

  const recs = recommendYunikaArticles(report);
  assert.equal(recs.length, 3);
  assert.ok(recs.some((r) => r.key === 'recall'));
  assert.ok(recs.some((r) => r.key === 'vertical'));
});

test('悪癖の卒業トラッカーは5試合連続ゼロで卒業・再発時は再発アラートを出す', () => {
  const fiveClean: HabitHistoryEntry[] = [1, 2, 3, 4, 5].map((i) => ({
    matchId: `M${i}`,
    recordedAt: `2026-12-0${i}T10:00:00Z`,
    triggered: [],
  }));
  const res1 = evaluateHabitGraduation(fiveClean);
  const recall1 = res1.find((r) => r.key === 'low_gold_recall')!;
  assert.equal(recall1.status, 'graduated');
  assert.equal(recall1.cleanStreak, 5);

  // 6試合目で再発
  const relapsedHistory: HabitHistoryEntry[] = [
    { matchId: 'M6', recordedAt: '2026-12-06T10:00:00Z', triggered: ['low_gold_recall'] },
    ...fiveClean,
  ];
  const res2 = evaluateHabitGraduation(relapsedHistory);
  const recall2 = res2.find((r) => r.key === 'low_gold_recall')!;
  assert.equal(recall2.status, 'relapsed');
  assert.equal(recall2.cleanStreak, 0);
});
