import test from 'node:test';
import assert from 'node:assert/strict';

import {
  fetchGuildEmojiMap,
  clearGuildEmojiCache,
  formatRankBadge,
  formatLaneBadges,
  formatSingleRoleIcon,
} from '../src/utils/guildEmojis.js';
import {
  getNormalizedTier,
  getLineBand,
  getLaneOrder,
  extractPlayerLanes,
  extractEntryLines,
  cleanEntryLine,
  sortEntryLinesByLane,
  computeDayStatus,
  getDayDef,
} from '../src/utils/recruitmentStatus.js';
import { formatParticipantDisplayLine } from '../src/utils/recruitmentLedger.js';
import { renderRoles } from '../src/ui/embeds.js';

function makeEmojiMap() {
  return new Map([
    ['ktm_iron', '<:ktm_iron:101>'],
    ['ktm_bronze', '<:ktm_bronze:102>'],
    ['ktm_silver', '<:ktm_silver:103>'],
    ['ktm_gold', '<:ktm_gold:104>'],
    ['ktm_platinum', '<:ktm_platinum:105>'],
    ['ktm_emerald', '<:ktm_emerald:106>'],
    ['ktm_diamond', '<:ktm_diamond:107>'],
    ['role_top', '<:role_top:201>'],
    ['role_jg', '<:role_jg:202>'],
    ['role_mid', '<:role_mid:203>'],
    ['role_adc', '<:role_adc:204>'],
    ['role_sup', '<:role_sup:205>'],
    ['role_fill', '<:role_fill:206>'],
  ]);
}

test('fetchGuildEmojiMap: ギルド絵文字を名前で解決し、失敗時は空Mapへフォールバックする', async () => {
  clearGuildEmojiCache();
  let calls = 0;
  const env = { DISCORD_GUILD_ID: 'g1', DISCORD_TOKEN: 't1' };
  const map1 = await fetchGuildEmojiMap(env, {
    nowMs: 1000,
    fetchFn: async () => {
      calls++;
      return {
        ok: true,
        json: async () => [
          { id: '103', name: 'ktm_silver', animated: false },
          { id: '201', name: 'role_top', animated: false },
        ],
      };
    },
  });
  assert.equal(calls, 1);
  assert.equal(map1.get('ktm_silver'), '<:ktm_silver:103>');
  assert.equal(map1.get('role_top'), '<:role_top:201>');

  // キャッシュヒットで再フェッチしない
  const map2 = await fetchGuildEmojiMap(env, {
    nowMs: 2000,
    fetchFn: async () => { calls++; return { ok: false }; },
  });
  assert.equal(calls, 1);
  assert.equal(map2.get('ktm_silver'), '<:ktm_silver:103>');

  // 失敗時は空Mapで例外を投げない
  clearGuildEmojiCache();
  const emptyMap = await fetchGuildEmojiMap(env, {
    nowMs: 3000,
    fetchFn: async () => { throw new Error('network error'); },
  });
  assert.equal(emptyMap.size, 0);
});

test('formatRankBadge / formatLaneBadges: ランクは ktm_* 絵文字(未登録時フォールバック)、ロールは括弧なし文字表記を返す', () => {
  const emojiMap = makeEmojiMap();
  assert.equal(formatRankBadge('SILVER', emojiMap), ' <:ktm_silver:103>');
  assert.equal(formatRankBadge('SILVER', null), ' 【シル】');
  assert.equal(formatRankBadge('SILVER', new Map([['rank_silver', '<:rank_silver:999>']])), ' 【シル】'); // ktm_* が無ければフォールバック
  assert.equal(formatRankBadge('MASTER', emojiMap), ' 【マス】'); // マスター絵文字は未定義のためテキスト

  assert.equal(formatLaneBadges('TOP', 'MID'), ' TOP/MID');
  assert.equal(formatLaneBadges('ALL', ''), ' ALL');
  assert.equal(formatLaneBadges('JG', ''), ' JG');
});

