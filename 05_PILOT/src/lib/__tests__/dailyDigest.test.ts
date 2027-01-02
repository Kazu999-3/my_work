import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildArticleUrl,
  buildDigestPrompt,
  buildEvidenceLinks,
  buildSourceMeta,
  buildTimestampUrl,
  FEATURED_MAX_ITEMS,
  generateDailyDigest,
  getJstDayUtcRange,
  getJstYesterdayDateString,
  isAccidentalOmissionText,
  isDigestEligibleRecord,
  isValidDateString,
  normalizeDigestPayload,
  normalizeSourceKey,
  parseGeminiDigestJson,
  prepareDigestCandidates,
  selectTopFacts,
  sortDigestItems,
  stripVideoInfoHeader,
  type PersonalKnowledgeDigestRow,
} from '../dailyDigest';

function makeRow(overrides: Partial<PersonalKnowledgeDigestRow> = {}): PersonalKnowledgeDigestRow {
  return {
    id: 101,
    title: 'テスト攻略記事',
    content: 'レベル3で3:15までにフルクリアを完了し、ミッドのウェーブ状況を見てスカトルを争う。',
    champion: 'Zyra',
    source_url: 'https://www.youtube.com/watch?v=abcdefghijk',
    tags: [],
    genre: 'LoLマクロ',
    created_at: '2026-12-04T10:00:00.000Z',
    reanalysis_of: null,
    review_status: 'pending',
    ...overrides,
  };
}

test('isValidDateString / getJstYesterdayDateString / getJstDayUtcRange の境界検証', () => {
  assert.equal(isValidDateString('2026-12-04'), true);
  assert.equal(isValidDateString('2026-02-29'), false); // 非うるう年
  assert.equal(isValidDateString('2026-12-4'), false);
  assert.equal(isValidDateString('invalid'), false);

  // 2026-12-05 06:00 JST = 2026-12-04 21:00 UTC → 前日は 2026-12-04
  const jstMorning = new Date('2026-12-04T21:00:00.000Z');
  assert.equal(getJstYesterdayDateString(jstMorning), '2026-12-04');

  // 2026-12-05 00:05 JST = 2026-12-04 15:05 UTC → 前日は 2026-12-04
  const jstMidnight = new Date('2026-12-04T15:05:00.000Z');
  assert.equal(getJstYesterdayDateString(jstMidnight), '2026-12-04');

  const range = getJstDayUtcRange('2026-12-04');
  assert.equal(range.startIso, '2026-12-03T15:00:00.000Z');
  assert.equal(range.endIso, '2026-12-04T15:00:00.000Z');
});

test('isDigestEligibleRecord: pending/approved/null を許可し、削除・未承認再解析・/note由来を除外する', () => {
  assert.equal(isDigestEligibleRecord(makeRow({ review_status: 'pending' })), true);
  assert.equal(isDigestEligibleRecord(makeRow({ review_status: 'approved' })), true);
  assert.equal(isDigestEligibleRecord(makeRow({ review_status: null })), true);
  assert.equal(isDigestEligibleRecord(makeRow({ review_status: 'rejected' })), false);

  // タグ除外
  assert.equal(isDigestEligibleRecord(makeRow({ tags: ['__USER_DELETED__'] })), false);
  assert.equal(isDigestEligibleRecord(makeRow({ tags: ['__SUPERSEDED__'] })), false);
  assert.equal(isDigestEligibleRecord(makeRow({ tags: ['__DECOMPOSED__'] })), false);
  assert.equal(isDigestEligibleRecord(makeRow({ tags: ['__DELETED__', '__USER_DELETED__'] })), false);
  // 旧統合済みの単体 ['__DELETED__'] は有効
  assert.equal(isDigestEligibleRecord(makeRow({ tags: ['__DELETED__'] })), true);

  // 再解析の未承認下書きは除外、承認済み再解析は有効
  assert.equal(isDigestEligibleRecord(makeRow({ reanalysis_of: 50, review_status: 'pending' })), false);
  assert.equal(isDigestEligibleRecord(makeRow({ reanalysis_of: 50, review_status: 'approved' })), true);

  // /note 由来（自著・下書き）は除外、外部 note.com 記事は対象
  assert.equal(isDigestEligibleRecord(makeRow({ source_url: '/note/my-draft' })), false);
  assert.equal(isDigestEligibleRecord(makeRow({ source_url: 'https://ktm-pilot.vercel.app/note' })), false);
  assert.equal(isDigestEligibleRecord(makeRow({ tags: ['note_draft'] })), false);
  assert.equal(isDigestEligibleRecord(makeRow({ source_url: 'https://note.com/someone/n/abc123' })), true);
});

