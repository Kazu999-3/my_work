import { CONFIG } from '../config.js';
import {
  RECRUITMENT_COLORS, getDayDef, buildDayBanner, replaceBanner,
  computeDayStatus, parseEntryBreakdown, cleanEntryLine,
  sortEntryLinesByLane, resolveWeekendTargets,
} from '../utils/recruitmentStatus.js';
import { PLAYSTYLE_ROLE_NAMES } from '../utils/discordRoles.js';
import { formatLaneBadges } from '../utils/guildEmojis.js';
import { parseStartTime, isCustomLikeMode, defaultMaxForMode } from '../utils/helpers.js';
import { KTM_RULE_COPY } from '../../../../shared/ktm_rules_copy.mjs';

function formatRankConditionLine(rankCondition) {
  const cond = String(rankCondition || '').trim();
  if (!cond || cond === '不問') return '';
  const icon = cond.includes('ゴールド以下') ? '🍀' : '🏷️';
  return `${icon} ${cond}（参加制限なし）`;
}

function appendIgnToDisplayLine(line, playerMap) {
  if (!playerMap || !line) return line;
  const m = String(line).match(/<@(\d+)>/);
  if (!m) return line;
  const id = m[1];
  const row = playerMap instanceof Map ? playerMap.get(id) : playerMap?.[id];
  const ign = row?.ign ? String(row.ign).trim() : '';
  if (!ign || line.includes('（LoL:')) return line;
  return line.replace(`<@${id}>`, `<@${id}>（LoL: ${ign}）`);
}

function renderProgressBar(current, max) {
  const safeMax = Math.max(1, Number(max) || 5);
  const totalBlocks = Math.min(20, safeMax);
  const filled = Math.min(totalBlocks, Math.max(0, Math.round((current / safeMax) * totalBlocks)));
  const empty = totalBlocks - filled;
  return `[${'■'.repeat(filled)}${'□'.repeat(empty)}] ${current}/${max}人`;
}

/**
 * @param {object} metadata 募集メタデータ
 * @param {string} [tierLine] レート帯の内訳
 */
export function createRecruitEmbed(metadata, tierLine, emojiMap = null) {
  const isCustom = isCustomLikeMode(metadata.mode);
  const maxCount = metadata.maxCount || defaultMaxForMode(metadata.mode);
  const currentCount = metadata.joined.length;
  const remaining = Math.max(0, maxCount - currentCount);
  const isFull = currentCount >= maxCount;
  const isAlmostFull = remaining > 0 && remaining <= (isCustom ? 2 : 1);

  const modeIcon = isCustom ? '⚔️' : metadata.mode === 'ARAM' ? '❄️' : metadata.mode === 'フレックス' ? '🏆' : '🎮';
  let title = `${modeIcon} 【${metadata.mode}募集】 [${currentCount}/${maxCount}人]`;
  if (isFull) {
    title = isCustom
      ? `🎉 【${metadata.mode}】メンバー確定！ [${currentCount}/${maxCount}人] 出発準備完了！`
      : `🔒 [受付終了] 🎉 【${metadata.mode}】メンバー確定！ [${currentCount}/${maxCount}人]`;
  } else if (isAlmostFull) {
    title = `🔥 【あと${remaining}名】で出発！ [${currentCount}/${maxCount}人]`;
  }

  const ownerName = metadata.names[metadata.owner] || "不明";
  const customGuide = isCustom
    ? `\n\n💡 **1戦だけのスポット参加も大歓迎！途中抜け・交代も自由です**`
    : '';
  const progressBar = renderProgressBar(currentCount, maxCount);

  // 透明ピクセルのURLパラメータにメタデータを仕込む (完全に不可視)
  const encodedMetadata = encodeURIComponent(JSON.stringify(metadata));
  const pixelUrl = `https://raw.githubusercontent.com/nikolay-govorov/1x1-transparent-pixel/master/1x1.png?metadata=${encodedMetadata}`;

  let bannerText = '';
  if (isFull) {
    bannerText = isCustom
      ? `✅ **10名集まりました！下のボタンからWebバランサーでチーム分けを行ってください。**\n\n`
      : `✅ **5名揃いました！フルパーティーで出発できます🎮**\n\n`;
  } else if (isAlmostFull) {
    bannerText = isCustom
      ? `⚡ **あと少しで10名確定！飛び入り参加・1戦のみの参加も大歓迎です！**\n進捗: \`${progressBar}\` (あと**${remaining}**名)\n\n`
      : `⚡ **あと【${remaining}名】で満員（5人）！気軽に参加ボタンを押してください！**\n進捗: \`${progressBar}\` (あと**${remaining}**名)\n\n`;
  } else {
    bannerText = `進捗: \`${progressBar}\` (あと**${remaining}**名募集中)\n\n`;
  }

  const rankConditionLine = formatRankConditionLine(metadata.rankCondition);
  if (rankConditionLine) {
    bannerText = bannerText.replace(/\n\n$/, `\n${rankConditionLine}\n\n`);
  }

  return {
    title,
    author: {
      name: `👤 募集主: ${ownerName}`,
      ...(metadata.ownerAvatarUrl ? { icon_url: metadata.ownerAvatarUrl } : {}),
    },
    description: bannerText + renderRoles(metadata, emojiMap) + (tierLine ? `\n\n${tierLine}` : '') + customGuide,
    color: isFull ? RECRUITMENT_COLORS.confirmed : (isAlmostFull ? 0xe67e22 : RECRUITMENT_COLORS.recruiting),
    thumbnail: { url: pixelUrl },
    timestamp: metadata.createdAt || new Date().toISOString()
  };
}

