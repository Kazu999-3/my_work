/**
 * SPEC 56 辞典鮮度改善バッチ (要再生成キュー消化スクリプト)
 * champion_update_queue.json に残っているチャンピオン（基礎数値差分あり・本文空）を
 * Riot DataDragon 16.24.1 の最新スキル・基礎ステータス差分と Gemini API で更新し、
 * Supabase champion_facts を現行パッチ準拠へ昇格させる。
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createClient } from '@supabase/supabase-js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const ENV_FILE = path.resolve(__dirname, '../.env.local');
const QUEUE_FILE = path.resolve(__dirname, '../../02_FACTORY/_LOL/champion_update_queue.json');

function loadEnv() {
  if (!fs.existsSync(ENV_FILE)) return;
  const raw = fs.readFileSync(ENV_FILE, 'utf8');
  for (const line of raw.split('\n')) {
    const m = line.match(/^([^#=]+)=(.*)$/);
    if (m) {
      const k = m[1].trim();
      const v = m[2].trim().replace(/^["']|["']$/g, '');
      if (!process.env[k]) process.env[k] = v;
    }
  }
}

async function callGemini(prompt, apiKey) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${apiKey}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: {
        responseMimeType: 'application/json',
        temperature: 0.3,
      },
    }),
  });
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Gemini API HTTP ${res.status}: ${errText.slice(0, 200)}`);
  }
  const data = await res.json();
  const text = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
  return JSON.parse(text);
}

function summarizeStatDiffs(prevStats, currStats) {
  if (!prevStats || !currStats) return '新規追加または前パッチ比較対象なし';
  const diffs = [];
  for (const k of Object.keys(currStats)) {
    if (Number(prevStats[k]) !== Number(currStats[k])) {
      diffs.push(`${k}: ${prevStats[k]} → ${currStats[k]}`);
    }
  }
  return diffs.length > 0 ? diffs.join(', ') : '基礎ステータス差分なし';
}

async function main() {
  loadEnv();
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const geminiKey = process.env.GEMINI_API_KEY;

  if (!supabaseUrl || !supabaseKey || !geminiKey) {
    console.error('❌ 環境変数不足 (NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY / GEMINI_API_KEY)');
    process.exit(1);
  }

  const supabase = createClient(supabaseUrl, supabaseKey);
  const queue = JSON.parse(fs.readFileSync(QUEUE_FILE, 'utf8'));
  const targets = queue.pending_champions || [];
  const latestVer = queue.ddragon_version || '16.24.1';
  const prevVer = queue.compared_with || '16.23.1';
  const currentCalPatch = queue.patch_version || '26.24';

  if (targets.length === 0) {
    console.log('✅ 要再生成キューは空です。');
    return;
  }

  console.log(`🚀 要再生成キュー消化開始: ${targets.length}体 (パッチ ${currentCalPatch} / DDragon ${latestVer})`);

  const [currListJson, prevListJson] = await Promise.all([
    fetch(`https://ddragon.leagueoflegends.com/cdn/${latestVer}/data/en_US/champion.json`).then((r) => r.json()),
    fetch(`https://ddragon.leagueoflegends.com/cdn/${prevVer}/data/en_US/champion.json`).then((r) => r.json()),
  ]);

  const nowIso = new Date().toISOString();
  let success = 0;
  const remaining = [];

  for (const t of targets) {
    const id = t.id;
    const jpName = t.jpName || id;
    console.log(`\n🔧 [${jpName} (${id})] DDragon詳細取得 & AI最新化中...`);
    try {
      const detailRes = await fetch(`https://ddragon.leagueoflegends.com/cdn/${latestVer}/data/ja_JP/champion/${id}.json`);
      const detailJson = await detailRes.json();
      const cData = detailJson?.data?.[id];
      if (!cData) throw new Error(`DDragon詳細データが見つかりません: ${id}`);

      const statDiff = summarizeStatDiffs(prevListJson?.data?.[id]?.stats, currListJson?.data?.[id]?.stats);
      const { data: existing } = await supabase
        .from('champion_facts')
        .select('*')
        .ilike('champion', id)
        .eq('archived', false)
        .maybeSingle();

      const skillSummary = [
        `P(${cData.passive?.name}): ${(cData.passive?.description || '').replace(/<[^>]+>/g, '')}`,
        ...(cData.spells || []).map((sp, idx) => `${['Q', 'W', 'E', 'R'][idx]}(${sp.name}): ${(sp.description || '').replace(/<[^>]+>/g, '')}`),
      ].join('\n');

      const prompt = `あなたはLeague of Legendsの専門コーチです。以下のRiot公式DDragon(${latestVer} / パッチ${currentCalPatch})の確定データをもとに、${jpName}(${id})の実戦向けチャンピオン辞典データを作成・更新してください。
英語のチャンピオン名・英語の見出しラベルは使わず、自然な日本語のみで記述してください。文頭に接続詞（「また、」「さらに、」等）を置かず、完全な文にしてください。

【基本情報】
- チャンピオン: ${jpName} (${id}) / ${cData.title}
- タグ: ${(cData.tags || []).join(', ')}
- パッチ${currentCalPatch}での基礎ステータス差分: ${statDiff}
- 公式スキル概要:
${skillSummary}

【既存データ（参考・空の場合は新規作成）】
- 強み: ${existing?.strengths || 'なし'}
- 弱み: ${existing?.weaknesses || 'なし'}
- パワースパイク: ${existing?.power_spikes || 'なし'}
- 立ち回り: ${existing?.strategy || 'なし'}

以下のJSONスキーマ厳守で返答してください:
{
  "strengths": "実戦での強み（2〜3文の簡潔な日本語）",
  "weaknesses": "実戦での弱み・隙（2〜3文の簡潔な日本語）",
  "power_spikes": "レベル・アイテムのパワースパイク（1〜2文の簡潔な日本語）",
  "strategy": "序盤〜集団戦の基本戦略（2〜3文の簡潔な日本語）",
  "counter_champions": "苦手な対面タイプや代表チャンピオン（日本語名で簡潔に）"
}`;

      const generated = await callGemini(prompt, geminiKey);
      const payload = {
        champion: existing?.champion || id,
        patch: currentCalPatch,
        confidence: 'ai_generated',
        archived: false,
        strengths: String(generated.strengths || '').trim(),
        weaknesses: String(generated.weaknesses || '').trim(),
        power_spikes: String(generated.power_spikes || '').trim(),
        strategy: String(generated.strategy || '').trim(),
        counter_champions: String(generated.counter_champions || existing?.counter_champions || '').trim(),
        auto_updated_at: nowIso,
        updated_at: nowIso,
        source_summary: `パッチ${currentCalPatch} DDragon公式仕様(${statDiff})反映済み`,
      };

      const { error: upErr } = await supabase
        .from('champion_facts')
        .upsert(payload, { onConflict: 'champion' });
      if (upErr) throw upErr;

      console.log(`  ✅ ${jpName}(${id}) をパッチ ${currentCalPatch} へ更新完了 (差分: ${statDiff})`);
      success++;
    } catch (e) {
      console.error(`  ❌ ${jpName}(${id}) 更新失敗:`, e.message);
      remaining.push(t);
    }
  }

  queue.updated_at = nowIso;
  queue.pending_regen_count = remaining.length;
  queue.pending_champions = remaining;
  fs.writeFileSync(QUEUE_FILE, JSON.stringify(queue, null, 2), 'utf8');
  console.log(`\n🎉 完了: 成功 ${success}体 / 残り ${remaining.length}体`);
}

main().catch((err) => {
  console.error('❌ 予期せぬエラー:', err);
  process.exit(1);
});