test('sortDigestItems: メインピック6体 -> その他JG -> その他 の順に並ぶ', () => {
  const rows: PersonalKnowledgeDigestRow[] = [
    makeRow({ id: 1, title: 'ダリウスTOP対面ガイド', champion: 'Darius', genre: 'TOP' }),
    makeRow({ id: 2, title: 'ノクターンJG初動フルクリア', champion: 'Nocturne', genre: 'JG' }),
    makeRow({ id: 3, title: 'ザイラJGの種管理とオブジェクト', champion: 'Zyra', genre: 'JG' }),
    makeRow({ id: 4, title: 'ヴァイJGのLv6ガンク判断', champion: 'Vi', genre: 'JG' }),
    makeRow({ id: 5, title: 'ジンクスADC集団戦の立ち位置', champion: 'Jinx', genre: 'ADC' }),
  ];
  const rowMap = new Map(rows.map((r) => [r.id, r]));
  const items = rows.map((r) => ({
    id: r.id,
    title: r.title || '',
    gist: '・具体的な学び',
    one_liner: '具体的な学びの1行要約',
    priority: 'other' as const,
    lane: r.genre || null,
    article_url: buildArticleUrl(r.id),
    source_url: r.source_url,
    champion: r.champion,
    merged_count: 0,
  }));

  const sorted = sortDigestItems(items, rowMap);
  assert.deepEqual(
    sorted.map((i) => i.id),
    [3, 4, 2, 1, 5],
  );
});

test('generateDailyDigest: 0件日は Gemini を呼ばずに空ダイジェストを返す', async () => {
  let called = false;
  const payload = await generateDailyDigest('2026-12-04', [], {
    geminiCaller: async () => {
      called = true;
      return '{}';
    },
    now: new Date('2026-12-05T00:00:00.000Z'),
  });

  assert.equal(called, false);
  assert.equal(payload.date, '2026-12-04');
  assert.deepEqual(payload.items, []);
  assert.deepEqual(payload.meta, {
    total: 0,
    delivered: 0,
    merged: 0,
    omitted: 0,
    omitted_reasons: [],
    generated_at: '2026-12-05T00:00:00.000Z',
    known_omitted: 0,
  });
});

test('normalizeDigestPayload / parseGeminiDigestJson: 統合・除外・並び替え・article_url生成の整合性', () => {
  const rows: PersonalKnowledgeDigestRow[] = [
    makeRow({ id: 10, title: 'アーリMIDローム講座', champion: 'Ahri', source_url: 'https://youtu.be/aaa11111111' }),
    makeRow({ id: 11, title: 'リリアJGフルクリアと2周目テンポ', champion: 'Lillia', source_url: 'https://youtu.be/bbb22222222' }),
    makeRow({ id: 12, title: 'リリアJGの2周目ファーム解説（重複）', champion: 'Lillia', source_url: 'https://youtu.be/ccc33333333' }),
    makeRow({ id: 13, title: '字幕エラー記事', champion: 'Unknown', source_url: null }),
  ];

  const rawJson = parseGeminiDigestJson(`\`\`\`json
{
  "items": [
    {
      "id": 10,
      "priority": "other",
      "lane": "MID",
      "title": "アーリMIDのLv6ローム判断",
      "one_liner": "大砲ウェーブ押し切り後にサイドへ寄る判断基準",
      "gist": "・大砲ウェーブを押し切ってからサイドへ寄る\\n・Rクールダウン中はリバー視界だけ取る",
      "champion": "Ahri",
      "merged_ids": []
    },
    {
      "id": 11,
      "priority": "featured",
      "lane": "JG",
      "title": "リリアJGのフルクリアと2周目テンポ",
      "one_liner": "3:10フルクリア即リコールで4:05の2周目沸きに合わせる",
      "gist": "・3:10フルクリア後にリコールし、4:05の2周目沸きに合わせる\\n・移動速度スタック維持のためカンプ間でQを空打ちしない",
      "champion": "Lillia",
      "merged_ids": [12, 9999]
    }
  ],
  "omitted": [
    {
      "id": 13,
      "reason": "字幕取得失敗の残骸で具体的な学びが無いため除外"
    }
  ]
}
\`\`\``);

  const payload = normalizeDigestPayload('2026-12-04', rows, rawJson, '2026-12-05T00:00:00.000Z');

  // featured（Lillia: 11）が other（Ahri: 10）より先に来る
  assert.deepEqual(payload.items.map((i) => i.id), [11, 10]);
  assert.equal(payload.items[0].priority, 'featured');
  assert.equal(payload.items[0].lane, 'JG');
  assert.equal(payload.items[0].one_liner, '3:10フルクリア即リコールで4:05の2周目沸きに合わせる');
  assert.equal(payload.items[1].priority, 'other');
  assert.equal(payload.items[1].lane, 'MID');
  assert.equal(payload.items[0].merged_count, 1); // 存在しない 9999 は無視され 12 のみ計上
  assert.equal(payload.items[0].article_url, 'https://ktm-pilot.vercel.app/library?id=11');
  assert.equal(payload.items[0].source_url, 'https://youtu.be/bbb22222222');

  assert.equal(payload.meta.total, 4);
  assert.equal(payload.meta.delivered, 2);
  assert.equal(payload.meta.merged, 1);
  assert.equal(payload.meta.omitted, 1);
  assert.equal(payload.meta.omitted_reasons.length, 1);
  assert.match(payload.meta.omitted_reasons[0], /字幕エラー記事/);
});

