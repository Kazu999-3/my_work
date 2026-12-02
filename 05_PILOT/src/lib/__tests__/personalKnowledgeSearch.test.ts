import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  extractQuerySearchTerms,
  rankPersonalKnowledge,
  buildKnowledgeExcerpt,
  isEligibleKnowledgeRecord,
  type PersonalKnowledgeRecord,
} from '../personalKnowledgeSearch';

const SAMPLE_RECORDS: PersonalKnowledgeRecord[] = [
  {
    id: 101,
    title: '【ザイラJG】序盤フルクリア2:53ルートと初動ワードの極意',
    champion: 'Zyra',
    content: 'ザイラJGの序盤は0:55に種を配置して1:26に植物を召喚し、フルクリアを2分53秒で終えるのが鍵。インベード警戒ワードを置いた後に赤レンズへ切り替えてスカトル主導権を握る。',
    source_url: 'https://www.youtube.com/watch?v=zyra12345',
    tags: ['JG', 'Zyra'],
    review_status: 'approved',
  },
  {
    id: 102,
    title: 'JG序盤の動き方：スカトル前のレーン主導権とガンク判断',
    champion: 'Unknown',
    content: 'ジャングルの序盤はフルクリアを基準にしつつ、対面JGのルートを予測してスカトル戦を仕掛けるかどうか判断する。レーン主導権が無い側のカニは無理に争わず逆サイドへ逃げるのが鉄則。',
    source_url: 'https://www.youtube.com/watch?v=jg67890',
    tags: ['JG'],
    review_status: 'approved',
  },
  {
    id: 103,
    title: 'ザイラJG中盤の集団戦ポジショニングとオブジェクト前視界',
    champion: 'Zyra',
    content: 'ザイラはドラゴン出現60秒前から植物とワードで川の視界を制圧する。集団戦では味方キャリーの後ろからEとRで敵のエンゲージをカウンターする立ち回りが強力。',
    source_url: 'https://www.youtube.com/watch?v=zyraMid99',
    tags: ['JG', 'Zyra'],
    review_status: 'approved',
  },
  {
    id: 104,
    title: 'ザイラJGのビルド順：仮面からクリセプへのパワースパイク',
    champion: 'Zyra',
    content: 'ザイラJGは1コアのライアンドリーの仮面が完成したタイミングで周回速度とオブジェクト削り性能が跳ね上がる。2コアは敵構成に応じてクリスタルセプターやゾーニャを選択する。',
    source_url: null,
    tags: ['JG', 'Zyra'],
    review_status: 'approved',
  },
  {
    id: 105,
    title: 'ダリウスTOP：Lv1ブッシュ待ち伏せとウェーブフリーズ講座',
    champion: 'Darius',
    content: 'ダリウスはTOPレーンでLv1からW始動でブッシュから圧をかけ、後衛ミニオンを4体残してフリーズを形成することでエイトロックスなどの対面を完全にゾーニングできる。',
    source_url: 'https://www.youtube.com/watch?v=dariusTop',
    tags: ['TOP', 'Darius'],
    review_status: 'approved',
  },
  {
    id: 106,
    title: '【削除済み】ザイラJGの古い序盤ルート',
    champion: 'Zyra',
    content: 'これはユーザーが削除した古いザイラJG序盤の周回ルート記事です。検索結果に出てはいけない。',
    source_url: 'https://www.youtube.com/watch?v=deleted',
    tags: ['__DELETED__', '__USER_DELETED__'],
    review_status: 'approved',
  },
  {
    id: 107,
    title: '【未承認再解析】ザイラJG序盤の動き方ドラフト',
    champion: 'Zyra',
    content: '未承認の再解析ドラフト記事です。ザイラJGの序盤の動き方について書かれていますが承認前は出してはいけない。',
    source_url: 'https://www.youtube.com/watch?v=draft',
    tags: ['JG'],
    reanalysis_of: 101,
    review_status: 'pending',
  },
];

describe('personalKnowledgeSearch (Pilot 指示文30)', () => {
  it('ザイラJGの序盤に関する質問で、ザイラJG序盤記事が1位になり上位3件まで返る', () => {
    const results = rankPersonalKnowledge(SAMPLE_RECORDS, {
      query: 'ザイラJGの序盤の動き方で気をつけることは？',
      lane: 'JG',
      myChampion: 'Zyra',
      myChampionJa: 'ザイラ',
      enemyChampion: 'Viego',
      enemyChampionJa: 'ヴィエゴ',
      limit: 3,
    });

    assert.equal(results.length, 3);
    assert.equal(results[0].id, 101);
    assert.equal(results[0].libraryUrl, '/library?id=101');
    assert.equal(results[0].sourceUrl, 'https://www.youtube.com/watch?v=zyra12345');
    // 削除済み(106)・未承認ドラフト(107)は含まれない
    assert.ok(!results.some((r) => r.id === 106 || r.id === 107));
  });

  it('ライブラリに無関係な質問では、デフォルトのチャンプ/レーンが渡されていても0件になる', () => {
    const results = rankPersonalKnowledge(SAMPLE_RECORDS, {
      query: 'こんにちは、今日の晩ごはんのおすすめは？',
      lane: 'TOP',
      myChampion: 'Darius',
      myChampionJa: 'ダリウス',
      enemyChampion: 'Aatrox',
      enemyChampionJa: 'エイトロックス',
      limit: 3,
    });

    assert.equal(results.length, 0);
  });

  it('1件あたりの抜粋文字数が上限(maxExcerptChars)を超えない', () => {
    const longContent = 'ザイラJGの序盤フルクリア解説。'.repeat(40);
    const excerpt = buildKnowledgeExcerpt(longContent, 320);
    assert.ok(excerpt.length <= 320);
    assert.ok(excerpt.endsWith('…'));
  });

  it('ユーザー削除済み・未承認再解析・本文が極端に短いレコードは除外される', () => {
    assert.equal(isEligibleKnowledgeRecord(SAMPLE_RECORDS[0]), true);
    assert.equal(isEligibleKnowledgeRecord(SAMPLE_RECORDS[5]), false); // __USER_DELETED__
    assert.equal(isEligibleKnowledgeRecord(SAMPLE_RECORDS[6]), false); // pending reanalysis
    assert.equal(
      isEligibleKnowledgeRecord({ id: 999, title: '短い記事', content: '短すぎる本文' }),
      false,
    );
  });

  it('質問文からストップワードを除きつつザイラ・JG・序盤などの検索語を抽出できる', () => {
    const terms = extractQuerySearchTerms('ザイラJGの序盤の動き方で気をつけることは？');
    assert.ok(terms.includes('ザイラ'));
    assert.ok(terms.includes('jg'));
    assert.ok(terms.includes('序盤'));
    assert.ok(!terms.includes('気をつける'));
  });
});
