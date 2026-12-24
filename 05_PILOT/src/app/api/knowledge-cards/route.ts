import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabaseClient';
import { knowledgeCardFromRow, type KnowledgeCardRow } from '@/lib/knowledgeCard';

export const dynamic = 'force-dynamic';

// SPEC 60 §5: 辞典用途に active / demoted のみ許可（archived は公開しない）
const ALLOWED_STATUSES = ['active', 'demoted'] as const;

/**
 * GET /api/knowledge-cards?championId=JarvanIV&status=active,demoted
 * status 省略時は active のみ（従来通り）。許可外の値は 400。
 */
export async function GET(req: NextRequest) {
  const championId = req.nextUrl.searchParams.get('championId');
  const statusParam = req.nextUrl.searchParams.get('status');
  let statuses: string[] = ['active'];
  if (statusParam !== null) {
    const requested = statusParam.split(',').map((s) => s.trim());
    if (
      requested.length === 0 ||
      requested.some((s) => !(ALLOWED_STATUSES as readonly string[]).includes(s))
    ) {
      return NextResponse.json(
        { cards: [], error: `status は ${ALLOWED_STATUSES.join(' / ')} のみ指定できます` },
        { status: 400 }
      );
    }
    statuses = [...new Set(requested)];
  }

  if (!supabase) return NextResponse.json({ cards: [] });
  let query = supabase
    .from('knowledge_cards')
    .select('*')
    .in('status', statuses)
    .order('updated_at', { ascending: false })
    .limit(500);
  if (championId) query = query.eq('champion_id', championId);
  const { data, error } = await query;
  if (error) {
    console.error('[knowledge-cards] fetch failed:', error.message);
    return NextResponse.json({ cards: [] }, { status: 500 });
  }
  return NextResponse.json({
    cards: (data as KnowledgeCardRow[]).map(knowledgeCardFromRow),
  });
}