test('normalizeDigestPayload: featured は最大5本で、6本目以降は other へ降格する', () => {
  const champList = ['Zyra', 'Aatrox', 'Ahri', 'Jinx', 'Thresh', 'LeeSin', 'Orianna'];
  const laneList = ['JG', 'TOP', 'MID', 'ADC', 'SUP', 'JG', 'MID'];
  const rows: PersonalKnowledgeDigestRow[] = champList.map((champion, idx) =>
    makeRow({
      id: 200 + idx,
      title: `新メタ記事${idx + 1}`,
      champion,
      genre: laneList[idx],
    }),
  );

  const rawJson = {
    items: rows.map((r) => ({
      id: r.id,
      priority: 'featured',
      lane: r.genre,
      title: r.title,
      core_takeaway: 'よくある勘違いと正解の比較・数値的な理由。',
      gist: '・具体的な新メタ要点',
      champion: r.champion,
      merged_ids: [],
    })),
    omitted: [],
  };

  const payload = normalizeDigestPayload('2026-12-04', rows, rawJson, '2026-12-05T00:00:00.000Z');
  const featured = payload.items.filter((i) => i.priority === 'featured');
  const other = payload.items.filter((i) => i.priority === 'other');

  assert.equal(FEATURED_MAX_ITEMS, 5);
  assert.equal(featured.length, 5);
  assert.equal(other.length, 2);
  assert.equal(featured[0].id, 200); // メインピック Zyra が先頭
  assert.equal(featured[0].one_liner, '具体的な新メタ要点'); // one_liner 省略時の自動フォールバック
  // featured には「なぜ注目か」と core_takeaway が付き、降格した other には付かない
  assert.ok(featured.every((i) => typeof i.featured_reason === 'string' && i.featured_reason.length > 0));
  assert.ok(featured.every((i) => typeof i.core_takeaway === 'string' && i.core_takeaway.length > 0));
  assert.ok(other.every((i) => i.featured_reason === null));
  assert.ok(other.every((i) => i.core_takeaway === null));
});

test('selectTopFacts / buildTimestampUrl / buildEvidenceLinks: 数値・理由付き facts を優先し時刻リンクを作る', () => {
  const row = makeRow({
    source_url: 'https://www.youtube.com/watch?v=abcdefghijk',
    analysis_meta: {
      facts: [
        { claim: '視界を取る', condition: null, reason: null, numbers: null, ts: null, action_trigger: null, enemy_champion: null },
        {
          claim: 'スカトルを捨てて反対サイドへ寄る',
          condition: '敵JGがLv4で先に川へ入った場合',
          reason: 'レベル差で競り負けるため',
          numbers: '3:15時点でLv差1',
          ts: '03:25',
          action_trigger: '敵JGの姿が見えた瞬間',
          enemy_champion: 'LeeSin',
        },
        { claim: '要確認の主張', numbers: '勝率55%', ts: '1:02:03', uncertain: true },
      ],
    },
  });

  const facts = selectTopFacts(row);
  assert.equal(facts[0].enemy_champion, 'LeeSin'); // 数値・理由・トリガー付きが先頭
  assert.equal(facts[facts.length - 1].claim, '視界を取る'); // 薄い fact は末尾

  assert.equal(buildTimestampUrl(row.source_url, '03:25'), 'https://youtu.be/abcdefghijk?t=205');
  assert.equal(buildTimestampUrl(row.source_url, '1:02:03'), 'https://youtu.be/abcdefghijk?t=3723');
  assert.equal(buildTimestampUrl('https://example.com/video', '03:25'), null);
  assert.equal(buildTimestampUrl(row.source_url, '99:99'), null);

  const links = buildEvidenceLinks(row, facts);
  assert.deepEqual(links, [
    { ts: '03:25', url: 'https://youtu.be/abcdefghijk?t=205' },
    { ts: '1:02:03', url: 'https://youtu.be/abcdefghijk?t=3723' },
  ]);
});

