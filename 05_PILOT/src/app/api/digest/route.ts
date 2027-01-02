import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabaseClient';
import { safeTimingCompare, verifyToken } from '@/lib/tokenAuth';
import {
  generateDailyDigest,
  getJstDayUtcRange,
  getJstYesterdayDateString,
  isValidDateString,
  NOVELTY_LOOKBACK_DAYS,
  type PastDigestItemSummary,
  type PersonalKnowledgeDigestRow,
} from '@/lib/dailyDigest';
import { apiErrorResponse } from '@/lib/apiError';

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
      return apiErrorResponse(fetchErr, 'ダイジェスト取得エラー', 500, '[digest]', { allowSafeJapanese: true });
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
    //    SPEC 50 改善（2026-12-25）: analysis_meta（facts）と author も取得する
    const { startIso, endIso } = getJstDayUtcRange(date);
    const { data: rows, error: pkErr } = await supabase
      .from('personal_knowledge')
      .select(
        'id, title, content, champion, source_url, tags, genre, created_at, reanalysis_of, review_status, analysis_meta, author',
      )
      .gte('created_at', startIso)
      .lt('created_at', endIso)
      .order('created_at', { ascending: true })
      .limit(200);

    if (pkErr) {
      console.error('[api/digest] personal_knowledge fetch error:', pkErr.message);
      return apiErrorResponse(pkErr, '対象記事の取得に失敗しました', 500, '[digest]', { allowSafeJapanese: true });
    }

    const digestRows = (rows || []) as PersonalKnowledgeDigestRow[];

    // 3a. 出典メタ補完: youtube_queue からチャンネル名・投稿日を引く（失敗しても生成は続ける）
    const sourceUrls = Array.from(
      new Set(digestRows.map((r) => (r.source_url || '').trim()).filter((u) => /^https?:\/\//i.test(u))),
    );
    if (sourceUrls.length > 0) {
      const { data: queueRows, error: queueErr } = await supabase
        .from('youtube_queue')
        .select('url, channel_name, published_at')
        .in('url', sourceUrls);
      if (queueErr) {
        console.error('[api/digest] youtube_queue lookup error:', queueErr.message);
      } else if (Array.isArray(queueRows)) {
        const byUrl = new Map<string, { channel_name?: string | null; published_at?: string | null }>();
        for (const q of queueRows as Array<{ url?: string; channel_name?: string | null; published_at?: string | null }>) {
          if (q?.url) byUrl.set(q.url, q);
        }
        for (const row of digestRows) {
          const hit = byUrl.get((row.source_url || '').trim());
          if (hit) {
            row.channel_name = hit.channel_name || null;
            row.published_at = hit.published_at || null;
          }
        }
      }
    }

    // 3b. 新規性判定用に直近14日分の保存済みダイジェスト項目を集める（失敗しても生成は続ける）
    const pastItems: PastDigestItemSummary[] = [];
    const [ly, lm, ld] = date.split('-').map(Number);
    const lookbackStartStr = new Date(Date.UTC(ly, lm - 1, ld - NOVELTY_LOOKBACK_DAYS))
      .toISOString()
      .slice(0, 10);
    const { data: pastDigests, error: pastErr } = await supabase
      .from('daily_digests')
      .select('date, payload')
      .gte('date', lookbackStartStr)
      .lt('date', date)
      .order('date', { ascending: false })
      .limit(NOVELTY_LOOKBACK_DAYS);
    if (pastErr) {
      console.error('[api/digest] past daily_digests lookup error:', pastErr.message);
    } else if (Array.isArray(pastDigests)) {
      for (const past of pastDigests as Array<{ date?: string; payload?: { items?: unknown } }>) {
        const items = Array.isArray(past?.payload?.items) ? past.payload.items : [];
        for (const item of items as Array<Record<string, unknown>>) {
          const title = typeof item?.title === 'string' ? item.title.trim() : '';
          if (!title) continue;
          pastItems.push({
            date: String(past.date || ''),
            title,
            one_liner: typeof item?.one_liner === 'string' ? item.one_liner.trim() : '',
            champion: typeof item?.champion === 'string' ? item.champion : null,
            source_url: typeof item?.source_url === 'string' ? item.source_url : null,
          });
        }
      }
    }

    const payload = await generateDailyDigest(date, digestRows, { pastItems });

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
      return apiErrorResponse(saveErr, 'ダイジェストの保存に失敗しました', 500, '[digest]', { allowSafeJapanese: true });
    }

    return NextResponse.json(payload, {
      status: 200,
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (err: any) {
    return apiErrorResponse(err, 'ダイジェスト生成中にエラーが発生しました', 500, '[api/digest]', { allowSafeJapanese: true });
  }
}
