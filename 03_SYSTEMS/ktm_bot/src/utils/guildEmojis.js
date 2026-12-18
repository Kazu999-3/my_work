import { CONFIG } from '../config.js';
import { fetchWithRetry } from './api.js';
import { RANK_SHORT_JP_MAP, RANK_JP_MAP } from './recruitmentStatus.js';

export const RANK_KEY_TO_EMOJI_NAME = {
  DIAMOND: 'rank_diamond',
  EMERALD: 'rank_emerald',
  PLATINUM: 'rank_platinum',
  GOLD: 'rank_gold',
  SILVER: 'rank_silver',
  BRONZE: 'rank_bronze',
  IRON: 'rank_iron',
};

export const LANE_TO_EMOJI_NAME = {
  TOP: 'role_top',
  JG: 'role_jg',
  JUNGLE: 'role_jg',
  MID: 'role_mid',
  MIDDLE: 'role_mid',
  ADC: 'role_adc',
  BOT: 'role_adc',
  BOTTOM: 'role_adc',
  SUP: 'role_sup',
  SUPPORT: 'role_sup',
  UTILITY: 'role_sup',
  ALL: 'role_fill',
  FILL: 'role_fill',
  ANY: 'role_fill',
};

const CACHE_TTL_MS = 10 * 60 * 1000;
const emojiCache = new Map(); // guildId -> { expiresAt, map }

export function clearGuildEmojiCache() {
  emojiCache.clear();
}

/**
 * Discord ギルドのカスタム絵文字一覧を名前キーの Map として取得する（10分キャッシュ、失敗時は空Map）。
 * 絵文字IDはコードにハードコードせず、必ず実行時に名前から解決する。
 */
export async function fetchGuildEmojiMap(env, {
  guildId,
  fetchFn = fetchWithRetry,
  nowMs = Date.now(),
} = {}) {
  const gid = String(guildId || env?.DISCORD_GUILD_ID || CONFIG.GUILD_ID || '');
  const token = env?.DISCORD_TOKEN || env?.DISCORD_BOT_TOKEN;
  if (!gid || !token) return new Map();

  const cached = emojiCache.get(gid);
  if (cached && cached.expiresAt > nowMs) {
    return cached.map;
  }

  try {
    const res = await fetchFn(`https://discord.com/api/v10/guilds/${gid}/emojis`, {
      headers: { Authorization: `Bot ${token}` },
    });
    if (!res?.ok) return cached?.map || new Map();
    const list = await res.json();
    const map = new Map();
    if (Array.isArray(list)) {
      for (const e of list) {
        if (!e?.name || !e?.id) continue;
        const prefix = e.animated ? 'a' : '';
        map.set(String(e.name), `<${prefix}:${e.name}:${e.id}>`);
      }
    }
    emojiCache.set(gid, { expiresAt: nowMs + CACHE_TTL_MS, map });
    return map;
  } catch (err) {
    console.warn('[guildEmojis] ギルド絵文字の取得に失敗（従来表示へフォールバック）:', err);
    return cached?.map || new Map();
  }
}

function getEmojiTag(emojiMap, name) {
  if (!emojiMap || !name) return null;
  if (emojiMap instanceof Map) return emojiMap.get(name) || null;
  return emojiMap[name] || null;
}

/**
 * ランク表記を組み立てる（該当する rank_* 絵文字があれば絵文字1つ、無ければ従来の 【シル】 等）。
 */
export function formatRankBadge(tierName, emojiMap = null) {
  if (!tierName) return '';
  const upper = String(tierName).split(' ')[0].toUpperCase().trim();
  const emojiName = RANK_KEY_TO_EMOJI_NAME[upper];
  const tag = emojiName ? getEmojiTag(emojiMap, emojiName) : null;
  if (tag) return ` ${tag}`;
  const shortName = RANK_SHORT_JP_MAP[tierName] || RANK_JP_MAP[tierName] || tierName;
  return ` 【${shortName}】`;
}

/**
 * 希望レーン表記を組み立てる（全指定レーンに該当する role_* 絵文字が揃えば絵文字並び、無ければ従来の 【TOP/MID】 等）。
 */
export function formatLaneBadges(p1, p2 = '', emojiMap = null) {
  const r1 = p1 ? String(p1).trim() : '';
  const r2 = p2 ? String(p2).trim() : '';
  if (!r1 && !r2) return '';

  const list = [r1, r2].filter(Boolean);
  const tags = list.map((r) => {
    const emojiName = LANE_TO_EMOJI_NAME[r.toUpperCase()];
    return emojiName ? getEmojiTag(emojiMap, emojiName) : null;
  });

  if (tags.every(Boolean)) {
    return ` ${tags.join('/')}`;
  }
  return list.length === 2 ? ` 【${list[0]}/${list[1]}】` : ` 【${list[0]}】`;
}

/**
 * 都度募集ノーマル用のロールアイコン（role_top 等があれば絵文字、無ければ従来の 🛡️ 等）。
 */
export function formatSingleRoleIcon(roleKey, emojiMap = null, fallbackIcon = '') {
  const emojiName = LANE_TO_EMOJI_NAME[String(roleKey || '').toUpperCase()];
  const tag = emojiName ? getEmojiTag(emojiMap, emojiName) : null;
  return tag || fallbackIcon;
}
