import { NextResponse } from 'next/server';
import { supabase } from '../../../../../lib/supabaseClient';
import { getCalendarPatch } from '../../../../../lib/ddragonClient';
import { apiErrorResponse } from '@/lib/apiError';

export async function POST(req: Request) {
  if (!supabase) {
    return NextResponse.json({ error: 'Database client not initialized' }, { status: 500 });
  }

  try {
    const body = await req.json();
    const { action, champion, champions } = body;

    // A. 一括タスク起票: bulk_enqueue_stale（既存確認1回＋バッチINSERT1回に集約）
    if (action === 'bulk_enqueue_stale' && Array.isArray(champions) && champions.length > 0) {
      const uniqueChamps = Array.from(
        new Set(champions.map((c: unknown) => String(c || '').trim()).filter(Boolean)),
      );
      const { data: existingRows } = await supabase
        .from('edge_tasks')
        .select('payload')
        .eq('task_type', 'champion_trend')
        .eq('status', 'pending')
        .limit(5000);

      const pendingSet = new Set(
        (existingRows || [])
          .map((r: any) => String(r?.payload?.champion || '').trim().toLowerCase())
          .filter(Boolean),
      );

      const nowIso = new Date().toISOString();
      const toInsert = uniqueChamps
        .filter((champ) => !pendingSet.has(champ.toLowerCase()))
        .map((champ) => ({
          task_type: 'champion_trend',
          payload: { champion: champ, role: 'GLOBAL' },
          status: 'pending',
          created_at: nowIso,
        }));

      let enqueued = 0;
      if (toInsert.length > 0) {
        const { error: batchErr } = await supabase.from('edge_tasks').insert(toInsert);
        if (!batchErr) {
          enqueued = toInsert.length;
        } else {
          // ユニーク制約衝突等がある場合のみ個別投入へフォールバック
          for (const row of toInsert) {
            const { error: taskErr } = await supabase.from('edge_tasks').insert(row);
            if (!taskErr || taskErr.code === '23505') enqueued++;
          }
        }
      }
      return NextResponse.json({ success: true, message: `${enqueued} 体のチャンピオンを更新キューに追加しました` });
    }

    // A2. 一括人間確認済みに変更: bulk_verify（10件チャンクで並列更新）
    if (action === 'bulk_verify' && Array.isArray(champions) && champions.length > 0) {
      const currentPatch = await getCalendarPatch();
      const nowIso = new Date().toISOString();
      const cleanList = champions.map((c: unknown) => String(c || '').trim()).filter(Boolean);
      let verifiedCount = 0;
      let skippedCount = 0;

      const CHUNK_SIZE = 10;
      for (let i = 0; i < cleanList.length; i += CHUNK_SIZE) {
        const chunk = cleanList.slice(i, i + CHUNK_SIZE);
        const results = await Promise.all(
          chunk.map((clean) =>
            supabase!
              .from('champion_facts')
              .update({
                confidence: 'verified',
                patch: currentPatch,
                last_verified_at: nowIso,
                last_verified_by: 'admin',
                updated_at: nowIso,
              })
              .ilike('champion', clean)
              .select('champion'),
          ),
        );
        for (const { data: updatedRows, error: upErr } of results) {
          if (!upErr && Array.isArray(updatedRows) && updatedRows.length > 0) {
            verifiedCount++;
          } else {
            skippedCount++;
          }
        }
      }

      const skipNote = skippedCount > 0 ? `（DB未登録等 ${skippedCount} 件は対象外）` : '';
      return NextResponse.json({
        success: true,
        verifiedCount,
        skippedCount,
        message: `${verifiedCount} 体のチャンピオンを一括で「確認済み（パッチ ${currentPatch}）」に設定しました${skipNote}`,
      });
    }

    if (!champion) {
      return NextResponse.json({ error: 'champion パラメータが必要です' }, { status: 400 });
    }

    // B. 人間確認済みに変更: verify
    if (action === 'verify') {
      const currentPatch = await getCalendarPatch();

      const { data: updatedRows, error } = await supabase
        .from('champion_facts')
        .update({
          confidence: 'verified',
          patch: currentPatch,
          last_verified_at: new Date().toISOString(),
          last_verified_by: 'admin',
          updated_at: new Date().toISOString(),
        })
        .ilike('champion', champion)
        .select('champion');

      if (error) throw error;
      if (!updatedRows || updatedRows.length === 0) {
        return NextResponse.json({ error: `${champion} は辞典DB（champion_facts）に未登録のため確認済みにできません` }, { status: 404 });
      }
      return NextResponse.json({ success: true, message: `${champion} を確認済みに設定しました` });
    }

    // C. AI生成・未確認に戻す: unverify
    if (action === 'unverify') {
      const { error } = await supabase
        .from('champion_facts')
        .update({
          confidence: 'ai_generated',
          last_verified_at: null,
          last_verified_by: null,
          updated_at: new Date().toISOString(),
        })
        .ilike('champion', champion);

      if (error) throw error;
      return NextResponse.json({ success: true, message: `${champion} を未確認（AI生成）に戻しました` });
    }

    // D. 単体AI更新キュー投入: enqueue_update
    if (action === 'enqueue_update') {
      const { data: existingTask } = await supabase
        .from('edge_tasks')
        .select('id')
        .eq('task_type', 'champion_trend')
        .eq('status', 'pending')
        .filter('payload->champion', 'eq', champion)
        .maybeSingle();

      if (existingTask) {
        return NextResponse.json({ success: true, message: `${champion} は既に更新待機中です` });
      }

      const { error: taskErr } = await supabase.from('edge_tasks').insert({
        task_type: 'champion_trend',
        payload: { champion, role: 'GLOBAL' },
        status: 'pending',
        created_at: new Date().toISOString(),
      });

      if (taskErr && taskErr.code !== '23505') throw taskErr;
      return NextResponse.json({ success: true, message: `${champion} のAI再リサーチキューを起票しました` });
    }

    return NextResponse.json({ error: `未知のアクション: ${action}` }, { status: 400 });
  } catch (err: any) {
    console.error('[dict-health/verify] error:', err);
    return apiErrorResponse(err, '処理中にエラーが発生しました。', 500, '[admin/dict-health/verify]', { allowSafeJapanese: true });
  }
}
