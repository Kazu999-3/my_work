import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabaseClient';
import { detectOtherGameTitle } from '@/lib/otherGameFilter';
import { apiErrorResponse } from '@/lib/apiError';

export const dynamic = 'force-dynamic';

// /shorts/・/live/ も含む。旧ポータルでは /shorts/ が漏れていてShorts動画が登録できなかった(2026-08-05)
function extractVideoId(url: string): string | null {
  const m = url.match(/^.*(youtu\.be\/|v\/|u\/\w\/|embed\/|shorts\/|live\/|watch\?v=|\&v=)([^#\&\?]*).*/i);
  return m && m[2].length === 11 ? m[2] : null;
}

// キューを処理するワーカー(youtube_worker.py / youtube_absorber.py)はYouTube専用。
// Xの投稿を積んでも誰も処理せず pending のまま残り続けるため、受け付けずに案内する。
function isXUrl(url: string): boolean {
  return /(?:^|\/\/|\.)(x\.com|twitter\.com)\//i.test(url);
}

export const QUEUE_STATUSES = [
  'pending', 'processing', 'completed', 'on_hold',
  'error_generation', 'error_no_transcript', 'failed', 'manually_closed',
] as const;
const ERROR_STATUSES = ['error_generation', 'error_no_transcript', 'failed'];
const PRIORITIES = ['high', 'medium', 'low'];

// YouTube Data API (プレイリスト書き込み)用のアクセストークンを
// 保存済みのリフレッシュトークンから動的に発行
async function getYoutubeAccessToken(): Promise<string | null> {
  const clientId = process.env.YOUTUBE_OAUTH_CLIENT_ID;
  const clientSecret = process.env.YOUTUBE_OAUTH_CLIENT_SECRET;
  const refreshToken = process.env.YOUTUBE_OAUTH_REFRESH_TOKEN;
  if (!clientId || !clientSecret || !refreshToken) return null;

  try {
    const res = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        refresh_token: refreshToken,
        grant_type: 'refresh_token',
      }),
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) {
      console.warn('⚠️ [YouTube API] アクセストークン更新失敗:', await res.text());
      return null;
    }
    const data = await res.json();
    return data.access_token || null;
  } catch (err) {
    console.warn('⚠️ [YouTube API] アクセストークン更新エラー:', err);
    return null;
  }
}

