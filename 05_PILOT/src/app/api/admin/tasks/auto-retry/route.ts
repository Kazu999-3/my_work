import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabaseClient';
import { normalizeTaskPayload, taskKey } from '@/lib/youtubeUrl';
import { isTransientTaskError, RETRYABLE_TASK_TYPES } from '@/lib/transientTaskRetry';
import { apiErrorResponse } from '@/lib/apiError';

export const dynamic = 'force-dynamic';

const MAX_RETRIES_PER_DAY = 3;
const BATCH_LIMIT = 20;

/**
 * 一時エラー（429・タイムアウト・502/503/504・通信切断）で failed になった edge_tasks を
 * 最大3回/24h まで自動で pending へ再起票する。
 */
export async function POST(req: NextRequest) {
  try {
    if (!supabase) {
      return NextResponse.json({ error: 'Supabaseクライアントが未初期化です' }, { status: 500 });
    }
    const body = await req.json().catch(() => ({}));
    const limit = Math.min(30, Math.max(1, Number(body.limit) || BATCH_LIMIT));
    const sinceIso = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();

    // 直近24時間の failed タスクを取得
    const { data: failedRows, error: fErr } = await supabase
      .from('edge_tasks')
      .select('id, task_type, payload, error, created_at')
      .eq('status', 'failed')
      .gte('created_at', sinceIso)
      .order('created_at', { ascending: false })
      .limit(200);

    if (fErr) throw fErr;

    // 現在 pending / running のキーを取得して重複積みを防止
    const { data: activeRows } = await supabase
      .from('edge_tasks')
      .select('task_type, payload')
      .in('status', ['pending', 'running']);

    const activeKeys = new Set((activeRows || []).map((t) => taskKey(t.task_type, t.payload)));

    // 24時間以内の同一キー失敗回数を集計（無限リトライ防止）
    const failCountByKey = new Map<string, number>();
    for (const row of failedRows || []) {
      const k = taskKey(row.task_type, row.payload);
      failCountByKey.set(k, (failCountByKey.get(k) || 0) + 1);
    }

    let retried = 0;
    let skipped = 0;
    const retriedTypes: Record<string, number> = {};
    const toInsert: Array<{ task_type: string; payload: any; status: string }> = [];

    for (const row of failedRows || []) {
      if (toInsert.length >= limit) break;
      if (!RETRYABLE_TASK_TYPES.has(row.task_type)) {
        skipped++;
        continue;
      }
      if (!isTransientTaskError(row.error)) {
        skipped++;
        continue;
      }
      const key = taskKey(row.task_type, row.payload);
      if (activeKeys.has(key)) {
        skipped++;
        continue;
      }
      if ((failCountByKey.get(key) || 0) >= MAX_RETRIES_PER_DAY) {
        skipped++;
        continue;
      }

      const payload = normalizeTaskPayload(row.task_type, row.payload);
      toInsert.push({ task_type: row.task_type, payload, status: 'pending' });
      activeKeys.add(key);
    }

    if (toInsert.length > 0) {
      const { error: batchErr } = await supabase.from('edge_tasks').insert(toInsert);
      if (!batchErr) {
        retried = toInsert.length;
        for (const item of toInsert) {
          retriedTypes[item.task_type] = (retriedTypes[item.task_type] || 0) + 1;
        }
      } else {
        // バッチ失敗時のみ個別フォールバック
        for (const item of toInsert) {
          const { error: insErr } = await supabase.from('edge_tasks').insert(item);
          if (insErr) {
            skipped++;
            continue;
          }
          retried++;
          retriedTypes[item.task_type] = (retriedTypes[item.task_type] || 0) + 1;
        }
      }
    }

    return NextResponse.json({
      success: true,
      retried,
      skipped,
      retriedTypes,
      message: retried > 0 ? `${retried}件の一時エラータスクを自動リトライしました` : '再試行対象の一時エラータスクはありませんでした',
    });
  } catch (e: any) {
    console.error('[admin/tasks/auto-retry] Error:', e);
    return apiErrorResponse(e, '自動リトライに失敗しました', 500, '[admin/tasks/auto-retry]', { allowSafeJapanese: true });
  }
}
