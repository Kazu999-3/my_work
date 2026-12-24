import { NextRequest, NextResponse } from 'next/server';
import { verifyBotSecret } from '../../../../lib/botAuth';
import { createAdminNotification } from '../../../../lib/notify';

// [2026-12-24 05_PILOT へ移設済み・移行互換のため残置]
// 現行の本番呼び出し元（edge_cloud_worker.py / herald.py）は
// https://ktm-pilot.vercel.app/api/push/notify-admin へ移行済み。
// ローカルのPython自動化(herald.py)から呼ばれるエンドポイント。
// 辞典更新・YouTube解析完了など、これまでDiscordのみに届いていた通知を
// ポータルの通知履歴＋プッシュ通知にも流す。認証はktm_bot(Cloudflare Workers)と
// 同じ x-bot-secret / PORTAL_BOT_SECRET を流用する(未設定の間はfail-open)。
export async function POST(req: NextRequest) {
  const authResult = verifyBotSecret(req);
  if (!authResult.ok) {
    return NextResponse.json({ error: authResult.error }, { status: 401 });
  }

  try {
    const { type, title, body, url, icon, data, level } = await req.json();
    if (!type || !title) {
      return NextResponse.json({ error: 'type と title は必須です。' }, { status: 400 });
    }
    // ユーザー要望: 記事の再解析（完了/失敗）は承認画面上で完結するため通知センターへの登録を遮断
    if (type === 'edge_task' && (String(title).includes('記事の再解析') || url === '/admin/review')) {
      return NextResponse.json({ success: true, skipped: true });
    }
    // 失敗は #エラーログ にも送る。level を送らない古い送り元(PCデーモン・herald)は「❌」始まりの見出しで判定する
    const isError = level === 'error' || String(title).startsWith('❌');
    const row = await createAdminNotification({ type, title, body, url, icon, data, level: isError ? 'error' : undefined });
    return NextResponse.json({ success: true, notification: row });
  } catch (err: any) {
    console.error('[push/notify-admin] POST error:', err);
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
