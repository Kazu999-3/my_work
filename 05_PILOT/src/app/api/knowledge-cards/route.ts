import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabaseClient';
import { knowledgeCardFromRow, type KnowledgeCardRow } from '@/lib/knowledgeCard';

export const dynamic = 'force-dynamic';

// SPEC 60 §5: 辞典用途に active / demoted のみ許可（archived は公開しない）
const ALLOWED_STATUSES = ['active', 'demoted'] as const;

interface OverlayCardRow {
  id: string;
  champion_id: string;
  role: KnowledgeCardRow['role'];
  situation_tag: KnowledgeCardRow['situation_tag'];
  action_trigger: string;
  metrics: KnowledgeCardRow['metrics'];
  status: KnowledgeCardRow['status'];
}

/**
 * GET /api/knowledge-cards?championId=JarvanIV&status=active,demoted
 * status 省略時は active のみ（従来通り）。許可外の値は 400。
 * SPEC 62 §5.1: view=overlay は軽量形（active固定・actionTrigger中心・
 * effectiveScore降順・limit既定20/最大100）。status との併用は 400。
 */
export async function GET(req: NextRequest) {
  const championId = req.nextUrl.searchParams.get('championId');
  const statusParam = req.nextUrl.searchParams.get('status');
  const view = req.nextUrl.searchParams.get('view');

  if (view !== null && view !== 'overlay') {
    return NextResponse.json(
      { cards: [], error: 'view は overlay のみ指定できます' },
      { status: 400 }
    );
  }
  if (view === 'overlay') {
    if (statusParam !== null) {
      return NextResponse.json(
        { cards: [], error: 'view=overlay は active 固定のため status と併用できません' },
        { status: 400 }
      );
    }
    const limitParam = req.nextUrl.searchParams.get('limit');
    let limit = 20;
    if (limitParam !== null) {
      const parsed = Number(limitParam);
      if (!Number.isFinite(parsed) || parsed < 1) {
        return NextResponse.json(
          { cards: [], error: 'limit は1以上の数値で指定してください' },
          { status: 400 }
        );
      }
      limit = Math.min(100, Math.floor(parsed));
    }
    if (!supabase) return NextResponse.json({ cards: [] });
    let query = supabase
      .from('knowledge_cards')
      .select('id, champion_id, role, situation_tag, action_trigger, metrics, status')
      .eq('status', 'active')
      .limit(500);
    if (championId) query = query.eq('champion_id', championId);
    const { data, error } = await query;
    if (error) {
      console.error('[knowledge-cards] overlay fetch failed:', error.message);
      return NextResponse.json({ cards: [] }, { status: 500 });
    }
    const cards = (data as OverlayCardRow[])
      .map((row) => ({
        id: row.id,
        championId: row.champion_id,
        role: row.role,
        situationTag: row.situation_tag,
        actionTrigger: row.action_trigger,
        effectiveScore: row.metrics?.effectiveScore ?? 0,
      }))
      .sort((a, b) =>
        b.effectiveScore !== a.effectiveScore
          ? b.effectiveScore - a.effectiveScore
          : a.id < b.id
            ? -1
            : a.id > b.id
              ? 1
              : 0
      )
      .slice(0, limit);
    return NextResponse.json({ cards });
  }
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
