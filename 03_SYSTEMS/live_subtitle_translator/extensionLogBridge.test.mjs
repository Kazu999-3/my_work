import test from 'node:test';
import assert from 'node:assert/strict';
import { parseUnknownTermsJsonl, parseSubtitleJsonl, mergeUnknownLogs } from './extensionLogBridge.mjs';

test('unknown_terms.jsonl を未知語ログ形式へ変換する', () => {
  const raw = '{"ts":1,"en":"Zyra uses Stranglethorns","ja":"ザイラ","unknown":["Stranglethorns"]}\n壊れた行\n{"ts":2,"en":"GG","ja":"GG","unknown":[]}';
  const logs = parseUnknownTermsJsonl(raw);
  assert.equal(logs.length, 1);
  assert.equal(logs[0].term, 'Stranglethorns');
  assert.equal(logs[0].context, 'Zyra uses Stranglethorns');
});

test('subtitle_logs.jsonl を字幕ログ形式へ変換する', () => {
  const logs = parseSubtitleJsonl('{"ts":1700000000,"en":"dragon in 30","ja":"ドラゴン30秒"}');
  assert.equal(logs.length, 1);
  assert.equal(logs[0].originalText, 'dragon in 30');
  assert.equal(logs[0].translatedText, 'ドラゴン30秒');
});

test('旧ログの単語を原文の並びから熟語に組み直す', () => {
  const raw = JSON.stringify({ts:1,en:'take Rift Herald and Dragon Soul',ja:'',unknown:['Rift','Herald','Dragon','Soul','My']});
  const terms = parseUnknownTermsJsonl(raw).map((l) => l.term);
  assert.deepEqual(terms, ['Rift Herald', 'Dragon Soul']);
});

test('丸いアポストロフィと文頭一般語を除外する', () => {
  const raw = JSON.stringify({ts:1,en:'I’m fine. No problem. Bye now. Because Rift Herald',ja:'',unknown:['I’m','No','Bye','Because','Rift','Herald']});
  const terms = parseUnknownTermsJsonl(raw).map((l) => l.term);
  assert.deepEqual(terms, ['Rift Herald']);
});

test('既知語を含む熟語に組み直す', () => {
  const raw = [
    JSON.stringify({ts:1,en:'take Rift Herald now',ja:'',unknown:['Rift']}),
    JSON.stringify({ts:2,en:'League of Legends jungle',ja:'',unknown:['League','Legends']}),
    JSON.stringify({ts:3,en:"Liandry's Torment and Rift Maker",ja:'',unknown:['Torment','Maker']}),
  ].join('\n');
  const terms = parseUnknownTermsJsonl(raw).map((l) => l.term);
  assert.deepEqual(terms, ['Rift Herald', 'League of Legends', "Liandry's Torment", 'Rift Maker']);
});

test('保存済みunknown_logsの旧extension単語ログを除外してjsonlの熟語と合流する', () => {
  const savedLogs = [
    { term: 'Rift', reason: 'extension', ts: 1 },
    { term: 'Herald', reason: 'extension', ts: 1 },
    { term: 'Barons', reason: 'manual', ts: 2 },
  ];
  const extRaw = JSON.stringify({ ts: 1, en: 'take Rift Herald', ja: '', unknown: ['Rift', 'Herald'] });
  const terms = mergeUnknownLogs(savedLogs, extRaw).map((l) => l.term);
  assert.deepEqual(terms, ['Barons', 'Rift Herald']);
});

test('カンマを越えて熟語化しない', () => {
  const raw = JSON.stringify({ts:1,en:"Viego, Liandry's Torment",ja:'',unknown:['Torment']});
  const terms = parseUnknownTermsJsonl(raw).map((l) => l.term);
  assert.deepEqual(terms, ["Liandry's Torment"]);
});