export function renderRoles(data, emojiMap = null) {
  const isCustom = isCustomLikeMode(data.mode);
  const icons = { Top: '🛡️', Jg: '⚔️', Mid: '🧙', Adc: '🏹', Sup: '🩹' };
  let lines = [];

  // 指示文41: 都度募集カードでは参加者バッジのアイコンを一切出さない（内部データは残し表示のみ非表示）
  const getMark = (_id) => '';
  const getIgn = (id) => (data.igns && data.igns[id] ? `（LoL: ${data.igns[id]}）` : '');

  if (data.mode === 'ノーマル' || data.mode === 'フレックス') {
    lines.push("🟦 **希望ポジション (ROLES)**");
    ['Top', 'Jg', 'Mid', 'Adc', 'Sup'].forEach(r => {
      const pId = data.roles ? data.roles[r] : null;
      lines.push(`${icons[r]} **${r}**: ${pId ? `<@${pId}>${getIgn(pId)}${getMark(pId)}` : "🟩 **空き**"}`);
    });
    const pooled = data.joined.filter(id => !(data.roles && Object.values(data.roles).includes(id)));
    if (pooled.length > 0) {
      lines.push('🎲 **FILL**:');
      pooled.forEach(id => lines.push(`　<@${id}>${getIgn(id)}${getMark(id)}`));
    }
  } else {
    lines.push(`👥 **参加メンバー一覧 (${data.joined.length}/${data.maxCount || (isCustom ? 10 : 5)}人)**`);
    const getLaneBadge = (id) => {
      if (!isCustom || !data.lanes || !data.lanes[id] || data.lanes[id] === 'ALL') return '';
      const parts = String(data.lanes[id]).split('/').map((s) => s.trim()).filter(Boolean);
      return formatLaneBadges(parts[0] || '', parts[1] || '');
    };
    data.joined.forEach((id, i) => lines.push(`\`${String(i + 1).padStart(2, '0')}.\` <@${id}>${getIgn(id)}${getMark(id)}${getLaneBadge(id)}`));
    const targetMax = data.maxCount || defaultMaxForMode(data.mode);
    for (let i = data.joined.length + 1; i <= targetMax; i++) {
      lines.push(`\`${String(i).padStart(2, '0')}.\` ◽ *(募集中)*`);
    }
  }

  // 見学・補欠（カスタム時のみ補欠、通常時は見学のみ）
  if (data.spectating && data.spectating.length > 0) {
    const specHeader = isCustom ? "👁️ **見学・補欠メンバー**" : "👁️ **見学・応援**";
    lines.push(`\n${specHeader}`);
    data.spectating.forEach(id => lines.push(`- <@${id}>${getIgn(id)}${getMark(id)}`));
  }
  return lines.join('\n');
}

