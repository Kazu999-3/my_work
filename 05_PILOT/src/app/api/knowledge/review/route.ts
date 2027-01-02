import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabaseClient';
import { handleGetReview } from './_handlers/getReviewBacklog';
import { handleDecomposeActions } from './_handlers/decomposeActions';
import { handleAutoBatchActions } from './_handlers/autoBatchActions';
import { handleSingleReviewActions } from './_handlers/singleReviewActions';
import { apiErrorResponse } from '@/lib/apiError';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function GET(req: NextRequest) {
  return handleGetReview(req);
}

export async function POST(req: NextRequest) {
  try {
    if (!supabase) {
      return NextResponse.json({ error: 'Supabaseクライアントが未初期化です' }, { status: 500 });
    }
    const db = supabase;
    const body = await req.json();

    const decomposeRes = await handleDecomposeActions(db, body);
    if (decomposeRes) return decomposeRes;

    const autoBatchRes = await handleAutoBatchActions(db, body);
    if (autoBatchRes) return autoBatchRes;

    return await handleSingleReviewActions(db, body);
  } catch (e: any) {
    console.error('[knowledge/review] POST Error:', e);
    return apiErrorResponse(e, '処理に失敗しました', 500, '[knowledge/review]', { allowSafeJapanese: true });
  }
}
