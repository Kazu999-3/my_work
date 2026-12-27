import { CONFIG } from '../../config.js';

export const ALT_VOTE_CUSTOM_IDS = {
  aram: 'alt_menu_vote:aram',
  normal: 'alt_menu_vote:normal',
};

const ARAM_FIELD_PREFIX = '🅰️ ';
const NORMAL_FIELD_PREFIX = '🅱️ ';

/**
 * 6〜9名時の「代替メニュー2択投票」Embedを生成する純粋関数。
 * DBテーブルを持たず、Embedの2フィールドに投票者メンションを保持する自己完結設計。
 */
export function buildAltMenuVoteEmbed({
  count,
  def,
  targetLabel = '',
  aramVoters = [],
  normalVoters = [],
} = {}) {
  const safeCount = Number(count) || 0;
  const is8to9 = safeCount >= 8;
  const aramLabel = is8to9
    ? '4v4 ハウリングアビス（お祭りピック）'
    : '3v3 ハウリングアビス（お祭りピック）';
  const aramSub = safeCount % 2 === 1
    ? '1試合15分回転・余り1名はお祭りGM（縛り決め）で1戦交代'
    : '余りゼロ・1試合15分回転';
  const normalSub = is8to9
    ? 'ランク制限なし・2PT並行 or 1戦交代'
    : 'ランク制限なし・5人＋交代 or 3人×2PT';

  const nameBracket = targetLabel && targetLabel !== '全体' ? `（${targetLabel}）` : '';
  const fmtVoters = (ids) => (ids.length > 0 ? ids.map((id) => `<@${id}>`).join(' ') : '（まだ投票なし）');

  return {
    title: `🎲 【代替メニュー投票】今夜は${safeCount}名で遊ぼう！${nameBracket}`,
    description:
      `${def?.name || '定期カスタム'}は通常10名に届きませんでしたが、**中止にせず代替メニューで遊びます！**\n` +
      `下のボタンから遊びたい方に投票してください（1人1票・タップで変更/取消OK）。\n\n` +
      `**🅰️ ${aramLabel}**\n└ ${aramSub}\n` +
      `**🅱️ テーマ縛りノーマル / スイフトプレイ**\n└ ${normalSub}`,
    color: 0x3b82f6,
    fields: [
      { name: `${ARAM_FIELD_PREFIX}${aramLabel} (${aramVoters.length}票)`, value: fmtVoters(aramVoters), inline: false },
      { name: `${NORMAL_FIELD_PREFIX}テーマ縛りノーマル / スイフト (${normalVoters.length}票)`, value: fmtVoters(normalVoters), inline: false },
    ],
    footer: { text: '※ 代替開催はMMR変動なし（公式戦外）です。多い方で21:00からスタート！' },
  };
}

/** 代替開催人数に応じた /festival/pick プリセットURLを生成する純粋関数 */
export function buildAltFestivalPickUrl(portalUrl = CONFIG.PORTAL_URL, count = 6) {
  const baseUrl = String(portalUrl || CONFIG.PORTAL_URL).replace(/\/+$/, '');
  const n = Number(count) || 0;
  if (n >= 8) {
    return `${baseUrl}/festival/pick?players=8&picks=3&team=1&view=theme`;
  }
  if (n >= 6) {
    return `${baseUrl}/festival/pick?players=6&picks=3&team=1&view=theme`;
  }
  return `${baseUrl}/festival/pick?players=5&picks=3&team=0&view=theme`;
}

/** 6〜9名時の2択投票ボタン＋お祭りピックリンクを生成する */
export function buildAltMenuVoteComponents(portalUrl = CONFIG.PORTAL_URL, count = 6) {
  const pickUrl = buildAltFestivalPickUrl(portalUrl, count);
  return [
    {
      type: 1,
      components: [
        { type: 2, label: '🅰️ ARAMカスタムに投票', style: 1, custom_id: ALT_VOTE_CUSTOM_IDS.aram },
        { type: 2, label: '🅱️ 縛りノーマルに投票', style: 3, custom_id: ALT_VOTE_CUSTOM_IDS.normal },
        { type: 2, label: '🎲 お祭りピックを開く', style: 5, url: pickUrl },
      ],
    },
  ];
}

