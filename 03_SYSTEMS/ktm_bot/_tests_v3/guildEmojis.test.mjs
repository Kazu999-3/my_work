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
    ['rank_iron', '<:rank_iron:101>'],
    ['rank_bronze', '<:rank_bronze:102>'],
    ['rank_silver', '<:rank_silver:103>'],
    ['rank_gold', '<:rank_gold:104>'],
    ['rank_platinum', '<:rank_platinum:105>'],
    ['rank_emerald', '<:rank_emerald:106>'],
    ['rank_diamond', '<:rank_diamond:107>'],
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
          { id: '103', name: 'rank_silver', animated: false },
          { id: '201', name: 'role_top', animated: false },
        ],
      };
    },
  });
  assert.equal(calls, 1);
  assert.equal(map1.get('rank_silver'), '<:rank_silver:103>');
  assert.equal(map1.get('role_top'), '<:role_top:201>');

  // キャッシュヒットで再フェッチしない
  const map2 = await fetchGuildEmojiMap(env, {
    nowMs: 2000,
    fetchFn: async () => { calls++; return { ok: false }; },
  });
  assert.equal(calls, 1);
  assert.equal(map2.get('rank_silver'), '<:rank_silver:103>');

  // 失敗時は空Mapで例外を投げない
  clearGuildEmojiCache();
  const emptyMap = await fetchGuildEmojiMap(env, {
    nowMs: 3000,
    fetchFn: async () => { throw new Error('network error'); },
  });
  assert.equal(emptyMap.size, 0);
});

test('formatRankBadge / formatLaneBadges: 絵文字ありは絵文字表示、未登録時は従来テキストへフォールバックする', () => {
  const emojiMap = makeEmojiMap();
  assert.equal(formatRankBadge('SILVER', emojiMap), ' <:rank_silver:103>');
  assert.equal(formatRankBadge('SILVER', null), ' 【シル】');
  assert.equal(formatRankBadge('MASTER', emojiMap), ' 【マス】'); // マスター絵文字は未定義のためテキスト

  assert.equal(formatLaneBadges('TOP', 'MID', emojiMap), ' <:role_top:201>/<:role_mid:203>');
  assert.equal(formatLaneBadges('ALL', '', emojiMap), ' <:role_fill:206>');
  assert.equal(formatLaneBadges('TOP', 'MID', null), ' 【TOP/MID】');
});

test('定期カード読み戻し互換性: 絵文字形式とテキスト形式の両方で帯判定・レーン順・抽出・「（上の帯NG）」維持が壊れない', () => {
  const emojiMap = makeEmojiMap();
  const def = getDayDef('sat');

  const lineSilverTop = formatParticipantDisplayLine(
    { discord_id: '1001', style: 'full', rank_tier: 'SILVER', primary_lane: 'TOP', secondary_lane: 'MID' },
    { mmr: 1300, tier_promotion_pref: 'never' },
    def,
    emojiMap,
  );
  assert.ok(lineSilverTop.includes('<:rank_silver:103>'));
  assert.ok(lineSilverTop.includes('<:role_top:201>/<:role_mid:203>'));
  assert.ok(lineSilverTop.includes('（上の帯NG）'));

  const linePlatSup = formatParticipantDisplayLine(
    { discord_id: '1002', style: 'full', rank_tier: 'PLATINUM', primary_lane: 'SUP' },
    { mmr: 1650 },
    def,
    emojiMap,
  );
  assert.ok(linePlatSup.includes('<:rank_platinum:105>'));
  assert.ok(linePlatSup.includes('<:role_sup:205>'));

  // パース・帯判定・レーン順・レーン抽出
  assert.equal(getNormalizedTier(lineSilverTop), 'シルバー');
  assert.equal(getNormalizedTier(linePlatSup), 'プラチナ');
  assert.equal(getLineBand(lineSilverTop), 'low');
  assert.equal(getLineBand(linePlatSup), 'high');
  assert.equal(getLaneOrder(lineSilverTop), 1);
  assert.equal(getLaneOrder(linePlatSup), 5);
  assert.deepEqual([...extractPlayerLanes(lineSilverTop)], ['TOP', 'MID']);
  assert.deepEqual([...extractPlayerLanes(linePlatSup)], ['SUP']);

  // cleanEntryLine / extractEntryLines を通しても絵文字が破壊されない
  const cleaned = cleanEntryLine(lineSilverTop);
  assert.ok(cleaned.includes('<:rank_silver:103>'));
  assert.ok(cleaned.includes('<:role_top:201>/<:role_mid:203>'));
  assert.ok(cleaned.includes('（上の帯NG）'));

  const extracted = extractEntryLines([linePlatSup, lineSilverTop].join('\n'));
  const sorted = sortEntryLinesByLane(extracted);
  assert.ok(sorted[0].includes('1001')); // TOP が SUP より先

  const status = computeDayStatus(extracted, 10, 'sat');
  assert.equal(status.low.joined, 1);
  assert.equal(status.high.joined, 1);

  // 従来のテキスト形式もそのまま読めること
  const legacyLine = '- <@2001> 【シル】 【JG/ADC】';
  assert.equal(getNormalizedTier(legacyLine), 'シルバー');
  assert.equal(getLaneOrder(legacyLine), 2);
  assert.deepEqual([...extractPlayerLanes(legacyLine)], ['JG', 'ADC']);
});

test('都度募集カード renderRoles: ノーマルとカスタムで絵文字表示・フォールバックが機能する', () => {
  const emojiMap = makeEmojiMap();
  const normalData = {
    mode: 'ノーマル',
    joined: ['1', '2'],
    roles: { Top: '1', Jg: null, Mid: null, Adc: null, Sup: null },
  };
  const normalWithEmoji = renderRoles(normalData, emojiMap);
  assert.ok(normalWithEmoji.includes('<:role_top:201> **Top**:'));
  assert.ok(normalWithEmoji.includes('<:role_fill:206> **FILL**:'));

  const normalFallback = renderRoles(normalData, null);
  assert.ok(normalFallback.includes('🛡️ **Top**:'));
  assert.ok(normalFallback.includes('🎲 **FILL**:'));

  const customData = {
    mode: 'カスタム',
    maxCount: 10,
    joined: ['1'],
    lanes: { 1: 'TOP/MID' },
  };
  assert.ok(renderRoles(customData, emojiMap).includes('<:role_top:201>/<:role_mid:203>'));
  assert.ok(renderRoles(customData, null).includes('【TOP/MID】'));
  assert.equal(formatSingleRoleIcon('JG', emojiMap, '⚔️'), '<:role_jg:202>');
  assert.equal(formatSingleRoleIcon('JG', null, '⚔️'), '⚔️');
});
