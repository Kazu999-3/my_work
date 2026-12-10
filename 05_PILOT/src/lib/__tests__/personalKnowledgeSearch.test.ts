import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  extractQuerySearchTerms,
  detectMentionedChampions,
  matchesMentionedChampion,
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

describe('personalKnowledgeSearch (Pilot 指示文30・31)', () => {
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

  it('SPEC 31: 汎用語が大量に一致するベル＝ヴェス/エコー/クイン記事より、名指ししたザイラ（champion英語保存）の知見が最上位に来る', () => {
    const mixedRecords: PersonalKnowledgeRecord[] = [
      {
        id: 201,
        title: 'ベル＝ヴェスJG：序盤フルクリア周回ルートと初動テンポ徹底解説',
        champion: 'Belveth',
        content: 'ジャングル序盤のフルクリア・周回・ルート・初動・テンポを最適化してスカトルとオブジェクトを支配する動き方。',
        source_url: 'https://www.youtube.com/watch?v=belveth',
        review_status: 'approved',
      },
      {
        id: 202,
        title: 'エコーJG：序盤フルクリア周回ルートと初動テンポの極意',
        champion: 'Ekko',
        content: 'JGの序盤クリア・周回・ルート・初動・フルクリアとスカトル判断でテンポを取る動き方を解説。',
        source_url: 'https://www.youtube.com/watch?v=ekko',
        review_status: 'approved',
      },
      {
        id: 203,
        title: 'クインJG：序盤フルクリア周回ルートと初動テンポ講座',
        champion: 'Quinn',
        content: 'JG序盤のフルクリア・周回・ルート・初動・テンポで試合を動かす動き方ガイド。',
        source_url: 'https://www.youtube.com/watch?v=quinn',
        review_status: 'approved',
      },
      {
        id: 204,
        title: '植物配置で差がつく立ち回り解説',
        champion: 'Zyra', // タイトルに「ザイラ」が無くても champion 英語欄で一致するケース
        content: '種の配置タイミングとWの温存が勝率を分ける。中立モンスターへのターゲット管理を徹底すること。',
        source_url: 'https://www.youtube.com/watch?v=zyraOnly',
        review_status: 'approved',
      },
    ];

    const results = rankPersonalKnowledge(mixedRecords, {
      query: 'ザイラJGの序盤の動き方で気をつけることは？',
      lane: 'JG',
      myChampion: 'Darius', // コンテキストが別チャンプでも質問の名指しを優先
      enemyChampion: 'Aatrox',
      limit: 3,
    });

    assert.equal(results.length, 3);
    assert.equal(results[0].id, 204);
    assert.equal(results[0].champion, 'Zyra');
  });

  it('SPEC 31: 名指しチャンピオンが無いJG全般の質問では、従来どおり汎用スコア順で並ぶ', () => {
    const mixedRecords: PersonalKnowledgeRecord[] = [
      {
        id: 301,
        title: 'ベル＝ヴェスJG：序盤フルクリア周回ルートと初動テンポ徹底解説',
        champion: 'Belveth',
        content: 'ジャングル序盤のフルクリア・周回・ルート・初動・テンポを最適化する動き方。',
        review_status: 'approved',
      },
      {
        id: 302,
        title: 'JG序盤のフルクリアとスカトル初動ルート講座',
        champion: 'Unknown',
        content: 'ジャングル序盤はフルクリア周回ルートと初動テンポを意識してスカトル戦を判断する。',
        review_status: 'approved',
      },
      {
        id: 303,
        title: '植物配置で差がつく立ち回り解説',
        champion: 'Zyra',
        content: '種の配置タイミングとWの温存が勝率を分ける。序盤のジャングルで役立つ小技。',
        review_status: 'approved',
      },
    ];

    const results = rankPersonalKnowledge(mixedRecords, {
      query: 'JGの序盤フルクリアと周回ルートで気をつけることは？',
      lane: 'JG',
      limit: 3,
    });

    assert.equal(results.length, 2);
    assert.ok(results[0].id === 301 || results[0].id === 302);
    assert.ok(!results.some((r) => r.id === 303));
  });

  it('SPEC 31: detectMentionedChampions が日英・エイリアスを検出し、一般名詞や短い名前で誤爆しない', () => {
    const zyra = detectMentionedChampions('ザイラJGの序盤の動き方で気をつけることは？');
    assert.deepEqual(zyra.map((m) => m.id), ['Zyra']);

    const j4 = detectMentionedChampions('J4のガンクルートを教えて');
    assert.deepEqual(j4.map((m) => m.id), ['JarvanIV']);

    // 一般名詞「ドラゴン」「ルール」「リセット」では誤爆しない
    assert.deepEqual(detectMentionedChampions('ドラゴン前の視界ルールとウェーブのリセット方法'), []);
  });

  it('SPEC 31: matchesMentionedChampion が英語保存のchampion欄と日本語名質問を突き合わせる', () => {
    const mentioned = detectMentionedChampions('ザイラの序盤');
    assert.equal(
      matchesMentionedChampion({ id: 1, title: '植物の置き方', champion: 'Zyra' }, mentioned),
      true,
    );
    assert.equal(
      matchesMentionedChampion({ id: 2, title: 'フルクリア講座', champion: 'Belveth' }, mentioned),
      false,
    );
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
    assert.ok(terms.includes('zyra'));
    assert.ok(terms.includes('jg'));
    assert.ok(terms.includes('序盤'));
    assert.ok(!terms.includes('気をつける'));
  });

  it('SPEC 51: スカトル質問で漢字「蟹」タイトルのゆにか記事がヒットし時期ラベルが付く', () => {
    const records: PersonalKnowledgeRecord[] = [
      {
        id: 501,
        title: 'JG思考ログ #010 「蟹に命をかけるな！」',
        content: 'スカトル（蟹）を巡る序盤のファイト判断。レーン主導権がないのに蟹に命をかけると試合が終わる。'.repeat(2),
        champion: 'Unknown',
        author: 'ゆにか/Yunika',
        source_url: 'https://note.com/lol_yunika/n/test10',
        created_at: '2024-05-15T00:00:00Z',
        tags: [],
      },
    ];
    const results = rankPersonalKnowledge(records, {
      query: '序盤のスカトル争いで気をつけることは？',
      lane: 'TOP',
      myChampion: 'Darius',
      enemyChampion: 'Aatrox',
      limit: 3,
    });
    assert.equal(results.length, 1);
    assert.equal(results[0].sourceKind, 'yunika');
    assert.equal(results[0].publishedLabel, '2024年5月');
  });

  it('SPEC 51: ザイラ対Viの中立・ラプター質問でもチャンプ動画に押し出されずゆにか記事が最低1枠入る', () => {
    const records: PersonalKnowledgeRecord[] = [
      { id: 601, title: 'ザイラJGフルクリア1', content: 'ザイラのラプタースタートと中立管理の解説動画。'.repeat(3), champion: 'Zyra', source_url: 'https://youtu.be/aaa', created_at: '2026-11-01T00:00:00Z' },
      { id: 602, title: 'ザイラJGフルクリア2', content: 'ザイラ対Viの序盤ラプター周回と中立管理。'.repeat(3), champion: 'Zyra', source_url: 'https://youtu.be/bbb', created_at: '2026-11-02T00:00:00Z' },
      { id: 603, title: 'ザイラJGフルクリア3', content: 'ザイラのラプター・中立キャンプ管理ガイド。'.repeat(3), champion: 'Zyra', source_url: 'https://youtu.be/ccc', created_at: '2026-11-03T00:00:00Z' },
      {
        id: 604,
        title: 'JG思考ログ #006 「JG差は中立管理で生まれる！」',
        content: 'ラプターや中立キャンプの湧き時間を管理するだけでJG差がつく。無理なガンクより中立管理を優先する原則。'.repeat(2),
        champion: 'Unknown',
        author: 'ゆにか/Yunika',
        source_url: 'https://note.com/lol_yunika/n/test06',
        created_at: '2024-03-10T00:00:00Z',
      },
    ];
    const results = rankPersonalKnowledge(records, {
      query: 'ザイラ対Viでの中立管理とラプター管理のコツは？',
      lane: 'JG',
      myChampion: 'Zyra',
      myChampionJa: 'ザイラ',
      enemyChampion: 'Vi',
      enemyChampionJa: 'ヴァイ',
      limit: 3,
    });
    assert.equal(results.length, 3);
    assert.ok(results.some((r) => r.sourceKind === 'yunika' && r.id === 604));
    const yunika = results.find((r) => r.id === 604)!;
    assert.equal(yunika.publishedLabel, '2024年3月');
  });
});
