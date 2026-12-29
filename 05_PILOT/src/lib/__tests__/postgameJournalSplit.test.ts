import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildJournalSplitPrompt,
  normalizeJournalLane,
  parseJournalSplitResponse,
} from '../postgameJournalSplit';

test('postgameJournalSplit: コードフェンス付きJSONから4カテゴリを正確に正規化する', () => {
  const raw = [
    '```json',
    JSON.stringify([
      {
        category: 'matchup',
        title: 'vs リーシン Lv3インベード警戒',
        content: '赤バフ側1:20に防御ワードを置いて反対側スタートを徹底する',
        champion: 'Zyra',
        enemyChampion: 'LeeSin',
        lane: 'JUNGLE',
        tags: ['インベード', '序盤'],
      },
      {
        category: 'next_rule',
        title: '次戦の意識',
        content: 'ドラゴン60秒前に必ずピンクワード1本を持ってリコールする',
        tags: ['オブジェクト'],
      },
      {
        category: 'macro',
        title: '空本文は除外されるべき',
        content: '   ',
      },
    ]),
    '```',
  ].join('\n');

  const items = parseJournalSplitResponse(raw, {
    myChampion: 'Zyra',
    enemyChampion: 'LeeSin',
    lane: 'JG',
  });

  assert.equal(items.length, 2);
  assert.equal(items[0].category, 'matchup');
  assert.equal(items[0].lane, 'JG');
  assert.equal(items[0].champion, 'Zyra');
  assert.equal(items[0].enemyChampion, 'LeeSin');
  assert.equal(items[1].category, 'next_rule');
  assert.equal(items[1].lane, 'JG');
});

test('postgameJournalSplit: 不正JSONや空配列は安全に空配列を返す', () => {
  assert.deepEqual(parseJournalSplitResponse('not json'), []);
  assert.deepEqual(parseJournalSplitResponse('[]'), []);
  assert.equal(normalizeJournalLane('UTILITY'), 'SUP');
  assert.match(buildJournalSplitPrompt({ memo: 'テスト感想', myChampion: 'Zyra' }), /Zyra/);
});
