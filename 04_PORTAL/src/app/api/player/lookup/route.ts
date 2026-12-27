import { NextResponse } from 'next/server';
import { supabaseAdmin as supabase } from '../../../../lib/supabaseAdmin';
import { reportApiError } from '../../../../lib/apiHandler';

// player/[id]/page.tsx 用: discord_id / name / ign / id のいずれかで柔軟照合してプレイヤー
// 1件を返す読み取り専用API。従来は全プレイヤーをブラウザへ丸ごと転送して照合していた。
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const rawId = (searchParams.get('id') || '').trim();
    if (!rawId) {
      return NextResponse.json({ error: 'id が必要です' }, { status: 400 });
    }

    // PostgREST の .or() フィルタ構文・ilike ワイルドカードを安全にエスケープ
    const quoteFilterVal = (v: string) => `"${v.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
    const escapedLike = rawId.replace(/[\\%_]/g, '\\$&');
    const exactFilters = [
      `discord_id.eq.${quoteFilterVal(rawId)}`,
      `name.ilike.${quoteFilterVal(escapedLike)}`,
      `ign.ilike.${quoteFilterVal(escapedLike)}`,
    ];
    if (/^\d+$/.test(rawId)) {
      exactFilters.push(`id.eq.${rawId}`);
    }

    const { data: exactCandidates, error } = await supabase
      .from('ktm_players')
      .select('*')
      .or(exactFilters.join(','))
      .limit(5);
    if (error) throw error;

    const targetLower = rawId.toLowerCase();
    let player = (exactCandidates || []).find((p: any) =>
      String(p.discord_id || '').trim() === rawId ||
      String(p.name || '').trim().toLowerCase() === targetLower ||
      String(p.ign || '').trim().toLowerCase() === targetLower ||
      String(p.id || '').trim() === rawId
    );

    // 部分一致フォールバック（かずき → Kazurin 等の IGN や Name 揺れ対応）
    if (!player) {
      const partialLike = `%${escapedLike}%`;
      const { data: partialCandidates, error: partialErr } = await supabase
        .from('ktm_players')
        .select('*')
        .or(`name.ilike.${quoteFilterVal(partialLike)},ign.ilike.${quoteFilterVal(partialLike)}`)
        .limit(10);
      if (partialErr) throw partialErr;

      player = (partialCandidates || []).find((p: any) =>
        String(p.name || '').toLowerCase().includes(targetLower) ||
        String(p.ign || '').toLowerCase().includes(targetLower)
      );
    }

    if (player) {
      const sanitized = { ...player };
      if (sanitized.metadata && typeof sanitized.metadata === 'object') {
        const { notes, admin_notes, ...safeMeta } = sanitized.metadata;
        sanitized.metadata = safeMeta;
      }
      return NextResponse.json({ player: sanitized });
    }

    return NextResponse.json({ player: null });
  } catch (err: any) {
    console.error('[player/lookup] error:', err);
    reportApiError({
      route: '/api/player/lookup',
      error: err,
    });
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
