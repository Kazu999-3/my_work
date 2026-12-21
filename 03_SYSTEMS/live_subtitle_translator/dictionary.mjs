/**
 * LoL ライブ字幕翻訳システム — 辞書・表記ゆれ・人間確認導線モジュール
 */

import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';

/**
 * 音声認識の誤変換・表記ゆれ対策マッピング（デフォルト）
 */
export const DEFAULT_ALIAS_MAP = {
  // チャンピオン名
  'リシン': 'リー・シン',
  'リーシン': 'リー・シン',
  'アリ': 'アーリ',
  'アーリー': 'アーリ',
  'ヤスオ': 'ヤスオ',
  'ヤスヲ': 'ヤスオ',
  'ジンクス': 'ジンクス',
  'ジンクスゥ': 'ジンクス',
  'カイサ': 'カイ＝サ',
  'カイ・サ': 'カイ＝サ',
  'カ＝ジックス': 'カジックス',
  'カ・ジックス': 'カジックス',
  'ウーコン': 'ウーコン',
  'モンキーキング': 'ウーコン',
  'ジャーバン': 'ジャーヴァンⅣ',
  'ジャーヴァン': 'ジャーヴァンⅣ',
  'エズ': 'エズリアル',
  'ケイト': 'ケイトリン',
  // スキル・サモナースペル・用語
  'フラシュ': 'フラッシュ',
  'フラ': 'フラッシュ',
  'イグナ': 'イグナイト',
  'テレポート': 'TP',
  'テレポ': 'TP',
  'スマイト': 'スマイト',
  'ウルト': 'アルティメット',
  'ガンク': 'ガンク',
  'ギャンク': 'ガンク',
  'バロン': 'バロン',
  'ドレイク': 'ドラゴン',
};

function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * 音声認識テキストの表記ゆれを正規化する。
 * 長いキーから順に1パスで置換し、部分一致や再置換による二重変換を防ぐ。
 *
 * @param {string} text
 * @param {Record<string, string>} aliasMap
 * @returns {string}
 */
export function normalizeRecognitionText(text, aliasMap = DEFAULT_ALIAS_MAP) {
  if (typeof text !== 'string' || text.length === 0) return '';
  const keys = Object.keys(aliasMap)
    .filter((k) => k.length > 0)
    .sort((a, b) => b.length - a.length);
  if (keys.length === 0) return text;
  const pattern = new RegExp(keys.map(escapeRegExp).join('|'), 'g');
  return text.replace(pattern, (matched) => aliasMap[matched] ?? matched);
}

/**
 * 辞書エントリを正規化形式で生成する。
 *
 * @param {string} term
 * @param {string} translation
 * @param {{ verified?: boolean, category?: string, note?: string }} [options]
 */
export function createDictionaryEntry(term, translation, options = {}) {
  return {
    term,
    translation,
    verified: Boolean(options.verified),
    category: options.category || 'lol',
    note: options.note || '',
  };
}

/**
 * 未確認エントリの一覧を返す（人間確認導線）。
 *
 * @param {Array<{ term: string, translation: string, verified?: boolean }>} entries
 */
export function listUnverifiedEntries(entries) {
  if (!Array.isArray(entries)) return [];
  return entries.filter((entry) => entry && entry.verified !== true);
}

/**
 * 指定した用語の確認済みフラグを更新する（イミュータブルに新しい配列を返す）。
 *
 * @param {Array<{ term: string, translation: string, verified?: boolean }>} entries
 * @param {string} term
 * @param {boolean} [verified=true]
 */
export function markEntryVerified(entries, term, verified = true) {
  if (!Array.isArray(entries)) return [];
  return entries.map((entry) =>
    entry && entry.term === term ? { ...entry, verified: Boolean(verified) } : entry,
  );
}