export function createRecruitButtons(metadata, portalUrl = CONFIG.PORTAL_URL) {
  const basePortalUrl = String(portalUrl || CONFIG.PORTAL_URL).replace(/\/+$/, '');
  const isCustom = isCustomLikeMode(metadata.mode);
  const currentCount = metadata.joined.length;
  const maxCount = metadata.maxCount || defaultMaxForMode(metadata.mode);
  const remaining = Math.max(0, maxCount - currentCount);
  const isFull = currentCount >= maxCount;
  const comps = [];

  // Row 1: メインアクション（参加・見学・キャンセル）
  if (!isFull) {
    comps.push({
      type: 1,
      components: [
        {
          type: 2,
          label: `✋ 参加する (あと${remaining}名)`,
          style: 3, // 緑
          custom_id: `join_any:${metadata.owner}`,
        },
        {
          type: 2,
          label: isCustom ? "👁️ 見学/補欠" : "👁️ 見学",
          style: 2, // 灰
          custom_id: `toggle_spectate:${metadata.owner}`,
        },
        {
          type: 2,
          label: "❌ 辞退",
          style: 4, // 赤
          custom_id: `leave_recruit:${metadata.owner}`,
        },
      ],
    });
  } else if (isCustom) {
    comps.push({
      type: 1,
      components: [
        {
          type: 2,
          label: "🌐 Webバランサーでチーム分け",
          style: 5, // リンク
          url: `${basePortalUrl}/balancer`,
        },
        {
          type: 2,
          label: "👁️ 補欠/見学に入る",
          style: 2,
          custom_id: `toggle_spectate:${metadata.owner}`,
        }
      ],
    });
  }

  // Row 2: ロール選択（ノーマルかつ未満員のみ）
  if (!isFull && (metadata.mode === 'ノーマル' || metadata.mode === 'フレックス')) {
    comps.push({
      type: 1,
      components: [{
        type: 3,
        custom_id: `join_role_select:${metadata.owner}`,
        placeholder: '⚔️ 希望ロールを選んで参加（任意）',
        min_values: 0,
        max_values: 1,
        options: ['Top', 'Jg', 'Mid', 'Adc', 'Sup'].map(r => ({ label: r, value: r })),
      }],
    });
  }

  // Row 3: 募集主メニュー
  const manageOptions = [
    { label: "⚙️ 募集を編集", value: "edit", description: "モード/時刻/人数/メモを変更" },
    { label: "👥 メンバーを代理追加", value: "proxy", description: "他の人を代わりに参加させる" },
    { label: "🚩 募集を終了（通知あり）", value: "close", description: "参加者に終了・解散通知を送信して締め切る" },
    { label: "🔕 募集を終了（通知なし）", value: "close_silent", description: "メンション通知を飛ばさずに静かに締め切る" },
    { label: "🗑️ 募集を削除", value: "delete", description: "この募集メッセージを消す" },
  ];
  if (!isFull && !isCustom && metadata.joined.length >= 5) {
    manageOptions.splice(1, 0, { label: "🚀 10人に拡張", value: "upgrade", description: "カスタム10人募集に切り替え" });
  }
  comps.push({
    type: 1,
    components: [{
      type: 3,
      custom_id: `recruit_manage:${metadata.owner}`,
      placeholder: "⚙️ 募集主メニュー（募集主のみ：編集・終了・削除…）",
      min_values: 0,
      max_values: 1,
      options: manageOptions,
    }],
  });

  return comps;
}


