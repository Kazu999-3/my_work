#!/usr/bin/env node
/**
 * LoL ライブ字幕翻訳システム — 統合サーバー（字幕表示 + 辞書3択確認 + 未知語一括承認 + エイリアス自動学習）
 * 起動コマンド1つでサーバー起動＋ブラウザで字幕表示ページを自動で開く。
 */

import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readFile, writeFile } from 'node:fs/promises';
import { exec } from 'node:child_process';
import {
  createDictionaryEntry,
  markEntryVerified,
  updateDictionaryEntry,
  deleteDictionaryEntry,
  getVerificationStats,
  loadDictionaryData,
  saveDictionaryData,
  learnAliasesFromLogs,
} from './dictionary.mjs';
import { createSubtitleTranslator } from './translator.mjs';
import { suggestDictionaryCandidates } from './unknownLogAnalyzer.mjs';
import {
  classifyImportantSubtitle,
} from './importantSubtitleFilter.mjs';
import { parseSubtitleJsonl, mergeUnknownLogs } from './extensionLogBridge.mjs';
import {
  buildDictionaryIndex,
  scoreSubtitle,
  annotateLogs,
  segmentMatches,
  buildPilotKnowledgeExport,
  formatMatchesAsText,
  buildAiDigestPayload,
  segmentTimeChunks,
  buildChunkedAiDigestPayload,
} from './knowledgeCollector.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DICT_PATH = path.resolve(__dirname, 'data/lol_dictionary.json');
const LOGS_PATH = path.resolve(__dirname, 'data/unknown_logs.json');
const SUBTITLE_LOGS_PATH = path.resolve(__dirname, 'data/subtitle_logs.json');
const PILOT_FOCUS_PATH = path.resolve(__dirname, 'data/pilot_focus.json');
const CHUNK_PROGRESS_PATH = path.resolve(__dirname, 'data/chunk_progress.json');
// Chrome拡張+Pythonサーバー(server.py)が同じフォルダに書く実ログ
const EXT_UNKNOWN_PATH = path.resolve(__dirname, 'unknown_terms.jsonl');
const EXT_SUBTITLE_PATH = path.resolve(__dirname, 'subtitle_logs.jsonl');
const INDEX_HTML_PATH = path.resolve(__dirname, 'public/index.html');
const OBS_HTML_PATH = path.resolve(__dirname, 'public/obs.html');
const PORT = Number(process.env.PORT || 3456);

async function loadUnknownLogs() {
  let savedLogs = [];
  let extRaw = '';
  try {
    const parsed = JSON.parse(await readFile(LOGS_PATH, 'utf-8'));
    if (Array.isArray(parsed)) savedLogs = parsed;
  } catch { /* なし */ }
  try {
    extRaw = await readFile(EXT_UNKNOWN_PATH, 'utf-8');
  } catch { /* 拡張ログなし */ }
  return mergeUnknownLogs(savedLogs, extRaw);
}

async function saveUnknownLogs(logs) {
  await writeFile(LOGS_PATH, `${JSON.stringify(logs, null, 2)}\n`, 'utf-8');
}

async function loadSubtitleLogs() {
  let logs = [];
  try {
    const parsed = JSON.parse(await readFile(SUBTITLE_LOGS_PATH, 'utf-8'));
    if (Array.isArray(parsed)) logs = parsed;
  } catch { /* なし */ }
  try {
    logs = logs.concat(parseSubtitleJsonl(await readFile(EXT_SUBTITLE_PATH, 'utf-8')));
  } catch { /* 拡張ログなし */ }
  // 過去分: unknown_terms.jsonl にも字幕(en/ja)が残っているのでナレッジ源に使う
  try {
    const past = parseSubtitleJsonl(await readFile(EXT_UNKNOWN_PATH, 'utf-8'));
    const seen = new Set(logs.map((l) => `${l.timestamp}|${l.originalText}`));
    logs = logs.concat(past.filter((l) => !seen.has(`${l.timestamp}|${l.originalText}`)));
    logs.sort((a, b) => String(a.timestamp).localeCompare(String(b.timestamp)));
  } catch { /* なし */ }
  return logs;
}

