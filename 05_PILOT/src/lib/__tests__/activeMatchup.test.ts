import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { matchChampionToken } from '../activeMatchup';

const SAMPLE_CHAMPS = [
  { id: 'JarvanIV', name: 'Jarvan IV', jpName: 'ジャーヴァンIV' },
  { id: 'LeeSin', name: 'Lee Sin', jpName: 'リー・シン' },
  { id: 'Zyra', name: 'Zyra', jpName: 'ザイラ' },
];

const SAMPLE_ALIASES: Record<string, string[]> = {
  JarvanIV: ['j4', 'jarvan', 'ジャーヴァン'],
  LeeSin: ['lee', 'リーシン'],
  Zyra: ['ザイラ'],
};

describe('activeMatchup & QuickJump', () => {
  it('matchChampionToken: 英語ID・日本語名・略称(j4 / lee)で正確にマッチする', () => {
    assert.equal(matchChampionToken('j4', SAMPLE_CHAMPS, SAMPLE_ALIASES)[0]?.id, 'JarvanIV');
    assert.equal(matchChampionToken('lee', SAMPLE_CHAMPS, SAMPLE_ALIASES)[0]?.id, 'LeeSin');
    assert.equal(matchChampionToken('ザイラ', SAMPLE_CHAMPS, SAMPLE_ALIASES)[0]?.id, 'Zyra');
    assert.equal(matchChampionToken('nonexistent', SAMPLE_CHAMPS, SAMPLE_ALIASES).length, 0);
  });
});