export function getWelcomeContent() {
  // 2026-10-20: 説明は使い方ガイド（ポータル /guide）1か所にまとめ、ここは「最初にやること」と土日の違い・お約束だけにした（ユーザー判断）。
  // 以前はここにも人数ルール等を詳しく書いており、ガイドと食い違ったまま残っていた。
  return [
    "# 👑 KTM LoL部 へようこそ！",
    "> 仕事終わりのLoLに「心地よい熱狂」と「大人の語らい」を。",
    "> 本サーバーは社会人のためのサードプレイスを目指しています！",
    "",
    "### 🚀 最初にやること（3つ）",
    "1️⃣ <#1485646578621616209> にテンプレを貼って自己紹介する",
    "　→ Riot ID・ランク・希望レーンが自動で登録され、あなた専用の個別案内チャンネルができます",
    "2️⃣ 下の **「🔔 募集通知 (ON/OFF)」** をONにする（募集が出たときに気づけます）",
    "3️⃣ 毎週水曜に <#1528646515533287497> に出る募集カードで **「フル参加」** を押す",
    "　→「⏱️ 1戦のみ」「🌙 2戦目から」「👀 観戦希望」も選べます。初参加の人も大歓迎です",
    "",
    "### ⚔️ 週末定期カスタム（毎週土日 21:00〜）",
    `- 🛡️ **土曜**: 真剣勝負（MMRあり）。${KTM_RULE_COPY.guideParticipationTitle}で、チームは実力五分五分に組みます`,
    "- 🎪 **日曜**: ランク不問のお祭り枠。初参加の人はこちらからがおすすめです",
    "- 都度の募集は <#1485995531434987541> で自由に立てられます（下の「⚔️ メンバー募集開始」から）",
    "",
    "### 🍀 帯分け・繰り上げについて",
    KTM_RULE_COPY.botWelcomeRuleLine,
    "- 合同卓の日は上位帯と混ざりますが、対面保護の目安や設定はマイページで調整できます",
    "",
    "### 📜 お約束",
    "- 暴言・一方的なダメ出しはしない（アドバイスは求められたときに優しく）",
    "- ミスや不慣れなプレイも笑ってナイスファイト",
    "- 試合後は「次はどうすれば楽しく勝てるか」を建設的に",
    "",
    "📖 人数のルール・20時の開催判定・コインやカジノなど、詳しくは下の **「📖 初心者・機能ガイド」** にまとめています。",
    "レーンやRiot IDの変更は **「👤 マイページ」**、またはコマンド `/lane` `/ign` でできます。"
  ].join('\n');
}

export function getWelcomeEmbed(portalUrl = CONFIG.PORTAL_URL) {
  const base = String(portalUrl || CONFIG.PORTAL_URL).replace(/\/+$/, '');
  return {
    description: getWelcomeContent(),
    color: 0x3498db,
    image: { url: `${base}/banners/ktm-welcome-banner.png` },
  };
}

export function getWelcomeComponents(portalUrl = CONFIG.PORTAL_URL) {
  return [
    // Row 1: Discord内ワンタップ設定・募集
    {
      type: 1,
      components: [
        { type: 2, label: "🔔 募集通知 (ON/OFF)", style: 2, custom_id: "toggle_recruit_notification" },
        { type: 2, label: "🎯 プレイスタイル設定", style: 1, custom_id: "portal_playstyle" },
        { type: 2, label: "⚔️ メンバー募集開始", style: 1, custom_id: "portal_recruit" }
      ]
    },
    // Row 2: ポータル・マイページ・ガイド（Web直リンク）
    {
      type: 1,
      components: [
        { type: 2, label: "👤 マイページ (レーン・NG設定)", style: 5, url: `${portalUrl}/mypage` },
        { type: 2, label: "📖 初心者・機能ガイド", style: 5, url: `${portalUrl}/guide` },
        { type: 2, label: "🌐 KTMポータル", style: 5, url: portalUrl }
      ]
    },
  ];
}

export function getPlaystyleEmbed() {
  return {
    title: "🎯 プレイスタイル ＆ 志向性ロール設定",
    description:
      "今の気分やプレイスタイルに合わせて、自由にロールをON/OFFできます。\n" +
      "ボタンを押すたびに **付与 / 解除** が切り替わります（複数選択OK・何度でも変更可）。\n\n" +
      "**【選べるロール一覧】**\n" +
      "🥊 **ソロキュー奮闘中** … ソロランク回し中・デュオ募集中の意思表示\n" +
      "🤝 **フレックス希望** … 3〜5人のフレックス募集・参加をしたい時\n" +
      "❄️ **ARAM・サクッと勢** … 平日夜や短時間で気軽に1〜2戦回したい時\n" +
      "☕ **エンジョイ・まったり** … 勝ち負け気にせずミスも笑って雑談しながら楽しむ\n" +
      "📖 **教わりたい** … 立ち回りやアドバイスを気軽に教えてもらいたい時\n" +
      "🎯 **誘ってほしい** … 土曜カスタムで中初級帯があと少しの時にメンションでお声かけ",
    color: 0x3498db,
    footer: { text: "ボタンを押すと即時反映されます ｜ いつでも付け外し自由" },
    timestamp: new Date().toISOString()
  };
}