async function loadPilotFocus() {
  try {
    const raw = await readFile(PILOT_FOCUS_PATH, 'utf-8');
    const parsed = JSON.parse(raw);
    return {
      focusChampions: Array.isArray(parsed?.focusChampions) ? parsed.focusChampions : [],
    };
  } catch {
    return { focusChampions: [] };
  }
}

async function saveSubtitleLogs(logs) {
  await writeFile(SUBTITLE_LOGS_PATH, `${JSON.stringify(logs, null, 2)}\n`, 'utf-8');
}

async function loadChunkProgress() {
  try {
    const parsed = JSON.parse(await readFile(CHUNK_PROGRESS_PATH, 'utf-8'));
    return {
      processedChunkIds: Array.isArray(parsed?.processedChunkIds) ? parsed.processedChunkIds : [],
      updatedAt: parsed?.updatedAt || null,
    };
  } catch {
    return { processedChunkIds: [], updatedAt: null };
  }
}

async function saveChunkProgress(state) {
  await writeFile(CHUNK_PROGRESS_PATH, `${JSON.stringify(state, null, 2)}\n`, 'utf-8');
}

function formatTimeLabel(date) {
  return date.toTimeString().slice(0, 8);
}

function sendJson(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(data));
}

async function readJsonBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const raw = Buffer.concat(chunks).toString('utf-8');
  return raw ? JSON.parse(raw) : {};
}

function openBrowser(url) {
  if (process.argv.includes('--no-open') || process.env.NO_OPEN === '1') return;
  const cmd =
    process.platform === 'win32'
      ? `cmd /c start "" "${url}"`
      : process.platform === 'darwin'
        ? `open "${url}"`
        : `xdg-open "${url}"`;
  exec(cmd, () => {});
}