// 1. キュー一覧取得
// 一覧はサーバー側で絞り込み・ページ送りする（全1,300件超を毎回送らない）。
// 件数(counts)は絞り込みと無関係に全件から数える。以前は先頭100件だけで集計しており不正確だった。
export async function GET(req: NextRequest) {
  try {
    if (!supabase) {
      return NextResponse.json({ error: 'Supabaseクライアントが未初期化です' }, { status: 500 });
    }

    const { searchParams } = new URL(req.url);
    const limit = Math.min(200, Math.max(1, parseInt(searchParams.get('limit') || '30', 10) || 30));
    const offset = Math.max(0, parseInt(searchParams.get('offset') || '0', 10) || 0);
    const status = searchParams.get('status') || '';
    const channel = searchParams.get('channel') || '';
    const sort = searchParams.get('sort') === 'published_at' ? 'published_at' : 'date_added';
    // PostgREST の or() 構文を壊す文字は除去する
    const q = (searchParams.get('q') || '').replace(/[,()*%\\]/g, ' ').trim();
    const withMeta = searchParams.get('meta') === '1';

    let query = supabase.from('youtube_queue').select('*', { count: 'exact' });
    if (status === 'errors') query = query.in('status', ERROR_STATUSES);
    else if (status && status !== 'all') query = query.eq('status', status);
    if (channel) query = query.eq('channel_name', channel);
    if (q) query = query.or(`title.ilike.%${q}%,channel_name.ilike.%${q}%,id.ilike.%${q}%`);
    query = query
      .order(sort, { ascending: false, nullsFirst: false })
      .order('id', { ascending: true })
      .range(offset, offset + limit - 1);

    const { data, error, count } = await query;
    if (error) throw error;

    // 解析完了動画から生成された記事（personal_knowledge）を紐づける
    // 🛡️ Egress 防衛: content / raw_content 全文は取得せず、表示中動画IDに対して source_url のみピンポイント照合する
    const items = (data || []) as any[];
    if (items.length > 0) {
      try {
        const validIds = items
          .map((r: any) => String(r.id || '').trim())
          .filter((id) => /^[A-Za-z0-9_-]{11}$/.test(id));
        const queueIds = new Set(validIds);

        const articles: any[] = [];
        const CHUNK = 20;
        const chunks: string[][] = [];
        for (let i = 0; i < validIds.length; i += CHUNK) {
          chunks.push(validIds.slice(i, i + CHUNK));
        }

        const sb = supabase;
        const chunkResults = await Promise.all(
          chunks.map((chunk) =>
            sb
              .from('personal_knowledge')
              .select('id, title, source_url, tags')
              .or(chunk.map((vid) => `source_url.ilike.%${vid}%`).join(','))
              .order('id', { ascending: false })
              .limit(200)
          )
        );
        for (const res of chunkResults) {
          if (res.data) articles.push(...res.data);
        }

        const byVideoId = new Map<string, any[]>();
        const attach = (videoId: string, a: any) => {
          if (!queueIds.has(videoId)) return;
          const list = byVideoId.get(videoId) || [];
          if (list.some((x) => String(x.id) === String(a.id))) return;
          list.push({
            id: a.id,
            title: a.title,
            archived: Array.isArray(a.tags) && a.tags.includes('__DELETED__'),
          });
          byVideoId.set(videoId, list);
        };

        for (const a of articles) {
          const src = String(a.source_url || '');
          const srcHits = src.match(/[A-Za-z0-9_-]{11}/g) || [];
          for (const id of srcHits) {
            if (queueIds.has(id)) attach(id, a);
          }
        }

        for (const row of items) {
          row.articles = byVideoId.get(String(row.id)) || [];
        }
      } catch (linkErr) {
        console.warn('[YouTube API 05] 記事の紐づけに失敗:', linkErr);
      }
    }

    let counts: Record<string, number> | undefined;
    let channels: string[] | undefined;
    if (withMeta) {
      const results = await Promise.all(
        QUEUE_STATUSES.map((st) =>
          supabase!.from('youtube_queue').select('id', { count: 'exact', head: true }).eq('status', st),
        ),
      );
      counts = {};
      QUEUE_STATUSES.forEach((st, i) => { counts![st] = results[i].count || 0; });

      // Supabase は1回1,000行までなので分割して取得する
      const names = new Set<string>();
      for (let from = 0; ; from += 1000) {
        const { data: rows, error: chErr } = await supabase
          .from('youtube_queue').select('channel_name').order('id').range(from, from + 999);
        if (chErr) throw chErr;
        (rows || []).forEach((r: any) => r.channel_name && names.add(r.channel_name));
        if (!rows || rows.length < 1000) break;
      }
      channels = Array.from(names).sort((x, y) => x.localeCompare(y, 'ja'));
    }

    return NextResponse.json({ success: true, items: items || [], total: count ?? 0, counts, channels });
  } catch (e: any) {
    console.error('Queue取得エラー:', e);
    return apiErrorResponse(e, '内部エラー', 500, '[youtube/queue]', { allowSafeJapanese: true });
  }
}

const BULK_MAX = 200;

async function fetchOEmbed(videoId: string): Promise<{ title: string | null; channel: string | null }> {
  try {
    const res = await fetch(
      `https://www.youtube.com/oembed?url=${encodeURIComponent(`https://www.youtube.com/watch?v=${videoId}`)}&format=json`,
      { cache: 'no-store' },
    );
    if (!res.ok) return { title: null, channel: null };
    const o = await res.json();
    return { title: o.title || null, channel: o.author_name || null };
  } catch {
    return { title: null, channel: null };
  }
}

