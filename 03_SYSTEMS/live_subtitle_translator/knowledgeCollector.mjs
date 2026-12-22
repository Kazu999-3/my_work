/**
 * ナレッジ収集 改善1〜4（2026-12-22 設計・実装案）
 * 1. 辞書連動スコアリング: チャンピオン/スキル名の出現を点数化し、既存キーワードと合算する
 * 2. 前後文脈: 重要項目に前後2件を付け、書き出しでは重なる窓を統合する
 * 3. 試合単位分割: 10分以上の空白で区切り、試合ごとのまとめを出す
 * 4. Pilot連携: Pilot取り込み用JSON（pilot-knowledge/v1）と、Pilot側の注目チャンピオンによる加点
 *
 * 判定は全て数値閾値で決定的に行う（感想ベース禁止）。
 * 既存 importantSubtitleFilter.mjs のキーワード分類はそのまま使う前提で、
 * ここでは辞書・文脈・分割・連携だけを担う。
 */

export const SCORE = {
  category: {
    'オブジェクト': 40,
    'キル/デス': 35,
    'ULT・スマイト使用': 35,
    'ゴールド差': 30,
    '視界': 30,
  },
  championMention: 10, // チャンピオン名が出たら +10（何体でも上限はこの値）
  skillMention: 15, // スキル名が出たら +15（何個でも上限はこの値）
  pilotFocusChampion: 20, // Pilot側の注目チャンピオン（自プール/対面JG等）が出たら +20
  importantThreshold: 55, // 単一キーワード(最大40)だけでは大事にしない
};

export const MATCH_GAP_MS = 10 * 60 * 1000; // 10分以上の空白で次の試合
export const CONTEXT_WINDOW = 2; // 前後2件

/**
 * 辞書エントリから照合用インデックスを作る。
 * 翻訳文側は「捕縛の根 (ザイラE)」の括弧前、原文側は term（英語名）で照合する。
 */
export function buildDictionaryIndex(entries) {
  // 同じ日本語名の重複（例: MonkeyKing / Wukong = ウーコン）は1件に束ね、
  // 英語名は terms に全部残す（Pilot注目リストのどちらの表記でも当たるように）
  const byKey = new Map();
  for (const e of entries || []) {
    if (!e?.term || !e?.translation) continue;
    if (e.category !== 'champion' && e.category !== 'skill') continue;
    const ja = String(e.translation).split('(')[0].trim();
    const key = `${e.category}|${ja}`;
    if (!byKey.has(key)) byKey.set(key, { term: e.term, terms: [e.term], ja, category: e.category });
    else if (!byKey.get(key).terms.includes(e.term)) byKey.get(key).terms.push(e.term);
  }
  const all = [...byKey.values()];
  return {
    champions: all.filter((i) => i.category === 'champion'),
    skills: all.filter((i) => i.category === 'skill'),
  };
}

const KATAKANA = /[ァ-ヶー]/;

function jaHit(text, ja) {
  if (!ja) return false;
  let from = 0;
  for (;;) {
    const at = text.indexOf(ja, from);
    if (at === -1) return false;
    // 2文字以下の名前（ナー、ジン等）は「コーナー」「エンジン」のような
    // カタカナ語の一部を誤検出しないよう、直前がカタカナの出現を除く
    if (ja.length > 2 || at === 0 || !KATAKANA.test(text[at - 1])) return true;
    from = at + 1;
  }
}

function findMentions(text, items) {
  const raw = String(text || '');
  const lower = raw.toLowerCase();
  return items.filter(
    (item) => jaHit(raw, item.ja) || item.terms.some((t) => lower.includes(t.toLowerCase())),
  );
}

/**
 * 1件の字幕をスコアリングする。
 * @param {{translatedText?:string, originalText?:string, matchedCategories?:string[]}} entry
 * @param {{champions:Array, skills:Array}} dictIndex
 * @param {{focusChampions?:string[]}} [pilot] Pilotから受け取る注目チャンピオン（英語名）
 */
