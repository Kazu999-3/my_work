/**
 * DataDragon 英語版 (en_US/championFull.json) のパッシブ＋全スキル（Q/W/E/R）説明文から
 * キーワードで機械的に CC 性能・移動性能を分類し、JSON 辞書を生成するスクリプト。
 *
 * 実行方法:
 *   node 05_PILOT/scripts/generate_champion_gank_dict.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const OUTPUT_PATH = path.resolve(__dirname, '../src/data/champion_gank_dict.json');

// HTML タグをスペースに置換してプレーンテキスト化
function stripHtml(text) {
  if (!text) return '';
  return text
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// <status>...</status> タグ内のテキスト一覧を抽出
function extractStatusTags(text) {
  if (!text) return [];
  const tags = [];
  for (const m of text.matchAll(/<status>([^<]+)<\/status>/gi)) {
    tags.push(m[1].trim().toLowerCase());
  }
  return tags;
}

// CC耐性・自己固定・敵のダッシュ妨害など「自分が敵にCCを与える/自分が移動する」以外の文脈を除外するための前処理
function removeNonSelfContextForCC(plain) {
  return plain
    .replace(/\b(?:immune|immunity)\s+to\s+[^.,;]+/gi, ' ')
    .replace(/\bcannot\s+be\s+(?:stunned|rooted|slowed|feared|charmed|taunted|suppressed|knocked|immobilized|crowd\s+controlled)[^.,;]*/gi, ' ')
    .replace(/\b(?:cleanses?|removes?|breaks?\s+free\s+from|blocks?|blocking)\s+(?:all\s+)?[^.,;]{0,30}\b(?:crowd\s+control|stuns?|roots?|slows?|disables?|immobiliz(?:ing|ed)?)\b[^.,;]*/gi, ' ')
    .replace(/\broots?\s+(?:himself|herself|itself|themselves)\b/gi, ' ')
    .replace(/\bslows?\s+(?:himself|herself|itself|themselves)\b/gi, ' ')
    .replace(/\bwhen\s+[^.,;]{0,30}\b(?:stunned|rooted|immobilized|crowd\s+controlled)\b/gi, ' ');
}

function removeNonSelfContextForMobility(plain) {
  return plain
    .replace(/\b(?:stops?|interrupts?|blocks?|grounds?|prevents?|knocks?\s+down)\s+(?:enemy\s+)?(?:dashes?|blinks?|leaps?|jumps?|movement\s+abilities)/gi, ' ')
    .replace(/\benemies?\s+(?:who|that)\s+(?:dash|blink|leap|jump)[^.,;]*/gi, ' ')
    .replace(/\b(?:enemy|enemies)\s+(?:dashes?|blinks?|leaps?|jumps?)\b/gi, ' ')
    .replace(/\b(?:if|when)\s+an?\s+enemy\s+(?:dashes?|blinks?|leaps?|jumps?)/gi, ' ')
    .replace(/\bdashing\s+enemies\b/gi, ' ')
    .replace(/\b(?:around|near)\s+[^.,;]{0,20}\bdash(?:es|ing)?\b/gi, ' ');
}

const HARD_CC_RULES = [
  { label: 'スタン', regex: /\bstun(?:s|ned|ning)?\b/i },
  { label: 'スネア', regex: /\b(?:root(?:s|ed|ing)?|snare(?:s|d|ing)?|immobiliz(?:e|es|ed|ing))\b/i },
  { label: 'ノックアップ', regex: /\b(?:knock(?:s|ed|ing)?\s+(?:up|[^.]{0,25}into\s+the\s+air)|airborne|suspend(?:s|ed|ing)?)\b/i },
  { label: 'ノックバック', regex: /\bknock(?:s|ed|ing)?\s+(?:back|away|aside)\b/i },
  { label: '引き寄せ', regex: /\bpull(?:s|ed|ing)?\s+(?:in\s+)?(?:all\s+)?(?:enem|target|them|champion)/i },
  { label: 'チャーム', regex: /\bcharm(?:s|ed|ing)?\b/i },
  { label: 'フィアー', regex: /\b(?:fear(?:s|ed|ing)?|flee(?:s|ing)?|terrif(?:y|ies|ied|ying))\b/i },
  { label: 'タウント', regex: /\btaunt(?:s|ed|ing)?\b/i },
  { label: '睡眠', regex: /\b(?:sleep(?:s|ing)?|asleep)\b/i },
  { label: 'サプレッション', regex: /\bsuppress(?:es|ed|ing|ion)?\b/i },
  { label: 'ポリモーフ', regex: /\bpolymorph(?:s|ed|ing)?\b/i },
];

const HARD_CC_STATUS_RULES = [
  { label: 'スタン', regex: /\bstun/i },
  { label: 'スネア', regex: /\b(?:root|snare|immobiliz)/i },
  { label: 'ノックアップ', regex: /\b(?:knock\w*\s+up|airborne|suspend)/i },
  { label: 'ノックバック', regex: /\bknock\w*\s+(?:back|away|aside)/i },
  { label: '引き寄せ', regex: /\b(?:pull|drag)/i },
  { label: 'チャーム', regex: /\bcharm/i },
  { label: 'フィアー', regex: /\b(?:fear|flee|terrif)/i },
  { label: 'タウント', regex: /\btaunt/i },
  { label: '睡眠', regex: /\b(?:sleep|asleep)/i },
  { label: 'サプレッション', regex: /\bsuppress/i },
  { label: 'ポリモーフ', regex: /\bpolymorph/i },
];

