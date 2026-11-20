import { NextRequest, NextResponse } from 'next/server';
import { db } from '@talora/database';
import { loadCurrentScope, UnauthorizedError } from '@/lib/authorization';
import { rateLimit } from '@/lib/rateLimit';
import { logApiError } from '@/lib/api-logging';
import { matchesOtp } from '@/lib/otp';
import { sendEmail } from '@/lib/email';

export const dynamic = 'force-dynamic';

function getClientIp(request: NextRequest): string {
  return (
    request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    request.headers.get('x-real-ip')?.trim() ||
    '127.0.0.1'
  );
}

export async function POST(request: NextRequest) {
  try {
    const scopeHeader = request.headers.get('x-user-scope');
    if (!scopeHeader) return NextResponse.json({ code: 'UNAUTHORIZED' }, { status: 401 });
    const scope = await loadCurrentScope(scopeHeader);
    const ip = getClientIp(request);
    const ipLimit = await rateLimit(`verify-email-change:${ip}`, 10, 60 * 60 * 1000);
    const userLimit = await rateLimit(`verify-email-change:${scope.userId}`, 8, 60 * 60 * 1000);
    if (!ipLimit.success || !userLimit.success) {
      return NextResponse.json({ code: 'TOO_MANY_REQUESTS' }, { status: 429 });
    }

    const body = await request.json().catch(() => ({}));
    const otp = typeof body.otp === 'string' ? body.otp.trim() : '';
    if (!/^\d{6}$/.test(otp)) {
      return NextResponse.json({ code: 'BAD_REQUEST', message: 'Enter the 6-digit code.' }, { status: 400 });
    }

    const [user, pending] = await Promise.all([
      db.user.findUnique({ where: { id: scope.userId }, select: { id: true, email: true, fullName: true } }),
      db.pendingEmailChange.findUnique({ where: { userId: scope.userId } }),
    ]);
    const now = new Date();
    if (!user || !pending || pending.expiresAt < now || !matchesOtp(pending.verificationToken, otp)) {
      return NextResponse.json({
        code: 'INVALID_OR_EXPIRED_CODE',
        message: 'This code is invalid or expired. Request a new email change code.',
      }, { status: 400 });
    }

    const pendingEmail = pending.email;
    await db.$transaction(async transaction => {
      const changed = await transaction.pendingEmailChange.deleteMany({
        where: {
          userId: user.id,
          email: pendingEmail,
          verificationToken: pending.verificationToken,
          expiresAt: { gt: now },
        },
      });
      if (changed.count !== 1) throw new Error('EMAIL_CHANGE_NO_LONGER_PENDING');

      await transaction.user.update({
        where: { id: user.id },
        data: {
          email: pendingEmail,
          isEmailVerified: true,
          verificationToken: null,
          verificationTokenExpires: null,
          resetToken: null,
          resetTokenExpires: null,
          sessionVersion: { increment: 1 },
        },
      });

      await transaction.mobileSession.updateMany({
        where: { userId: user.id, revokedAt: null },
        data: { revokedAt: now },
      });
      await transaction.auditLog.create({
        data: { userId: user.id, action: 'EMAIL_CHANGED', details: '{}' },
      });
    });

    const notice = await sendEmail({
      to: user.email,
      subject: 'Your Talora email address changed',
      html: '<p>The email address on your Talora account was changed after the new address was verified. If you did not make this change, contact your institution administrator immediately.</p>',
    });
    if (!notice.success) logApiError('Previous email address change notification failed', 'EMAIL_DELIVERY_FAILED', { request, userId: user.id, module: 'Auth', action: 'VERIFY_EMAIL_CHANGE_NOTICE' });

    const response = NextResponse.json({
      success: true,
      message: 'Email updated. Sign in again with your new address.',
      notificationSent: notice.success,
    });
    response.cookies.delete('talora_token');
    return response;
  } catch (error) {
    if (error instanceof UnauthorizedError) return NextResponse.json({ code: 'UNAUTHORIZED' }, { status: 401 });
    const prismaCode = (error as { code?: string })?.code;
    if (prismaCode === 'P2021') {
      return NextResponse.json({
        code: 'EMAIL_CHANGE_NOT_READY',
        message: 'Email change verification is temporarily unavailable.',
      }, { status: 503 });
    }
    if (prismaCode === 'P2002') {
      return NextResponse.json({ code: 'EMAIL_UNAVAILABLE', message: 'This email address cannot be used.' }, { status: 409 });
    }
    if (error instanceof Error && error.message === 'EMAIL_CHANGE_NO_LONGER_PENDING') {
      return NextResponse.json({
        code: 'INVALID_OR_EXPIRED_CODE',
        message: 'This code is invalid or expired. Request a new email change code.',
      }, { status: 400 });
    }
    logApiError('Email change verification failed', prismaCode ?? 'UNKNOWN_ERROR', { request, module: 'Auth', action: 'VERIFY_EMAIL_CHANGE' });
    return NextResponse.json({ code: 'INTERNAL_ERROR' }, { status: 500 });
  }
}
