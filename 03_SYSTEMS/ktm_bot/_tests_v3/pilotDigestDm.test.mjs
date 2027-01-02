import test from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../src/config.js';
import {
  buildDigestHeaderMessage,
  buildDigestItemEmbed,
  buildOtherItemsEmbeds,
  chunkFeaturedEmbeds,
  formatMonthDayJa,
  getDigestJstClock,
  isPilotDigestWindow,
  runPilotDigestDmJob,
  splitDigestItems,
} from '../src/handlers/jobs/pilotDigestDm.js';

function makeJsonResponse(body, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    async json() {
      return body;
    },
    async text() {
      return typeof body === 'string' ? body : JSON.stringify(body);
    },
  };
}

test('時刻窓判定（JST 06:00〜08:59 のみ実行、09:00以降は打ち切り）と日付整形', () => {
  assert.equal(formatMonthDayJa('2026-12-04'), '12月4日');
  assert.equal(formatMonthDayJa('2026-01-09'), '1月9日');

  // JST 05:59 (UTC 20:59) -> 窓外
  assert.equal(isPilotDigestWindow(getDigestJstClock(new Date('2026-12-04T20:59:00.000Z'))), false);
  // JST 06:00 (UTC 21:00) -> 窓内
  const jst0600 = getDigestJstClock(new Date('2026-12-04T21:00:00.000Z'));
  assert.equal(isPilotDigestWindow(jst0600), true);
  assert.equal(jst0600.dateStr, '2026-12-05');
  assert.equal(jst0600.yesterdayDateStr, '2026-12-04');
  // JST 08:59 (UTC 23:59) -> 窓内
  assert.equal(isPilotDigestWindow(getDigestJstClock(new Date('2026-12-04T23:59:00.000Z'))), true);
  // JST 09:00 (UTC 00:00) -> 窓外
  assert.equal(isPilotDigestWindow(getDigestJstClock(new Date('2026-12-05T00:00:00.000Z'))), false);
});