const SOFT_CC_RULES = [
  { label: 'スロウ', regex: /\bslow(?:s|ed|ing)?\b/i },
  { label: 'サイレンス', regex: /\bsilenc(?:e|es|ed|ing)\b/i },
  { label: '釘付け', regex: /\bgrounded\b/i },
  { label: 'ブラインド', regex: /\bblind(?:s|ed|ing)?\b/i },
];

const MOBILITY_RULES = [
  { label: 'ダッシュ', regex: /\bdash(?:es|ed|ing)?\b/i },
  { label: 'ブリンク', regex: /\b(?:blink(?:s|ed|ing)?|teleport(?:s|ed|ing)?)\b/i },
  { label: 'リープ', regex: /\b(?:leap(?:s|ed|ing)?|jump(?:s|ed|ing)?|vault(?:s|ed|ing)?|lunge(?:s|ed|ing)?|tumble(?:s|ed|ing)?)\b/i },
];

function classifyAbility(slot, description, tooltip) {
  const descPlain = stripHtml(description);
  const tooltipPlain = stripHtml(tooltip);
  const statusTags = extractStatusTags(tooltip);
  const combinedCC = removeNonSelfContextForCC(`${descPlain} ${tooltipPlain}`);
  const combinedMobility = removeNonSelfContextForMobility(`${descPlain} ${tooltipPlain}`);

  const hardCC = [];
  const softCC = [];
  const mobility = [];

  // ハードCC判定（<status>タグ + 説明文キーワード）
  for (const rule of HARD_CC_RULES) {
    if (rule.regex.test(combinedCC)) {
      hardCC.push(`${slot}:${rule.label}`);
    }
  }
  for (const rule of HARD_CC_STATUS_RULES) {
    if (statusTags.some((t) => rule.regex.test(t))) {
      const entry = `${slot}:${rule.label}`;
      if (!hardCC.includes(entry)) hardCC.push(entry);
    }
  }

  // ソフトCC判定（"attack slower" のような自攻撃速度低下表現を除外）
  const ccForSlow = combinedCC.replace(/\battack\s+slower\b/gi, ' ');
  for (const rule of SOFT_CC_RULES) {
    if (rule.regex.test(ccForSlow) || (rule.label === 'スロウ' && statusTags.some((t) => /\bslow/i.test(t)))) {
      softCC.push(`${slot}:${rule.label}`);
    }
  }

  // 移動手段判定（説明文 + ツールチップのキーワード）
  for (const rule of MOBILITY_RULES) {
    if (rule.regex.test(combinedMobility)) {
      mobility.push(`${slot}:${rule.label}`);
    }
  }

  return { hardCC, softCC, mobility };
}

async function main() {
  const vRes = await fetch('https://ddragon.leagueoflegends.com/api/versions.json');
  if (!vRes.ok) throw new Error(`Failed to fetch versions.json: ${vRes.status}`);
  const versions = await vRes.json();
  const ver = versions[0];

  const sourceUrl = `https://ddragon.leagueoflegends.com/cdn/${ver}/data/en_US/championFull.json`;
  const cRes = await fetch(sourceUrl);
  if (!cRes.ok) throw new Error(`Failed to fetch championFull.json: ${cRes.status}`);
  const json = await cRes.json();

  const champions = {};
  const sortedIds = Object.keys(json.data).sort();

  for (const id of sortedIds) {
    const c = json.data[id];
    const abilities = [
      { slot: 'P', description: c.passive?.description || '', tooltip: '' },
      ...['Q', 'W', 'E', 'R'].map((slot, idx) => ({
        slot,
        description: c.spells?.[idx]?.description || '',
        tooltip: c.spells?.[idx]?.tooltip || '',
      })),
    ];

    const hardCC = [];
    const softCC = [];
    const mobility = [];

    for (const ab of abilities) {
      const res = classifyAbility(ab.slot, ab.description, ab.tooltip);
      for (const h of res.hardCC) if (!hardCC.includes(h)) hardCC.push(h);
      for (const s of res.softCC) if (!softCC.includes(s)) softCC.push(s);
      for (const m of res.mobility) if (!mobility.includes(m)) mobility.push(m);
    }

    champions[id] = {
      hasHardCC: hardCC.length > 0,
      hasSoftCC: softCC.length > 0,
      hasMobility: mobility.length > 0,
      hardCC,
      softCC,
      mobility,
    };
  }

  const output = {
    meta: {
      ddragonVersion: ver,
      generatedAt: new Date().toISOString(),
      source: sourceUrl,
      totalChampions: sortedIds.length,
    },
    champions,
  };

  fs.writeFileSync(OUTPUT_PATH, JSON.stringify(output, null, 2) + '\n', 'utf-8');

  const stats = {
    total: sortedIds.length,
    hardCC: Object.values(champions).filter((x) => x.hasHardCC).length,
    softCC: Object.values(champions).filter((x) => x.hasSoftCC).length,
    mobility: Object.values(champions).filter((x) => x.hasMobility).length,
  };
  console.log(`✅ champion_gank_dict.json 生成完了 (v${ver}):`, stats);
}

main().catch((err) => {
  console.error('❌ 生成失敗:', err);
  process.exit(1);
});
