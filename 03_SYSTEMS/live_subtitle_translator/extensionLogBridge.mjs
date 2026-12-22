/**
 * Chrome拡張+Pythonサーバー(server.py)が書く jsonl ログを
 * 画面サーバー(server.mjs)の形式へ変換する橋渡し。
 * - unknown_terms.jsonl: {ts, en, ja, unknown:[語...]}
 * - subtitle_logs.jsonl: {ts, en, ja}
 */
const STOPWORDS = new Set(["i'm","i'll","it's","i've","i'd","my","me","his","her","their","our","your","you're","you'll","you've","he's","she's","we're","they're","that's","there's","here's","don't","doesn't","didn't","can't","won't","isn't","aren't","let's","we've","they'll","we'll","you'd","they've","it'll","that'll","what's","who's","ain't","couldn't","wouldn't","shouldn't","haven't","hasn't","hadn't","wasn't","weren't","the","this","that","it","he","she","we","they","you","and","but","so","if","when","what","why","how","now","just","like","yeah","okay","well","oh","right","good","no","yes","not","bye","because","for","with","from","into","out","up","down","over","back","again","still","even","also","all","one","two","got","get","go","going","gonna","wanna","thank","thanks","please","sorry","wait","look","see","actually","really","very","much","more","most","then","than","there","here","where","who","which","while","after","before","about","would","could","should","will","can","do","does","did","have","has","had","is","are","was","were","be","been","am","as","bro","man","guys","guy","thing","things","stuff","way","lot","bit","kind","sort","part","side","time","day","game","team","player","players","to","god","yo","anyway","come","boom","hey","hi","hello","ok","yea","yep","nah","huh","wow","ohh","ah","eh","um","uh","well","right","left","top","mid","bot","jungle","lane","side","base","back","front"]);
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
      const words = String(rec.en || '').split(/[,.;:!?]/).flatMap((seg, si) => [...(si ? ['\u0000'] : []), ...(seg.match(/[A-Za-z][A-Za-z'\u2019-]{1,}/g) || [])]);
      const emitted = new Set();
      const isCap = (w) => /^[A-Z]/.test(w) && !STOPWORDS.has(norm(w));
      for (let i = 0; i < words.length; i++) {
        if (!unknownSet.has(norm(words[i]))) continue;
        // 既知語も含め、大文字の並び(League of Legends型含む)を熟語にする
        let a = i;
        while (a > 0 && i - a < 2 && (isCap(words[a - 1]) || (norm(words[a - 1]) === 'of' && a > 1 && isCap(words[a - 2])))) a--;
        let j = i;
        while (j + 1 < words.length && j - a < 2 && (isCap(words[j + 1]) || (norm(words[j + 1]) === 'of' && j + 2 < words.length && isCap(words[j + 2])))) j++;
        const phrase = words.slice(a, j + 1).join(' ');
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

export function mergeUnknownLogs(savedLogs, extRaw) {
  const saved = (Array.isArray(savedLogs) ? savedLogs : [])
    .filter((l) => l && l.reason !== 'extension');
  return saved.concat(parseUnknownTermsJsonl(extRaw)).filter((l) => !isStopword(l.term || ''));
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
