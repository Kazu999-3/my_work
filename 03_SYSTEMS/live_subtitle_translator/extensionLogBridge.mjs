/**
 * Chrome拡張+Pythonサーバー(server.py)が書く jsonl ログを
 * 画面サーバー(server.mjs)の形式へ変換する橋渡し。
 * - unknown_terms.jsonl: {ts, en, ja, unknown:[語...]}
 * - subtitle_logs.jsonl: {ts, en, ja}
 */
const STOPWORDS = new Set(["i'm","i'll","it's","i've","i'd","my","me","his","her","their","our","your","you're","you'll","he's","she's","we're","they're","that's","there's","don't","can't","won't","let's","the","this","that","it","he","she","we","they","you","and","but","so","if","when","what","why","how","now","just","like","yeah","okay","well","oh","right","good"]);

export function parseUnknownTermsJsonl(raw) {
  const logs = [];
  for (const line of String(raw || '').split('\n')) {
    if (!line.trim()) continue;
    try {
      const rec = JSON.parse(line);
      const unknownSet = new Set((Array.isArray(rec.unknown) ? rec.unknown : [])
        .map((t) => String(t).toLowerCase())
        .filter((t) => !STOPWORDS.has(t)));
      // 旧ログは単語単位なので、原文で隣り合う未知語を熟語に組み直す
      const words = String(rec.en || '').match(/[A-Za-z][A-Za-z'\u2019-]{1,}/g) || [];
      const emitted = new Set();
      for (let i = 0; i < words.length; i++) {
        if (!unknownSet.has(words[i].toLowerCase())) continue;
        let j = i;
        while (j + 1 < words.length && unknownSet.has(words[j + 1].toLowerCase()) && j - i < 2) j++;
        const phrase = words.slice(i, j + 1).join(' ');
        if (!emitted.has(phrase.toLowerCase())) {
          emitted.add(phrase.toLowerCase());
          logs.push({ term: phrase, context: rec.en || '', reason: 'extension', ts: rec.ts });
        }
        i = j;
      }
      for (const term of unknownSet) {
        if (![...emitted].some((p) => p.split(' ').includes(term))) {
          logs.push({ term, context: rec.en || '', reason: 'extension', ts: rec.ts });
        }
      }
    } catch { /* 壊れた行は飛ばす */ }
  }
  return logs;
}

export function parseSubtitleJsonl(raw) {
  const logs = [];
  for (const line of String(raw || '').split('\n')) {
    if (!line.trim()) continue;
    try {
      const rec = JSON.parse(line);
      if (!rec.en && !rec.ja) continue;
      const d = rec.ts ? new Date(rec.ts * 1000) : null;
      logs.push({
        timestamp: d ? d.toISOString() : null,
        timeLabel: d ? d.toTimeString().slice(0, 8) : '',
        originalText: rec.en || '',
        translatedText: rec.ja || '',
        source: 'extension',
      });
    } catch { /* 壊れた行は飛ばす */ }
  }
  return logs;
}
