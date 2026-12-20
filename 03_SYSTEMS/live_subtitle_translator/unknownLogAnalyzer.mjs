/**
 * LoL ライブ字幕翻訳システム — 誤訳・未知語ログ集計＆辞書追加候補提示モジュール
 */

/**
 * 誤訳・未知語ログを出現頻度順に集計する。
 *
 * @param {Array<{ term: string, context?: string, reason?: string }>} logs
 * @param {{ minCount?: number }} [options]
 * @returns {Array<{ term: string, count: number, reasons: string[], sampleContexts: string[] }>}
 */
export function aggregateUnknownTerms(logs, options = {}) {
  const minCount = typeof options.minCount === 'number' && options.minCount > 0 ? options.minCount : 1;
  if (!Array.isArray(logs) || logs.length === 0) return [];

  /** @type {Map<string, { term: string, count: number, reasons: Set<string>, sampleContexts: Set<string> }>} */
  const map = new Map();

  for (const item of logs) {
    if (!item || typeof item.term !== 'string') continue;
    const rawTerm = item.term.trim();
    if (!rawTerm) continue;
    const key = rawTerm.toLowerCase();

    if (!map.has(key)) {
      map.set(key, {
        term: rawTerm,
        count: 0,
        reasons: new Set(),
        sampleContexts: new Set(),
      });
    }
    const bucket = map.get(key);
    bucket.count += 1;
    if (item.reason) bucket.reasons.add(String(item.reason));
    if (item.context && bucket.sampleContexts.size < 3) {
      bucket.sampleContexts.add(String(item.context));
    }
  }

  return Array.from(map.values())
    .filter((b) => b.count >= minCount)
    .sort((a, b) => b.count - a.count || a.term.localeCompare(b.term))
    .map((b) => ({
      term: b.term,
      count: b.count,
      reasons: Array.from(b.reasons),
      sampleContexts: Array.from(b.sampleContexts),
    }));
}

/**
 * 誤訳・未知語ログから、既に辞書に登録済みの語を除外して辞書追加候補を提示する。
 *
 * @param {Array<{ term: string, context?: string, reason?: string }>} logs
 * @param {Array<{ term: string }>} existingDict
 * @param {{ minCount?: number, limit?: number }} [options]
 */
export function suggestDictionaryCandidates(logs, existingDict = [], options = {}) {
  const minCount = typeof options.minCount === 'number' && options.minCount > 0 ? options.minCount : 2;
  const limit = typeof options.limit === 'number' && options.limit > 0 ? options.limit : 20;

  const existingSet = new Set(
    (existingDict || [])
      .filter((e) => e && typeof e.term === 'string')
      .map((e) => e.term.trim().toLowerCase()),
  );

  const aggregated = aggregateUnknownTerms(logs, { minCount });
  return aggregated
    .filter((item) => !existingSet.has(item.term.toLowerCase()))
    .slice(0, limit)
    .map((item) => ({
      term: item.term,
      count: item.count,
      reasons: item.reasons,
      sampleContexts: item.sampleContexts,
      suggestedStatus: 'unverified',
    }));
}
