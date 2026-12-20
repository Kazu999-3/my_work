/**
 * LoL ライブ字幕翻訳システム — 文脈保持（直前2文）＆翻訳パイプライン
 */

import {
  DEFAULT_ALIAS_MAP,
  normalizeRecognitionText,
  lookupTermWithPriority,
} from './dictionary.mjs';

/**
 * 直前2文の文脈を保持する翻訳セッションを作成する。
 */
export function createSubtitleTranslator({
  lolDict = [],
  generalDict = [],
  aliasMap = DEFAULT_ALIAS_MAP,
  translateFn = null,
} = {}) {
  /** @type {string[]} */
  const history = [];
  /** @type {Array<{ term: string, context: string, reason: string }>} */
  const unknownLogs = [];

  /**
   * 1文を正規化し、直前2文の文脈付きで翻訳する。
   * @param {string} rawText
   */
  async function translateLine(rawText) {
    const normalized = normalizeRecognitionText(rawText, aliasMap);
    const contextSentences = history.slice(-2);

    // 単語・フレーズ単位で LoL 辞書を一般辞書より先に引く
    const tokens = normalized.split(/\s+/).filter(Boolean);
    const matchedTerms = [];
    for (const token of tokens) {
      const hit = lookupTermWithPriority(token, lolDict, generalDict);
      if (hit) {
        matchedTerms.push(hit);
      }
    }

    let translatedText = normalized;
    if (typeof translateFn === 'function') {
      translatedText = await translateFn({
        text: normalized,
        context: contextSentences,
        glossary: matchedTerms,
      });
    } else if (matchedTerms.length > 0) {
      for (const hit of matchedTerms) {
        translatedText = translatedText.split(hit.term).join(hit.translation);
      }
    }

    // 文脈履歴を更新（直近2文のみ保持してもよいが、内部では全履歴または直近2文を保持）
    if (normalized) {
      history.push(normalized);
      if (history.length > 2) {
        history.shift();
      }
    }

    return {
      rawText,
      normalizedText: normalized,
      contextUsed: contextSentences,
      matchedTerms,
      translatedText,
    };
  }

  function recordUnknownTerm(term, context = '', reason = 'unknown') {
    if (!term || typeof term !== 'string') return;
    unknownLogs.push({ term: term.trim(), context, reason });
  }

  function getContextWindow() {
    return [...history];
  }

  function getUnknownLogs() {
    return [...unknownLogs];
  }

  return {
    translateLine,
    recordUnknownTerm,
    getContextWindow,
    getUnknownLogs,
  };
}
