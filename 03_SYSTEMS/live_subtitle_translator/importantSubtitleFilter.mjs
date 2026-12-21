/**
 * 翻訳済み字幕から LoL における重要情報（オブジェクト・キル/デス・ULT/スマイト・ゴールド差・視界）を選別する補助モジュール
 */

export const IMPORTANT_KEYWORD_GROUPS = [
  {
    category: 'オブジェクト',
    keywords: [
      'ドラゴン',
      'ドレイク',
      'エルダー',
      'バロン',
      'ヘラルド',
      'ヴォイドグラブ',
      'グラブ',
      'アタカン',
      'dragon',
      'drake',
      'baron',
      'herald',
    ],
  },
  {
    category: 'キル/デス',
    keywords: [
      'キル',
      'デス',
      'ソロキル',
      'ダブルキル',
      'トリプルキル',
      'クアドラキル',
      'ペンタキル',
      'ファーストブラッド',
      'エース',
      '倒した',
      '倒された',
      'kill',
      'death',
    ],
  },
  {
    category: 'ULT・スマイト使用',
    keywords: [
      'ウルト',
      'ult',
      'r落ち',
      'スマイト',
      'smite',
      'フラッシュ',
      'flash',
      'テレポート',
      'tp',
      'イグナイト',
    ],
  },
  {
    category: 'ゴールド差',
    keywords: [
      'ゴールド',
      'ゴールド差',
      '金差',
      'リード',
      'ビハインド',
      '賞金',
      'シャットダウン',
      'gold',
    ],
  },
  {
    category: '視界',
    keywords: [
      '視界',
      'ワード',
      'ピンクワード',
      'コントロールワード',
      'トリンケット',
      'スイーパー',
      'デワード',
      'ward',
      'vision',
    ],
  },
];

/**
 * テキストに重要キーワードが含まれるかを判定する
 * @param {string} text
 * @returns {{ isImportant: boolean, matchedKeywords: string[], matchedCategories: string[] }}
 */
export function classifyImportantSubtitle(text) {
  const source = String(text || '').trim();
  if (!source) {
    return { isImportant: false, matchedKeywords: [], matchedCategories: [] };
  }

  const lower = source.toLowerCase();
  const matchedKeywords = [];
  const matchedCategories = [];

  for (const group of IMPORTANT_KEYWORD_GROUPS) {
    let categoryHit = false;
    for (const kw of group.keywords) {
      if (lower.includes(kw.toLowerCase())) {
        if (!matchedKeywords.includes(kw)) {
          matchedKeywords.push(kw);
        }
        categoryHit = true;
      }
    }
    if (categoryHit && !matchedCategories.includes(group.category)) {
      matchedCategories.push(group.category);
    }
  }

  return {
    isImportant: matchedKeywords.length > 0,
    matchedKeywords,
    matchedCategories,
  };
}

/**
 * 字幕ログ配列から重要情報のみを抽出する
 * @param {Array<{ isImportant?: boolean, translatedText?: string }>} logs
 */
export function filterImportantSubtitles(logs) {
  if (!Array.isArray(logs)) return [];
  return logs.filter((entry) => {
    if (typeof entry?.isImportant === 'boolean') return entry.isImportant;
    return classifyImportantSubtitle(entry?.translatedText || '').isImportant;
  });
}

/**
 * 字幕ログを書き出し用テキストに整形する
 * @param {Array<{ timestamp?: string, timeLabel?: string, translatedText?: string, isImportant?: boolean, matchedKeywords?: string[] }>} logs
 * @returns {string}
 */
export function formatSubtitlesAsText(logs) {
  if (!Array.isArray(logs) || logs.length === 0) {
    return '';
  }
  return logs
    .map((entry) => {
      const time = entry.timeLabel || entry.timestamp || '--:--:--';
      const keywords = Array.isArray(entry.matchedKeywords) && entry.matchedKeywords.length > 0
        ? ` [重要: ${entry.matchedKeywords.join(', ')}]`
        : '';
      return `[${time}]${keywords} ${entry.translatedText || ''}`.trim();
    })
    .join('\n');
}