export function getPlaystyleComponents() {
  return [
    {
      type: 1,
      components: [
        { type: 2, label: PLAYSTYLE_ROLE_NAMES.soloq, style: 2, custom_id: "playstyle_role:soloq" },
        { type: 2, label: PLAYSTYLE_ROLE_NAMES.flex, style: 2, custom_id: "playstyle_role:flex" },
        { type: 2, label: PLAYSTYLE_ROLE_NAMES.aram, style: 2, custom_id: "playstyle_role:aram" }
      ]
    },
    {
      type: 1,
      components: [
        { type: 2, label: PLAYSTYLE_ROLE_NAMES.casual, style: 2, custom_id: "playstyle_role:casual" },
        { type: 2, label: PLAYSTYLE_ROLE_NAMES.learner, style: 2, custom_id: "playstyle_role:learner" },
        { type: 2, label: PLAYSTYLE_ROLE_NAMES.invite_me, style: 2, custom_id: "playstyle_role:invite_me" }
      ]
    }
  ];
}


// ⚠️ 2026-09-29: getWelcomeComponents() を削除（getPortalComponents() の別名だった）。


export function createMessageContent(metadata) { 
  const lines = [];
  if (CONFIG.NOTIFICATION_ROLE_ID) {
    lines.push(`<@&${CONFIG.NOTIFICATION_ROLE_ID}>`);
  }
  if (metadata.time) {
    const startIso = parseStartTime(metadata.time);
    if (startIso) {
      const unix = Math.floor(Date.parse(startIso) / 1000);
      lines.push(`⏰ **開始予定**: <t:${unix}:t>（<t:${unix}:R>）`);
    } else {
      lines.push(`⏰ **開始予定**: ${metadata.time}`);
    }
  }
  if (metadata.memo) {
    lines.push(`💬 **メモ**: ${metadata.memo}`);
  }
  return lines.join('\n').trim(); 
}

