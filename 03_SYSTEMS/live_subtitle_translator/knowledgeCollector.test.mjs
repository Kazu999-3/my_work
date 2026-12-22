import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDictionaryIndex,
  scoreSubtitle,
  annotateLogs,
  segmentMatches,
  buildPilotKnowledgeExport,
  formatMatchesAsText,
  classifyKnowledgeTopic,
  buildContextBlocks,
  buildAiDigestPayload,
  segmentTimeChunks,
  buildChunkedAiDigestPayload,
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

test('単一キーワード短文や疑問文は大事な場面にならない', () => {
  const shortObj = scoreSubtitle(
    { translatedText: 'ドラゴン', matchedCategories: ['オブジェクト'] },
    dictIndex,
  );
  assert.equal(shortObj.score, 20); // オブジェクト40 - 短文20
  assert.equal(shortObj.isImportant, false);

  const shortQuestion = scoreSubtitle(
    { translatedText: 'ドラゴン？', matchedCategories: ['オブジェクト'] },
    dictIndex,
  );
  assert.equal(shortQuestion.score, 0); // オブジェクト40 - 疑問文20 - 短文20
  assert.equal(shortQuestion.isImportant, false);
});

test('オブジェクト40+チャンピオン10+スキル15（12字以上）=65点で大事な場面になる', () => {
  const r = scoreSubtitle(
    { translatedText: 'ザイラが茨の絞首台でドラゴンを取った', matchedCategories: ['オブジェクト'] },
    dictIndex,
  );
  assert.equal(r.score, 65);
  assert.equal(r.isImportant, true);
});

test('Pilot注目チャンピオンは+20でカテゴリと合わせて閾値55を越える', () => {
  const base = scoreSubtitle(
    { translatedText: 'ウーコンがドラゴン前の川にいる', matchedCategories: ['オブジェクト'] },
    dictIndex,
  );
  assert.equal(base.score, 50); // オブジェクト40 + チャンピオン10
  assert.equal(base.isImportant, false);
  const boosted = scoreSubtitle(
    { translatedText: 'ウーコンがドラゴン前の川にいる', matchedCategories: ['オブジェクト'] },
    dictIndex,
    { focusChampions: ['Wukong'] },
  );
  assert.equal(boosted.score, 70); // + Pilot注目20
  assert.equal(boosted.isImportant, true);
});

const logs = [
  { timestamp: '2026-12-22T01:00:00Z', timeLabel: '01:00:00', translatedText: '試合開始', matchedCategories: [] },
  { timestamp: '2026-12-22T01:01:00Z', timeLabel: '01:01:00', translatedText: 'ザイラが茨の絞首台でドラゴンを取った', matchedCategories: ['オブジェクト'] },
  { timestamp: '2026-12-22T01:02:00Z', timeLabel: '01:02:00', translatedText: '次の集団戦に備える', matchedCategories: [] },
  { timestamp: '2026-12-22T01:30:00Z', timeLabel: '01:30:00', translatedText: 'ウーコンがバロンを触って倒した', matchedCategories: ['オブジェクト'] },
];
const pilotFocus = { focusChampions: ['Wukong'] };

test('前後文脈が付き、10分以上の空白で試合が分かれる', () => {
  const annotated = annotateLogs(logs, { dictIndex, pilot: pilotFocus });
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
  const matches = segmentMatches(annotateLogs(logs, { dictIndex, pilot: pilotFocus }));
  const exp = buildPilotKnowledgeExport(matches, { generatedAt: '2026-12-22T02:00:00Z' });
  assert.equal(exp.schema, 'pilot-knowledge/v1');
  assert.equal(exp.matches.length, 2);
  assert.equal(exp.byChampion.Zyra.length, 1);
  assert.equal(exp.byChampion.Zyra[0].score, 65); // オブジェクト40+チャンピオン10+スキル15
  assert.ok(exp.byChampion.Zyra[0].context.includes('試合開始'));
});

test('テキスト書き出しに試合まとめと文脈が入る', () => {
  const matches = segmentMatches(annotateLogs(logs, { dictIndex, pilot: pilotFocus }));
  const text = formatMatchesAsText(matches);
  assert.ok(text.includes('=== 試合1'));
  assert.ok(text.includes('=== 試合2'));
  assert.ok(text.includes('> [01:00:00] 試合開始'));
  assert.ok(text.includes('[65点:'));
});

