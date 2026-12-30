import test from 'node:test';
import assert from 'node:assert/strict';
import {
  REMAKE_SKIP_SEC,
  isRemakeDuration,
  extractTopWeaknesses,
  extractMatchupNotesFromStrategy,
  formatBridgeMission,
  normalizeNextMatchRuleForBridge,
  formatBridgeBenchmark,
  buildScouterTags,
  extractRecentMistakeFocus,
  normalizeRoleForBenchmark,
} from '../overlayCoachBridge';

test('境界値分析: isRemakeDuration は 300秒未満のみ true を返す', () => {
  assert.equal(REMAKE_SKIP_SEC, 300);
  assert.equal(isRemakeDuration(0), true);
  assert.equal(isRemakeDuration(180), true);
  assert.equal(isRemakeDuration(299), true);
  assert.equal(isRemakeDuration(300), false);
  assert.equal(isRemakeDuration(301), false);
  assert.equal(isRemakeDuration(1800), false);
  // 不正値・未指定は誤スキップしない
  assert.equal(isRemakeDuration(null), false);
  assert.equal(isRemakeDuration(undefined), false);
  assert.equal(isRemakeDuration(-10), false);
  assert.equal(isRemakeDuration(Number.NaN), false);
});

test('同値分割: extractTopWeaknesses は不可抗力負け(0.35重み)を考慮し上位3件を返す', () => {
  assert.deepEqual(extractTopWeaknesses([]), []);

  const rows = [
    // 勝負試合(重み1.0)で2回出た「視界不足」 => 2.0
    { win: false, weaknesses: ['視界不足 (ワード少ない)'], match_classification: { category: 'contested', weaknessWeight: 1.0 } },
    { win: true, weaknesses: ['視界不足'], match_classification: { category: 'contested', weaknessWeight: 1.0 } },
    // 不可抗力負け(重み0.35)で3回出た「孤立デス」 => 1.05
    { win: false, weaknesses: ['孤立デス'], match_classification: { category: 'unavoidable_loss', weaknessWeight: 0.35 } },
    { win: false, weaknesses: ['孤立デス'], match_classification: { category: 'unavoidable_loss', weaknessWeight: 0.35 } },
    { win: false, weaknesses: ['孤立デス'], match_classification: { category: 'unavoidable_loss', weaknessWeight: 0.35 } },
    // 勝負試合で1回出た「序盤ガンク遅れ」 => 1.0
    { win: false, weaknesses: ['序盤ガンク遅れ'], match_classification: { category: 'contested', weaknessWeight: 1.0 } },
    // 4位以下になる「ファーム不足」 => 0.35
    { win: false, weaknesses: ['ファーム不足'], match_classification: { category: 'unavoidable_loss', weaknessWeight: 0.35 } },
  ];

  const top3 = extractTopWeaknesses(rows, 3);
  assert.equal(top3.length, 3);
  assert.equal(top3[0].label, '視界不足');
  assert.equal(top3[0].count, 2);
  assert.equal(top3[0].weightedScore, 2);
  assert.equal(top3[1].label, '孤立デス');
  assert.equal(top3[1].count, 3);
  assert.equal(top3[1].weightedScore, 1.05);
  assert.equal(top3[2].label, '序盤ガンク遅れ');
});

test('同値分割: extractMatchupNotesFromStrategy は本人のメモを優先して最大3行返す', () => {
  assert.deepEqual(extractMatchupNotesFromStrategy(null), []);
  assert.deepEqual(extractMatchupNotesFromStrategy(''), []);

  const strategy = [
    '# vs LeeSin',
    '- Lv3のリバー戦は無理に付き合わずフルクリア優先',
    '- Qをミニオン裏で防ぐ意識を持つ',
    '【振り返り 2026-12-20】赤バフ側インベード警戒ワードを1:20に置く',
    '【実戦メモ 2026-12-27】Lv6前は絶対に1v1を受けない',
  ].join('\n');

  const notes = extractMatchupNotesFromStrategy(strategy, 3);
  assert.equal(notes.length, 3);
  assert.match(notes[0], /2026-12-27/);
  assert.match(notes[1], /2026-12-20/);
  assert.match(notes[2], /フルクリア優先/);
});

test('formatBridgeMission と normalizeNextMatchRuleForBridge の正常系・異常系', () => {
  assert.equal(formatBridgeMission(null), null);
  assert.equal(formatBridgeMission({ metric: 'deaths', target: 'invalid' }), null);

  const m = formatBridgeMission({
    id: 42,
    metric: 'vision_per_min',
    target: 1.25,
    baseline: 0.9,
    role: 'JUNGLE',
    action_rule: 'リコール毎にコントロールワード1個',
  });
  assert.ok(m);
  assert.equal(m.summaryLine, '視界スコア/分 1.25以上');
  assert.equal(m.actionRule, 'リコール毎にコントロールワード1個');

  assert.equal(normalizeNextMatchRuleForBridge(null), null);
  assert.equal(normalizeNextMatchRuleForBridge({ title: '空', actionRule: '   ' }), null);
  const rule = normalizeNextMatchRuleForBridge({
    title: 'リコール徹底',
    actionRule: '1200G溜まったら即リコールしてオブジェクト前に合流',
    savedAt: '2026-12-28T00:00:00Z',
  });
  assert.deepEqual(rule, {
    title: 'リコール徹底',
    actionRule: '1200G溜まったら即リコールしてオブジェクト前に合流',
    savedAt: '2026-12-28T00:00:00Z',
  });
});