test('buildDigestPrompt: facts と直近14日の配信済み項目を含み、gist の形と featured 上限を指示する', () => {
  const row = makeRow({
    analysis_meta: {
      facts: [
        {
          claim: '3:10フルクリア後にリコールする',
          condition: '初動でレーンが押されている場合',
          reason: '4:05の2周目沸きに合わせるため',
          numbers: '3:10 / 4:05',
          ts: '02:40',
          action_trigger: null,
          enemy_champion: 'Vi',
        },
      ],
    },
    channel_name: 'テストチャンネル',
    published_at: '2026-12-20',
  });
  const prompt = buildDigestPrompt('2026-12-24', [row], [
    { date: '2026-12-23', title: 'ザイラJG初動', one_liner: 'ラプター始動で3:10フルクリア', champion: 'Zyra' },
  ]);

  assert.match(prompt, /facts（字幕から抽出済みの構造化事実/);
  assert.match(prompt, /条件: 初動でレーンが押されている場合 → 行動: 3:10フルクリア後にリコールする \(数値: 3:10 \/ 4:05\) 理由: 4:05の2周目沸きに合わせるため/);
  assert.match(prompt, /\(vs Vi\)/);
  assert.match(prompt, /channel: テストチャンネル \/ published: 2026-12-20 \/ origin: YouTube解析/);
  assert.match(prompt, /4要素の役割分担/);
  assert.match(prompt, /core_takeaway/);
  assert.match(prompt, /最大5本まで/);
  assert.match(prompt, /直近14日に配信済みの項目/);
  assert.match(prompt, /既出（◯月◯日配信済みと同内容）/);
});

test('normalizeDigestPayload: 既出除外を meta.known_omitted に数え、出典メタと時刻リンクを付ける', () => {
  const rows: PersonalKnowledgeDigestRow[] = [
    makeRow({
      id: 301,
      title: 'ザイラJG対ヴァイ',
      champion: 'Zyra',
      source_url: 'https://youtu.be/abcdefghijk',
      channel_name: 'テストチャンネル',
      published_at: '2026-12-20',
      analysis_meta: {
        facts: [{ claim: '川へ先入りする', numbers: '2:55', ts: '02:40', enemy_champion: 'Vi', reason: 'スカトル確保のため' }],
      },
    }),
    makeRow({ id: 302, title: '昨日の焼き直し', champion: 'Zyra' }),
  ];
  const payload = normalizeDigestPayload(
    '2026-12-24',
    rows,
    {
      items: [
        {
          id: 301,
          priority: 'featured',
          featured_reason: 'メインピックの対面別判断基準',
          lane: 'JG',
          title: 'ザイラJG対ヴァイ',
          one_liner: '2:55スカトルへ先入りする判断基準',
          gist: '・敵JGが反対サイドなら2:55に川へ先入りする（理由: スカトル確保）',
          champion: 'Zyra',
          enemy_champion: null,
          merged_ids: [],
        },
      ],
      omitted: [{ id: 302, reason: '既出（12月23日配信済みと同内容）' }],
    },
    '2026-12-25T00:00:00.000Z',
  );

  assert.equal(payload.meta.known_omitted, 1);
  assert.equal(payload.items[0].featured_reason, 'メインピックの対面別判断基準');
  assert.equal(payload.items[0].enemy_champion, 'Vi'); // AI未指定でも facts から補う
  assert.deepEqual(payload.items[0].evidence_links, [{ ts: '02:40', url: 'https://youtu.be/abcdefghijk?t=160' }]);
  assert.equal(payload.items[0].channel_name, 'テストチャンネル');
  assert.equal(payload.items[0].published_at, '2026-12-20');
  assert.equal(payload.items[0].origin_label, 'YouTube解析');
});