export function createAppServer() {
  return http.createServer(async (req, res) => {
    const url = new URL(req.url || '/', `http://127.0.0.1:${PORT}`);
    const pathname = url.pathname;

    try {
      if (req.method === 'GET' && pathname === '/') {
        const html = await readFile(INDEX_HTML_PATH, 'utf-8');
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(html);
        return;
      }

      if (req.method === 'GET' && pathname === '/obs') {
        const html = await readFile(OBS_HTML_PATH, 'utf-8');
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(html);
        return;
      }

      if (req.method === 'GET' && pathname === '/api/dictionary') {
        const data = await loadDictionaryData(DICT_PATH);
        const stats = getVerificationStats(data.entries);
        sendJson(res, 200, { ...data, stats });
        return;
      }

      if (req.method === 'POST' && pathname === '/api/dictionary/review') {
        const body = await readJsonBody(req);
        const { action, term, translation, category, note } = body;
        if (!term || !['verify', 'update', 'delete'].includes(action)) {
          sendJson(res, 400, { error: 'action (verify|update|delete) と term が必須です' });
          return;
        }
        const data = await loadDictionaryData(DICT_PATH);
        let nextEntries = data.entries;
        if (action === 'verify') {
          nextEntries = markEntryVerified(data.entries, term, true);
        } else if (action === 'update') {
          nextEntries = updateDictionaryEntry(data.entries, term, {
            translation,
            category,
            note,
            verified: true,
          });
        } else if (action === 'delete') {
          nextEntries = deleteDictionaryEntry(data.entries, term);
        }
        const saved = await saveDictionaryData(DICT_PATH, { ...data, entries: nextEntries });
        sendJson(res, 200, { ...saved, stats: getVerificationStats(saved.entries) });
        return;
      }

      if (req.method === 'GET' && pathname === '/api/candidates') {
        const [data, logs] = await Promise.all([loadDictionaryData(DICT_PATH), loadUnknownLogs()]);
        const candidates = suggestDictionaryCandidates(logs, data.entries, { minCount: 1, limit: 50 });
        sendJson(res, 200, { candidates, totalLogs: logs.length });
        return;
      }

      if (req.method === 'POST' && pathname === '/api/candidates/approve') {
        const body = await readJsonBody(req);
        const items = Array.isArray(body.items) ? body.items : [];
        if (items.length === 0) {
          sendJson(res, 400, { error: '承認対象の items が空です' });
          return;
        }
        const data = await loadDictionaryData(DICT_PATH);
        const existingTerms = new Set(data.entries.map((e) => e.term.toLowerCase()));
        const added = [];
        const nextEntries = [...data.entries];

        for (const item of items) {
          if (!item?.term || !item?.translation) continue;
          if (existingTerms.has(item.term.toLowerCase())) continue;
          const entry = createDictionaryEntry(item.term.trim(), item.translation.trim(), {
            verified: true,
            category: item.category || 'lol',
            note: item.note || '未知語候補から一括承認',
          });
          nextEntries.push(entry);
          existingTerms.add(entry.term.toLowerCase());
          added.push(entry);
        }

        const saved = await saveDictionaryData(DICT_PATH, { ...data, entries: nextEntries });
        const approvedSet = new Set(added.map((e) => e.term.toLowerCase()));
        const logs = await loadUnknownLogs();
        const remainingLogs = logs.filter((l) => l.reason !== 'extension' && !approvedSet.has(String(l.term || '').trim().toLowerCase()));
        await saveUnknownLogs(remainingLogs);

        sendJson(res, 200, {
          addedCount: added.length,
          stats: getVerificationStats(saved.entries),
        });
        return;
      }

      if (req.method === 'POST' && pathname === '/api/aliases/learn') {
        const body = await readJsonBody(req);
        const data = await loadDictionaryData(DICT_PATH);
        const logs = (Array.isArray(body.logs) ? body.logs : await loadUnknownLogs()).filter((l) => !isStopword(l.term || ''));
        const result = learnAliasesFromLogs(logs, data.entries, data.aliases);
        if (result.added.length > 0) {
          await saveDictionaryData(DICT_PATH, { ...data, aliases: result.aliasMap });
        }
        sendJson(res, 200, { added: result.added, totalAliases: Object.keys(result.aliasMap).length });
        return;
      }

      if (req.method === 'POST' && pathname === '/api/translate') {
        const body = await readJsonBody(req);
        const text = typeof body.text === 'string' ? body.text : '';
        const data = await loadDictionaryData(DICT_PATH);
        const translator = createSubtitleTranslator({
          lolDict: data.entries,
          aliasMap: data.aliases,
        });
        const result = await translator.translateLine(text);

        let logEntry = null;
        if (result.translatedText && result.translatedText.trim()) {
          const now = new Date();
          const classification = classifyImportantSubtitle(result.translatedText);
          const dictIndex = buildDictionaryIndex(data.entries);
          const pilot = await loadPilotFocus();
          const scored = scoreSubtitle(
            {
              translatedText: result.translatedText,
              originalText: text,
              matchedCategories: classification.matchedCategories,
            },
            dictIndex,
            pilot,
          );
          logEntry = {
            id: `${now.getTime()}-${Math.random().toString(36).slice(2, 8)}`,
            timestamp: now.toISOString(),
            timeLabel: formatTimeLabel(now),
            originalText: text,
            normalizedText: result.normalizedText,
            translatedText: result.translatedText,
            isImportant: scored.isImportant,
            score: scored.score,
            reasons: scored.reasons,
            champions: scored.champions,
            skills: scored.skills,
            focusHits: scored.focusHits,
            matchedKeywords: classification.matchedKeywords,
            matchedCategories: classification.matchedCategories,
          };
          const logs = await loadSubtitleLogs();
          logs.push(logEntry);
          await saveSubtitleLogs(logs);
        }

        sendJson(res, 200, { ...result, logEntry });
        return;
      }

      if (req.method === 'GET' && pathname === '/api/subtitles') {
        const importantOnly = url.searchParams.get('importantOnly') === 'true';
        const [logs, data, pilot] = await Promise.all([
          loadSubtitleLogs(),
          loadDictionaryData(DICT_PATH),
          loadPilotFocus(),
        ]);
        const dictIndex = buildDictionaryIndex(data.entries);
        const annotated = annotateLogs(logs, {
          dictIndex,
          pilot,
          classifyFn: classifyImportantSubtitle,
        });
        const importantList = annotated.filter((e) => e.isImportant);
        const items = importantOnly ? importantList : annotated;
        sendJson(res, 200, {
          items,
          totalCount: annotated.length,
          importantCount: importantList.length,
        });
        return;
      }

      if (req.method === 'GET' && pathname === '/api/subtitles/export') {
        const [logs, data, pilot] = await Promise.all([
          loadSubtitleLogs(),
          loadDictionaryData(DICT_PATH),
          loadPilotFocus(),
        ]);
        const dictIndex = buildDictionaryIndex(data.entries);
        const annotated = annotateLogs(logs, {
          dictIndex,
          pilot,
          classifyFn: classifyImportantSubtitle,
        });
        const matches = segmentMatches(annotated);
        const textBody = formatMatchesAsText(matches);
        res.writeHead(200, {
          'Content-Type': 'text/plain; charset=utf-8',
          'Content-Disposition': 'attachment; filename="important_subtitles.txt"',
        });
        res.end(textBody);
        return;
      }

      if (req.method === 'GET' && pathname === '/api/subtitles/pilot-export') {
        const [logs, data, pilot] = await Promise.all([
          loadSubtitleLogs(),
          loadDictionaryData(DICT_PATH),
          loadPilotFocus(),
        ]);
        const dictIndex = buildDictionaryIndex(data.entries);
        const annotated = annotateLogs(logs, {
          dictIndex,
          pilot,
          classifyFn: classifyImportantSubtitle,
        });
        const matches = segmentMatches(annotated);
        const payload = buildPilotKnowledgeExport(matches);
        res.writeHead(200, {
          'Content-Type': 'application/json; charset=utf-8',
          'Content-Disposition': 'attachment; filename="pilot_knowledge.json"',
        });
        res.end(`${JSON.stringify(payload, null, 2)}\n`);
        return;
      }

      if (req.method === 'GET' && pathname === '/api/subtitles/ai-digest') {
        const mode = url.searchParams.get('mode') || 'match';
        const chunkMinutes = Number(url.searchParams.get('chunkMinutes') || 30);
        const includeProcessed = url.searchParams.get('includeProcessed') === '1';

        const [logs, data, pilot, progress] = await Promise.all([
          loadSubtitleLogs(),
          loadDictionaryData(DICT_PATH),
          loadPilotFocus(),
          loadChunkProgress(),
        ]);
        const dictIndex = buildDictionaryIndex(data.entries);
        const annotated = annotateLogs(logs, {
          dictIndex,
          pilot,
          classifyFn: classifyImportantSubtitle,
        });

        if (mode === 'chunked' || url.searchParams.has('chunkMinutes')) {
          const chunks = segmentTimeChunks(annotated, {
            chunkMinutes,
            processedChunkIds: progress.processedChunkIds,
          });
          const payload = buildChunkedAiDigestPayload(chunks, { includeProcessed });
          sendJson(res, 200, payload);
          return;
        }

        const matches = segmentMatches(annotated);
        const payload = buildAiDigestPayload(matches);
        sendJson(res, 200, payload);
        return;
      }

      if (req.method === 'POST' && pathname === '/api/subtitles/chunks/mark-processed') {
        const body = await readJsonBody(req);
        const incoming = Array.isArray(body?.chunkIds)
          ? body.chunkIds
          : body?.chunkId
            ? [body.chunkId]
            : [];
        const progress = await loadChunkProgress();
        const merged = [...new Set([...progress.processedChunkIds, ...incoming.map(String)])];
        const nextState = { processedChunkIds: merged, updatedAt: new Date().toISOString() };
        await saveChunkProgress(nextState);
        sendJson(res, 200, nextState);
        return;
      }

      if (req.method === 'DELETE' && pathname === '/api/subtitles/chunks/progress') {
        const nextState = { processedChunkIds: [], updatedAt: new Date().toISOString() };
        await saveChunkProgress(nextState);
        sendJson(res, 200, nextState);
        return;
      }

      if (req.method === 'DELETE' && pathname === '/api/subtitles') {
        await saveSubtitleLogs([]);
        sendJson(res, 200, { cleared: true });
        return;
      }

      sendJson(res, 404, { error: 'Not Found' });
    } catch (err) {
      sendJson(res, 500, { error: err instanceof Error ? err.message : String(err) });
    }
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const server = createAppServer();
  server.listen(PORT, '127.0.0.1', () => {
    const url = `http://127.0.0.1:${PORT}`;
    console.log(`[LoL字幕翻訳サーバー起動] ${url}`);
    openBrowser(url);
  });
}
