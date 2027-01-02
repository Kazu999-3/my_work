import rawKtmTiers from '../../../../04_PORTAL/src/shared/ktm_tiers.json' with { type: 'json' };

// shared/ktm_tiers.json から大分類 (CHALLENGER 〜 UNRANKED) を自動構築
const tierMap = new Map();
for (const item of rawKtmTiers) {
  const mainName = item.name.split(' ')[0];
  const shortName = item.short ? item.short.split(' ')[0] : mainName;
  if (!tierMap.has(mainName)) {
    tierMap.set(mainName, { name: mainName, short: shortName, min: item.min });
  } else {
    const current = tierMap.get(mainName);
    if (item.min < current.min) {
      current.min = item.min;
    }
  }
}
const KTM_TIERS = Array.from(tierMap.values());

/** MMR値をKTMランク（大分類）に変換する */
export function getKtmRank(mmr) {
  const m = Number(mmr);
  if (!Number.isFinite(m)) return KTM_TIERS[KTM_TIERS.length - 1]; // UNRANKED
  return KTM_TIERS.find((t) => m >= t.min) || KTM_TIERS[KTM_TIERS.length - 1];
}

// ⚠️ 2026-09-29: ローカル定義していた RANK_JP を削除し、recruitmentStatus.js の
// RANK_JP_MAP へ一本化した（同一内容が3箇所に重複しており、片方を直しても他方が
// 古いまま残る構造だった）。
import { RANK_JP_MAP as RANK_JP } from './recruitmentStatus.js';

/**
 * 個人のMMRを「1450（ゴールド相当）」の形にする。
 * mmr が数値でなければ「未登録」を返す。
 */
export function formatMmrWithRank(mmr) {
  const m = Number(mmr);
  if (!Number.isFinite(m)) return '未登録';
  const tier = getKtmRank(m);
  const jp = RANK_JP[tier.name] || tier.name;
  return tier.name === 'UNRANKED' ? `${m}（${jp}）` : `${m}（${jp}相当）`;
}

/**
 * MMRの配列から、ランクごとの人数分布を「高い順」で文字列にする。
 * 例: "Dia 1名 / Plat 3名 / Gold 2名"
 * unknown は名簿未登録（MMR不明）の人数。
 */
export function formatRankDistribution(mmrs, unknown = 0) {
  const counts = new Map(); // tier.name -> 人数
  for (const mmr of mmrs) {
    const tier = getKtmRank(mmr);
    counts.set(tier.name, (counts.get(tier.name) || 0) + 1);
  }
  // KTM_TIERS の並び（高→低）を維持して出す
  const parts = [];
  for (const t of KTM_TIERS) {
    const n = counts.get(t.name);
    if (n) parts.push(`${t.short} ${n}名`);
  }
  if (unknown > 0) parts.push(`未登録 ${unknown}名`);
  return parts.join(' / ');
}

// 大分類ランク名 → 表示用の色付き絵文字（戦績板のMMRバー等で使用）。
// ⬜シルバー以下 / 🟨ゴールド / 🟦プラチナ / 🟩エメラルド以上
const TIER_EMOJI = {
  CHALLENGER: '🟩', GRANDMASTER: '🟩', MASTER: '🟩', DIAMOND: '🟩', EMERALD: '🟩',
  PLATINUM: '🟦',
  GOLD: '🟨',
  SILVER: '⬜', BRONZE: '⬜', IRON: '⬜', UNRANKED: '⬜',
};

/** MMR値を、そのランク帯を表す色付き絵文字1つに変換する（ktm_tiers.json追従） */
export function getTierEmoji(mmr) {
  const tier = getKtmRank(mmr);
  return TIER_EMOJI[tier.name] || '⬜';
}

/** プレイヤーレコードから代表MMR（ポータルの総合MMR）を取得する（未設定なら null） */
export function getRepresentativeMmr(player) {
  if (!player || player.mmr == null) return null;
  const m = Number(player.mmr);
  return Number.isFinite(m) ? m : null;
}

/** プレイヤーレコードから一番高いレーンのMMR（最高レーンMMR）を取得する */
export function getHighestLaneMmr(player) {
  if (!player) return 0;
  const laneMmrs = [
    player.mmr_top,
    player.mmr_jg,
    player.mmr_mid,
    player.mmr_adc,
    player.mmr_sup,
  ].map((v) => (v != null ? Number(v) : null)).filter((v) => v !== null && !isNaN(v));

  if (laneMmrs.length > 0) {
    return Math.max(...laneMmrs);
  }
  // 全レーンMMRが未設定の場合は代表MMR(mmr)、それも無ければ0
  return player.mmr != null ? Number(player.mmr) : 0;
}