/**
 * 専門用語の優先順位付き辞書検索：
 * LoL用語辞書（lolDict）を一般辞書（generalDict）より先に引く。
 *
 * @param {string} term
 * @param {Array<{ term: string, translation: string, verified?: boolean }>} lolDict
 * @param {Array<{ term: string, translation: string, verified?: boolean }>} generalDict
 * @returns {{ term: string, translation: string, source: 'lol' | 'general', verified: boolean } | null}
 */
export function lookupTermWithPriority(term, lolDict = [], generalDict = []) {
  if (typeof term !== 'string' || !term.trim()) return null;
  const normalized = term.trim().toLowerCase();

  const lolHit = (lolDict || []).find(
    (e) => e && typeof e.term === 'string' && e.term.trim().toLowerCase() === normalized,
  );
  if (lolHit) {
    return {
      term: lolHit.term,
      translation: lolHit.translation,
      source: 'lol',
      verified: Boolean(lolHit.verified),
    };
  }

  const generalHit = (generalDict || []).find(
    (e) => e && typeof e.term === 'string' && e.term.trim().toLowerCase() === normalized,
  );
  if (generalHit) {
    return {
      term: generalHit.term,
      translation: generalHit.translation,
      source: 'general',
      verified: Boolean(generalHit.verified),
    };
  }

  return null;
}

/**
 * 辞書エントリの「直す」操作：訳語・カテゴリ・メモを更新し、確認済みにする。
 *
 * @param {Array<{ term: string, translation: string, verified?: boolean, category?: string, note?: string }>} entries
 * @param {string} term
 * @param {{ translation?: string, category?: string, note?: string, verified?: boolean }} updates
 */
export function updateDictionaryEntry(entries, term, updates = {}) {
  if (!Array.isArray(entries)) return [];
  return entries.map((entry) => {
    if (!entry || entry.term !== term) return entry;
    return {
      ...entry,
      ...(typeof updates.translation === 'string' ? { translation: updates.translation } : {}),
      ...(typeof updates.category === 'string' ? { category: updates.category } : {}),
      ...(typeof updates.note === 'string' ? { note: updates.note } : {}),
      verified: updates.verified !== undefined ? Boolean(updates.verified) : true,
    };
  });
}

/**
 * 辞書エントリの「削除」操作：指定した用語を辞書から除外する。
 *
 * @param {Array<{ term: string }>} entries
 * @param {string} term
 */
export function deleteDictionaryEntry(entries, term) {
  if (!Array.isArray(entries)) return [];
  return entries.filter((entry) => entry && entry.term !== term);
}

/**
 * 辞書の確認済み率を数値で算出する。
 *
 * @param {Array<{ verified?: boolean }>} entries
 * @returns {{ total: number, verified: number, unverified: number, verifiedRate: number }}
 */
export function getVerificationStats(entries) {
  if (!Array.isArray(entries) || entries.length === 0) {
    return { total: 0, verified: 0, unverified: 0, verifiedRate: 0 };
  }
  const total = entries.length;
  const verified = entries.filter((e) => e && e.verified === true).length;
  const unverified = total - verified;
  const verifiedRate = Math.round((verified / total) * 1000) / 10;
  return { total, verified, unverified, verifiedRate };
}

/**
 * JSONファイルから辞書データを読み込む。
 *
 * @param {string} filePath
 * @returns {Promise<{ version: number, updatedAt: string, aliases: Record<string, string>, entries: Array<any> }>}
 */
export async function loadDictionaryData(filePath) {
  const raw = await readFile(filePath, 'utf-8');
  const parsed = JSON.parse(raw);
  return {
    version: typeof parsed.version === 'number' ? parsed.version : 1,
    updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date().toISOString(),
    aliases: parsed.aliases && typeof parsed.aliases === 'object' ? parsed.aliases : { ...DEFAULT_ALIAS_MAP },
    entries: Array.isArray(parsed.entries) ? parsed.entries : [],
  };
}

/**
 * 辞書データをJSONファイルへ保存する。
 *
 * @param {string} filePath
 * @param {{ version?: number, aliases?: Record<string, string>, entries?: Array<any> }} data
 */