test('buildSourceMeta: 本文ヘッダーからチャンネル名・公開日を補い、再解析を判定する', () => {
  const row = makeRow({
    reanalysis_of: 42,
    review_status: 'approved',
    content: '> 📺 **元動画情報**\n> - **チャンネル**: ヘッダーチャンネル\n> - **公開日**: 2026-12-01\n\n本文',
  });
  const meta = buildSourceMeta(row);
  assert.equal(meta.channel_name, 'ヘッダーチャンネル');
  assert.equal(meta.published_at, '2026-12-01');
  assert.equal(meta.origin_label, '再解析');
});

test('normalizeSourceKey / stripVideoInfoHeader: YouTube表記揺れ統一・URL正規化・ヘッダー除去', () => {
  assert.equal(normalizeSourceKey('https://www.youtube.com/watch?v=abcDEF12345&t=10'), 'yt:abcDEF12345');
  assert.equal(normalizeSourceKey('https://youtu.be/abcDEF12345?si=xxxx'), 'yt:abcDEF12345');
  assert.equal(normalizeSourceKey('https://www.youtube.com/shorts/abcDEF12345'), 'yt:abcDEF12345');
  assert.equal(normalizeSourceKey('https://www.youtube.com/embed/abcDEF12345?start=5'), 'yt:abcDEF12345');
  assert.equal(
    normalizeSourceKey('https://Example.COM/article/?utm_source=x&id=1#top'),
    normalizeSourceKey('https://example.com/article?id=1&utm_campaign=y'),
  );
  assert.equal(normalizeSourceKey('/local/note'), null);

  const stripped = stripVideoInfoHeader(
    '> 📺 **元動画情報**\n> - **チャンネル**: Foo\n> - **公開日**: 2026-12-30\n\nここが本文の核心です。',
  );
  assert.equal(stripped, 'ここが本文の核心です。');
  assert.equal(stripVideoInfoHeader('> 普通の引用文\n本文'), '> 普通の引用文\n本文');
});

test('generateDailyDigest: 過去14日配信済みの同一動画URLは Gemini 前に既出除外し、全件既出なら未呼び出し', async () => {
  let called = false;
  const rows: PersonalKnowledgeDigestRow[] = [
    makeRow({ id: 401, title: '昨日の動画の再取り込み', source_url: 'https://youtu.be/REPEAT12345' }),
  ];
  const payload = await generateDailyDigest('2027-01-01', rows, {
    pastItems: [
      {
        date: '2026-12-29',
        title: '昨日の動画',
        one_liner: '要点',
        champion: 'Zyra',
        source_url: 'https://www.youtube.com/watch?v=REPEAT12345',
      },
    ],
    geminiCaller: async () => {
      called = true;
      return '{}';
    },
    now: new Date('2027-01-02T00:00:00.000Z'),
  });

  assert.equal(called, false);
  assert.equal(payload.items.length, 0);
  assert.equal(payload.meta.total, 1);
  assert.equal(payload.meta.delivered, 0);
  assert.equal(payload.meta.omitted, 1);
  assert.equal(payload.meta.known_omitted, 1);
  assert.match(payload.meta.omitted_reasons[0], /既出（12月29日配信済みの同一動画）/);
});