test('案A・C: formatBridgeBenchmark と buildScouterTags（推測ゼロの事実タグ）', () => {
  assert.equal(normalizeRoleForBenchmark('jg'), 'JUNGLE');
  assert.equal(normalizeRoleForBenchmark('sup'), 'UTILITY');
  assert.equal(formatBridgeBenchmark(null, 'EMERALD IV', 'JG'), null);

  const bench = formatBridgeBenchmark(
    { cs_per_min: 6.44, vision_per_min: 1.126, deaths: 4.82 },
    'EMERALD IV',
    'JG',
  );
  assert.deepEqual(bench, {
    tier: 'EMERALD IV',
    role: 'JUNGLE',
    csPerMin: 6.4,
    visionPerMin: 1.13,
    deaths: 4.8,
  });

  assert.deepEqual(buildScouterTags({ analyses: [] }), []);

  const tags = buildScouterTags({
    myChampion: 'Zyra',
    enemyChampion: 'LeeSin',
    analyses: [
      { win: true, champion: 'Zyra', enemy_champion: 'LeeSin' },
      { win: true, champion: 'Zyra', enemy_champion: 'Vi' },
      { win: false, champion: 'Zyra', enemy_champion: 'LeeSin' },
    ],
  });
  assert.equal(tags.length, 3);
  assert.equal(tags[0].label, 'vs対面 1勝1敗(50%)');
  assert.equal(tags[1].label, '自チャンプ直近3戦 67%');
  assert.equal(tags[2].label, '🔥 2連勝中');
});

test('extractRecentMistakeFocus: death_timeline から最多の悪質デスパターンを1件抽出する', () => {
  assert.equal(extractRecentMistakeFocus([]), null);
  assert.equal(extractRecentMistakeFocus([{ death_timeline: [{ min: 5, nearbyFightKills: 0 }] }]), null);

  const focus = extractRecentMistakeFocus([
    {
      death_timeline: [
        { min: 4, nearbyFightKills: 0 },
        { min: 7, nearbyFightKills: 0 },
        { min: 24, nearbyFightKills: 2 },
      ],
    },
    {
      death_timeline: [{ min: 6, nearbyFightKills: 0 }],
    },
  ]);
  assert.ok(focus);
  assert.equal(focus.category, 'early_solo');
  assert.equal(focus.label, '序盤(10分以内)の単独デス');
  assert.equal(focus.count, 3);
});

test('extractRecentMistakeFocus (SPEC 82): isIsolated に応じて単独系集計と孤立ラベルを出し分ける', () => {
  // 1. 判定済み孤立（isIsolated:true）のみが根拠なら「孤立デス」ラベルを使う
  const confirmedIsolated = extractRecentMistakeFocus([
    {
      death_timeline: [
        { min: 4, nearbyFightKills: 2, isIsolated: true },
        { min: 8, nearbyFightKills: 0, isIsolated: true },
      ],
    },
  ]);
  assert.ok(confirmedIsolated);
  assert.equal(confirmedIsolated.category, 'early_solo');
  assert.equal(confirmedIsolated.label, '序盤(10分以内)の孤立デス');
  assert.equal(confirmedIsolated.count, 2);

  // 2. 判定済み交戦圏内（isIsolated:false）は nearbyFightKills:0 でも単独系カテゴリに数えない
  const inFightOnly = extractRecentMistakeFocus([
    {
      death_timeline: [
        { min: 4, nearbyFightKills: 0, isIsolated: false },
        { min: 7, nearbyFightKills: 0, isIsolated: false },
        { min: 14, nearbyFightKills: 0, isIsolated: false },
        { min: 16, nearbyFightKills: 0, isIsolated: false },
      ],
    },
  ]);
  assert.equal(inFightOnly, null);

  // 3. 判定済み孤立と既存データ（isIsolated無し）が混在する場合は孤立と断定せず「単独デス」
  const mixed = extractRecentMistakeFocus([
    {
      death_timeline: [
        { min: 5, nearbyFightKills: 0, isIsolated: true },
        { min: 8, nearbyFightKills: 0 },
      ],
    },
  ]);
  assert.ok(mixed);
  assert.equal(mixed.category, 'early_solo');
  assert.equal(mixed.label, '序盤(10分以内)の単独デス');
  assert.equal(mixed.count, 2);
});
