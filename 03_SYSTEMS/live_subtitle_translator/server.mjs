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
  filterImportantSubtitles,
  formatSubtitlesAsText,
} from './importantSubtitleFilter.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DICT_PATH = path.resolve(__dirname, 'data/lol_dictionary.json');
const LOGS_PATH = path.resolve(__dirname, 'data/unknown_logs.json');
const SUBTITLE_LOGS_PATH = path.resolve(__dirname, 'data/subtitle_logs.json');
const INDEX_HTML_PATH = path.resolve(__dirname, 'public/index.html');
const OBS_HTML_PATH = path.resolve(__dirname, 'public/obs.html');
const PORT = Number(process.env.PORT || 3456);

async function loadUnknownLogs() {
  try {
    const raw = await readFile(LOGS_PATH, 'utf-8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

async function saveUnknownLogs(logs) {
  await writeFile(LOGS_PATH, `${JSON.stringify(logs, null, 2)}\n`, 'utf-8');
}

async function loadSubtitleLogs() {
  try {
    const raw = await readFile(SUBTITLE_LOGS_PATH, 'utf-8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

async function saveSubtitleLogs(logs) {
  await writeFile(SUBTITLE_LOGS_PATH, `${JSON.stringify(logs, null, 2)}\n`, 'utf-8');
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
        const remainingLogs = logs.filter((l) => !approvedSet.has(String(l.term || '').trim().toLowerCase()));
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
        const logs = Array.isArray(body.logs) ? body.logs : await loadUnknownLogs();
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
          logEntry = {
            id: `${now.getTime()}-${Math.random().toString(36).slice(2, 8)}`,
            timestamp: now.toISOString(),
            timeLabel: formatTimeLabel(now),
            originalText: text,
            normalizedText: result.normalizedText,
            translatedText: result.translatedText,
            isImportant: classification.isImportant,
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
        const logs = await loadSubtitleLogs();
        const items = importantOnly ? filterImportantSubtitles(logs) : logs;
        const importantCount = filterImportantSubtitles(logs).length;
        sendJson(res, 200, {
          items,
          totalCount: logs.length,
          importantCount,
        });
        return;
      }

      if (req.method === 'GET' && pathname === '/api/subtitles/export') {
        const importantOnly = url.searchParams.get('importantOnly') !== 'false';
        const logs = await loadSubtitleLogs();
        const targetLogs = importantOnly ? filterImportantSubtitles(logs) : logs;
        const textBody = formatSubtitlesAsText(targetLogs);
        const filename = importantOnly ? 'important_subtitles.txt' : 'all_subtitles.txt';
        res.writeHead(200, {
          'Content-Type': 'text/plain; charset=utf-8',
          'Content-Disposition': `attachment; filename="${filename}"`,
        });
        res.end(textBody);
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
