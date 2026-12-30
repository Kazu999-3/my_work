import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractMistakeScenesFromAnalyses,
  extractTimestampClipsFromKnowledge,
  matchClipsForContext,
  mapVodPointToSituation,
  normalizeRoleForMistake,
  type CoachAnalysisForMistake,
  type LibraryKnowledgeRow,
} from '../mistakeClips';
import type { KnowledgeCard } from '../knowledgeCard';
import type { VodReviewPoint } from '../postgameJgMetrics';

function makeCard(overrides: Partial<KnowledgeCard> = {}): KnowledgeCard {
  return {
    id: 'kc_test_1',
    category: 'decision_reason',
    championId: 'JarvanIV',
    enemyChampionId: null,
    role: 'JUNGLE',
    situationTag: 'early_death',
    targetEntities: [],
    timePhase: 'early',
    ruleSummary: '序盤スカトル戦で敵ミッドの寄りが早い場合は即撤退する',
    condition: 'Lv3スカトル合流時',
    exception: null,
    actionTrigger: 'ミッド主導権が無ければスカトルを捨てる',
    source: {
      videoId: 'dQw4w9WgXcQ',
      timestampSec: 185,
      timestampLabel: '03:05',
    },
    metrics: {
      confidenceScore: 0.9,
      helpfulCount: 2,
      missCount: 0,
      knownCount: 0,
      recurrenceBeforeRate: null,
      recurrenceAfterRate: null,
      effectiveScore: 0.78,
    },
    status: 'active',
    updatedAt: '2026-12-28T00:00:00.000Z',
    ...overrides,
  };
}

test('normalizeRoleForMistake: PILOT_DESIGN.md 6.3 の全表記ゆれを吸収する（同値分割）', () => {
  assert.equal(normalizeRoleForMistake('TOP'), 'TOP');
  assert.equal(normalizeRoleForMistake('JG'), 'JUNGLE');
  assert.equal(normalizeRoleForMistake('JUNGLE'), 'JUNGLE');
  assert.equal(normalizeRoleForMistake('MIDDLE'), 'MID');
  assert.equal(normalizeRoleForMistake('BOTTOM'), 'ADC');
  assert.equal(normalizeRoleForMistake('BOT'), 'ADC');
  assert.equal(normalizeRoleForMistake('UTILITY'), 'SUP');
  assert.equal(normalizeRoleForMistake('SUPPORT'), 'SUP');
  assert.equal(normalizeRoleForMistake(null), 'JUNGLE');
});

test('extractMistakeScenesFromAnalyses: 孤立・序盤・連続デスを優先抽出し上限を守る（境界値）', () => {
  const analyses: CoachAnalysisForMistake[] = [
    {
      match_id: 'JP1_100',
      champion: 'JarvanIV',
      enemy_champion: 'Vi',
      role: 'JUNGLE',
      win: false,
      deaths: 4,
      created_at: '2026-12-28T01:00:00Z',
      weaknesses: ['デスの質 (孤立1回・連続デス2回・直後喪失1回)'],
      death_timeline: [
        { min: 4, phase: '序盤', killer: 'Vi', nearbyFightKills: 0, teamGoldDiffAtDeath: -500 },
        { min: 7, phase: '序盤', killer: 'Vi', nearbyFightKills: 1, teamGoldDiffAtDeath: -1200 },
        { min: 20, phase: '中盤', killer: 'Ahri', nearbyFightKills: 4, teamGoldDiffAtDeath: -2500 },
        { min: 28, phase: '終盤', killer: 'Jinx', nearbyFightKills: 2, teamGoldDiffAtDeath: -3000 },
      ],
    },
  ];

  const scenes = extractMistakeScenesFromAnalyses(analyses, { maxPerMatch: 2, maxTotal: 10 });
  assert.equal(scenes.length, 2);
  // 7分デス（連続+序盤+オブジェクト影響=62点）と4分デス（孤立+序盤=52点）の上位2件が抽出される
  const scene4 = scenes.find((s) => s.deathMinute === 4);
  const scene7 = scenes.find((s) => s.deathMinute === 7);
  assert.ok(scene4, '4分デスが抽出される');
  assert.ok(scene7, '7分デスが抽出される');
  assert.ok(scene4.situationTags.includes('early_death'));
  assert.ok(scene4.situationTags.includes('rapid_death'));
  assert.ok(scene4.reasonBadges.includes('単独デス'));
  assert.ok(!scene4.reasonBadges.includes('孤立デス'));
  assert.ok(scene4.reasonBadges.includes('序盤デス'));
  assert.equal(scene4.playedAt, null);
  assert.ok(scene7.reasonBadges.includes('連続デス'));
  assert.ok(scene7.reasonBadges.includes('オブジェクト影響'));
});

