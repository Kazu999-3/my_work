import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabaseClient';
import { safeTimingCompare, verifyToken } from '@/lib/tokenAuth';
import {
  generateDailyDigest,
  getJstDayUtcRange,
  getJstYesterdayDateString,
  isValidDateString,
  type PersonalKnowledgeDigestRow,
} from '@/lib/dailyDigest';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

function hasValidDigestSecret(req: NextRequest): boolean {
  const expected = (process.env.PILOT_DIGEST_SECRET || '').trim();
  const provided = (req.headers.get('x-digest-secret') || '').trim();
  if (expected && provided && safeTimingCompare(provided, expected)) {
    return true;
  }
  const auth = req.headers.get('authorization') || '';
  if (auth.startsWith('Bearer ')) {
    const token = auth.slice(7).trim();
    if (verifyToken(token)) return true;
  }
  return false;
}

export async function GET(req: NextRequest) {
  try {
    if (!supabase) {
      return NextResponse.json({ error: 'Supabaseクライアントが未初期化です' }, { status: 500 });
    }

    const { searchParams } = new URL(req.url);
    const rawDate = (searchParams.get('date') || '').trim();
    const date = rawDate || getJstYesterdayDateString();

    if (!isValidDateString(date)) {
      return NextResponse.json(
        { error: 'date は YYYY-MM-DD 形式で指定してください', date: rawDate },
        { status: 400 },
      );
    }

    // 1. 保存済みダイジェストがあれば、シークレットの有無にかかわらずそのまま返す（再生成しない）
    const { data: existing, error: fetchErr } = await supabase
      .from('daily_digests')
      .select('date, payload, generated_at')
      .eq('date', date)
      .maybeSingle();

    if (fetchErr) {
      console.error('[api/digest] daily_digests lookup error:', fetchErr.message);
      return NextResponse.json({ error: `ダイジェスト取得エラー: ${fetchErr.message}` }, { status: 500 });
    }

    if (existing?.payload) {
      return NextResponse.json(existing.payload, {
        status: 200,
        headers: { 'Cache-Control': 'no-store' },
      });
    }

    // 2. 未生成の場合、共有シークレット一致時のみ生成をトリガーする
    if (!hasValidDigestSecret(req)) {
      return NextResponse.json(
        { error: '指定日のダイジェストはまだ生成されていません', date },
        { status: 404 },
      );
    }

    // 3. 対象日（JST暦日）の personal_knowledge を全件取得してダイジェスト生成
    const { startIso, endIso } = getJstDayUtcRange(date);
    const { data: rows, error: pkErr } = await supabase
      .from('personal_knowledge')
      .select('id, title, content, champion, source_url, tags, genre, created_at, reanalysis_of, review_status')
      .gte('created_at', startIso)
      .lt('created_at', endIso)
      .order('created_at', { ascending: true })
      .limit(200);

    if (pkErr) {
      console.error('[api/digest] personal_knowledge fetch error:', pkErr.message);
      return NextResponse.json({ error: `対象記事の取得に失敗しました: ${pkErr.message}` }, { status: 500 });
    }

    const payload = await generateDailyDigest(date, (rows || []) as PersonalKnowledgeDigestRow[]);

    // 4. daily_digests へ保存（初回生成結果を永続化）
    const { error: saveErr } = await supabase
      .from('daily_digests')
      .upsert(
        {
          date,
          payload,
          generated_at: payload.meta.generated_at,
        },
        { onConflict: 'date' },
      );

    if (saveErr) {
      console.error('[api/digest] daily_digests save error:', saveErr.message);
      return NextResponse.json({ error: `ダイジェストの保存に失敗しました: ${saveErr.message}` }, { status: 500 });
    }

    return NextResponse.json(payload, {
      status: 200,
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (err: any) {
    console.error('[api/digest] unexpected error:', err);
    return NextResponse.json(
      { error: err?.message || 'ダイジェスト生成中にエラーが発生しました' },
      { status: 500 },
    );
  }
}
