import { NextRequest, NextResponse } from 'next/server';
import { db } from '@talora/database';
import { loadCurrentScope, UnauthorizedError } from '@/lib/authorization';
import { logApiError } from '@/lib/api-logging';
import { rateLimit } from '@/lib/rateLimit';
import { createOtp, hashOtp } from '@/lib/otp';
import { sendEmail, escapeHtml } from '@/lib/email';

export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  try {
    const scopeHeader = request.headers.get('x-user-scope');
    if (!scopeHeader) return NextResponse.json({ code: 'UNAUTHORIZED' }, { status: 401 });
    const scope = await loadCurrentScope(scopeHeader);
    if (!(await rateLimit(`school-email-resend:${scope.userId}`, 3, 60 * 60 * 1000)).success) {
      return NextResponse.json({ code: 'TOO_MANY_REQUESTS', message: 'Too many code requests. Try again later.' }, { status: 429 });
    }
    const user = await db.user.findUnique({ where: { id: scope.userId }, select: {
      fullName: true,
      schoolEmail: true,
      schoolEmailVerifiedAt: true,
    } });
    if (!user?.schoolEmail) return NextResponse.json({ code: 'NO_SCHOOL_EMAIL' }, { status: 409 });
    if (user.schoolEmailVerifiedAt) return NextResponse.json({ success: true, alreadyVerified: true });

    const otp = createOtp();
    await db.user.update({ where: { id: scope.userId }, data: {
      schoolEmailVerificationToken: hashOtp(otp),
      schoolEmailVerificationExpires: new Date(Date.now() + 15 * 60 * 1000),
    } });
    const result = await sendEmail({
      to: user.schoolEmail,
      subject: 'Verify your school webmail for Talora',
      html: `<p>Hi ${escapeHtml(user.fullName)},</p><p>Your school webmail verification code is <strong>${otp}</strong>. It expires in 15 minutes. This verifies mailbox access only, not your student or registration numbers.</p>`,
    });
    if (!result.success) return NextResponse.json({ code: 'EMAIL_DELIVERY_FAILED', message: 'Talora could not send a code to your school webmail. Try again later.' }, { status: 503 });
    return NextResponse.json({ success: true });
  } catch (error) {
    if (error instanceof UnauthorizedError) return NextResponse.json({ code: 'UNAUTHORIZED' }, { status: 401 });
    logApiError('School email resend failed', error, { request, module: 'Auth', action: 'RESEND_SCHOOL_EMAIL' });
    return NextResponse.json({ code: 'INTERNAL_ERROR' }, { status: 500 });
  }
}
