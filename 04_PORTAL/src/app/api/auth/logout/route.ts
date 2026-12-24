import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { ADMIN_SESSION_COOKIE } from '../../../../lib/adminSession';
import { USER_SESSION_COOKIE } from '../../../../lib/userSession';

export const dynamic = 'force-dynamic';

export async function POST() {
  const cookieStore = await cookies();
  cookieStore.delete(USER_SESSION_COOKIE);
  cookieStore.delete(ADMIN_SESSION_COOKIE);

  const clearOptions = {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax' as const,
    path: '/',
    maxAge: 0,
  };

  const response = NextResponse.json({ success: true });
  response.cookies.set(USER_SESSION_COOKIE, '', clearOptions);
  response.cookies.set(ADMIN_SESSION_COOKIE, '', clearOptions);

  return response;
}
