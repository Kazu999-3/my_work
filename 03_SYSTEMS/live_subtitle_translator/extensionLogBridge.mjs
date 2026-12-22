/**
 * Chrome拡張+Pythonサーバー(server.py)が書く jsonl ログを
 * 画面サーバー(server.mjs)の形式へ変換する橋渡し。
 * - unknown_terms.jsonl: {ts, en, ja, unknown:[語...]}
 * - subtitle_logs.jsonl: {ts, en, ja}
 */
export function parseUnknownTermsJsonl(raw) {
  const logs = [];
  for (const line of String(raw || '').split('\n')) {
    if (!line.trim()) continue;
    try {
      const rec = JSON.parse(line);
      for (const term of Array.isArray(rec.unknown) ? rec.unknown : []) {
        logs.push({ term, context: rec.en || '', reason: 'extension', ts: rec.ts });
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