test('定期カード読み戻し互換性: ランク絵文字+括弧なしロール文字、絵文字ロール形式、旧テキスト形式のすべてで帯判定・レーン順・抽出が壊れない', () => {
  const emojiMap = makeEmojiMap();
  const def = getDayDef('sat');

  const lineSilverTop = formatParticipantDisplayLine(
    { discord_id: '1001', style: 'full', rank_tier: 'SILVER', primary_lane: 'TOP', secondary_lane: 'MID' },
    { mmr: 1300, tier_promotion_pref: 'never' },
    def,
    emojiMap,
  );
  assert.ok(lineSilverTop.includes('<:ktm_silver:103>'));
  assert.ok(lineSilverTop.includes(' TOP/MID（上の帯NG）'));
  assert.ok(!lineSilverTop.includes('【TOP/MID】'));

  const linePlatSup = formatParticipantDisplayLine(
    { discord_id: '1002', style: 'full', rank_tier: 'PLATINUM', primary_lane: 'SUP' },
    { mmr: 1650 },
    def,
    emojiMap,
  );
  assert.ok(linePlatSup.includes('<:ktm_platinum:105>'));
  assert.ok(linePlatSup.includes(' SUP'));

  // パース・帯判定・レーン順・レーン抽出
  assert.equal(getNormalizedTier(lineSilverTop), 'シルバー');
  assert.equal(getNormalizedTier(linePlatSup), 'プラチナ');
  assert.equal(getLineBand(lineSilverTop), 'low');
  assert.equal(getLineBand(linePlatSup), 'high');
  assert.equal(getLaneOrder(lineSilverTop), 1);
  assert.equal(getLaneOrder(linePlatSup), 5);
  assert.deepEqual([...extractPlayerLanes(lineSilverTop)], ['TOP', 'MID']);
  assert.deepEqual([...extractPlayerLanes(linePlatSup)], ['SUP']);

  // IGNに「TOP」が含まれていても希望レーン誤爆しないこと
  const lineWithTopInIgn = '- <@3001>（LoL: グランメソンTOP#7176） <:ktm_gold:104> SUP/MID';
  assert.equal(getNormalizedTier(lineWithTopInIgn), 'ゴールド');
  assert.equal(getLaneOrder(lineWithTopInIgn), 5); // SUP が先頭なので 5
  assert.deepEqual([...extractPlayerLanes(lineWithTopInIgn)], ['SUP', 'MID']);

  // cleanEntryLine / extractEntryLines を通しても絵文字・括弧なしロールが破壊されない
  const cleaned = cleanEntryLine(lineSilverTop);
  assert.ok(cleaned.includes('<:ktm_silver:103>'));
  assert.ok(cleaned.includes('TOP/MID（上の帯NG）'));

  const extracted = extractEntryLines([linePlatSup, lineSilverTop].join('\n'));
  const sorted = sortEntryLinesByLane(extracted);
  assert.ok(sorted[0].includes('1001')); // TOP が SUP より先

  const status = computeDayStatus(extracted, 10, 'sat');
  assert.equal(status.low.joined, 1);
  assert.equal(status.high.joined, 1);

  // 旧 rank_* 絵文字形式・絵文字ロール形式・旧テキスト形式の読み戻しも壊れないこと
  const legacyRankEmojiLine = '- <@2003> <:rank_diamond:107> TOP';
  assert.equal(getNormalizedTier(legacyRankEmojiLine), 'プラチナ');
  assert.equal(getLineBand(legacyRankEmojiLine), 'high');
  assert.equal(getLaneOrder(legacyRankEmojiLine), 1);

  const emojiRoleLine = '- <@2002> <:ktm_silver:103> <:role_jg:202>/<:role_adc:204>';
  assert.equal(getNormalizedTier(emojiRoleLine), 'シルバー');
  assert.equal(getLaneOrder(emojiRoleLine), 2);
  assert.deepEqual([...extractPlayerLanes(emojiRoleLine)], ['JG', 'ADC']);

  const legacyLine = '- <@2001> 【シル】 【JG/ADC】';
  assert.equal(getNormalizedTier(legacyLine), 'シルバー');
  assert.equal(getLaneOrder(legacyLine), 2);
  assert.deepEqual([...extractPlayerLanes(legacyLine)], ['JG', 'ADC']);
});

test('都度募集カード renderRoles: ロールは文字表記・ノーマルは従来アイコン表示になる', () => {
  const emojiMap = makeEmojiMap();
  const normalData = {
    mode: 'ノーマル',
    joined: ['1', '2'],
    roles: { Top: '1', Jg: null, Mid: null, Adc: null, Sup: null },
  };
  const normalRendered = renderRoles(normalData, emojiMap);
  assert.ok(normalRendered.includes('🛡️ **Top**:'));
  assert.ok(normalRendered.includes('🎲 **FILL**:'));
  assert.ok(!normalRendered.includes('<:role_'));

  const customData = {
    mode: 'カスタム',
    maxCount: 10,
    joined: ['1'],
    lanes: { 1: 'TOP/MID' },
  };
  const customRendered = renderRoles(customData, emojiMap);
  assert.ok(customRendered.includes(' TOP/MID'));
  assert.ok(!customRendered.includes('【TOP/MID】'));
  assert.ok(!customRendered.includes('<:role_'));
});