/**
 * 帯分け・土曜募集カード表示に使うMMR（最高レーンMMR）を取得する。
 * 各レーンMMR（mmr_top..mmr_sup）の有効値（有限な正の数）が1件以上あればその最大値、
 * 全レーン未設定時のみ代表MMR（player.mmr）、それも未設定なら null を返す。
 */
export function getBandMmr(player) {
  if (!player) return null;
  const laneMmrs = [
    player.mmr_top,
    player.mmr_jg,
    player.mmr_mid,
    player.mmr_adc,
    player.mmr_sup,
  ]
    .map((v) => (v != null ? Number(v) : NaN))
    .filter((v) => Number.isFinite(v) && v > 0);

  if (laneMmrs.length > 0) {
    return Math.max(...laneMmrs);
  }
  return getRepresentativeMmr(player);
}

/**
 * プレイヤーの経験度（初参加・ライト・復帰勢・常連）を判定してバッジオブジェクトを返す
 * ポータル（/balancer, /ktm-admin）と同一の判定基準
 * @param {object} p - プレイヤーオブジェクト (total_games, recent_games_30d, days_since_last_match 等)
 */
export function getPlayerExperienceBadge(p) {
  if (!p) {
    return { tier: 'new', label: '🔰 初参加', short: '🔰初参加', tip: '通算0戦：初参加のプレイヤーです！大歓迎✨' };
  }
  let totalG = p.total_games ?? p.games ?? p.metadata?.games;
  if (totalG === undefined || totalG === null) {
    if (p.games_top !== undefined || p.games_jg !== undefined || p.games_mid !== undefined || p.games_adc !== undefined || p.games_sup !== undefined) {
      totalG = (p.games_top || 0) + (p.games_jg || 0) + (p.games_mid || 0) + (p.games_adc || 0) + (p.games_sup || 0);
    } else {
      totalG = 0;
    }
  }
  const recent30d = p.recent_games_30d ?? (p.days_since_last_match !== null && p.days_since_last_match !== undefined && p.days_since_last_match <= 30 ? 1 : 0);
  const daysAgo = p.days_since_last_match !== undefined ? p.days_since_last_match : null;

  // 1. 初参加（通算0戦）
  if (totalG === 0) {
    return {
      tier: 'new',
      label: '🔰 初参加',
      short: '🔰初参加',
      tip: '通算0戦：初参加のプレイヤーです！大歓迎✨'
    };
  }
  // 2. ライト層（通算1〜14戦）
  if (totalG <= 14) {
    return {
      tier: 'light',
      label: '🌱 ライト',
      short: '🌱ライト',
      tip: `通算${totalG}戦：参加回数がまだ浅いライトプレイヤーです`
    };
  }
  // 3. 通算15戦以上だが直近参加がない（30日以上ブランク）
  if (daysAgo !== null && daysAgo > 30) {
    if (daysAgo >= 60) {
      return {
        tier: 'returning',
        label: '⏳ 復帰勢',
        short: '⏳復帰勢',
        tip: `通算${totalG}戦（最終参加: ${daysAgo}日前）：久しぶりの参加となる復帰プレイヤーです！大歓迎✨`
      };
    }
    return {
      tier: 'experienced',
      label: '🎖️ 経験者',
      short: '🎖️経験者',
      tip: `通算${totalG}戦（最終参加: ${daysAgo}日前）：久しぶりに参加の経験者プレイヤーです`
    };
  }
  // 4. 直近も定期参加している現役常連
  return {
    tier: 'regular',
    label: '👑 常連',
    short: '👑常連',
    tip: `通算${totalG}戦（直近30日: ${recent30d}戦）：定期的に参加しているアクティブ常連メンバーです`
  };
}

/**
 * プレイヤーのアクティブマーク（絵文字のみ: 👑、🔰、🌱、⏳、🎖️）を返す
 */
export function getPlayerActiveMark(p) {
  const b = getPlayerExperienceBadge(p);
  switch (b?.tier) {
    case 'new': return '🔰';
    case 'light': return '🌱';
    case 'returning': return b.short?.includes('⏳') ? '⏳' : '🎖️';
    case 'regular':
    default:
      return '👑';
  }
}

export { KTM_TIERS };

