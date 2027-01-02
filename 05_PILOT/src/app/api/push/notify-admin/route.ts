import { NextRequest, NextResponse } from 'next/server';
import { createPilotAdminNotification } from '@/lib/adminNotify';
import { apiErrorResponse } from '@/lib/apiError';

// ============================================================
// 外部ワーカー（edge_cloud_worker.py / herald.py）からの管理者通知登録（04_PORTAL から 05_PILOT へ移設完了）
// 認証は src/proxy.ts（Bearer または x-bot-secret / PORTAL_BOT_SECRET）で fail-closed 保護。
// ============================================================

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const { type, title, body, url, data, level } = await req.json();
    if (!type || !title) {
      return NextResponse.json({ error: 'type と title は必須です。' }, { status: 400 });
    }
    // 記事の再解析（完了/失敗）は承認画面上で完結するため通知センターへの登録を遮断
    if (type === 'edge_task' && (String(title).includes('記事の再解析') || url === '/admin/review')) {
      return NextResponse.json({ success: true, skipped: true });
    }
    // 失敗は #エラーログ にも送る。level を送らない古い送り元は「❌」始まりの見出しで判定
    const isError = level === 'error' || String(title).startsWith('❌');
    const row = await createPilotAdminNotification({
      type: String(type),
      title: String(title),
      body: body != null ? String(body) : null,
      url: url != null ? String(url) : null,
      data: data && typeof data === 'object' ? data : null,
      level: isError ? 'error' : undefined,
    });
    return NextResponse.json({ success: true, notification: row });
  } catch (err: unknown) {
    return apiErrorResponse(err, '管理者通知の登録に失敗しました。', 500, '[push/notify-admin] POST');
  }
}
