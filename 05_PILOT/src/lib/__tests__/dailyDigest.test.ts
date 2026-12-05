import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildArticleUrl,
  generateDailyDigest,
  getJstDayUtcRange,
  getJstYesterdayDateString,
  isDigestEligibleRecord,
  isValidDateString,
  normalizeDigestPayload,
  parseGeminiDigestJson,
  sortDigestItems,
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

test('normalizeDigestPayload: featured が6件以上ある場合は上位5件のみ featured に制限し超過分は other へ降格する', () => {
  const rows: PersonalKnowledgeDigestRow[] = Array.from({ length: 7 }, (_, idx) =>
    makeRow({
      id: 200 + idx,
      title: `新メタ記事${idx + 1}`,
      champion: idx === 0 ? 'Zyra' : 'Aatrox',
      genre: idx === 0 ? 'JG' : 'TOP',
    }),
  );

  const rawJson = {
    items: rows.map((r) => ({
      id: r.id,
      priority: 'featured',
      lane: r.genre,
      title: r.title,
      gist: '・具体的な新メタ要点',
      champion: r.champion,
      merged_ids: [],
    })),
    omitted: [],
  };

  const payload = normalizeDigestPayload('2026-12-04', rows, rawJson, '2026-12-05T00:00:00.000Z');
  const featured = payload.items.filter((i) => i.priority === 'featured');
  const other = payload.items.filter((i) => i.priority === 'other');

  assert.equal(featured.length, 5);
  assert.equal(other.length, 2);
  assert.equal(featured[0].id, 200); // メインピック Zyra が先頭
  assert.equal(featured[0].one_liner, '具体的な新メタ要点'); // one_liner 省略時の自動フォールバック
});