test('通常配信: 見出し1通 + 注目カード + その他を1通の一覧にまとめて管理者 DM に送り、同日2回目はスキップする', async () => {
  const fetchCalls = [];
  const cronRows = [];
  const notifyCalls = [];

  const env = {
    DISCORD_TOKEN: 'bot-token-dummy',
    PILOT_DIGEST_SECRET: 'digest-secret-dummy',
  };

  const digestPayload = {
    date: '2026-12-04',
    items: [
      {
        id: 11,
        priority: 'featured',
        lane: 'JG',
        title: 'リリアJGの2周目テンポ管理',
        one_liner: '3:10フルクリア即リコールで4:05の2周目沸きに合わせる',
        gist: '・3:10フルクリア後に即リコール\n・4:05の2周目沸きに合わせる',
        article_url: 'https://ktm-pilot.vercel.app/library?id=11',
        source_url: 'https://youtu.be/bbb22222222',
        champion: 'Lillia',
        merged_count: 1,
      },
      {
        id: 10,
        priority: 'other',
        lane: 'MID',
        title: 'アーリMIDローム判断',
        one_liner: '大砲ウェーブ押し切り後にサイドへ寄る判断基準',
        gist: '・大砲ウェーブ押し切り後にサイドへ寄る',
        article_url: 'https://ktm-pilot.vercel.app/library?id=10',
        source_url: null,
        champion: 'Ahri',
        merged_count: 0,
      },
      {
        id: 12,
        priority: 'other',
        lane: 'TOP',
        title: 'アンベッサ脅威ビルド急浮上',
        one_liner: '1コア目変更でLv6キルラインが大幅に上昇',
        gist: '・1コア目を脅威にすることでLv6オールインが成立',
        article_url: 'https://ktm-pilot.vercel.app/library?id=12',
        source_url: 'https://youtu.be/ccc33333333',
        champion: 'Ambessa',
        merged_count: 0,
      },
    ],
    meta: {
      total: 5,
      delivered: 3,
      merged: 1,
      omitted: 1,
      omitted_reasons: ['薄い記事: 一般論のみ'],
      generated_at: '2026-12-05T00:00:00.000Z',
    },
  };

  const fetchImpl = async (url, init = {}) => {
    fetchCalls.push({ url, init });
    if (url.includes('/api/digest?date=2026-12-04')) {
      assert.equal(init.headers['x-digest-secret'], 'digest-secret-dummy');
      return makeJsonResponse(digestPayload, 200);
    }
    if (url.endsWith('/users/@me/channels')) {
      const body = JSON.parse(init.body);
      assert.equal(body.recipient_id, CONFIG.ADMIN_ID);
      return makeJsonResponse({ id: 'dm-channel-999' }, 200);
    }
    if (url.endsWith('/channels/dm-channel-999/messages')) {
      return makeJsonResponse({ id: `msg-${fetchCalls.length}` }, 200);
    }
    throw new Error(`Unexpected URL: ${url}`);
  };

  const supabaseFetch = async (_env, table, query, method, body) => {
    assert.equal(table, 'bot_cron_runs');
    if (method === 'GET') {
      if (query.includes('status=eq.success')) {
        return cronRows.filter((r) => r.status === 'success');
      }
      if (query.includes('status=eq.running')) {
        return cronRows.filter((r) => r.status === 'running');
      }
      return [];
    }
    if (method === 'POST') {
      const row = { id: cronRows.length + 1, ...body };
      cronRows.push(row);
      return [row];
    }
    if (method === 'PATCH') {
      const id = Number(query.replace('id=eq.', ''));
      const target = cronRows.find((r) => r.id === id);
      if (target) Object.assign(target, body);
      return [target];
    }
    return [];
  };

  // 1回目（JST 06:05）: 正常送信
  const res1 = await runPilotDigestDmJob(env, {
    now: new Date('2026-12-04T21:05:00.000Z'),
    fetchImpl,
    supabaseFetch,
    notifyError: async (...args) => notifyCalls.push(args),
  });

  assert.equal(res1.action, 'posted');
  assert.equal(res1.deliveredCount, 3);
  assert.equal(notifyCalls.length, 0);

  const dmMessages = fetchCalls
    .filter((c) => c.url.endsWith('/channels/dm-channel-999/messages'))
    .map((c) => JSON.parse(c.init.body));

  assert.equal(dmMessages.length, 3); // 見出し1通 + 注目embed 1通 + その他一覧embed 1通
  assert.equal(dmMessages[0].content, 'パイロット新着 12月4日 — 注目1本・その他2本（重複統合1本）');
  assert.equal(dmMessages[1].embeds.length, 1);
  assert.match(dmMessages[1].embeds[0].title, /リリアJGの2周目テンポ管理（他1本統合）/);
  assert.match(dmMessages[1].embeds[0].fields[0].value, /library\?id=11/);
  assert.match(dmMessages[1].embeds[0].fields[0].value, /youtu\.be\/bbb22222222/);
  assert.equal(dmMessages[2].embeds.length, 1);
  assert.equal(dmMessages[2].embeds[0].title, '📰 その他の新着（2本）');
  assert.match(dmMessages[2].embeds[0].description, /\[MID \/ Ahri\]/);
  assert.match(dmMessages[2].embeds[0].description, /アーリMIDローム判断/);
  assert.match(dmMessages[2].embeds[0].description, /\[TOP \/ Ambessa\]/);
  assert.match(dmMessages[2].embeds[0].description, /youtu\.be\/ccc33333333/);

  // 2回目（JST 06:10）: 当日成功済みのためスキップ
  const prevCallCount = fetchCalls.length;
  const res2 = await runPilotDigestDmJob(env, {
    now: new Date('2026-12-04T21:10:00.000Z'),
    fetchImpl,
    supabaseFetch,
    notifyError: async (...args) => notifyCalls.push(args),
  });

  assert.equal(res2.action, 'skipped');
  assert.equal(res2.reason, 'already_sent_today');
  assert.equal(fetchCalls.length, prevCallCount);
});

test('0件日は「◯月◯日のパイロット新着はありません」の1通だけを送り送信済みにする', async () => {
  const sentBodies = [];
  const env = { DISCORD_TOKEN: 'tok', PILOT_DIGEST_SECRET: 'sec' };

  const fetchImpl = async (url, init = {}) => {
    if (url.includes('/api/digest')) {
      return makeJsonResponse({
        date: '2026-12-04',
        items: [],
        meta: { total: 0, delivered: 0, merged: 0, omitted: 0, omitted_reasons: [], generated_at: '2026-12-05T00:00:00Z' },
      });
    }
    if (url.endsWith('/users/@me/channels')) {
      return makeJsonResponse({ id: 'dm-zero' });
    }
    if (url.endsWith('/channels/dm-zero/messages')) {
      sentBodies.push(JSON.parse(init.body));
      return makeJsonResponse({ id: 'm1' });
    }
    throw new Error(`Unexpected: ${url}`);
  };

  const supabaseFetch = async (_env, _t, _q, method) => (method === 'GET' ? [] : [{ id: 1 }]);

  const res = await runPilotDigestDmJob(env, {
    now: new Date('2026-12-04T21:00:00.000Z'),
    fetchImpl,
    supabaseFetch,
    notifyError: async () => {},
  });

  assert.equal(res.action, 'posted');
  assert.equal(res.deliveredCount, 0);
  assert.equal(sentBodies.length, 1);
  assert.equal(sentBodies[0].content, '12月4日のパイロット新着はありません');
});

