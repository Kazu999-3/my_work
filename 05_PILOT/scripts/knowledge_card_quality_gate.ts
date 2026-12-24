/**
 * SPEC 62 Phase 3a-4: Knowledge Card 品質ゲート自動化バッチ。
 *
 * knowledge_cards 全件と knowledge_card_feedback 全件を読み、
 * - 評価ログ基準のカウント是正（ログinsert後のmetrics更新失敗によるずれ）
 * - 昇格（helpful根拠あり）/ 降格（miss率）の判定
 * - 評価ログ蓄積件数（閾値逆流調整の開始条件30件に届いたか）
 * を集計して変更案を表示する。既定 dry-run、書き込みは --apply 明示時のみ。
 * アーカイブ候補は報告のみで archived にはしない。
 *
 * 使い方:
 *   cd 05_PILOT && npx tsx scripts/knowledge_card_quality_gate.ts          # dry-run
 *   cd 05_PILOT && npx tsx scripts/knowledge_card_quality_gate.ts --apply  # 適用
 * 環境変数: NEXT_PUBLIC_SUPABASE_URL（または SUPABASE_URL）+ SUPABASE_SERVICE_ROLE_KEY
 * （.env.local があれば読む。anonキーではRLSで読めないためフォールバックしない）
 */
import fs from 'node:fs';
import path from 'node:path';
import { createClient } from '@supabase/supabase-js';
import {
  knowledgeCardFromRow,
  summarizeKnowledgeCardQuality,
  type KnowledgeCardRow,
  type KnowledgeFeedbackType,
} from '../src/lib/knowledgeCard';

const envPath = path.resolve(process.cwd(), '.env.local');
if (fs.existsSync(envPath)) {
  for (const line of fs.readFileSync(envPath, 'utf8').split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx !== -1) {
      const key = trimmed.slice(0, eqIdx).trim();
      const val = trimmed.slice(eqIdx + 1).trim().replace(/^[\"']|[\"']$/g, '');
      if (!process.env[key]) process.env[key] = val;
    }
  }
}

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL || '';
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || '';

async function fetchAll<T>(
  supabase: any,
  table: string,
  select: string,
  orderColumn: string
): Promise<T[]> {
  const rows: T[] = [];
  const pageSize = 500;
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await supabase
      .from(table)
      .select(select)
      .order(orderColumn, { ascending: true })
      .range(offset, offset + pageSize - 1);
    if (error) throw new Error(`${table} 取得失敗: ${error.message}`);
    const batch = (data ?? []) as T[];
    rows.push(...batch);
    if (batch.length < pageSize) break;
  }
  return rows;
}

async function main() {
  const apply = process.argv.includes('--apply');
  if (!supabaseUrl || !serviceKey) {
    console.error(
      'NEXT_PUBLIC_SUPABASE_URL と SUPABASE_SERVICE_ROLE_KEY が必要です（.env.local 可）。' +
        'anonキーでは knowledge_cards を読めないため実行しません。'
    );
    process.exit(1);
  }
  const supabase = createClient(supabaseUrl, serviceKey);

  const cardRows = await fetchAll<KnowledgeCardRow>(supabase, 'knowledge_cards', '*', 'id');
  const logRows = await fetchAll<{ card_id: string; feedback_type: string }>(
    supabase,
    'knowledge_card_feedback',
    'card_id, feedback_type',
    'id'
  );
  const cards = cardRows.map(knowledgeCardFromRow);
  const logs = logRows
    .filter((r) => ['helpful', 'miss', 'known'].includes(r.feedback_type))
    .map((r) => ({
      cardId: r.card_id,
      feedbackType: r.feedback_type as KnowledgeFeedbackType,
    }));

  const summary = summarizeKnowledgeCardQuality(cards, logs);
  console.log(`[${apply ? 'APPLY' : 'DRY-RUN'}] Knowledge Card 品質ゲート（SPEC 62）`);
  console.log(
    `カード ${summary.totalCards}件（active ${summary.statusCounts.active} / ` +
      `demoted ${summary.statusCounts.demoted} / archived ${summary.statusCounts.archived}）`
  );
  console.log(
    `評価ログ ${summary.feedbackLogTotal}件（helpful ${summary.feedbackLogCounts.helpfulCount} / ` +
      `miss ${summary.feedbackLogCounts.missCount} / known ${summary.feedbackLogCounts.knownCount}）` +
      ` / 閾値調整開始条件30件: ${summary.feedbackLogReady ? '到達' : '未到達（閾値は変更しない）'}`
  );
  console.log(
    `変更案 ${summary.changes.length}件 / カウントずれ説明不能 ${summary.driftUnexplainedCount}件 / ` +
      `アーカイブ候補（報告のみ） ${summary.archiveCandidateCount}件`
  );
  for (const change of summary.changes) {
    const m = change.result.nextMetrics;
    console.log(
      `- ${change.cardId}: ${change.fromStatus} -> ${change.result.nextStatus}` +
        ` helpful=${m.helpfulCount} miss=${m.missCount} known=${m.knownCount}` +
        ` effectiveScore=${m.effectiveScore} [${change.result.reasons.join(', ')}]`
    );
  }

  if (!apply) {
    console.log('dry-run のため書き込みは行っていません。適用は --apply 明示時。');
    return;
  }
  let updated = 0;
  for (const change of summary.changes) {
    const { error } = await supabase
      .from('knowledge_cards')
      .update({
        metrics: change.result.nextMetrics,
        status: change.result.nextStatus,
        updated_at: new Date().toISOString(),
      })
      .eq('id', change.cardId);
    if (error) throw new Error(`${change.cardId} 更新失敗: ${error.message}`);
    updated++;
  }
  console.log(`適用完了: ${updated}件更新（本文系フィールドは不変）`);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
