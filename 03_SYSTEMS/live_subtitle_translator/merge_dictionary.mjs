// ローカル辞書(登録済み)と最新辞書を統合する。同じtermはローカル優先。
import { readFileSync, writeFileSync } from 'node:fs';
const [localPath, latestPath, outPath] = process.argv.slice(2);
const local = JSON.parse(readFileSync(localPath, 'utf-8'));
const latest = JSON.parse(readFileSync(latestPath, 'utf-8'));
const byTerm = new Map();
for (const e of latest.entries || []) byTerm.set(String(e.term).toLowerCase(), e);
for (const e of local.entries || []) byTerm.set(String(e.term).toLowerCase(), e);
const merged = { ...latest, entries: [...byTerm.values()], aliases: { ...(latest.aliases || {}), ...(local.aliases || {}) } };
writeFileSync(outPath, JSON.stringify(merged, null, 2) + '\n', 'utf-8');
console.log(`dictionary merged: ${merged.entries.length} entries`);
