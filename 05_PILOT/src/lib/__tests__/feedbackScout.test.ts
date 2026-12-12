import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { selectFeedbackScoutTargets } from '../feedbackScout';

describe('feedbackScout (Loop B)', () => {
  it('直近の敗戦対面かつ記事不足のチャンピオンをスコア順に抽出する', () => {
    const targets = selectFeedbackScoutTargets({
      analyses: [
        { win: false, champion: 'JarvanIV', enemy_champion: 'Viego' },
        { win: false, champion: 'JarvanIV', enemy_champion: 'Viego' },
        { win: false, champion: 'Zyra', enemy_champion: 'Khazix' },
        { win: true, champion: 'JarvanIV', enemy_champion: 'LeeSin' },
      ],
      knowledgeCounts: {
        jarvaniv: 10, // 十分あるので除外
        viego: 1,     // 3未満なので対象
        khazix: 0,    // 3未満なので対象
        zyra: 2,      // 3未満なので対象
      },
      pendingQueueTitles: [],
      recentScoutedChamps: [],
      favoriteChampions: ['Zyra'],
      threshold: 3,
      maxTargets: 2,
    });

    assert.equal(targets.length, 2);
    assert.equal(targets[0].champion, 'Viego');
    assert.equal(targets[0].score, 4);
    // 同点(2点)なら記事数が少ない方(Khazix=0件 < Zyra=2件)が優先される
    assert.equal(targets[1].champion, 'Khazix');
  });

  it('既にキュー待機中または14日以内にスカウト済みのチャンピオンは除外する', () => {
    const targets = selectFeedbackScoutTargets({
      analyses: [
        { win: false, champion: 'JarvanIV', enemy_champion: 'Viego' },
        { win: false, champion: 'JarvanIV', enemy_champion: 'Belveth' },
      ],
      knowledgeCounts: { jarvaniv: 10, viego: 0, belveth: 0 },
      pendingQueueTitles: ['LoL Viego Jungle Guide'],
      recentScoutedChamps: ['Belveth'],
    });
    assert.equal(targets.length, 0);
  });
});
