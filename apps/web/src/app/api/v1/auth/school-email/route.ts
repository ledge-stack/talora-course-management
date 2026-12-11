import { NextRequest, NextResponse } from 'next/server';
import { db } from '@talora/database';
import { loadCurrentScope, UnauthorizedError } from '@/lib/authorization';
import { logApiError } from '@/lib/api-logging';
import { rateLimit } from '@/lib/rateLimit';
import { createOtp, hashOtp } from '@/lib/otp';
import { sendEmail, escapeHtml } from '@/lib/email';
import { isSchoolEmailAddress } from '@/lib/school-email';

export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  try {
    const scopeHeader = request.headers.get('x-user-scope');
    if (!scopeHeader) return NextResponse.json({ code: 'UNAUTHORIZED' }, { status: 401 });
    const scope = await loadCurrentScope(scopeHeader);
    if (!(await rateLimit(`school-email-set:${scope.userId}`, 3, 60 * 60 * 1000)).success) {
      return NextResponse.json({ code: 'TOO_MANY_REQUESTS', message: 'Too many code requests. Try again later.' }, { status: 429 });
    }

    const body = await request.json();
    const schoolEmail = typeof body.schoolEmail === 'string' ? body.schoolEmail.trim().toLowerCase() : '';
    if (!schoolEmail || schoolEmail.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(schoolEmail)) {
      return NextResponse.json({ code: 'BAD_REQUEST', message: 'Enter a valid school webmail address' }, { status: 400 });
    }
    const user = await db.user.findUnique({ where: { id: scope.userId }, include: { institution: true } });
    if (!user) return NextResponse.json({ code: 'UNAUTHORIZED' }, { status: 401 });
    if (!isSchoolEmailAddress(schoolEmail, user.institution.schoolEmailDomains)) {
      return NextResponse.json({ code: 'INVALID_SCHOOL_DOMAIN', message: 'Use an address from your institution’s school webmail domain' }, { status: 400 });
    }
    if (user.schoolEmailVerifiedAt) {
      if (user.schoolEmail === schoolEmail) return NextResponse.json({ success: true, alreadyVerified: true });
      return NextResponse.json({ code: 'CONTACT_ADMIN', message: 'Contact your institution administrator to change a verified school email' }, { status: 409 });
    }

    const otp = createOtp();
    await db.user.update({ where: { id: user.id }, data: {
      schoolEmail,
      schoolEmailVerifiedAt: null,
      schoolEmailVerificationToken: hashOtp(otp),
      schoolEmailVerificationExpires: new Date(Date.now() + 15 * 60 * 1000),
    } });
    const sent = await sendEmail({
      to: schoolEmail,
      subject: 'Verify your school webmail for Talora',
      html: `<p>Hi ${escapeHtml(user.fullName)},</p><p>Your school webmail verification code is <strong>${otp}</strong>. It expires in 15 minutes. This confirms access to the mailbox only; it does not verify your student or registration numbers.</p>`,
    });
    if (!sent.success) return NextResponse.json({ code: 'EMAIL_DELIVERY_FAILED', message: 'Talora could not send a code to your school webmail. Try again later.' }, { status: 503 });
    return NextResponse.json({ success: true });
  } catch (error) {
    if (error instanceof UnauthorizedError) return NextResponse.json({ code: 'UNAUTHORIZED' }, { status: 401 });
    if ((error as { code?: string }).code === 'P2002') return NextResponse.json({ code: 'SCHOOL_EMAIL_IN_USE' }, { status: 409 });
    logApiError('School email setup failed', error, { request, module: 'Auth', action: 'SET_SCHOOL_EMAIL' });
    return NextResponse.json({ code: 'INTERNAL_ERROR' }, { status: 500 });
  }
}