export function scoreSubtitle(entry, dictIndex, pilot = {}) {
  const text = `${entry?.translatedText || ''} ${entry?.originalText || ''}`;
  const championItems = findMentions(text, dictIndex?.champions || []);
  const skillItems = findMentions(text, dictIndex?.skills || []);
  const champions = championItems.map((i) => i.term);
  const skills = skillItems.map((i) => i.term);
  const focus = new Set((pilot.focusChampions || []).map((c) => String(c).toLowerCase()));
  const focusHits = championItems
    .filter((i) => i.terms.some((t) => focus.has(t.toLowerCase())))
    .map((i) => i.term);

  let score = 0;
  const reasons = [];
  for (const cat of entry?.matchedCategories || []) {
    const pts = SCORE.category[cat] || 0;
    if (pts > 0) {
      score += pts;
      reasons.push(`${cat}+${pts}`);
    }
  }
  if (champions.length > 0) {
    score += SCORE.championMention;
    reasons.push(`チャンピオン(${champions.join(',')})+${SCORE.championMention}`);
  }
  if (skills.length > 0) {
    score += SCORE.skillMention;
    reasons.push(`スキル(${skills.join(',')})+${SCORE.skillMention}`);
  }
  if (focusHits.length > 0) {
    score += SCORE.pilotFocusChampion;
    reasons.push(`Pilot注目(${focusHits.join(',')})+${SCORE.pilotFocusChampion}`);
  }

  const jaLen = String(entry?.translatedText || '').length;
  const isQuestion = /[?？]\s*$/.test(String(entry?.translatedText || '')) || /\?\s*$/.test(String(entry?.originalText || ''));
  if (isQuestion) { score -= 20; reasons.push('疑問文-20'); }
  if (jaLen < 12) { score -= 20; reasons.push('短文-20'); }
  return {
    score,
    isImportant: score >= SCORE.importantThreshold,
    champions,
    skills,
    focusHits,
    reasons,
  };
}

function normalizeForDedupe(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[\s、。,.!?！？「」『』()（）]/g, '');
}

function toBigrams(str) {
  const set = new Set();
  for (let i = 0; i < str.length - 1; i++) {
    set.add(str.slice(i, i + 2));
  }
  return set;
}

function isNearDuplicate(a, b) {
  if (!a.norm || !b.norm) return false;
  if (a.norm === b.norm) return true;
  if (a.norm.length >= 6 && b.norm.length >= 6 && (a.norm.includes(b.norm) || b.norm.includes(a.norm))) {
    return true;
  }
  if (a.bigrams.size === 0 || b.bigrams.size === 0) return false;
  let intersection = 0;
  for (const bg of a.bigrams) {
    if (b.bigrams.has(bg)) intersection++;
  }
  const dice = (2 * intersection) / (a.bigrams.size + b.bigrams.size);
  return dice >= 0.75;
}

/**
 * ログ全体にスコアと前後文脈を付ける（改善1+2）。
 * classifyFn は既存 classifyImportantSubtitle を渡す想定。
 * 同じ試合内（MATCH_GAP_MS以内）で近似重複する大事な場面は1件に寄せる。
 */
export function annotateLogs(logs, { dictIndex, pilot = {}, classifyFn } = {}) {
  const list = Array.isArray(logs) ? logs : [];
  const keptImportant = [];
  return list.map((entry, i) => {
    const classification = entry.matchedCategories
      ? { matchedCategories: entry.matchedCategories, matchedKeywords: entry.matchedKeywords || [] }
      : classifyFn
        ? classifyFn(entry.translatedText || '')
        : { matchedCategories: [], matchedKeywords: [] };
    const scored = scoreSubtitle({ ...entry, ...classification }, dictIndex, pilot);
    if (scored.isImportant) {
      const t = Date.parse(entry.timestamp || '');
      const validTime = Number.isFinite(t);
      const norm = normalizeForDedupe(entry.translatedText);
      const candidate = { timeMs: validTime ? t : null, norm, bigrams: toBigrams(norm) };
      const dup = keptImportant.some((prev) => {
        if (validTime && prev.timeMs !== null && t - prev.timeMs > MATCH_GAP_MS) return false;
        return isNearDuplicate(prev, candidate);
      });
      if (dup) {
        scored.isImportant = false;
        scored.reasons = [...scored.reasons, '重複除外'];
      } else {
        keptImportant.push(candidate);
      }
    }
    const contextBefore = list.slice(Math.max(0, i - CONTEXT_WINDOW), i)
      .map((e) => ({ timeLabel: e.timeLabel || e.timestamp || '', translatedText: e.translatedText || '' }));
    const contextAfter = list.slice(i + 1, i + 1 + CONTEXT_WINDOW)
      .map((e) => ({ timeLabel: e.timeLabel || e.timestamp || '', translatedText: e.translatedText || '' }));
    return { ...entry, ...classification, ...scored, contextBefore, contextAfter };
  });
}

/**
 * 試合単位に分割し、試合ごとのまとめを作る（改善3）。
 * timestamp が読めない項目は直前の試合に属するものとして扱う。
 */