test('同名重複（MonkeyKing/Wukong）は1件に束ね、どちらの注目表記でも当たる', () => {
  const idx = buildDictionaryIndex([
    { term: 'MonkeyKing', translation: 'ウーコン', category: 'champion' },
    { term: 'Wukong', translation: 'ウーコン', category: 'champion' },
  ]);
  assert.equal(idx.champions.length, 1);
  const r = scoreSubtitle({ translatedText: 'ウーコンがジャングルから来たので注意してほしい', matchedCategories: [] }, idx, { focusChampions: ['Wukong'] });
  assert.equal(r.champions.length, 1);
  assert.equal(r.score, 30);
});

test('2文字チャンピオン名はカタカナ語の一部では当たらない', () => {
  const idx = buildDictionaryIndex([{ term: 'Gnar', translation: 'ナー', category: 'champion' }]);
  assert.equal(scoreSubtitle({ translatedText: 'コーナーを曲がるための準備をしっかりしておく', matchedCategories: [] }, idx).score, 0);
  assert.equal(scoreSubtitle({ translatedText: 'ナーが怒っている状態だから距離を取ってほしい', matchedCategories: [] }, idx).score, 10);
});

test('同じ試合内の近似重複は大事な場面に1件だけ残る', () => {
  const dupLogs = [
    { timestamp: '2026-12-22T01:01:00Z', timeLabel: '01:01:00', translatedText: 'ザイラが茨の絞首台でドラゴンを取った', matchedCategories: ['オブジェクト'] },
    { timestamp: '2026-12-22T01:01:05Z', timeLabel: '01:01:05', translatedText: 'ザイラが茨の絞首台でドラゴンを取った！', matchedCategories: ['オブジェクト'] },
    { timestamp: '2026-12-22T01:01:10Z', timeLabel: '01:01:10', translatedText: 'ザイラが茨の絞首台でドラゴンを取ったよ', matchedCategories: ['オブジェクト'] },
    { timestamp: '2026-12-22T01:20:00Z', timeLabel: '01:20:00', translatedText: 'ザイラが茨の絞首台でドラゴンを取った', matchedCategories: ['オブジェクト'] },
  ];
  const annotated = annotateLogs(dupLogs, { dictIndex });
  assert.equal(annotated[0].isImportant, true);
  assert.equal(annotated[1].isImportant, false);
  assert.equal(annotated[2].isImportant, false);
  assert.ok(annotated[1].reasons.includes('重複除外'));
  assert.equal(annotated[3].isImportant, true); // 10分以上後の別試合は残る
});

test('classifyKnowledgeTopicはビルド・マッチアップ・判断理由を判定できる', () => {
  const buildTopic = classifyKnowledgeTopic('相手が回復多いからモレロを積む', 'Because they have healing, buy Morello');
  assert.ok(buildTopic.topics.includes('build'));
  assert.ok(buildTopic.topics.includes('decision_reason'));
  assert.equal(buildTopic.hasReasonSignal, true);

  const matchupTopic = classifyKnowledgeTopic('この対面はLv3まで不利なので待つ', 'This matchup is losing until Lv3');
  assert.ok(matchupTopic.topics.includes('matchup'));
  assert.ok(matchupTopic.topics.includes('decision_reason'));
});

test('buildContextBlocksは近接文脈を統合し原文と翻訳文を両方保持する', () => {
  const topicLogs = [
    { timestamp: '2026-12-23T01:00:00Z', timeLabel: '01:00:00', translatedText: '雑談', originalText: 'chat' },
    { timestamp: '2026-12-23T01:00:10Z', timeLabel: '01:00:10', translatedText: '相手が回復多いからモレロを積む', originalText: 'Buy Morello because healing' },
    { timestamp: '2026-12-23T01:00:20Z', timeLabel: '01:00:20', translatedText: 'これで集団戦が楽になる', originalText: 'Teamfights get easier' },
  ];
  const annotated = annotateLogs(topicLogs, { dictIndex });
  const blocks = buildContextBlocks(annotated, { window: 1 });
  assert.equal(blocks.length, 1);
  assert.ok(blocks[0].topics.includes('build'));
  assert.ok(blocks[0].topics.includes('decision_reason'));
  assert.equal(blocks[0].lines.length, 3);
  assert.equal(blocks[0].lines[1].originalText, 'Buy Morello because healing');
});

