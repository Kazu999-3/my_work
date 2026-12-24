import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import {
  PILOT_SESSION_COOKIE,
  decodeAndVerifySession,
  slideSessionCookie,
  verifyToken,
  safeTimingCompare,
} from './lib/tokenAuth';

// 05_PILOT は個人用コクピットだが本番URLが公開されており、API は service role キーで
// DB を書き換えられる。全ページ・全APIをここで保護する。
//
// 入り方は2通り:
//   1. /login で合言葉を入力 ➔ 署名付きランダムセッションCookie発行
//   2. URL に ?token=合言葉 を付けて開く（ブックマーク用。回数制限のある /api/auth/link へ回す）
export async function proxy(request: NextRequest) {
  const { nextUrl } = request;

  // ?token= の照合は回数制限のある /api/auth/link で行う
  const queryToken = nextUrl.searchParams.get('token');
  if (queryToken !== null) {
    const clean = nextUrl.clone();
    clean.searchParams.delete('token');
    const link = new URL('/api/auth/link', request.url);
    link.searchParams.set('t', queryToken);
    link.searchParams.set('next', `${clean.pathname}${clean.search}`);
    return NextResponse.redirect(link);
  }

  // 静的ツールは認証不要で即座に利用可能
  if (nextUrl.pathname.startsWith('/tools/')) {
    return NextResponse.next();
  }

  // SPEC 50: 前日解析ダイジェストAPIはルート側で制御する
  // （保存済みのみシークレットなしで返却、未生成時の生成トリガーは x-digest-secret 照合必須）
  if (nextUrl.pathname === '/api/digest') {
    return NextResponse.next();
  }

  // GitHub Actions や常駐スクリプト・Bot（辞典統合、自動承認、最適化、自動リトライ、移設済み裏方Cron/通知等）は
  // Cookie を持てないため Bearer トークン（PILOT_SECRET_TOKEN / CRON_SECRET / SERVICE_ROLE_KEY）で受け付ける
  const BEARER_ALLOWED_PATHS = new Set([
    '/api/knowledge/integrate',
    '/api/knowledge/review',
    '/api/youtube/playlist/add',
    '/api/youtube/scout-champion',
    '/api/champions/optimize',
    '/api/lane-guides/optimize',
    '/api/admin/tasks/auto-retry',
    '/api/admin/notify',
    '/api/cron/soloq-coach',
    '/api/cron/soloq-trends',
    '/api/cron/freshness-check',
    '/api/soloq/history-sync',
    '/api/coach/feedback-scout',
    '/api/push/notify-admin',
  ]);
  if (BEARER_ALLOWED_PATHS.has(nextUrl.pathname)) {
    const auth = request.headers.get('authorization') || '';
    if (auth.startsWith('Bearer ')) {
      const token = auth.slice(7).trim();
      const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY;
      const cronSecret = process.env.CRON_SECRET;
      if (
        verifyToken(token) ||
        (cronSecret && safeTimingCompare(token, cronSecret.trim())) ||
        (serviceKey && safeTimingCompare(token, serviceKey.trim()))
      ) {
        return NextResponse.next();
      }
    }
    // 移行期間の後方互換: ワーカー通知エンドポイントのみ x-bot-secret (PORTAL_BOT_SECRET) も fail-closed で許可
    if (nextUrl.pathname === '/api/push/notify-admin') {
      const botSecretHeader = (request.headers.get('x-bot-secret') || '').trim();
      const expectedBotSecret = (process.env.PORTAL_BOT_SECRET || '').trim();
      if (botSecretHeader && expectedBotSecret && safeTimingCompare(botSecretHeader, expectedBotSecret)) {
        return NextResponse.next();
      }
    }
  }

  // 署名付きセッションCookieの検証（SPEC 02準拠）
  const sessionCookie = request.cookies.get(PILOT_SESSION_COOKIE)?.value;
  const sessionResult = await decodeAndVerifySession(sessionCookie);

  if (sessionResult.valid && sessionResult.session) {
    const res = NextResponse.next();
    // スライディングセッション更新（有効期限の半分を経過していたら自動延長）
    if (sessionResult.shouldSlide) {
      slideSessionCookie(res, sessionResult.session);
    }
    return res;
  }

  // 未認証時の処理
  if (nextUrl.pathname.startsWith('/api/')) {
    return NextResponse.json({ error: '認証が必要です。/login から合言葉を入力してください。' }, { status: 401 });
  }

  const login = new URL('/login', request.url);
  const next = nextUrl.clone();
  next.searchParams.delete('token');
  login.searchParams.set('next', `${next.pathname}${next.search}`);
  return NextResponse.redirect(login);
}

export const config = {
  // ログイン画面とその API、静的ファイル・PWA のアイコン/マニフェストは除外する
  matcher: [
    '/((?!login|tools/|api/auth/|_next/static|_next/image|favicon\\.ico|icon\\.png|icons/|manifest\\.webmanifest|robots\\.txt).*)',
  ],
};
