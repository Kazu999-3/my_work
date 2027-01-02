import type { Instrumentation } from 'next';

// サーバー側で捕まえられなかったエラーを 05_PILOT 直結で #エラーログ へ送る（2027-01-02 旧04依存を解消）。
// DISCORD_PILOT_WEBHOOK_URL 未設定で配信できなかった場合のみ旧04ポータルへフォールバックする。
const LEGACY_PORTAL_ORIGIN = 'https://my-work-8jbd.vercel.app';

export const onRequestError: Instrumentation.onRequestError = async (err, request, context) => {
  if (process.env.NEXT_RUNTIME !== 'nodejs' || process.env.NODE_ENV !== 'production') return;
  const e = err instanceof Error ? err : new Error(String(err));
  const source = context.routeType === 'action' ? 'SERVER_ACTION' : 'API';
  const cleanPath = request.path.split('?')[0];

  try {
    const { createPilotAdminNotification } = await import('@/lib/adminNotify');
    const result = await createPilotAdminNotification({
      type: 'error_log',
      title: `❌ [05/${source}] ${e.message.slice(0, 80)}`,
      body: [
        `経路: ${request.method} ${cleanPath}`,
        `内容: ${e.message.slice(0, 400)}`,
        e.stack ? `スタック:\n\`\`\`\n${e.stack.slice(0, 1200)}\n\`\`\`` : '',
      ]
        .filter(Boolean)
        .join('\n\n'),
      url: cleanPath.startsWith('/') ? cleanPath : '/',
      data: { app: '05', source, path: cleanPath, method: request.method },
      level: 'error',
    });
    if (result?._webhookDelivered) return;
  } catch (notifyErr) {
    console.error('[instrumentation] 直接エラー通知に失敗、旧ポータルへフォールバック:', notifyErr);
  }

  try {
    await fetch(`${LEGACY_PORTAL_ORIGIN}/api/logs/error`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'https://ktm-pilot.vercel.app' },
      body: JSON.stringify({
        app: '05',
        source,
        message: e.message,
        stack: e.stack,
        path: cleanPath,
        method: request.method,
      }),
      signal: AbortSignal.timeout(5000),
    });
  } catch (fallbackErr) {
    console.error('[instrumentation] エラーログへの送信に失敗:', fallbackErr);
  }
};
