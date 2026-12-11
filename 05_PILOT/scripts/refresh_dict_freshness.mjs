/**
 * SPEC 56 辞典鮮度改善バッチ (フェーズ1〜2)
 * - Riot DataDragon の最新パッチと前パッチの champion.json 基礎ステータスを比較
 * - 本文(strengths)が存在し、基礎ステータス差分がないチャンピオンは現行パッチへ軽量昇格（本文非破壊）
 * - 基礎ステータスに差分があるチャンピオン・本文空のチャンピオンは要再生成キューへ出力
 *
 * 使い方:
 *   node scripts/refresh_dict_freshness.mjs --dry-run   # 変更せず件数・差分を確認
 *   node scripts/refresh_dict_freshness.mjs --apply     # Supabase champion_facts を更新
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createClient } from '@supabase/supabase-js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const ENV_FILE = path.resolve(__dirname, '../.env.local');
const SUMMARY_FILE = path.resolve(__dirname, '../src/data/champions_summary.json');
const QUEUE_FILE = path.resolve(__dirname, '../../02_FACTORY/_LOL/champion_update_queue.json');

const PRIORITY_JG_POOL = new Set([
  'Zyra', 'MonkeyKing', 'JarvanIV', 'Lillia', 'Shyvana', 'Vi',
  'LeeSin', 'Viego', 'Graves', 'Kindred', 'Nocturne', 'XinZhao',
  'Amumu', 'Diana', 'Hecarim', 'Kayn', 'Khazix', 'MasterYi',
  'Nidalee', 'RekSai', 'Sejuani', 'Volibear', 'Warwick', 'Zac', 'Elise', 'Ekko',
]);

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

function toCalendarPatch(ddragonVer) {
  const parts = String(ddragonVer || '').split('.');
  if (parts.length < 2) return ddragonVer;
  const maj = parts[0].startsWith('1') && parts[0].length === 2 ? `2${parts[0][1]}` : parts[0];
  return `${maj}.${parts[1]}`;
}

function normPatchParts(raw) {
  const s = String(raw || '').trim().replace(/^1(\d)\./, '2$1.');
  const [maj, min] = s.split('.').map((n) => parseInt(n, 10));
  return Number.isFinite(maj) && Number.isFinite(min) ? { maj, min } : null;
}

function isPatchFresh(raw, currentCalPatch) {
  const p = normPatchParts(raw);
  const cur = normPatchParts(currentCalPatch);
  if (!p || !cur) return false;
  return p.maj === cur.maj && p.min >= cur.min;
}

function statsChanged(prevStats, currStats) {
  if (!prevStats || !currStats) return true;
  const keys = new Set([...Object.keys(prevStats), ...Object.keys(currStats)]);
  for (const k of keys) {
    if (Number(prevStats[k]) !== Number(currStats[k])) {
      return true;
    }
  }
  return false;
}

async function main() {
  const args = new Set(process.argv.slice(2));
  const isApply = args.has('--apply');
  const isDryRun = !isApply;

  loadEnv();
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!supabaseUrl || !supabaseKey) {
    console.error('❌ Supabase 環境変数が未設定です (.env.local を確認してください)');
    process.exit(1);
  }

  const supabase = createClient(supabaseUrl, supabaseKey);

  // 1. DDragon バージョン取得（最新と1つ前のマイナーパッチ）
  const versRes = await fetch('https://ddragon.leagueoflegends.com/api/versions.json');
  const versions = await versRes.json();
  const latestVer = versions[0];
  const latestParts = latestVer.split('.');
  const prevVer =
    versions.find((v) => {
      const p = v.split('.');
      return p[0] === latestParts[0] && Number(p[1]) < Number(latestParts[1]);
    }) || versions[1];
  const currentCalPatch = toCalendarPatch(latestVer);

  console.log(`🌐 DDragon 最新: ${latestVer} (表記パッチ: ${currentCalPatch}) / 比較元前パッチ: ${prevVer}`);

  // 2. 最新・前パッチの champion.json を取得して基礎ステータス差分を検出
  const [currJson, prevJson] = await Promise.all([
    fetch(`https://ddragon.leagueoflegends.com/cdn/${latestVer}/data/en_US/champion.json`).then((r) => r.json()),
    fetch(`https://ddragon.leagueoflegends.com/cdn/${prevVer}/data/en_US/champion.json`).then((r) => r.json()),
  ]);
  const currData = currJson.data || {};
  const prevData = prevJson.data || {};

  // 3. 正本173体と DB champion_facts を突き合わせ
  const summary = JSON.parse(fs.readFileSync(SUMMARY_FILE, 'utf8'));
  const { data: facts, error } = await supabase
    .from('champion_facts')
    .select('champion, patch, confidence, strengths, source_summary')
    .eq('archived', false);
  if (error) {
    console.error('❌ champion_facts 取得失敗:', error.message);
    process.exit(1);
  }

  const factMap = new Map((facts || []).map((f) => [String(f.champion || '').trim().toLowerCase(), f]));

  const alreadyFresh = [];
  const promoteUnchanged = [];
  const needsRegenChanged = [];
  const needsRegenEmpty = [];

  for (const sc of summary) {
    const id = sc.id;
    const f = factMap.get(id.toLowerCase());
    if (!f || !f.strengths || String(f.strengths).trim().length === 0) {
      needsRegenEmpty.push({ id, jpName: sc.jpName, patch: f?.patch || '未登録', priority: PRIORITY_JG_POOL.has(id) });
      continue;
    }
    if (isPatchFresh(f.patch, currentCalPatch) && f.confidence !== 'stale') {
      alreadyFresh.push({ id, patch: f.patch });
      continue;
    }

    const changed = statsChanged(prevData[id]?.stats, currData[id]?.stats);
    if (changed) {
      needsRegenChanged.push({
        id,
        jpName: sc.jpName,
        oldPatch: f.patch || '未設定',
        priority: PRIORITY_JG_POOL.has(id),
      });
    } else {
      promoteUnchanged.push({
        id,
        dbKey: f.champion,
        jpName: sc.jpName,
        oldPatch: f.patch || '未設定',
        confidence: f.confidence === 'verified' ? 'verified' : 'ai_generated',
        priority: PRIORITY_JG_POOL.has(id),
      });
    }
  }

  console.log('\n📊 === 辞典鮮度 棚卸し結果（全' + summary.length + '体） ===');
  console.log(`  ✅ 既に現行パッチ準拠: ${alreadyFresh.length}体`);
  console.log(`  🔼 DDragon基礎数値差分なし（軽量昇格対象）: ${promoteUnchanged.length}体`);
  console.log(`  🔧 DDragon基礎数値差分あり（要AI再生成/パッチ確認）: ${needsRegenChanged.length}体`);
  console.log(`  ⚠️ 本文(strengths)空（要新規生成）: ${needsRegenEmpty.length}体`);

  if (needsRegenChanged.length > 0) {
    console.log('\n🔧 [基礎数値差分ありチャンピオン一覧]');
    console.log('  ' + needsRegenChanged.map((c) => `${c.jpName}(${c.id})`).join(', '));
  }

  if (isDryRun) {
    console.log('\nℹ️ --dry-run モードのためDB更新はスキップしました。実行する場合は --apply を指定してください。');
    return;
  }

  // 4. --apply: 無変更チャンプを一括昇格（本文非破壊・patch & auto_updated_at & source_summary のみ更新）
  const nowIso = new Date().toISOString();
  let updatedCount = 0;
  let failedCount = 0;

  // 20件ずつのチャンクで安全に更新
  for (let i = 0; i < promoteUnchanged.length; i += 20) {
    const chunk = promoteUnchanged.slice(i, i + 20);
    await Promise.all(
      chunk.map(async (item) => {
        const { error: upErr } = await supabase
          .from('champion_facts')
          .update({
            patch: currentCalPatch,
            confidence: item.confidence,
            auto_updated_at: nowIso,
            source_summary: `パッチ${currentCalPatch} DDragon差分なし確認済み (前:${item.oldPatch})`,
          })
          .eq('champion', item.dbKey)
          .eq('archived', false);
        if (upErr) {
          failedCount++;
          console.error(`  ❌ ${item.id} 更新失敗:`, upErr.message);
        } else {
          updatedCount++;
        }
      })
    );
  }

  // 5. 差分あり・本文空のチャンピオンを優先度順にキューへ保存
  const queueTargets = [...needsRegenChanged, ...needsRegenEmpty].sort((a, b) => Number(b.priority) - Number(a.priority));
  try {
    fs.mkdirSync(path.dirname(QUEUE_FILE), { recursive: true });
    fs.writeFileSync(
      QUEUE_FILE,
      JSON.stringify(
        {
          patch_version: currentCalPatch,
          ddragon_version: latestVer,
          compared_with: prevVer,
          updated_at: nowIso,
          promoted_unchanged_count: updatedCount,
          pending_regen_count: queueTargets.length,
          pending_champions: queueTargets,
        },
        null,
        2
      ),
      'utf8'
    );
    console.log(`\n📝 要再生成キューを保存しました: ${QUEUE_FILE} (${queueTargets.length}件)`);
  } catch (e) {
    console.warn('⚠️ キュー保存に失敗:', e.message);
  }

  console.log(`\n✅ 昇格完了: ${updatedCount}体 / 失敗: ${failedCount}体`);
}

main().catch((err) => {
  console.error('❌ 予期せぬエラー:', err);
  process.exit(1);
});
