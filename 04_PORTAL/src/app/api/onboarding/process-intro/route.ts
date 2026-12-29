import { NextResponse, after } from 'next/server';
import {
  processPendingIntros,
  processIntroMessageById,
  parseIntroMessage,
  INTRO_CHANNEL_ID,
} from '../../../../lib/onboardingProcessor';
import { supabaseAdmin as supabase } from '../../../../lib/supabaseAdmin';
import { performFullMmrRebuild } from '../../../../lib/mmr';
import { verifyBotSecret } from '../../../../lib/botAuth';
import { verifyAdminSession } from '../../../../lib/adminAuth';
import { discordFetch } from '../../../../lib/discordFetch';

/**
 * 認証: 1. CRON_SECRET (pg_cron/Vercel Cron), 2. Bot共有シークレット, 3. 管理者Cookieセッション
 */
async function authorizeRequest(req: Request): Promise<NextResponse | null> {
  const authHeader = req.headers.get('authorization') || '';
  const cronSecret = process.env.CRON_SECRET;
  const isCronOk = !!cronSecret && authHeader === `Bearer ${cronSecret}`;
  if (isCronOk) return null;

  const authResult = verifyBotSecret(req);
  if (authResult.ok) return null;

  // verifyAdminSession は { ok } を返す。以前は戻り値をそのまま真偽値として見ており、
  // オブジェクトは常に真なので誰でもこの処理を起動できた（2026-10-17 修正）
  const adminResult = await verifyAdminSession(req);
  if (adminResult.ok) return null;

  return NextResponse.json({ error: authResult.error || 'Unauthorized' }, { status: 401 });
}

/**
 * GET: 自己紹介チャンネルの最新メッセージと解析結果のプレビュー (ドライラン)
 */
export async function GET(req: Request) {
  try {
    const authError = await authorizeRequest(req);
    if (authError) return authError;

    const token = process.env.DISCORD_BOT_TOKEN;
    if (!token) {
      return NextResponse.json({ error: 'DISCORD_BOT_TOKEN is not set' }, { status: 500 });
    }

    const { searchParams } = new URL(req.url);
    const limit = parseInt(searchParams.get('limit') || '10', 10);

    const res = await discordFetch(
      `https://discord.com/api/v10/channels/${INTRO_CHANNEL_ID}/messages?limit=${limit}`,
      { headers: { Authorization: `Bot ${token}` } }
    );

    if (!res.ok) {
      return NextResponse.json({ error: `Discord API returned ${res.status}` }, { status: res.status });
    }

    const messages = await res.json();
    if (!Array.isArray(messages)) {
      return NextResponse.json({ messages: [] });
    }

    const preview = messages.map((m: any) => {
      const hasCheckReaction = Array.isArray(m.reactions) &&
        m.reactions.some((r: any) => r.emoji?.name === '✅');
      const parsed = parseIntroMessage(m.content);

      return {
        id: m.id,
        author: m.author?.username,
        authorDisplayName: m.author?.global_name || m.author?.username || '不明',
        authorId: m.author?.id,
        isBot: Boolean(m.author?.bot),
        content: typeof m.content === 'string' ? m.content : '',
        timestamp: m.timestamp,
        hasCheckReaction,
        parsed,
        willProcess: !m.author?.bot && !hasCheckReaction && !!parsed,
      };
    });

    return NextResponse.json({
      total: preview.length,
      pending: preview.filter((p: any) => p.willProcess).length,
      preview,
    });
  } catch (err: any) {
    console.error('[process-intro GET error]:', err);
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

/**
 * POST: 自己紹介未処理メッセージを検知し、名簿登録・ロール付与・個別チャンネル開通を実行
 */
export async function POST(req: Request) {
  try {
    const authError = await authorizeRequest(req);
    if (authError) return authError;

    let body: any = {};
    try {
      body = (await req.json()) || {};
    } catch {
      // bodyなしの場合はデフォルトオプションで実行
    }

    // 管理画面からの単発・手動オンボーディング実行（messageId + 任意の ignOverride 指定）
    if (typeof body?.messageId === 'string' && body.messageId.trim() !== '') {
      const singleRes = await processIntroMessageById({
        messageId: body.messageId.trim(),
        ignOverride: typeof body.ignOverride === 'string' ? body.ignOverride.trim() : null,
      });

      if (!singleRes.success) {
        const reasonMap: Record<string, string> = {
          INVALID_MESSAGE_ID: 'メッセージIDの形式が正しくありません。',
          INVALID_IGN_OVERRIDE: 'LoL ID は「名前#タグ」（例: Faker#KR1 / 太郎#JP1）の形式で入力してください。',
          NO_IGN_DETECTED: '自己紹介本文から LoL ID（名前#タグ）を検出できませんでした。正しい LoL ID を入力して再実行してください。',
          BOT_MESSAGE_NOT_ALLOWED: 'Bot の投稿は対象外です。',
        };
        return NextResponse.json(
          {
            status: 'ERROR',
            reason: singleRes.reason,
            message: reasonMap[singleRes.reason || ''] || `手動オンボーディングに失敗しました (${singleRes.reason || 'UNKNOWN'})`,
          },
          { status: 400 },
        );
      }

      after(async () => {
        try {
          console.log(`[process-intro manual after()] 手動登録 (${singleRes.user}) に伴い MMR自動リビルドを実行します...`);
          const res = await performFullMmrRebuild(supabase);
          console.log('[process-intro manual after()] MMR自動リビルド完了:', res.message);
        } catch (rebuildErr: any) {
          console.error('[process-intro manual after()] MMR自動リビルド失敗:', rebuildErr);
        }
      });

      return NextResponse.json({
        status: 'SUCCESS',
        mode: 'manual_single',
        processed: 1,
        user: singleRes.user,
        ign: singleRes.player?.ign,
        channelId: singleRes.channelId,
        rebuildScheduled: true,
      });
    }

    // タイムアウト防止のため、重い全選手MMRリビルドはレスポンス返却後に after() で実行する
    const result = await processPendingIntros({ ...body, skipRebuild: true });
    if (result.processed > 0) {
      after(async () => {
        try {
          console.log(`[process-intro after()] 新メンバー ${result.processed} 名の登録に伴い、MMR自動リビルドを非同期実行します...`);
          const res = await performFullMmrRebuild(supabase);
          console.log('[process-intro after()] MMR自動リビルド完了:', res.message);
        } catch (rebuildErr: any) {
          console.error('[process-intro after()] MMR自動リビルド失敗:', rebuildErr);
        }
      });
    }
    return NextResponse.json({
      status: 'SUCCESS',
      ...result,
      rebuildScheduled: result.processed > 0,
    });
  } catch (err: any) {
    console.error('[process-intro POST error]:', err);
    return NextResponse.json({ status: 'ERROR', message: err.message }, { status: 500 });
  }
}