test('取得失敗時は error を記録し（再試行枠内はアラート抑制・指示文47）、JST 09:00 前なら次の回で再試行できる', async () => {
  const cronRows = [];
  const notifyCalls = [];
  let attempt = 0;

  const env = { DISCORD_TOKEN: 'tok', PILOT_DIGEST_SECRET: 'sec' };

  const fetchImpl = async (url) => {
    if (url.includes('/api/digest')) {
      attempt += 1;
      if (attempt === 1) {
        return makeJsonResponse('Temporary Error', 503);
      }
      return makeJsonResponse({
        date: '2026-12-04',
        items: [],
        meta: { total: 0, delivered: 0, merged: 0, omitted: 0, omitted_reasons: [] },
      });
    }
    if (url.endsWith('/users/@me/channels')) return makeJsonResponse({ id: 'dm-retry' });
    if (url.endsWith('/channels/dm-retry/messages')) return makeJsonResponse({ id: 'm1' });
    throw new Error(`Unexpected: ${url}`);
  };

  const supabaseFetch = async (_env, _t, query, method, body) => {
    if (method === 'GET') {
      if (query.includes('status=eq.success')) return cronRows.filter((r) => r.status === 'success');
      if (query.includes('status=eq.running')) return cronRows.filter((r) => r.status === 'running');
      return [];
    }
    if (method === 'POST') {
      const row = { id: cronRows.length + 1, ...body };
      cronRows.push(row);
      return [row];
    }
    if (method === 'PATCH') {
      const id = Number(query.replace('id=eq.', ''));
      const target = cronRows.find((r) => r.id === id);
      if (target) Object.assign(target, body);
      return [target];
    }
    return [];
  };

  // 1回目（JST 06:00）: 503 で失敗
  const res1 = await runPilotDigestDmJob(env, {
    now: new Date('2026-12-04T21:00:00.000Z'),
    fetchImpl,
    supabaseFetch,
    notifyError: async (...args) => notifyCalls.push(args),
  });
  assert.equal(res1.action, 'error');
  // 指示文47: 再試行で回復しうる失敗は最終枠までアラートしない
  assert.equal(res1.alertSuppressed, 'retry_pending');
  assert.equal(notifyCalls.length, 0);
  assert.equal(cronRows[0].status, 'error');

  // 2回目（JST 06:05）: error のみなので再試行が走り成功
  const res2 = await runPilotDigestDmJob(env, {
    now: new Date('2026-12-04T21:05:00.000Z'),
    fetchImpl,
    supabaseFetch,
    notifyError: async (...args) => notifyCalls.push(args),
  });
  assert.equal(res2.action, 'posted');
  assert.equal(cronRows[1].status, 'success');
});

test('buildDigestHeaderMessage / buildDigestItemEmbed / splitDigestItems / buildOtherItemsEmbeds の基本出力確認', () => {
  const header = buildDigestHeaderMessage(
    {
      date: '2026-12-04',
      items: [{ priority: 'featured' }, { priority: 'other' }, { priority: 'other' }],
      meta: { total: 6, merged: 2, omitted: 1 },
    },
    '2026-12-04'
  );
  assert.equal(header, 'パイロット新着 12月4日 — 注目1本・その他2本（重複統合2本）');

  const embed = buildDigestItemEmbed({
    title: 'ザイラJGの種管理',
    gist: '・初手ラプターで種を2個溜める',
    article_url: 'https://ktm-pilot.vercel.app/library?id=42',
    source_url: 'https://youtu.be/xyz',
    lane: 'JG',
    champion: 'Zyra',
    merged_count: 0,
  });
  assert.equal(embed.title, 'ザイラJGの種管理');
  assert.equal(embed.url, 'https://ktm-pilot.vercel.app/library?id=42');
  assert.equal(embed.footer.text, '🔥 注目 ｜ JG / Zyra');

  // 旧ペイロード（priority なし）でも全件を注目として安全にフォールバック
  const legacyItems = Array.from({ length: 7 }, (_, i) => ({ id: i + 1, title: `記事${i + 1}` }));
  const split = splitDigestItems(legacyItems);
  assert.equal(split.featured.length, 7);
  assert.equal(split.other.length, 0);

  // priority ありで注目が7件あっても上限カットされず全件 featured、かつ 5枚＋2枚の2通に束ねられる
  const featuredSeven = Array.from({ length: 7 }, (_, i) => ({
    id: i + 1,
    priority: 'featured',
    title: `注目記事${i + 1}`,
    gist: '・具体的な学び',
    article_url: `https://ktm-pilot.vercel.app/library?id=${i + 1}`,
  }));
  const splitSeven = splitDigestItems(featuredSeven);
  assert.equal(splitSeven.featured.length, 7);
  const batches = chunkFeaturedEmbeds(splitSeven.featured.map((item) => buildDigestItemEmbed(item)));
  assert.deepEqual(batches.map((b) => b.length), [5, 2]);

  const otherEmbeds = buildOtherItemsEmbeds([
    {
      title: 'テスト記事',
      one_liner: '新しいマクロ判断の要点',
      lane: 'MACRO',
      article_url: 'https://ktm-pilot.vercel.app/library?id=99',
      source_url: null,
      merged_count: 0,
    },
  ]);
  assert.equal(otherEmbeds.length, 1);
  assert.equal(otherEmbeds[0].title, '📰 その他の新着（1本）');
  assert.match(otherEmbeds[0].description, /\[MACRO\]/);
  assert.match(otherEmbeds[0].description, /新しいマクロ判断の要点/);
});

