import { NextResponse } from 'next/server';
import { db } from '@talora/database';
import { loadCurrentScope, UnauthorizedError } from '@/lib/authorization';

export const dynamic = 'force-dynamic';


export async function POST(request: Request) {
  if (request.headers.get('x-talora-client') === 'mobile') {
    try {
      const scopeHeader = request.headers.get('x-user-scope');
      if (!scopeHeader) return NextResponse.json({ code: 'UNAUTHORIZED' }, { status: 401 });
      const scope = await loadCurrentScope(scopeHeader);
      if (!scope.mobileSessionId) return NextResponse.json({ code: 'UNAUTHORIZED' }, { status: 401 });
      const revoked = await db.mobileSession.updateMany({
        where: { id: scope.mobileSessionId, userId: scope.userId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      if (revoked.count !== 1) return NextResponse.json({ code: 'UNAUTHORIZED' }, { status: 401 });
      await db.auditLog.create({
        data: { userId: scope.userId, action: 'USER_LOGOUT', details: JSON.stringify({ client: 'mobile' }) },
      });
      return NextResponse.json({ success: true });
    } catch (error) {
      if (error instanceof UnauthorizedError) {
        return NextResponse.json({ code: 'UNAUTHORIZED' }, { status: 401 });
      }
      return NextResponse.json({ code: 'LOGOUT_FAILED' }, { status: 500 });
    }
  }

  const scopeHeader = request.headers.get('x-user-scope');
  if (scopeHeader) {
    try {
      const scope = await loadCurrentScope(scopeHeader);
      await db.auditLog.create({
        data: { userId: scope.userId, action: 'USER_LOGOUT', details: JSON.stringify({ client: 'web' }) },
      });
    } catch {
      // Expired or invalidated web session must still clear the cookie.
    }
  }

  // Clear the cookie and redirect to login
  const response = NextResponse.redirect(new URL('/login', request.url), { status: 302 });
  response.cookies.set('talora_token', '', {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    maxAge: 0,
    path: '/',
  });
  return response;
}
