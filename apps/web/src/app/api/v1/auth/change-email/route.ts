import { NextRequest, NextResponse } from 'next/server';
import { db } from '@talora/database';
import { loadCurrentScope, UnauthorizedError } from '@/lib/authorization';
import { rateLimit } from '@/lib/rateLimit';
import { logApiError } from '@/lib/api-logging';
import { createOtp, hashOtp } from '@/lib/otp';
import { escapeHtml, sendEmail } from '@/lib/email';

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
    const ipLimit = await rateLimit(`change-email:${ip}`, 10, 60 * 60 * 1000);
    const userLimit = await rateLimit(`change-email:${scope.userId}`, 3, 60 * 60 * 1000);
    if (!ipLimit.success || !userLimit.success) {
      return NextResponse.json({ code: 'TOO_MANY_REQUESTS' }, { status: 429 });
    }

    const body = await request.json().catch(() => ({}));
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return NextResponse.json({ code: 'BAD_REQUEST', message: 'Enter a valid email address.' }, { status: 400 });
    }

    const user = await db.user.findUnique({
      where: { id: scope.userId },
      select: { id: true, email: true, fullName: true },
    });
    if (!user) return NextResponse.json({ code: 'UNAUTHORIZED' }, { status: 401 });
    if (email === user.email.toLowerCase()) {
      return NextResponse.json({ success: true, alreadyCurrent: true });
    }

    const conflict = await db.user.findFirst({
      where: {
        id: { not: user.id },
        OR: [{ email }, { pendingEmailChange: { is: { email } } }],
      },
      select: { id: true },
    });
    if (conflict) {
      return NextResponse.json({ code: 'EMAIL_UNAVAILABLE', message: 'This email address cannot be used.' }, { status: 409 });
    }

    const otp = createOtp();
    const expiresAt = new Date(Date.now() + 15 * 60 * 1000);
    await db.$transaction([
      db.pendingEmailChange.upsert({
        where: { userId: user.id },
        create: { userId: user.id, email, verificationToken: hashOtp(otp), expiresAt },
        update: { email, verificationToken: hashOtp(otp), expiresAt },
      }),
      db.auditLog.create({
        data: { userId: user.id, action: 'EMAIL_CHANGE_REQUESTED', details: '{}' },
      }),
    ]);

    const delivery = await sendEmail({
      to: email,
      subject: 'Verify your new Talora email address',
      html: `<p>Hi ${escapeHtml(user.fullName)},</p><p>Your email change code is <strong>${otp}</strong>. It expires in 15 minutes. Your current email remains active until you verify this code.</p><p>If you did not request this change, ignore this email. Your account email has not changed.</p>`,
    });
    if (!delivery.success) {
      await db.pendingEmailChange.deleteMany({
        where: { userId: user.id, email },
      });
      return NextResponse.json({
        code: 'EMAIL_DELIVERY_FAILED',
        message: 'The verification email could not be sent. Your current email is unchanged.',
      }, { status: 503 });
    }

    return NextResponse.json({
      success: true,
      message: 'A verification code was sent. Your current email remains active until the code is confirmed.',
    });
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
    logApiError('Email change request failed', prismaCode ?? 'UNKNOWN_ERROR', { request, module: 'Auth', action: 'CHANGE_EMAIL' });
    return NextResponse.json({ code: 'INTERNAL_ERROR' }, { status: 500 });
  }
}