/** Embedの投票フィールドから投票者ID配列を取り出す純粋関数 */
export function parseAltMenuVotesFromEmbed(embed) {
  const fields = Array.isArray(embed?.fields) ? embed.fields : [];
  const extractIds = (val) => {
    const ids = [];
    for (const m of String(val || '').matchAll(/<@!?(\d+)>/g)) {
      if (!ids.includes(m[1])) ids.push(m[1]);
    }
    return ids;
  };
  const aramField = fields.find((f) => String(f?.name || '').startsWith(ARAM_FIELD_PREFIX));
  const normalField = fields.find((f) => String(f?.name || '').startsWith(NORMAL_FIELD_PREFIX));
  return {
    aramVoters: extractIds(aramField?.value),
    normalVoters: extractIds(normalField?.value),
  };
}

/** 投票アクション（1人1票・移動・取消）を純粋計算する */
export function applyAltMenuVote({ aramVoters = [], normalVoters = [] }, userId, choice) {
  const uid = String(userId || '');
  if (!uid) return { aramVoters: [...aramVoters], normalVoters: [...normalVoters] };
  let nextAram = aramVoters.filter((id) => id !== uid);
  let nextNormal = normalVoters.filter((id) => id !== uid);

  if (choice === 'aram') {
    const alreadyInAram = aramVoters.includes(uid);
    if (!alreadyInAram) nextAram.push(uid);
  } else if (choice === 'normal') {
    const alreadyInNormal = normalVoters.includes(uid);
    if (!alreadyInNormal) nextNormal.push(uid);
  }
  return { aramVoters: nextAram, normalVoters: nextNormal };
}

/**
 * 代替メニュー2択投票ボタンのインタラクション処理。
 * 該当しなければ undefined を返し、後続ハンドラへ渡す。
 */
export async function handleAltMenuVoteButtons(interaction, env, ctx, { customId, userId }) {
  if (customId !== ALT_VOTE_CUSTOM_IDS.aram && customId !== ALT_VOTE_CUSTOM_IDS.normal) {
    return undefined;
  }

  const embed = interaction.message?.embeds?.[0];
  if (!embed || !Array.isArray(embed.fields) || embed.fields.length < 2) {
    return Response.json({
      type: 4,
      data: { content: '⚠️ 投票カードの情報を読み取れませんでした。', flags: 64 },
    });
  }

  const choice = customId === ALT_VOTE_CUSTOM_IDS.aram ? 'aram' : 'normal';
  const current = parseAltMenuVotesFromEmbed(embed);
  const next = applyAltMenuVote(current, userId, choice);

  const fmtVoters = (ids) => (ids.length > 0 ? ids.map((id) => `<@${id}>`).join(' ') : '（まだ投票なし）');
  const updatedEmbed = structuredClone(embed);
  updatedEmbed.fields = updatedEmbed.fields.map((f) => {
    const name = String(f?.name || '');
    if (name.startsWith(ARAM_FIELD_PREFIX)) {
      const baseName = name.replace(/\s*\(\d+票\)\s*$/, '');
      return { ...f, name: `${baseName} (${next.aramVoters.length}票)`, value: fmtVoters(next.aramVoters) };
    }
    if (name.startsWith(NORMAL_FIELD_PREFIX)) {
      const baseName = name.replace(/\s*\(\d+票\)\s*$/, '');
      return { ...f, name: `${baseName} (${next.normalVoters.length}票)`, value: fmtVoters(next.normalVoters) };
    }
    return f;
  });

  return Response.json({
    type: 7,
    data: {
      embeds: [updatedEmbed],
    },
  });
}
