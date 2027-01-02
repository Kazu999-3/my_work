import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabaseClient';
import { normalizeTaskPayload, taskKey } from '@/lib/youtubeUrl';
import { apiErrorResponse, safeErrorLabel } from '@/lib/apiError';

export const dynamic = 'force-dynamic';

// 失敗しているタスクを再起票する（旧ポータル /api/admin/tasks/retry-all の移植）。2026-10-04
// 旧版から変えた点: 同じ (task_type, payload) が既に待機中・実行中なら積まない（連打で同じタスクが何重にも入っていた）。

// scripts/edge_cloud_worker.py（GitHub Actions）が処理するタスク種別。
// youtube_absorb・champion_db_bulk_update は専用の定期ワークフローが担当するため対象外。
const RETRYABLE_TASK_TYPES = new Set([
  'resolve_youtube_channel', 'resolve_youtube_playlist', 'youtube_channel_monitor',
  'reddit_scout', 'lol_trend_collect', 'dict_synthesizer', 'champion_trend',
]);

export async function POST(req: NextRequest) {
  try {
    if (!supabase) return NextResponse.json({ error: 'Supabaseクライアントが未初期化です' }, { status: 500 });
    const body = await req.json().catch(() => ({}));
    const ids: string[] = Array.isArray(body.ids) ? body.ids.map(String).slice(0, 20) : [];
    if (ids.length === 0) return NextResponse.json({ error: 'ids が空です' }, { status: 400 });

    // 画面から送られた中身は信用せず、DB上で本当に failed のものだけを対象にする
    const { data: failed, error } = await supabase
      .from('edge_tasks').select('id, task_type, payload').in('id', ids).eq('status', 'failed');
    if (error) throw error;

    const { data: active } = await supabase
      .from('edge_tasks').select('task_type, payload').in('status', ['pending', 'running']);
    const activeKeys = new Set((active || []).map((t) => taskKey(t.task_type, t.payload)));

    let retried = 0, skipped = 0;
    const errors: string[] = [];
    const toInsert: Array<{ task_type: string; payload: any; status: string }> = [];
    for (const t of failed || []) {
      const key = taskKey(t.task_type, t.payload);
      if (!RETRYABLE_TASK_TYPES.has(t.task_type) || activeKeys.has(key)) { skipped++; continue; }
      // 登録系はURLの ?si= 等を除いて積み直す（同じURLのまま再実行して同じ理由で失敗し続けていた。2026-10-06）
      const payload = normalizeTaskPayload(t.task_type, t.payload);
      toInsert.push({ task_type: t.task_type, payload, status: 'pending' });
      activeKeys.add(key);
    }

    if (toInsert.length > 0) {
      const { error: batchErr } = await supabase.from('edge_tasks').insert(toInsert);
      if (!batchErr) {
        retried = toInsert.length;
      } else {
        // バッチ失敗時のみ個別登録へフォールバックして部分成功を拾う
        for (const row of toInsert) {
          const { error: insErr } = await supabase.from('edge_tasks').insert(row);
          if (insErr) {
            errors.push(`${row.task_type}: ${safeErrorLabel(insErr, 'タスク登録に失敗しました')}`);
          } else {
            retried++;
          }
        }
      }
    }

    // GitHub Actions の定期実行は間隔が延びることがあるため、トークンがあれば即時起動する（無ければ次の定期実行で処理される）
    const ghToken = process.env.GITHUB_ACTIONS_TOKEN || process.env.GH_ACTIONS_TOKEN;
    let dispatched = false;
    if (ghToken && retried > 0) {
      const res = await fetch('https://api.github.com/repos/Kazu999-3/my_work/actions/workflows/edge-cloud-worker.yml/dispatches', {
        method: 'POST',
        headers: { Authorization: `Bearer ${ghToken}`, Accept: 'application/vnd.github+json', 'Content-Type': 'application/json' },
        body: JSON.stringify({ ref: 'master' }),
        signal: AbortSignal.timeout(10000),
      }).catch(() => null);
      dispatched = !!res?.ok;
    }

    return NextResponse.json({ success: errors.length === 0, retried, skipped, dispatched, errors });
  } catch (e: any) {
    console.error('[admin/tasks/retry-all] Error:', e);
    return apiErrorResponse(e, '再実行に失敗しました', 500, '[admin/tasks/retry-all]', { allowSafeJapanese: true });
  }
}
