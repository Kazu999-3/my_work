/**
 * Chrome拡張+Pythonサーバー(server.py)が書く jsonl ログを
 * 画面サーバー(server.mjs)の形式へ変換する橋渡し。
 * - unknown_terms.jsonl: {ts, en, ja, unknown:[語...]}
 * - subtitle_logs.jsonl: {ts, en, ja}
 */
const STOPWORDS = new Set(["i'm","i'll","it's","i've","i'd","my","me","his","her","their","our","your","you're","you'll","you've","he's","she's","we're","they're","that's","there's","here's","don't","doesn't","didn't","can't","won't","isn't","aren't","let's","we've","they'll","we'll","you'd","they've","it'll","that'll","what's","who's","ain't","couldn't","wouldn't","shouldn't","haven't","hasn't","hadn't","wasn't","weren't","the","this","that","it","he","she","we","they","you","and","but","so","if","when","what","why","how","now","just","like","yeah","okay","well","oh","right","good","no","yes","not","bye","because","for","with","from","into","out","up","down","over","back","again","still","even","also","all","one","two","got","get","go","going","gonna","wanna","thank","thanks","please","sorry","wait","look","see","actually","really","very","much","more","most","then","than","there","here","where","who","which","while","after","before","about","would","could","should","will","can","do","does","did","have","has","had","is","are","was","were","be","been","am"]);
const norm = (t) => String(t).replace(/[\u2019\u2018]/g, "'").toLowerCase();
export const isStopword = (t) => STOPWORDS.has(norm(t)) || norm(t).endsWith('-') || norm(t).length < 2;

export function parseUnknownTermsJsonl(raw) {
  const logs = [];
  for (const line of String(raw || '').split('\n')) {
    if (!line.trim()) continue;
    try {
      const rec = JSON.parse(line);
      const unknownSet = new Set((Array.isArray(rec.unknown) ? rec.unknown : [])
        .map((t) => norm(t))
        .filter((t) => !STOPWORDS.has(t) && !t.endsWith('-') && t.length >= 2));
      // 旧ログは単語単位なので、原文で隣り合う未知語を熟語に組み直す
      const words = String(rec.en || '').match(/[A-Za-z][A-Za-z'\u2019-]{1,}/g) || [];
      const emitted = new Set();
      for (let i = 0; i < words.length; i++) {
        if (!unknownSet.has(norm(words[i]))) continue;
        let j = i;
        while (j + 1 < words.length && unknownSet.has(norm(words[j + 1])) && j - i < 2) j++;
        const phrase = words.slice(i, j + 1).join(' ');
        if (!emitted.has(norm(phrase))) {
          emitted.add(norm(phrase));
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
