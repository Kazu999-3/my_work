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
function editDistance(a, b) {
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 0; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      dp[i][j] = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    }
  }
  return dp[a.length][b.length];
}

/**
 * 聞き間違いらしい候補に、辞書内の似た語を「もしかして」として付ける。
 * 例: Lilia→Lillia、Reptors→Raptors、Brom→Braum。
 * 単語1つ・4文字以上・頭文字一致・編集距離2以内（短い語は1以内）のみ。
 */
export function findSimilarTerm(term, existingDict = []) {
  const t = String(term || '').trim().toLowerCase();
  if (t.length < 4 || t.includes(' ')) return null;
  const maxDist = 2;
  let best = null;
  for (const e of existingDict || []) {
    if (!e || typeof e.term !== 'string') continue;
    const cand = e.term.trim();
    const c = cand.toLowerCase();
    if (c.includes(' ') || c[0] !== t[0] || Math.abs(c.length - t.length) > maxDist) continue;
    const dist = editDistance(t, c);
    if (dist === 0 || dist > maxDist) continue;
    // 誤判定防止: Poke→Pyke、Roam→Reap、Tempo→Teemo のような別語を弾く
    let prefix = 0;
    while (prefix < Math.min(t.length, c.length) && t[prefix] === c[prefix]) prefix++;
    let suffix = 0;
    while (suffix < Math.min(t.length, c.length) && t[t.length - 1 - suffix] === c[c.length - 1 - suffix]) suffix++;
    const plausible = dist === 1
      ? (prefix >= 2 || suffix >= 3)
      : (prefix >= 2 && c.length !== t.length);
    if (!plausible) continue;
    if (!best || dist < best.distance) {
      best = { term: cand, translation: e.translation || '', distance: dist };
      if (dist === 1) break;
    }
  }
  return best;
}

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
      similarTo: findSimilarTerm(item.term, existingDict),
    }));
}
