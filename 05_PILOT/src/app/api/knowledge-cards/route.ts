import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabaseClient';
import { knowledgeCardFromRow, type KnowledgeCardRow } from '@/lib/knowledgeCard';

export const dynamic = 'force-dynamic';

/** GET /api/knowledge-cards?championId=JarvanIV — active カードを返す（service_role経由） */
export async function GET(req: NextRequest) {
  if (!supabase) return NextResponse.json({ cards: [] });
  const championId = req.nextUrl.searchParams.get('championId');
  let query = supabase
    .from('knowledge_cards')
    .select('*')
    .eq('status', 'active')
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
