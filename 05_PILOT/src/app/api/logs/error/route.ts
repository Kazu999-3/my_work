import { NextRequest, NextResponse } from 'next/server';
import { createPilotAdminNotification } from '@/lib/adminNotify';
import { apiErrorResponse } from '@/lib/apiError';

export const dynamic = 'force-dynamic';

/**
 * 05_PILOT 完結のクライアントUIエラー受付API（2027-01-02 旧04ポータル依存を解消）。
 * 認証は src/proxy.ts のセッションCookieで保護済み。
 */
export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const source = String(body?.source || 'CLIENT').slice(0, 40);
    const message = String(body?.message || 'Client UI Error').slice(0, 300);
    const stack = body?.stack ? String(body.stack).slice(0, 1200) : '';
    const path = String(body?.path || '/').slice(0, 200);
    const userAgent = String(body?.userAgent || '').slice(0, 200);

    const detailLines = [
      `画面: ${path}`,
      `内容: ${message}`,
      stack ? `スタック:\n\`\`\`\n${stack}\n\`\`\`` : '',
      userAgent ? `UA: ${userAgent}` : '',
    ].filter(Boolean);

    const row = await createPilotAdminNotification({
      type: 'error_log',
      title: `❌ [05/${source}] ${message.slice(0, 80)}`,
      body: detailLines.join('\n\n'),
      url: path.startsWith('/') ? path : '/',
      data: { app: '05', source, path },
      level: 'error',
    });

    return NextResponse.json({ ok: true, delivered: Boolean(row?._webhookDelivered) });
  } catch (err: unknown) {
    return apiErrorResponse(err, 'エラーログの記録に失敗しました。', 500, '[api/logs/error]');
  }
}