test('prepareDigestCandidates / generateDailyDigest: 当日同一動画URLを事前集約し meta.total が整合する', async () => {
  const rows: PersonalKnowledgeDigestRow[] = [
    makeRow({
      id: 501,
      title: 'エリス動画の短い分解子記事1',
      source_url: 'https://www.youtube.com/watch?v=ELISE123456',
      content: '短い本文',
      champion: 'Elise',
    }),
    makeRow({
      id: 502,
      title: 'エリス動画の濃い代表記事',
      source_url: 'https://youtu.be/ELISE123456',
      content: '> 📺 **元動画情報**\n> - **チャンネル**: Test\n\n長い本文の核心解説です。',
      champion: 'Elise',
      analysis_meta: {
        facts: [
          { claim: '赤バフ最速で2:55スカトル', numbers: '2:55', reason: '先手確保', ts: '02:30' },
        ],
      },
    }),
    makeRow({
      id: 503,
      title: '別動画の雑談記事',
      source_url: 'https://youtu.be/OTHER123456',
      content: '雑談',
      champion: 'Unknown',
    }),
  ];

  const prepared = prepareDigestCandidates(rows, []);
  assert.deepEqual(prepared.candidates.map((c) => c.id), [502, 503]);
  assert.deepEqual(prepared.groupMap.get(502)?.map((r) => r.id), [501]);

  let capturedPrompt = '';
  const payload = await generateDailyDigest('2027-01-01', rows, {
    geminiCaller: async (prompt) => {
      capturedPrompt = prompt;
      return JSON.stringify({
        items: [
          {
            id: 502,
            priority: 'featured',
            featured_reason: '初動ルート最適化',
            lane: 'JG',
            title: 'エリスJG：2:55スカトル先行ルート',
            one_liner: '赤バフ最速から2:55スカトルに先着して主導権を握れる',
            core_takeaway: 'よくある遅れを解消する最速クリア手順。2:55合わせで川戦の勝率が跳ね上がる。',
            gist: '・**赤バフ開始**：最速クリアで2:55に川へ到達 → 先手スカトルを確保できる',
            champion: 'Elise',
            merged_ids: [],
          },
        ],
        omitted: [{ id: 503, reason: '雑談のみで学びなしのため除外' }],
      });
    },
    now: new Date('2027-01-02T00:00:00.000Z'),
  });

  assert.match(capturedPrompt, /同一動画の他記事からの補足/);
  assert.doesNotMatch(capturedPrompt, /📺 \*\*元動画情報\*\*/);
  assert.equal(payload.items.length, 1);
  assert.equal(payload.items[0].id, 502);
  assert.equal(payload.items[0].merged_count, 1);
  assert.equal(payload.meta.total, 3);
  assert.equal(payload.meta.delivered, 1);
  assert.equal(payload.meta.merged, 1);
  assert.equal(payload.meta.omitted, 1);
  assert.equal(
    payload.meta.delivered + payload.meta.merged + payload.meta.omitted,
    payload.meta.total,
  );
});

test('誤混入ガードと同一チャンピオン featured 重複抑止が機能する', () => {
  assert.equal(isAccidentalOmissionText('ストリーマーの雑談でありゲームプレイ解説なしのため除外', '・なし'), true);
  assert.equal(isAccidentalOmissionText('黒斧を2手目にすると耐久とADを両立できる', '・**2手目**：黒斧を選択'), false);

  const rows: PersonalKnowledgeDigestRow[] = [
    makeRow({ id: 601, title: 'ボリベア記事1', champion: 'Volibear', genre: 'JG' }),
    makeRow({ id: 602, title: 'ボリベア記事2', champion: 'Volibear', genre: 'TOP' }),
    makeRow({ id: 603, title: '雑談記事', champion: 'Unknown', genre: 'MACRO' }),
  ];

  const payload = normalizeDigestPayload(
    '2027-01-01',
    rows,
    {
      items: [
        {
          id: 601,
          priority: 'featured',
          featured_reason: '罠ビルド警告',
          lane: 'JG',
          title: 'ボリベアJG黒斧',
          core_takeaway: 'ERは罠で黒斧が正解。HPとMSが同時に揃う。',
          gist: '・**2手目**：黒斧を選ぶ → ダイブ耐久とADを両立',
          champion: 'Volibear',
          merged_ids: [],
        },
        {
          id: 602,
          priority: 'featured',
          featured_reason: 'R体力ボーナス活用',
          lane: 'TOP',
          title: 'ボリベアTOPビルド',
          core_takeaway: 'Rの100%増加ADレシオで火力と耐久が同時上昇。',
          gist: '・**交戦直前**：CC回避後にR発動 → 最大HP差で勝てる',
          champion: 'Volibear',
          merged_ids: [],
        },
        {
          id: 603,
          priority: 'other',
          lane: 'MACRO',
          title: '雑談',
          one_liner: 'ストリーマー同士の容姿に関する雑談でありゲームプレイ解説なしのため除外',
          gist: '・解説なしのため除外',
          champion: null,
          merged_ids: [],
        },
      ],
      omitted: [],
    },
    '2027-01-02T00:00:00.000Z',
  );

  // 雑談記事 603 は誤混入ガードで omitted へ弾かれる
  assert.deepEqual(payload.items.map((i) => i.id), [601, 602]);
  assert.equal(payload.items[0].priority, 'featured');
  assert.equal(payload.items[0].core_takeaway, 'ERは罠で黒斧が正解。HPとMSが同時に揃う。');
  // 同一チャンピオン Volibear の2本目は other へ降格され、featured_reason / core_takeaway は null
  assert.equal(payload.items[1].priority, 'other');
  assert.equal(payload.items[1].featured_reason, null);
  assert.equal(payload.items[1].core_takeaway, null);
  assert.equal(payload.meta.omitted, 1);
  assert.match(payload.meta.omitted_reasons[0], /誤混入ガードにより除外/);
});
