import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabaseClient';
import {
  applyKnowledgeCardFeedback,
  knowledgeCardFromRow,
  type KnowledgeCardRow,
  type KnowledgeFeedbackType,
} from '@/lib/knowledgeCard';

export const dynamic = 'force-dynamic';

const FEEDBACK_TYPES: KnowledgeFeedbackType[] = ['helpful', 'miss', 'known'];

/** POST /api/knowledge-cards/feedback — 評価ログ追加＋metrics/status 更新 */
export async function POST(req: NextRequest) {
  if (!supabase) return NextResponse.json({ ok: false }, { status: 500 });
  const body = (await req.json().catch(() => null)) as {
    cardId?: string;
    feedbackType?: string;
    matchId?: string;
  } | null;
  const cardId = body?.cardId;
  const feedbackType = body?.feedbackType as KnowledgeFeedbackType | undefined;
  if (!cardId || !feedbackType || !FEEDBACK_TYPES.includes(feedbackType)) {
    return NextResponse.json({ ok: false, error: 'invalid payload' }, { status: 400 });
  }

  const { data: row, error: fetchError } = await supabase
    .from('knowledge_cards')
    .select('*')
    .eq('id', cardId)
    .single();
  if (fetchError || !row) {
    return NextResponse.json({ ok: false, error: 'card not found' }, { status: 404 });
  }

  const { error: logError } = await supabase.from('knowledge_card_feedback').insert({
    card_id: cardId,
    match_id: body?.matchId ?? null,
    feedback_type: feedbackType,
  });
  if (logError) {
    console.error('[knowledge-cards/feedback] log insert failed:', logError.message);
    return NextResponse.json({ ok: false }, { status: 500 });
  }

  const next = applyKnowledgeCardFeedback(knowledgeCardFromRow(row as KnowledgeCardRow), feedbackType);
  const { error: updateError } = await supabase
    .from('knowledge_cards')
    .update({ metrics: next.metrics, status: next.status, updated_at: next.updatedAt })
    .eq('id', cardId);
  if (updateError) {
    console.error('[knowledge-cards/feedback] metrics update failed:', updateError.message);
    return NextResponse.json({ ok: false }, { status: 500 });
  }
  return NextResponse.json({ ok: true, card: next });
}