/** チーム分けEmbedからプレイヤー情報抽出 */
export function extractPlayersFromEmbed(embed) {
  const players = []; 
  const fields = embed.fields || [];
  const teamAField = fields.find(f => f.name.includes("Team A"));
  const teamBField = fields.find(f => f.name.includes("Team B"));

  const parseLine = (line, team) => {
    // `ROLE` プレイヤー名 (カッコ内は任意) の形式に対応
    // 例: `TOP` りくや  /  `TOP` りくや (1234)  /  `TOP` りくや (3.0)
    const match = line.match(/`([^`]+)`\s+(.+?)(?:\s*\(.*\))?\s*$/);
    if (!match) return null;
    return { role: match[1].trim(), name: match[2].trim(), team };
  };

  if (teamAField) teamAField.value.split('\n').forEach(l => { const p = parseLine(l, 'BLUE'); if (p) players.push(p); });
  if (teamBField) teamBField.value.split('\n').forEach(l => { const p = parseLine(l, 'RED'); if (p) players.push(p); });
  return players;
}

// ============================================================================
// 週末定期カスタム（土曜カード / 日曜カード）
// ----------------------------------------------------------------------------
// ★ 2026-09-23: 土日を1枚のカードへ同居させる構成をやめ、1日1枚へ分離した。
//   カードの組み立ては「水曜の自動投稿(scheduled.js)」と「参加ボタン押下時の再描画
//   (components.js)」の2箇所から呼ばれる。過去、この2箇所が別々にEmbedを組んでいたために
//   「初回投稿の文言」と「ボタンが1回押された後の文言」が食い違う不具合が実際に出ている
//   （初回だけバナーをハードコードしており、1回押された瞬間に文言が変わっていた）。
//   状態の反映は必ず applyDayCardState() 1本を通すこと。
// ============================================================================

// Discordの制限: Embedのフィールド value は1024文字まで。超えるとメッセージ全体が
// 400で弾かれ、カードが1枚も投稿されない。参加者が増えた場合や旧カードからの
// 引き継ぎで超えうるため、入りきらない分は件数だけ示して切り詰める。
const FIELD_VALUE_LIMIT = 1024;
const PERIODIC_FOOTER_TEXT = KTM_RULE_COPY.periodicFooterText;

export function getPeriodicBannerImageUrl(dayKey, portalUrl = CONFIG.PORTAL_URL) {
  const base = String(portalUrl || CONFIG.PORTAL_URL).replace(/\/+$/, '');
  return dayKey === 'sun'
    ? `${base}/banners/ktm-sunday-banner.png`
    : `${base}/banners/ktm-saturday-banner.png`;
}

function formatLinesSafe(lines) {
  const out = [];
  let length = 0;
  for (const line of lines) {
    const rest = `…ほか${lines.length - out.length}名`;
    if (length + line.length + 1 + rest.length + 1 > FIELD_VALUE_LIMIT) {
      out.push(rest);
      return out.join('\n');
    }
    out.push(line);
    length += line.length + 1;
  }
  return out.join('\n');
}

function renderEntryList(lines, status, playerMap) {
  if (!lines || lines.length === 0) return '🎪 最初の一人募集中！1戦だけでも気軽にどうぞ';

  const withIgn = (l) => appendIgnToDisplayLine(l, playerMap);
  const b = status?.breakdown;
  if (b && (b.hasBreakdown || b.hasSpectator)) {
    const sections = [];

    const isPairLine = (l) => /（🤝[^）]*）/.test(l);
    const toSuffix = (l) => {
      const m = l.match(/^- (👀【観戦】|⏱️【1戦のみ】|🌙【2戦目〜】)/);
      if (!m) return l;
      const short = { '👀【観戦】': '（観戦希望）', '⏱️【1戦のみ】': '（1戦のみ）', '🌙【2戦目〜】': '（途中参加）' }[m[1]];
      const body = l.replace(m[0], '- ');
      return isPairLine(body) ? body.replace(/(（🤝[^）]*）)$/, `${short}$1`) : `${body}${short}`;
    };
    const stripLate = (l) => (isPairLine(l) ? toSuffix(l) : l.replace(/^- 🌙【2戦目〜】/, '- '));
    const pairSuffix = (l) => (isPairLine(l) ? toSuffix(l) : l);

    // 1. 第1戦から（フル参加者 ＋ 1戦のみ参加者）
    if (b.match1Lines && b.match1Lines.length > 0) {
      sections.push(`**第1戦から（${b.match1Count}/${status.capacity}名）**\n${b.match1Lines.map(pairSuffix).map(withIgn).join('\n')}`);
    }

    // 2. 2戦目から合流（途中参加者）
    if (b.match2LateLines && b.match2LateLines.length > 0) {
      sections.push(`**2戦目から合流（${b.match2LateLines.length}名）**\n${b.match2LateLines.map(stripLate).map(withIgn).join('\n')}`);
    }

    // 3. 観戦希望
    if (b.spectatorLines && b.spectatorLines.length > 0) {
      sections.push(`**観戦希望（${b.spectatorTotal}名）**\n${b.spectatorLines.map(toSuffix).map(withIgn).join('\n')}`);
    }

    if (sections.length > 0) {
      const groupedText = sections.join('\n\n');
      if (groupedText.length <= FIELD_VALUE_LIMIT) {
        return groupedText;
      }
    }
  }

  const cleaned = sortEntryLinesByLane((b?.eligibleLines || lines).map(cleanEntryLine)).map(withIgn);
  return formatLinesSafe(cleaned);
}

function renderLobbyList(lobbyStatus, emptyMessage = '▫ まだエントリーはありません', playerMap) {
  if (!lobbyStatus || lobbyStatus.eligibleTotal === 0) {
    return emptyMessage;
  }

  const withIgn = (l) => appendIgnToDisplayLine(l, playerMap);
  const b = lobbyStatus;
  if (b.hasBreakdown) {
    const sections = [];
    const isPairLine = (l) => /（🤝[^）]*）/.test(l);
    const toSuffix = (l) => {
      const m = l.match(/^- (👀【観戦】|⏱️【1戦のみ】|🌙【2戦目〜】)/);
      if (!m) return l;
      const short = { '👀【観戦】': '（観戦希望）', '⏱️【1戦のみ】': '（1戦のみ）', '🌙【2戦目〜】': '（途中参加）' }[m[1]];
      const body = l.replace(m[0], '- ');
      return isPairLine(body) ? body.replace(/(（🤝[^）]*）)$/, `${short}$1`) : `${body}${short}`;
    };
    const stripLate = (l) => (isPairLine(l) ? toSuffix(l) : l.replace(/^- 🌙【2戦目〜】/, '- '));
    const pairSuffix = (l) => (isPairLine(l) ? toSuffix(l) : l);

    if (b.match1Lines && b.match1Lines.length > 0) {
      sections.push(`**第1戦から**\n${b.match1Lines.map(pairSuffix).map(withIgn).join('\n')}`);
    }
    if (b.match2LateLines && b.match2LateLines.length > 0) {
      sections.push(`**2戦目から合流**\n${b.match2LateLines.map(stripLate).map(withIgn).join('\n')}`);
    }
    if (sections.length > 0) {
      const groupedText = sections.join('\n\n');
      if (groupedText.length <= FIELD_VALUE_LIMIT) {
        return groupedText;
      }
    }
  }

  const cleaned = sortEntryLinesByLane((lobbyStatus.eligibleLines || []).map(cleanEntryLine)).map(withIgn);
  return formatLinesSafe(cleaned);
}

function renderSpectatorList(spectatorStatus, playerMap) {
  if (!spectatorStatus || spectatorStatus.total === 0) return '';
  const lines = (spectatorStatus.lines || []).map((l) => {
    const base = l.replace(/^- (?:👀【観戦】)?/, '- ').replace(/(?:（観戦希望）)?$/, '') + '（観戦希望）';
    return appendIgnToDisplayLine(base, playerMap);
  });
  return formatLinesSafe(lines);
}

function formatLobbyHeader(icon, name) {
  // 指示文41: フィールド見出しはアイコン＋ロビー名だけ（人数・残数はバナーに集約）
  return `${icon} ${name}`;
}

/**
 * 募集カードEmbedへ、現在の参加者から導かれる状態（バナー・色・参加者フィールド）を反映する。
 * 新規作成時も更新時もこの関数を通すため、文言の二重管理が発生しない。
 *
 * @param {object} embed 対象のEmbed（破壊的に更新する）
 * @param {string} dayKey 'sat' | 'sun'
 * @param {string[]|object} entryLines 参加者行配列またはロビー別オブジェクト
 */
/**
 * 対象日（'sat' | 'sun'）の「当日 20:00 JST 開催判定時刻」を過ぎているかを判定する。
 */
export function isAfterDayDecisionTime(dayKey, now = new Date()) {
  const nowDate = now instanceof Date ? now : new Date(now);
  if (!Number.isFinite(nowDate.getTime())) return false;
  const targets = resolveWeekendTargets(nowDate);
  const target = targets.find((t) => t.dayKey === dayKey);
  if (!target?.startAtIso) return false;
  const startMs = new Date(target.startAtIso).getTime();
  if (!Number.isFinite(startMs)) return false;
  return nowDate.getTime() >= startMs - 60 * 60 * 1000;
}

export function applyDayCardState(embed, dayKey, entryLines, options = {}) {
  const def = getDayDef(dayKey);
  const lines = entryLines || [];
  const status = computeDayStatus(lines, undefined, dayKey, options);
  const nowDate = options?.now instanceof Date ? options.now : (options?.now ? new Date(options.now) : new Date());
  const afterDecision = typeof options?.afterDecision === 'boolean'
    ? options.afterDecision
    : isAfterDayDecisionTime(dayKey, nowDate);
  const banner = buildDayBanner(def.key, status, '', {
    interestedCount: Number(options?.interestedCount) || 0,
    afterDecision,
  });

  embed.description = banner;
  embed.color = status.color;
  embed.image = { url: getPeriodicBannerImageUrl(def.key, options?.portalUrl) };

  // LoL ID は「当日20:00の開催判定後」かつ「開催確定時」のみ表示し、募集受付中の行折り返しを防ぐ
  const showIgn = typeof options?.showIgn === 'boolean'
    ? options.showIgn
    : (Boolean(status.isReady) && afterDecision);
  const ignPlayerMap = showIgn ? options?.playerMap : null;

  // 日曜（お祭り枠）: 帯を分けず全体で単一の参加者フィールド
  if (dayKey === 'sun' || !status.high || !status.low) {
    let fieldTitle;
    const b = status.breakdown;
    const lateCount = b?.match2LateLines?.length ?? 0;
    const hasSpectator = Boolean(b?.hasSpectator);

    if (lateCount > 0) {
      const specText = hasSpectator ? `／観戦 ${b.spectatorTotal}名` : '';
      fieldTitle = `👥 参加者 (第1戦 ${b.match1Count}/${status.capacity}名／2戦目から合流 ${lateCount}名${specText})`;
    } else if (hasSpectator) {
      fieldTitle = `👥 参加者（計${status.total}名）`;
    } else {
      fieldTitle = `👥 参加者 (${status.joined}/${status.capacity}名)`;
    }

    embed.fields = [
      {
        name: fieldTitle,
        value: renderEntryList(lines, status, ignPlayerMap),
        inline: false,
      },
    ];
  } else {
    // 土曜: 2ロビー制（上位帯/中初級帯）
    const high = status.high;
    const low = status.low;
    const spec = status.spectator;

    embed.fields = [
      {
        name: formatLobbyHeader('💎', '上位帯ロビー'),
        value: renderLobbyList(high, '💎 最初の一人募集中！', ignPlayerMap),
        inline: false,
      },
      {
        name: formatLobbyHeader('🍀', '中初級帯ロビー'),
        value: renderLobbyList(low, '🍀 最初の一人募集中！集まるほど近い実力帯の部屋が成立しやすくなります', ignPlayerMap),
        inline: false,
      },
    ];

    if (spec && spec.total > 0) {
      embed.fields.push({
        name: `👀 観戦希望 (${spec.total}名)`,
        value: renderSpectatorList(spec, ignPlayerMap),
        inline: false,
      });
    }
  }

  embed.footer = { text: PERIODIC_FOOTER_TEXT };

  return { embed, status, dominantTierText: '' };
}

/**
 * 1日分の募集カードEmbedを新規に組み立てる。
 * @param {{dayKey: string, label: string}} target 対象日（label例: '9/26(土)'）
 * @param {string[]} [entryLines] 参加者行
 */
export function buildDayRecruitEmbed(target, entryLines = [], options = {}) {
  const def = getDayDef(target.dayKey);
  const embed = {
    title: `${def.emoji} KTM ${def.name}　${target.label} 21:00〜`,
    footer: { text: PERIODIC_FOOTER_TEXT },
    timestamp: new Date().toISOString(),
  };
  applyDayCardState(embed, target.dayKey, entryLines, options);
  return embed;
}

/** 1日分の参加ボタン（1行目: フル参加 / 2行目: 1戦のみ・途中・観戦・辞退 / 3行目: 気になる）を組み立てる */
export function buildDayRecruitComponents(dayKey) {
  const def = getDayDef(dayKey);
  const dayName = def.label; // '土曜' または '日曜'
  return [
    {
      type: 1,
      components: [
        { type: 2, label: `${def.emoji} 【${dayName}】フル参加`, style: def.buttonStyle, custom_id: `${def.joinPrefix}:full` },
      ],
    },
    {
      type: 1,
      components: [
        { type: 2, label: `⏱️ 【${dayName}】1戦のみ (21:00〜)`, style: 2, custom_id: `${def.joinPrefix}:single` },
        { type: 2, label: `🌙 【${dayName}】途中参加`, style: 2, custom_id: `${def.joinPrefix}:late` },
        { type: 2, label: `👀 【${dayName}】観戦希望`, style: 2, custom_id: `${def.joinPrefix}:spectator` },
        { type: 2, label: `❌ 【${dayName}】辞退`, style: 4, custom_id: `${def.joinPrefix}:leave` },
      ],
    },
    {
      type: 1,
      components: [
        { type: 2, label: `⭐ 気になる`, style: 2, custom_id: `${def.joinPrefix}:interested` },
      ],
    },
  ];
}
