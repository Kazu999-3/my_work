import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeRecognitionText,
  createDictionaryEntry,
  listUnverifiedEntries,
  markEntryVerified,
  lookupTermWithPriority,
  updateDictionaryEntry,
  deleteDictionaryEntry,
  getVerificationStats,
  learnAliasesFromLogs,
  createSubtitleTranslator,
  aggregateUnknownTerms,
  suggestDictionaryCandidates,
} from './index.mjs';

test('1. 辞書の人間確認導線: 未確認エントリ一覧と確認済みフラグ更新', () => {
  const dict = [
    createDictionaryEntry('gank', 'ガンク', { verified: true }),
    createDictionaryEntry('leash', 'リーシュ', { verified: false }),
    createDictionaryEntry('freeze', 'フリーズ'),
  ];

  const unverifiedBefore = listUnverifiedEntries(dict);
  assert.equal(unverifiedBefore.length, 2);
  assert.deepEqual(
    unverifiedBefore.map((e) => e.term),
    ['leash', 'freeze'],
  );

  const updated = markEntryVerified(dict, 'leash', true);
  const unverifiedAfter = listUnverifiedEntries(updated);
  assert.equal(unverifiedAfter.length, 1);
  assert.equal(unverifiedAfter[0].term, 'freeze');
});

test('2. チャンピオン名・スキル名の表記ゆれ統一（音声認識誤変換対策）', () => {
  const input = 'リシン が フラシュ を使って アリ に ガンク した';
  const normalized = normalizeRecognitionText(input);
  assert.equal(normalized, 'リー・シン が フラッシュ を使って アーリ に ガンク した');
});

test('3. 文脈保持: 直前2文を翻訳に渡す', async () => {
  const receivedContexts = [];
  const translator = createSubtitleTranslator({
    translateFn: async ({ text, context }) => {
      receivedContexts.push(context);
      return `[JP] ${text}`;
    },
  });

  await translator.translateLine('1文目です');
  await translator.translateLine('2文目です');
  await translator.translateLine('3文目です');
  await translator.translateLine('4文目です');

  assert.deepEqual(receivedContexts[0], []);
  assert.deepEqual(receivedContexts[1], ['1文目です']);
  assert.deepEqual(receivedContexts[2], ['1文目です', '2文目です']);
  assert.deepEqual(receivedContexts[3], ['2文目です', '3文目です']);
});

test('4. 専門用語の優先順位: LoL用語辞書を一般辞書より先に引く', () => {
  const lolDict = [createDictionaryEntry('int', 'わざとデスする（トロール）', { verified: true })];
  const generalDict = [createDictionaryEntry('int', '整数', { verified: true })];

  const hit = lookupTermWithPriority('int', lolDict, generalDict);
  assert.ok(hit);
  assert.equal(hit.source, 'lol');
  assert.equal(hit.translation, 'わざとデスする（トロール）');

  const generalOnly = lookupTermWithPriority('apple', lolDict, [
    createDictionaryEntry('apple', 'りんご', { verified: true }),
  ]);
  assert.equal(generalOnly?.source, 'general');
  assert.equal(generalOnly?.translation, 'りんご');
});

test('5. 誤訳・未知語ログの頻出集計と辞書追加候補の提示', () => {
  const logs = [
    { term: 'proxy', context: 'シンジドがproxyしてる', reason: 'unknown' },
    { term: 'proxy', context: 'top proxy注意', reason: 'unknown' },
    { term: 'proxy', context: 'proxy farm', reason: 'mistranslation' },
    { term: 'gank', context: 'gank来た', reason: 'unknown' },
    { term: 'gank', context: 'gank警戒', reason: 'unknown' },
    { term: 'rareword', context: '1回だけ', reason: 'unknown' },
  ];

  const agg = aggregateUnknownTerms(logs, { minCount: 2 });
  assert.equal(agg.length, 2);
  assert.equal(agg[0].term, 'proxy');
  assert.equal(agg[0].count, 3);

  const existingDict = [createDictionaryEntry('gank', 'ガンク', { verified: true })];
  const candidates = suggestDictionaryCandidates(logs, existingDict, { minCount: 2 });
  assert.equal(candidates.length, 1);
  assert.equal(candidates[0].term, 'proxy');
  assert.equal(candidates[0].suggestedStatus, 'unverified');
});

test('6. 人間確認の3択（正しい／直す／削除）と確認済み率の算出', () => {
  const dict = [
    createDictionaryEntry('Zyra', 'ザイラ', { verified: true }),
    createDictionaryEntry('Shyvana', 'シバナ', { verified: false }),
    createDictionaryEntry('Temp', '削除対象', { verified: false }),
  ];

  const statsBefore = getVerificationStats(dict);
  assert.equal(statsBefore.total, 3);
  assert.equal(statsBefore.verified, 1);
  assert.equal(statsBefore.verifiedRate, 33.3);

  const updated = updateDictionaryEntry(dict, 'Shyvana', { translation: 'シヴァーナ' });
  const afterDelete = deleteDictionaryEntry(updated, 'Temp');
  const statsAfter = getVerificationStats(afterDelete);
  assert.equal(statsAfter.total, 2);
  assert.equal(statsAfter.verified, 2);
  assert.equal(statsAfter.verifiedRate, 100);
});

test('7. 実ログからの誤認識エイリアス自動学習', () => {
  const entries = [createDictionaryEntry('Shyvana', 'シヴァーナ', { verified: true })];
  const logs = [
    { term: 'シバナ', context: '敵のシバナがドラゴン触ってる', reason: 'asr_misrecognition' },
    { term: 'ざいら', canonical: 'ザイラ', reason: 'asr_misrecognition' },
  ];
  const { aliasMap, added } = learnAliasesFromLogs(logs, entries, {});
  assert.equal(aliasMap['シバナ'], 'シヴァーナ');
  assert.equal(aliasMap['ざいら'], 'ザイラ');
  assert.equal(added.length, 2);
});