test('extractMistakeScenesFromAnalyses (SPEC 82): isIsolated に応じて孤立デス・単独デス・交戦圏内を正しく出し分ける', () => {
  const analyses: CoachAnalysisForMistake[] = [
    {
      match_id: 'JP1_ISO',
      champion: 'JarvanIV',
      enemy_champion: 'Vi',
      role: 'JUNGLE',
      win: false,
      deaths: 3,
      played_at: '2026-12-27T12:00:00.000Z',
      created_at: '2026-12-28T01:00:00.000Z',
      death_timeline: [
        { min: 12, phase: '中盤', killer: 'Vi', nearbyFightKills: 1, isIsolated: true, nearestAllyDistance: 3600 },
        { min: 18, phase: '中盤', killer: 'Ahri', nearbyFightKills: 0, isIsolated: false, nearestAllyDistance: 1200 },
        { min: 24, phase: '終盤', killer: 'Jinx', nearbyFightKills: 0, isIsolated: null, nearestAllyDistance: null },
      ],
    },
  ];

  const scenes = extractMistakeScenesFromAnalyses(analyses, { maxPerMatch: 3, maxTotal: 10 });
  assert.equal(scenes.length, 3);

  const isolatedScene = scenes.find((s) => s.deathMinute === 12);
  const inFightScene = scenes.find((s) => s.deathMinute === 18);
  const legacySoloScene = scenes.find((s) => s.deathMinute === 24);
  assert.ok(isolatedScene);
  assert.ok(inFightScene);
  assert.ok(legacySoloScene);

  // 判定済み孤立デス → 「孤立デス」バッジ＋加点
  assert.ok(isolatedScene.reasonBadges.includes('孤立デス'));
  assert.ok(!isolatedScene.reasonBadges.includes('単独デス'));
  assert.ok(isolatedScene.situationTags.includes('rapid_death'));

  // 判定済み交戦圏内（isIsolated:false かつ nearbyFightKills:0） → 孤立・単独バッジなし、孤立分の加点なし
  assert.ok(!inFightScene.reasonBadges.includes('孤立デス'));
  assert.ok(!inFightScene.reasonBadges.includes('単独デス'));
  assert.ok(!inFightScene.situationTags.includes('rapid_death'));
  assert.equal(isolatedScene.severityScore - inFightScene.severityScore, 30);

  // 未判定（isIsolated:null）かつ nearbyFightKills:0 → 孤立と断定せず「単独デス」
  assert.ok(legacySoloScene.reasonBadges.includes('単独デス'));
  assert.ok(!legacySoloScene.reasonBadges.includes('孤立デス'));
  assert.equal(legacySoloScene.severityScore, isolatedScene.severityScore);
});

test('extractMistakeScenesFromAnalyses (SPEC 82): 表示用 playedAt には played_at だけを使い created_at を入れない', () => {
  const analyses: CoachAnalysisForMistake[] = [
    {
      match_id: 'JP1_WITH_PLAYED_AT',
      champion: 'JarvanIV',
      enemy_champion: 'Vi',
      role: 'JUNGLE',
      win: false,
      deaths: 1,
      played_at: '2026-12-27T10:00:00.000Z',
      created_at: '2026-12-28T01:00:00.000Z',
      death_timeline: [{ min: 5, phase: '序盤', killer: 'Vi', nearbyFightKills: 0, isIsolated: true }],
    },
    {
      match_id: 'JP1_NULL_PLAYED_AT',
      champion: 'Vi',
      enemy_champion: 'LeeSin',
      role: 'JUNGLE',
      win: false,
      deaths: 1,
      played_at: null,
      created_at: '2026-12-29T01:00:00.000Z',
      death_timeline: [{ min: 6, phase: '序盤', killer: 'LeeSin', nearbyFightKills: 0, isIsolated: true }],
    },
    {
      match_id: 'JP1_OMITTED_PLAYED_AT',
      champion: 'Zyra',
      enemy_champion: 'Viego',
      role: 'JUNGLE',
      win: false,
      deaths: 1,
      created_at: '2026-12-26T01:00:00.000Z',
      death_timeline: [{ min: 7, phase: '序盤', killer: 'Viego', nearbyFightKills: 0, isIsolated: true }],
    },
  ];

  const scenes = extractMistakeScenesFromAnalyses(analyses, { maxPerMatch: 1, maxTotal: 10 });
  assert.equal(scenes.length, 3);

  const byMatch = new Map(scenes.map((s) => [s.matchId, s]));
  assert.equal(byMatch.get('JP1_WITH_PLAYED_AT')?.playedAt, '2026-12-27T10:00:00.000Z');
  assert.equal(byMatch.get('JP1_NULL_PLAYED_AT')?.playedAt, null);
  assert.equal(byMatch.get('JP1_OMITTED_PLAYED_AT')?.playedAt, null);

  // 並び順のフォールバックは created_at を許容しつつ表示用 playedAt には入れない
  assert.deepEqual(
    scenes.map((s) => s.matchId),
    ['JP1_NULL_PLAYED_AT', 'JP1_WITH_PLAYED_AT', 'JP1_OMITTED_PLAYED_AT'],
  );
});