export async function saveDictionaryData(filePath, data) {
  await mkdir(path.dirname(filePath), { recursive: true });
  const payload = {
    version: typeof data.version === 'number' ? data.version : 1,
    updatedAt: new Date().toISOString(),
    aliases: data.aliases || {},
    entries: Array.isArray(data.entries) ? data.entries : [],
  };
  await writeFile(filePath, `${JSON.stringify(payload, null, 2)}\n`, 'utf-8');
  return payload;
}

function toKatakana(str) {
  return String(str).replace(/[\u3041-\u3096]/g, (ch) =>
    String.fromCharCode(ch.charCodeAt(0) + 0x60),
  );
}

function normalizeKanaForMatch(str) {
  return toKatakana(str)
    .replace(/ヴァ/g, 'バ')
    .replace(/ヴィ/g, 'ビ')
    .replace(/ヴェ/g, 'ベ')
    .replace(/ヴォ/g, 'ボ')
    .replace(/ヴ/g, 'ブ')
    .replace(/[ー・＝\s]/g, '');
}

function levenshtein(a, b) {
  const m = a.length;
  const n = b.length;
  const dp = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = 0; i <= m; i += 1) dp[i][0] = i;
  for (let j = 0; j <= n; j += 1) dp[0][j] = j;
  for (let i = 1; i <= m; i += 1) {
    for (let j = 1; j <= n; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
    }
  }
  return dp[m][n];
}

/**
 * 実ログから音声認識の誤認識エイリアスを自動学習して追加する。
 * - ログに `canonical` / `correction` が明示されている場合は即採用
 * - それ以外は既存辞書の訳語（カタカナ正規化後）との編集距離が近い語を自動マッピング
 *
 * @param {Array<{ term: string, canonical?: string, correction?: string, reason?: string }>} logs
 * @param {Array<{ term: string, translation: string }>} entries
 * @param {Record<string, string>} currentAliasMap
 * @param {{ maxDistance?: number }} [options]
 * @returns {{ aliasMap: Record<string, string>, added: Array<{ alias: string, canonical: string, method: string }> }}
 */
export function learnAliasesFromLogs(logs, entries = [], currentAliasMap = {}, options = {}) {
  const maxDistance = typeof options.maxDistance === 'number' ? options.maxDistance : 2;
  const nextAliasMap = { ...currentAliasMap };
  const added = [];

  if (!Array.isArray(logs) || logs.length === 0) {
    return { aliasMap: nextAliasMap, added };
  }

  const canonicalTargets = (entries || [])
    .filter((e) => e && typeof e.translation === 'string' && e.translation.trim().length >= 2)
    .map((e) => ({
      raw: e.translation.trim(),
      kata: normalizeKanaForMatch(e.translation.trim()),
    }));

  for (const log of logs) {
    if (!log || typeof log.term !== 'string') continue;
    const term = log.term.trim();
    if (!term || nextAliasMap[term]) continue;

    const explicit = (log.canonical || log.correction || '').trim();
    if (explicit && explicit !== term) {
      nextAliasMap[term] = explicit;
      added.push({ alias: term, canonical: explicit, method: 'explicit' });
      continue;
    }

    const termKata = normalizeKanaForMatch(term);
    if (termKata.length < 2) continue;

    let bestTarget = null;
    let bestDist = Infinity;
    for (const target of canonicalTargets) {
      if (target.kata === termKata) {
        bestTarget = target.raw;
        bestDist = 0;
        break;
      }
      const allowed = Math.min(maxDistance, Math.floor(Math.max(termKata.length, target.kata.length) / 2));
      if (allowed < 1) continue;
      const dist = levenshtein(termKata, target.kata);
      if (dist <= allowed && dist < bestDist) {
        bestDist = dist;
        bestTarget = target.raw;
      }
    }

    if (bestTarget && bestTarget !== term) {
      nextAliasMap[term] = bestTarget;
      added.push({ alias: term, canonical: bestTarget, method: 'similarity' });
    }
  }

  return { aliasMap: nextAliasMap, added };
}