test('SPEC 50 改善: なぜ注目・対面・時刻リンク・出典メタ・既出件数を表示する', () => {
  const header = buildDigestHeaderMessage(
    {
      date: '2026-12-24',
      items: [{ priority: 'featured' }, { priority: 'other' }],
      meta: { total: 5, merged: 0, omitted: 3, known_omitted: 2 },
    },
    '2026-12-24'
  );
  assert.equal(header, 'パイロット新着 12月24日 — 注目1本・その他1本（既出2本除外）');

  const embed = buildDigestItemEmbed({
    title: 'ザイラJG対ヴァイ',
    gist: '・敵JGが反対サイドなら2:55に川へ先入りする（理由: スカトル確保）',
    featured_reason: 'メインピックの対面別判断基準',
    article_url: 'https://ktm-pilot.vercel.app/library?id=301',
    source_url: 'https://youtu.be/abcdefghijk',
    evidence_links: [{ ts: '02:40', url: 'https://youtu.be/abcdefghijk?t=160' }],
    lane: 'JG',
    champion: 'Zyra',
    enemy_champion: 'Vi',
    channel_name: 'テストチャンネル',
    published_at: '2026-12-20',
    origin_label: 'YouTube解析',
    merged_count: 0,
  });
  assert.match(embed.description, /^⭐ なぜ注目: メインピックの対面別判断基準\n/);
  assert.match(embed.fields[0].value, /\[▶ 02:40\]\(https:\/\/youtu\.be\/abcdefghijk\?t=160\)/);
  assert.equal(embed.footer.text, '🔥 注目 ｜ JG / Zyra vs Vi ｜ テストチャンネル ｜ 投稿12月20日 ｜ YouTube解析');

  const otherEmbeds = buildOtherItemsEmbeds([
    {
      title: 'その他記事',
      one_liner: '具体的な判断基準の要点',
      lane: 'MID',
      champion: 'Ahri',
      channel_name: '別チャンネル',
      published_at: '2026-12-21',
      origin_label: '再解析',
      article_url: 'https://ktm-pilot.vercel.app/library?id=302',
      source_url: null,
      merged_count: 0,
    },
  ]);
  assert.match(otherEmbeds[0].description, /［別チャンネル ｜ 投稿12月21日 ｜ 再解析］/);
});

test('新フォーマット: core_takeaway がある注目カードは切り口・核心・具体ポイントに分離表示する', () => {
  const embed = buildDigestItemEmbed({
    title: 'ボリベアJG：エッセンスリバーが罠な理由と2手目黒斧の勝ち筋',
    featured_reason: '罠ビルド警告 ／ 2手目最適化',
    core_takeaway:
      'エッセンスリバーはHPがゼロでダイブ時に即死する罠ビルド。2手目はHP・AD・MSが同時に揃うブラッククリーバーが勝率を最大化する。',
    gist: '・**バフ湧き5秒前**：ブラストコーンでパッシブ1スタック確保 → 1周目クリア速度が上がる',
    article_url: 'https://ktm-pilot.vercel.app/library?id=45036',
    source_url: 'https://youtu.be/abcdefghijk',
    lane: 'JG',
    champion: 'Volibear',
    merged_count: 0,
  });

  assert.match(embed.description, /^🏷️ \*\*切り口\*\*: 罠ビルド警告 ／ 2手目最適化\n\n/);
  assert.match(embed.description, /📌 \*\*この動画の核心\*\*\nエッセンスリバーはHPがゼロ/);
  assert.match(embed.description, /🎯 \*\*実戦で使える具体ポイント\*\*\n・\*\*バフ湧き5秒前\*\*/);
});
