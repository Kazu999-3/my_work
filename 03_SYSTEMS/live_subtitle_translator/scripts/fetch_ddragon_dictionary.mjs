#!/usr/bin/env node
/**
 * DDragon から全チャンピオン名・スキル名（P/Q/W/E/R）を取得し、
 * data/lol_dictionary.json に初期辞書としてマージするスクリプト。
 *
 * 使い方:
 *   node scripts/fetch_ddragon_dictionary.mjs
 */

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DEFAULT_ALIAS_MAP,
  createDictionaryEntry,
  loadDictionaryData,
  saveDictionaryData,
} from '../dictionary.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DICT_PATH = path.resolve(__dirname, '../data/lol_dictionary.json');
const DDRAGON_BASE = 'https://ddragon.leagueoflegends.com';

async function fetchJson(url) {
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`DDragon fetch failed (${res.status}): ${url}`);
  }
  return res.json();
}

export async function generateDdragonDictionary(dictPath = DICT_PATH) {
  const versions = await fetchJson(`${DDRAGON_BASE}/api/versions.json`);
  const latestVersion = versions[0];
  if (!latestVersion) {
    throw new Error('DDragon versions.json が空です');
  }

  const [jaData, enData] = await Promise.all([
    fetchJson(`${DDRAGON_BASE}/cdn/${latestVersion}/data/ja_JP/championFull.json`),
    fetchJson(`${DDRAGON_BASE}/cdn/${latestVersion}/data/en_US/championFull.json`),
  ]);

  let current;
  try {
    current = await loadDictionaryData(dictPath);
  } catch {
    current = {
      version: 1,
      updatedAt: new Date().toISOString(),
      aliases: { ...DEFAULT_ALIAS_MAP },
      entries: [],
    };
  }

  const entryMap = new Map();
  for (const entry of current.entries) {
    if (entry && entry.term) {
      entryMap.set(entry.term.toLowerCase(), entry);
    }
  }

  const aliases = { ...DEFAULT_ALIAS_MAP, ...current.aliases };
  let addedCount = 0;

  const upsertIfMissing = (term, translation, category, note) => {
    if (!term || !translation) return;
    const key = term.toLowerCase();
    if (!entryMap.has(key)) {
      entryMap.set(
        key,
        createDictionaryEntry(term, translation, {
          verified: false,
          category,
          note,
        }),
      );
      addedCount += 1;
    }
  };

  const jaChamps = jaData?.data || {};
  const enChamps = enData?.data || {};

  for (const champId of Object.keys(jaChamps)) {
    const ja = jaChamps[champId];
    const en = enChamps[champId];
    const jaName = ja?.name;
    const enName = en?.name || champId;

    if (jaName) {
      upsertIfMissing(champId, jaName, 'champion', `DDragon ${latestVersion}`);
      if (enName && enName !== champId) {
        upsertIfMissing(enName, jaName, 'champion', `DDragon ${latestVersion}`);
      }
      if (!aliases[jaName]) {
        aliases[jaName] = jaName;
      }
    }

    // Passive
    if (en?.passive?.name && ja?.passive?.name) {
      upsertIfMissing(
        en.passive.name,
        `${ja.passive.name} (${jaName}P)`,
        'skill',
        `DDragon ${latestVersion} Passive`,
      );
    }

    // Q / W / E / R
    const keys = ['Q', 'W', 'E', 'R'];
    const enSpells = Array.isArray(en?.spells) ? en.spells : [];
    const jaSpells = Array.isArray(ja?.spells) ? ja.spells : [];
    for (let i = 0; i < Math.min(enSpells.length, jaSpells.length, 4); i += 1) {
      const enSpellName = enSpells[i]?.name;
      const jaSpellName = jaSpells[i]?.name;
      if (enSpellName && jaSpellName) {
        upsertIfMissing(
          enSpellName,
          `${jaSpellName} (${jaName}${keys[i]})`,
          'skill',
          `DDragon ${latestVersion} ${keys[i]}`,
        );
      }
    }
  }

  const saved = await saveDictionaryData(dictPath, {
    version: current.version || 1,
    aliases,
    entries: Array.from(entryMap.values()),
  });

  return {
    ddragonVersion: latestVersion,
    totalEntries: saved.entries.length,
    addedCount,
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  generateDdragonDictionary()
    .then((result) => {
      console.log(
        `[DDragon辞書生成完了] version=${result.ddragonVersion} 追加=${result.addedCount}件 合計=${result.totalEntries}件`,
      );
    })
    .catch((err) => {
      console.error('[DDragon辞書生成エラー]', err);
      process.exitCode = 1;
    });
}