async function addMany(rawIds: unknown[], priority: string, source: string) {
  const ids = Array.from(new Set(rawIds.map(String).filter((v) => /^[A-Za-z0-9_-]{11}$/.test(v)))).slice(0, BULK_MAX);
  if (ids.length === 0) {
    return NextResponse.json({ error: '有効な動画IDがありません' }, { status: 400 });
  }

  // 既に登録済み（解析済み・クローズ済みを含む）の動画は飛ばす
  const { data: existing, error: exErr } = await supabase!.from('youtube_queue').select('id').in('id', ids);
  if (exErr) throw exErr;
  const known = new Set((existing || []).map((r: any) => r.id));
  const fresh = ids.filter((id) => !known.has(id));

  // oEmbed は1本ずつなので8件ずつ並行で取る
  const rows: any[] = [];
  let otherGameSkipped = 0;
  const now = Math.floor(Date.now() / 1000);
  for (let i = 0; i < fresh.length; i += 8) {
    const chunk = fresh.slice(i, i + 8);
    const metas = await Promise.all(chunk.map(fetchOEmbed));
    chunk.forEach((id, j) => {
      const title = metas[j].title || `YouTube Video (${id})`;
      // SPEC 63: 別ゲーム（TFT等）は解析キューに入れない
      if (detectOtherGameTitle(title)) {
        otherGameSkipped++;
        return;
      }
      rows.push({
        id,
        url: `https://www.youtube.com/watch?v=${id}`,
        title,
        channel_name: metas[j].channel || (source ? `[PL] ${source}` : 'Unknown'),
        status: 'pending',
        priority,
        retry_count: 0,
        date_added: now,
      });
    });
  }

  if (rows.length > 0) {
    // 同時に別経路（監視など）が同じ動画を入れていても失敗しないよう、重複は無視する
    const { error } = await supabase!.from('youtube_queue').upsert(rows, { onConflict: 'id', ignoreDuplicates: true });
    if (error) throw error;
  }

  const alreadyKnown = ids.length - rows.length - otherGameSkipped;
  return NextResponse.json({
    success: true,
    added: rows.length,
    skipped: ids.length - rows.length,
    otherGameSkipped,
    message: `${rows.length}本を解析キューに追加しました${alreadyKnown > 0 ? `（登録済み${alreadyKnown}本は飛ばしました）` : ''}${otherGameSkipped > 0 ? `（別ゲーム${otherGameSkipped}本は除外しました）` : ''}。`,
  });
}

// 2. キュー追加 (YouTubeのみ)
export async function POST(req: NextRequest) {
  try {
    if (!supabase) {
      return NextResponse.json({ error: 'Supabaseクライアントが未初期化です' }, { status: 500 });
    }

    const body = await req.json();

    // プレイリストのまとめて登録（ブックマークレットがページ上の動画IDを集めて渡す）
    if (Array.isArray(body.videoIds)) {
      // SPEC 09: プレイリスト由来は最優先 high を既定とする
      const defaultPriority = 'high';
      const pri = PRIORITIES.includes(body.priority) ? body.priority : defaultPriority;
      return await addMany(body.videoIds, pri, String(body.source || ''));
    }

    const { url, title } = body;
    // SPEC 09: プレイリストURLやPLソース指定時は high、通常URLは medium を既定とする（手動指定時は尊重）
    const isPlaylistSource = url && (url.includes('list=') || String(body.source || '').includes('PL'));
    const defaultPriority = isPlaylistSource ? 'high' : 'medium';
    const priority = PRIORITIES.includes(body.priority) ? body.priority : defaultPriority;

    if (!url) {
      return NextResponse.json({ error: 'URLが必要です' }, { status: 400 });
    }

    if (isXUrl(url)) {
      return NextResponse.json({
        error: 'Xの投稿は動画解析キューでは処理できません。ライブラリの「ナレッジ取り込み」からURLとして取り込んでください。',
      }, { status: 400 });
    }

    const videoId = extractVideoId(url);
    if (!videoId) {
      return NextResponse.json({ error: '有効なYouTubeのURLではありません' }, { status: 400 });
    }

    // 既に存在するか確認（manually_closed も「対応不可と判断済み」の記録なので再登録しない）
    const { data: existing } = await supabase
      .from('youtube_queue')
      .select('id, status, title')
      .eq('id', videoId)
      .maybeSingle();

    if (existing) {
      return NextResponse.json({
        success: true,
        message: `既にキューに登録されています (ステータス: ${existing.status})`,
        item: existing
      });
    }

    // タイトル・チャンネル名は oEmbed で取得する（APIキー不要）。
    // 取れなければ共有元から渡されたタイトルを使う。
    let resolvedTitle = String(title || '').trim() || `YouTube Video (${videoId})`;
    let channelName = 'Unknown';
    try {
      const oembed = await fetch(
        `https://www.youtube.com/oembed?url=${encodeURIComponent(`https://www.youtube.com/watch?v=${videoId}`)}&format=json`,
        { cache: 'no-store' },
      );
      if (oembed.ok) {
        const o = await oembed.json();
        if (o.title) resolvedTitle = o.title;
        if (o.author_name) channelName = o.author_name;
      }
    } catch (err) {
      console.warn('[youtube/queue] oEmbed取得に失敗:', err);
    }

    // SPEC 63: 別ゲーム（TFT等）は解析しない。その場で理由を返す
    const otherGame = detectOtherGameTitle(resolvedTitle);
    if (otherGame) {
      return NextResponse.json({
        error: `別ゲーム（${otherGame.game}）の動画のため解析キューに追加しません: 「${resolvedTitle}」`,
      }, { status: 400 });
    }

    // date_added は bigint(UNIX秒)。ISO文字列を入れると insert 自体が型エラーで失敗する
    // (2026-10-02、05_PILOTからの追加が1件も成功していなかった原因)
    const { data: inserted, error: insertErr } = await supabase
      .from('youtube_queue')
      .insert({
        id: videoId,
        url: `https://www.youtube.com/watch?v=${videoId}`,
        title: resolvedTitle,
        channel_name: channelName,
        status: 'pending',
        priority,
        retry_count: 0,
        date_added: Math.floor(Date.now() / 1000),
      })
      .select()
      .single();

    if (insertErr) throw insertErr;

    return NextResponse.json({ success: true, message: `「${resolvedTitle}」を解析キューに追加しました。`, item: inserted });
  } catch (e: any) {
    console.error('YouTube Queue追加エラー:', e);
    return apiErrorResponse(e, '内部エラー', 500, '[youtube/queue]', { allowSafeJapanese: true });
  }
}

