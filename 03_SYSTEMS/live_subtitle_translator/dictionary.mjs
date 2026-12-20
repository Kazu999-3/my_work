/**
 * LoL ライブ字幕翻訳システム — 辞書・表記ゆれ・人間確認導線モジュール
 */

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
