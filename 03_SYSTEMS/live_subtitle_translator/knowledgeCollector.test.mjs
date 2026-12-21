import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDictionaryIndex,
  scoreSubtitle,
  annotateLogs,
  segmentMatches,
  buildPilotKnowledgeExport,
  formatMatchesAsText,
} from './knowledgeCollector.mjs';

const dictIndex = buildDictionaryIndex([
  { term: 'Zyra', translation: 'ザイラ', category: 'champion' },
  { term: 'Wukong', translation: 'ウーコン', category: 'champion' },
  { term: 'Stranglethorns', translation: '茨の絞首台 (ザイラR)', category: 'skill' },
]);

test('辞書だけ（チャンピオン+スキル=25点）では大事な場面にならない', () => {
  const r = scoreSubtitle(
    { translatedText: 'ザイラが茨の絞首台を構えている', matchedCategories: [] },
    dictIndex,
  );
  assert.equal(r.score, 25);
  assert.equal(r.isImportant, false);
  assert.deepEqual(r.champions, ['Zyra']);
  assert.deepEqual(r.skills, ['Stranglethorns']);
});

test('オブジェクト40点は単独で大事な場面になる（既存挙動を維持）', () => {
  const r = scoreSubtitle(
    { translatedText: 'ドラゴンを取った', matchedCategories: ['オブジェクト'] },
    dictIndex,
  );
  assert.equal(r.score, 40);
  assert.equal(r.isImportant, true);
});

test('Pilot注目チャンピオンは+20で閾値を越える', () => {
  const base = scoreSubtitle(
    { translatedText: 'ウーコンが川にいる', matchedCategories: [] },
    dictIndex,
  );
  assert.equal(base.score, 10);
  assert.equal(base.isImportant, false);
  const boosted = scoreSubtitle(
    { translatedText: 'ウーコンが川にいる', matchedCategories: [] },
    dictIndex,
    { focusChampions: ['Wukong'] },
  );
  assert.equal(boosted.score, 30);
  assert.equal(boosted.isImportant, true);
});

const logs = [
  { timestamp: '2026-12-22T01:00:00Z', timeLabel: '01:00:00', translatedText: '試合開始', matchedCategories: [] },
  { timestamp: '2026-12-22T01:01:00Z', timeLabel: '01:01:00', translatedText: 'ザイラがドラゴンを取った', matchedCategories: ['オブジェクト'] },
  { timestamp: '2026-12-22T01:02:00Z', timeLabel: '01:02:00', translatedText: '次の集団戦に備える', matchedCategories: [] },
  { timestamp: '2026-12-22T01:30:00Z', timeLabel: '01:30:00', translatedText: 'ウーコンがバロンを触った', matchedCategories: ['オブジェクト'] },
];

test('前後文脈が付き、10分以上の空白で試合が分かれる', () => {
  const annotated = annotateLogs(logs, { dictIndex });
  assert.equal(annotated[1].contextBefore.length, 1);
  assert.equal(annotated[1].contextAfter[0].translatedText, '次の集団戦に備える');
  const matches = segmentMatches(annotated);
  assert.equal(matches.length, 2);
  assert.equal(matches[0].totalCount, 3);
  assert.equal(matches[0].importantCount, 1);
  assert.equal(matches[0].categoryCounts['オブジェクト'], 1);
  assert.deepEqual(matches[0].topChampions, [{ champion: 'Zyra', count: 1 }]);
  assert.equal(matches[1].importantCount, 1);
});

test('Pilot用JSONはチャンピオン別にも束ねられる', () => {
  const matches = segmentMatches(annotateLogs(logs, { dictIndex }));
  const exp = buildPilotKnowledgeExport(matches, { generatedAt: '2026-12-22T02:00:00Z' });
  assert.equal(exp.schema, 'pilot-knowledge/v1');
  assert.equal(exp.matches.length, 2);
  assert.equal(exp.byChampion.Zyra.length, 1);
  assert.equal(exp.byChampion.Zyra[0].score, 50); // オブジェクト40+チャンピオン10
  assert.ok(exp.byChampion.Zyra[0].context.includes('試合開始'));
});

test('テキスト書き出しに試合まとめと文脈が入る', () => {
  const matches = segmentMatches(annotateLogs(logs, { dictIndex }));
  const text = formatMatchesAsText(matches);
  assert.ok(text.includes('=== 試合1'));
  assert.ok(text.includes('=== 試合2'));
  assert.ok(text.includes('> [01:00:00] 試合開始'));
  assert.ok(text.includes('[50点:'));
});

test('同名重複（MonkeyKing/Wukong）は1件に束ね、どちらの注目表記でも当たる', () => {
  const idx = buildDictionaryIndex([
    { term: 'MonkeyKing', translation: 'ウーコン', category: 'champion' },
    { term: 'Wukong', translation: 'ウーコン', category: 'champion' },
  ]);
  assert.equal(idx.champions.length, 1);
  const r = scoreSubtitle({ translatedText: 'ウーコンが来た', matchedCategories: [] }, idx, { focusChampions: ['Wukong'] });
  assert.equal(r.champions.length, 1);
  assert.equal(r.score, 30);
});

test('2文字チャンピオン名はカタカナ語の一部では当たらない', () => {
  const idx = buildDictionaryIndex([{ term: 'Gnar', translation: 'ナー', category: 'champion' }]);
  assert.equal(scoreSubtitle({ translatedText: 'コーナーを曲がる', matchedCategories: [] }, idx).score, 0);
  assert.equal(scoreSubtitle({ translatedText: 'ナーが怒っている', matchedCategories: [] }, idx).score, 10);
});