export function segmentMatches(annotatedLogs) {
  const matches = [];
  let current = null;
  let lastTime = null;
  for (const entry of annotatedLogs || []) {
    const t = Date.parse(entry.timestamp || '');
    const valid = Number.isFinite(t);
    if (!current || (valid && lastTime !== null && t - lastTime > MATCH_GAP_MS)) {
      current = { index: matches.length + 1, entries: [] };
      matches.push(current);
    }
    current.entries.push(entry);
    if (valid) lastTime = t;
  }
  return matches.map((m) => {
    const important = m.entries.filter((e) => e.isImportant);
    const categoryCounts = {};
    const championCounts = {};
    for (const e of important) {
      for (const c of e.matchedCategories || []) categoryCounts[c] = (categoryCounts[c] || 0) + 1;
      for (const c of e.champions || []) championCounts[c] = (championCounts[c] || 0) + 1;
    }
    const topChampions = Object.entries(championCounts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([champion, count]) => ({ champion, count }));
    return {
      index: m.index,
      startedAt: m.entries[0]?.timestamp || null,
      endedAt: m.entries[m.entries.length - 1]?.timestamp || null,
      totalCount: m.entries.length,
      importantCount: important.length,
      categoryCounts,
      topChampions,
      entries: m.entries,
      important,
    };
  });
}

/**
 * Pilot取り込み用JSONを作る（改善4: 翻訳→Pilot）。
 * Pilot側 /api/knowledge/ingest は champion 中心の保存形式なので、
 * 重要項目をチャンピオン別にも束ねて渡せる形にする。
 */
export function buildPilotKnowledgeExport(matches, { generatedAt = new Date().toISOString() } = {}) {
  const byChampion = {};
  const matchSummaries = matches.map((m) => {
    for (const e of m.important) {
      for (const champ of e.champions || []) {
        if (!byChampion[champ]) byChampion[champ] = [];
        byChampion[champ].push({
          matchIndex: m.index,
          timestamp: e.timestamp || null,
          timeLabel: e.timeLabel || null,
          score: e.score,
          categories: e.matchedCategories || [],
          skills: e.skills || [],
          translatedText: e.translatedText || '',
          context: [
            ...(e.contextBefore || []).map((c) => c.translatedText),
            e.translatedText || '',
            ...(e.contextAfter || []).map((c) => c.translatedText),
          ],
        });
      }
    }
    return {
      index: m.index,
      startedAt: m.startedAt,
      endedAt: m.endedAt,
      totalCount: m.totalCount,
      importantCount: m.importantCount,
      categoryCounts: m.categoryCounts,
      topChampions: m.topChampions,
      important: m.important.map((e) => ({
        timestamp: e.timestamp || null,
        timeLabel: e.timeLabel || null,
        score: e.score,
        reasons: e.reasons,
        categories: e.matchedCategories || [],
        champions: e.champions || [],
        skills: e.skills || [],
        translatedText: e.translatedText || '',
        contextBefore: e.contextBefore || [],
        contextAfter: e.contextAfter || [],
      })),
    };
  });
  return {
    schema: 'pilot-knowledge/v1',
    source: 'live_subtitle_translator',
    generatedAt,
    matches: matchSummaries,
    byChampion,
  };
}

/**
 * 試合ごとのまとめ付きテキスト書き出し（改善2+3）。
 * 重要項目の前後文脈は「>」付きで出し、連続する重要項目で文脈が重なる場合は
 * 同じ行を二重に出さない。
 */
export function formatMatchesAsText(matches) {
  const blocks = [];
  for (const m of matches || []) {
    const lines = [
      `=== 試合${m.index} ${m.startedAt || ''} 〜 ${m.endedAt || ''} / 記録${m.totalCount}件・大事な場面${m.importantCount}件 ===`,
    ];
    const cats = Object.entries(m.categoryCounts).map(([c, n]) => `${c}:${n}`).join(' ');
    if (cats) lines.push(`カテゴリ: ${cats}`);
    if (m.topChampions.length > 0) {
      lines.push(`登場チャンピオン: ${m.topChampions.map((t) => `${t.champion}×${t.count}`).join(' ')}`);
    }
    const seenContext = new Set();
    for (const e of m.important) {
      for (const c of e.contextBefore || []) {
        const key = `${c.timeLabel}|${c.translatedText}`;
        if (!seenContext.has(key)) {
          lines.push(`  > [${c.timeLabel}] ${c.translatedText}`);
          seenContext.add(key);
        }
      }
      lines.push(`[${e.timeLabel || e.timestamp || '--:--:--'}] [${e.score}点: ${(e.reasons || []).join(' ')}] ${e.translatedText || ''}`);
      seenContext.add(`${e.timeLabel}|${e.translatedText}`);
      for (const c of e.contextAfter || []) {
        const key = `${c.timeLabel}|${c.translatedText}`;
        if (!seenContext.has(key)) {
          lines.push(`  > [${c.timeLabel}] ${c.translatedText}`);
          seenContext.add(key);
        }
      }
    }
    blocks.push(lines.join('\n'));
  }
  return blocks.join('\n\n');
}