test('extractTimestampClipsFromKnowledge: Markdown時刻リンクを抽出し5秒未満やメタ行を除外する（境界値）', () => {
  const rows: LibraryKnowledgeRow[] = [
    {
      id: 44860,
      title: 'ゼリのレーン戦とビルド最適化',
      source_url: 'https://www.youtube.com/watch?v=yeXh5ZEANIg',
      tags: ['Zeri', 'ADC'],
      content: [
        '> 📺 **元動画情報** [▶ 00:10](https://youtu.be/yeXh5ZEANIg?t=10)',
        '### タイトル冒頭 [▶ 00:04](https://youtu.be/yeXh5ZEANIg?t=4)',
        '### ルール1: 序盤のミニオン優位とウェーブ管理 [▶ 01:03](https://youtu.be/yeXh5ZEANIg?t=63)',
        '- **孤立デスを防ぐ立ち位置**: 視界なしの深追いは厳禁 [▶ 12:30](https://youtu.be/yeXh5ZEANIg?t=750)',
      ].join('\n'),
    },
  ];

  const clips = extractTimestampClipsFromKnowledge(rows);
  assert.equal(clips.length, 2);
  assert.equal(clips[0].videoId, 'yeXh5ZEANIg');
  assert.equal(clips[0].timestampSec, 63);
  assert.equal(clips[0].timestampLabel, '01:03');
  assert.equal(clips[0].youtubeUrl, 'https://youtu.be/yeXh5ZEANIg?t=63');
  assert.ok(clips[0].inferredTags.includes('wave_management'));
  assert.equal(clips[1].timestampSec, 750);
  assert.ok(clips[1].inferredTags.includes('rapid_death'));
});

test('matchClipsForContext: 第1優先knowledge_cards → 第2補完personal_knowledge の二段構えと0件非表示', () => {
  const cards: KnowledgeCard[] = [
    makeCard({ id: 'kc_j4_early', championId: 'JarvanIV', role: 'JUNGLE', situationTag: 'early_death' }),
    makeCard({ id: 'kc_demoted', championId: 'JarvanIV', role: 'JUNGLE', situationTag: 'early_death', status: 'demoted', source: { videoId: 'aaaaaaaaaaa', timestampSec: 90, timestampLabel: '01:30' } }),
  ];
  const libraryClips = extractTimestampClipsFromKnowledge([
    {
      id: 50001,
      title: 'JarvanIV ジャングル序盤スカトルと孤立デス回避',
      source_url: 'https://www.youtube.com/watch?v=bbbbbbbbbbb',
      tags: ['JarvanIV', 'JG'],
      content: '### 序盤の孤立デスを避けるスカトル判断 [▶ 03:20](https://youtu.be/bbbbbbbbbbb?t=200)',
    },
    {
      id: 50002,
      title: 'Renekton トップレーンビルド解説',
      source_url: 'https://www.youtube.com/watch?v=ccccccccccc',
      tags: ['Renekton', 'TOP'],
      content: '### デスダンスの購入タイミング [▶ 15:00](https://youtu.be/ccccccccccc?t=900)',
    },
  ]);

  // 1. knowledge_cards が1件目に入り、不足1件を library_timestamp が補完する
  const matched = matchClipsForContext(
    {
      champion: 'JarvanIV',
      enemyChampion: 'Vi',
      role: 'JUNGLE',
      situationTags: ['early_death', 'rapid_death'],
      timePhase: 'early',
    },
    { knowledgeCards: cards, libraryClips },
    { maxClips: 2 }
  );
  assert.equal(matched.length, 2);
  assert.equal(matched[0].sourceKind, 'knowledge_card');
  assert.equal(matched[0].cardId, 'kc_j4_early');
  assert.equal(matched[1].sourceKind, 'library_timestamp');
  assert.equal(matched[1].videoId, 'bbbbbbbbbbb');

  // 2. 無関係なチャンピオン・ロール・状況では0件を返す（出さない勇気）
  const unmatched = matchClipsForContext(
    {
      champion: 'Sona',
      enemyChampion: 'Lulu',
      role: 'SUP',
      situationTags: ['object_setup'],
      timePhase: 'late',
    },
    { knowledgeCards: cards, libraryClips },
    { maxClips: 2 }
  );
  assert.equal(unmatched.length, 0);
});

test('mapVodPointToSituation: VodReviewPoint種別を正しくsituationTagsとtimePhaseに変換する', () => {
  const objPoint: VodReviewPoint = {
    id: 'p1',
    timestampMs: 960_000, // 16分 → mid
    timeStr: '16:00',
    type: 'OBJECTIVE_DEATH',
    importance: 'HIGH',
    title: 'ドラゴン直前デス',
    description: '',
    vodTip: '',
  };
  const mapped = mapVodPointToSituation(objPoint);
  assert.equal(mapped.timePhase, 'mid');
  assert.ok(mapped.situationTags.includes('object_setup'));
});
