import { NextRequest, NextResponse } from 'next/server';
import { db } from '@talora/database';
import { loadCurrentScope, UnauthorizedError } from '@/lib/authorization';
import { logApiError } from '@/lib/api-logging';
import { rateLimit } from '@/lib/rateLimit';
import { matchesOtp } from '@/lib/otp';

export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  try {
    const scopeHeader = request.headers.get('x-user-scope');
    if (!scopeHeader) return NextResponse.json({ code: 'UNAUTHORIZED' }, { status: 401 });
    const scope = await loadCurrentScope(scopeHeader);
    if (!(await rateLimit(`school-email-verify:${scope.userId}`, 8, 60 * 60 * 1000)).success) {
      return NextResponse.json({ code: 'TOO_MANY_REQUESTS' }, { status: 429 });
    }

    const { otp } = await request.json();
    if (typeof otp !== 'string' || !/^\d{6}$/.test(otp)) {
      return NextResponse.json({ code: 'BAD_REQUEST', message: 'Enter the 6-digit code' }, { status: 400 });
    }
    const user = await db.user.findUnique({ where: { id: scope.userId }, select: {
      schoolEmail: true,
      schoolEmailVerifiedAt: true,
      schoolEmailVerificationToken: true,
      schoolEmailVerificationExpires: true,
    } });
    if (!user?.schoolEmail) return NextResponse.json({ code: 'NO_SCHOOL_EMAIL' }, { status: 409 });
    if (user.schoolEmailVerifiedAt) return NextResponse.json({ success: true, alreadyVerified: true });
    if (!user.schoolEmailVerificationExpires || user.schoolEmailVerificationExpires < new Date() || !matchesOtp(user.schoolEmailVerificationToken, otp)) {
      return NextResponse.json({ code: 'INVALID_OR_EXPIRED_CODE' }, { status: 400 });
    }

    await db.user.update({ where: { id: scope.userId }, data: {
      schoolEmailVerifiedAt: new Date(),
      schoolEmailVerificationToken: null,
      schoolEmailVerificationExpires: null,
    } });
    await db.auditLog.create({
      data: { userId: scope.userId, action: 'SCHOOL_EMAIL_VERIFIED', details: '{}' },
    });
    return NextResponse.json({ success: true });
  } catch (error) {
    if (error instanceof UnauthorizedError) return NextResponse.json({ code: 'UNAUTHORIZED' }, { status: 401 });
    logApiError('School email verification failed', error, { request, module: 'Auth', action: 'VERIFY_SCHOOL_EMAIL' });
    return NextResponse.json({ code: 'INTERNAL_ERROR' }, { status: 500 });
  }
}