// 3. キューからクローズ
// 行を物理削除すると重複チェック(id一致)が効かなくなり、チャンネル/プレイリスト監視が
// 同じ動画を再検出した時にまた pending で積まれてしまう。旧ポータルと同じく
// status を manually_closed にして「対応不可と判断済み」の記録を残す。
export async function DELETE(req: NextRequest) {
  try {
    if (!supabase) {
      return NextResponse.json({ error: 'Supabaseクライアントが未初期化です' }, { status: 500 });
    }

    const { searchParams } = new URL(req.url);
    const id = searchParams.get('id');

    if (!id) {
      return NextResponse.json({ error: 'idが必要です' }, { status: 400 });
    }

    const { error } = await supabase
      .from('youtube_queue')
      .update({ status: 'manually_closed' })
      .eq('id', id);

    if (error) throw error;

    return NextResponse.json({ success: true, message: 'キューからクローズしました。' });
  } catch (e: any) {
    console.error('YouTube Queueクローズエラー:', e);
    return apiErrorResponse(e, '内部エラー', 500, '[youtube/queue]', { allowSafeJapanese: true });
  }
}

// 4. キューの更新
//   { id, status, resetRetries }       … 単体のステータス変更（再試行・保留・保留解除）
//   { action: 'retry_all_errors' }     … エラー系をまとめて pending に戻す
//   { action: 'set_priority', id, priority }
//   { action: 'close', ids: [...] }    … まとめて manually_closed にする
export async function PATCH(req: NextRequest) {
  try {
    if (!supabase) {
      return NextResponse.json({ error: 'Supabaseクライアントが未初期化です' }, { status: 500 });
    }

    const body = await req.json();
    const { action } = body;

    if (action === 'retry_all_errors') {
      // ★ 2026-10-06: 以前はエラー系を理由に関係なく全件 pending・retry 0 に戻しており、
      // 「字幕もWhisperも3回失敗して諦めた動画」まで戻って同じ処理を最初からやり直していた
      // （2026-10-03 に16件が戻され、PCワーカーが再び字幕取得→Whisperを繰り返していた）。
      // まとめて戻すのは時間で解消し得るもの（AI要約の失敗・利用枠切れ等）だけにする。
      // 字幕が無い動画を試し直したい時は、個別の「再試行」ボタンを使う。
      // error_no_transcript は PC側の Whisper 処理(youtube_absorber)が自動で拾うので戻さない。
      const { data: rows, error: selErr } = await supabase
        .from('youtube_queue').select('id, status, title').in('status', ['error_generation', 'failed']);
      if (selErr) throw selErr;
      const isPermanent = (r: any) => /字幕・Whisper文字起こしともに失敗|字幕が動画に見つかりません/.test(r.title || '');
      const targets = (rows || []).filter((r: any) => !isPermanent(r)).map((r: any) => r.id);
      const skipped = (rows || []).length - targets.length;
      if (targets.length > 0) {
        const { error } = await supabase.from('youtube_queue').update({ status: 'pending', retry_count: 0 }).in('id', targets);
        if (error) throw error;
      }
      return NextResponse.json({
        success: true,
        count: targets.length,
        skipped,
        message: `${targets.length}件のエラー動画を解析待ちに戻しました。` +
          (skipped > 0 ? `字幕・音声が取得できず諦めた${skipped}件は対象外です（必要なら個別に再試行してください）。` : ''),
      });
    }

    if (action === 'set_priority') {
      if (!body.id || !PRIORITIES.includes(body.priority)) {
        return NextResponse.json({ error: 'id と priority(high/medium/low) が必要です' }, { status: 400 });
      }
      const { data, error } = await supabase
        .from('youtube_queue').update({ priority: body.priority }).eq('id', body.id).select().single();
      if (error) throw error;
      return NextResponse.json({ success: true, item: data });
    }

    if (action === 'close') {
      const ids: string[] = Array.isArray(body.ids) ? body.ids.map(String).slice(0, 500) : [];
      if (ids.length === 0) {
        return NextResponse.json({ error: '対象の動画が指定されていません' }, { status: 400 });
      }
      const { data, error } = await supabase
        .from('youtube_queue').update({ status: 'manually_closed' }).in('id', ids).select('id');
      if (error) throw error;
      return NextResponse.json({ success: true, count: data?.length || 0, message: `${data?.length || 0}件をクローズしました。` });
    }

    if (action === 'close_to_playlist') {
      const ids: string[] = Array.isArray(body.ids) ? body.ids.map(String).slice(0, 500) : [];
      if (ids.length === 0) {
        return NextResponse.json({ error: '対象の動画が指定されていません' }, { status: 400 });
      }

      const { data: items, error: fetchError } = await supabase
        .from('youtube_queue')
        .select('id, title, url')
        .in('id', ids);

      if (fetchError) throw fetchError;
      if (!items || items.length === 0) {
        return NextResponse.json({ error: '対象の動画が見つかりません' }, { status: 404 });
      }

      let addedToPlaylist = 0;
      const playlistId = process.env.YOUTUBE_MANUAL_REVIEW_PLAYLIST_ID;
      let isConfigured = false;

      try {
        const accessToken = await getYoutubeAccessToken();
        if (accessToken && playlistId) {
          isConfigured = true;
          for (const item of items) {
            try {
              const insertRes = await fetch(
                'https://www.googleapis.com/youtube/v3/playlistItems?part=snippet',
                {
                  method: 'POST',
                  headers: {
                    Authorization: `Bearer ${accessToken}`,
                    'Content-Type': 'application/json',
                  },
                  body: JSON.stringify({
                    snippet: {
                      playlistId,
                      resourceId: { kind: 'youtube#video', videoId: item.id },
                    },
                  }),
                }
              );
              if (insertRes.ok) {
                addedToPlaylist++;
              } else {
                console.warn(`⚠️ [YouTube API] プレイリスト追加失敗 (${item.id}):`, await insertRes.text());
              }
            } catch (itemErr) {
              console.warn(`⚠️ [YouTube API] プレイリスト追加中にエラー (${item.id}):`, itemErr);
            }
          }
        }
      } catch (playlistErr) {
        console.warn('⚠️ [YouTube API] プレイリスト追加処理エラー:', playlistErr);
      }

      // キュー上のステータスを manually_closed にして安全に隔離
      const { error: closeError } = await supabase
        .from('youtube_queue')
        .update({ status: 'manually_closed' })
        .in('id', ids);

      if (closeError) throw closeError;

      const urls = items.map((i: any) => i.url);
      const msg = isConfigured
        ? `${items.length}件をクローズしました（YouTubeプレイリストへ ${addedToPlaylist}/${items.length}件 追加完了）。`
        : `${items.length}件をクローズしました（YouTubeプレイリストIDまたはOAuth未設定のため、URLを手動コピー用として取得しました）。`;

      return NextResponse.json({
        success: true,
        count: items.length,
        addedToPlaylist,
        isConfigured,
        urls,
        playlistId: playlistId || null,
        message: msg,
      });
    }

    const { id, status, resetRetries } = body;
    if (!id || !QUEUE_STATUSES.includes(status)) {
      return NextResponse.json({ error: 'id と有効な status が必要です' }, { status: 400 });
    }

    const updates: any = { status };
    if (resetRetries || status === 'pending') updates.retry_count = 0;

    const { data, error } = await supabase
      .from('youtube_queue')
      .update(updates)
      .eq('id', id)
      .select()
      .single();

    if (error) throw error;

    return NextResponse.json({ success: true, item: data });
  } catch (e: any) {
    console.error('YouTube Queue更新エラー:', e);
    return apiErrorResponse(e, '内部エラー', 500, '[youtube/queue]', { allowSafeJapanese: true });
  }
}