test('buildAiDigestPayloadはknowledge-digest/v1形式でプロンプト指示とブロックを返す', () => {
  const topicLogs = [
    { timestamp: '2026-12-23T01:00:10Z', timeLabel: '01:00:10', translatedText: 'この対面は不利なのでタワー下で待つ', originalText: 'Wait under tower because losing matchup' },
  ];
  const matches = segmentMatches(annotateLogs(topicLogs, { dictIndex }));
  const digest = buildAiDigestPayload(matches, { generatedAt: '2026-12-23T02:00:00Z' });
  assert.equal(digest.schema, 'knowledge-digest/v1');
  assert.ok(digest.promptInstruction.includes('ビルド'));
  assert.equal(digest.matches.length, 1);
  assert.equal(digest.matches[0].blockCount, 1);
});

test('segmentTimeChunksは30分単位で分割し処理済みチャンクを記録できる', () => {
  const longLogs = [
    { timestamp: '2026-12-23T00:00:00Z', timeLabel: '00:00:00', translatedText: '序盤は安全にファームする', originalText: 'Farm safely early' },
    { timestamp: '2026-12-23T00:25:00Z', timeLabel: '00:25:00', translatedText: 'モレロを積むから回復を止められる', originalText: 'Buy Morello to stop healing' },
    { timestamp: '2026-12-23T00:35:00Z', timeLabel: '00:35:00', translatedText: 'この対面は不利なのでタワー下で待つ', originalText: 'Wait under tower because losing matchup' },
    { timestamp: '2026-12-23T01:05:00Z', timeLabel: '01:05:00', translatedText: 'バロン前に視界を取るべき', originalText: 'Should ward before Baron' },
  ];
  const annotated = annotateLogs(longLogs, { dictIndex });
  const chunks = segmentTimeChunks(annotated, { chunkMinutes: 30, processedChunkIds: ['chunk-1'] });
  assert.equal(chunks.length, 3);
  assert.equal(chunks[0].chunkId, 'chunk-1');
  assert.equal(chunks[0].processed, true);
  assert.equal(chunks[0].totalCount, 2);
  assert.equal(chunks[1].chunkId, 'chunk-2');
  assert.equal(chunks[1].processed, false);
  assert.equal(chunks[2].chunkId, 'chunk-3');
  assert.equal(chunks[2].processed, false);
});

test('buildChunkedAiDigestPayloadは未処理チャンクのみを出力し途中再開できる', () => {
  const longLogs = [
    { timestamp: '2026-12-23T00:00:00Z', timeLabel: '00:00:00', translatedText: 'モレロを積むから回復を止められる', originalText: 'Buy Morello to stop healing' },
    { timestamp: '2026-12-23T00:35:00Z', timeLabel: '00:35:00', translatedText: 'この対面は不利なのでタワー下で待つ', originalText: 'Wait under tower because losing matchup' },
  ];
  const annotated = annotateLogs(longLogs, { dictIndex });
  const chunks = segmentTimeChunks(annotated, { chunkMinutes: 30, processedChunkIds: ['chunk-1'] });

  const pendingOnly = buildChunkedAiDigestPayload(chunks, { generatedAt: '2026-12-23T02:01:00Z' });
  assert.equal(pendingOnly.schema, 'knowledge-digest-chunked/v1');
  assert.equal(pendingOnly.totalChunks, 2);
  assert.equal(pendingOnly.processedCount, 1);
  assert.equal(pendingOnly.pendingCount, 1);
  assert.equal(pendingOnly.chunks.length, 1);
  assert.equal(pendingOnly.chunks[0].chunkId, 'chunk-2');
  assert.equal(pendingOnly.chunks[0].blockCount, 1);

  const allIncluded = buildChunkedAiDigestPayload(chunks, { includeProcessed: true });
  assert.equal(allIncluded.chunks.length, 2);
});
