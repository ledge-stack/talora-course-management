import { NextResponse } from 'next/server';
import { db } from '@talora/database';
import { rateLimit } from '@/lib/rateLimit';
import { logApiError } from '@/lib/api-logging';
import { sendEmail, escapeHtml } from '@/lib/email';
import { createOtp, hashOtp } from '@/lib/otp';

export const dynamic = 'force-dynamic';
const publicMessage = 'If an account matches, a reset email has been sent.';

export async function POST(req: Request) {
  try {
    const ip = req.headers.get('x-forwarded-for') ?? '127.0.0.1';
    const { success } = await rateLimit(new URL(req.url).pathname + ":" + ip, 3, 60 * 1000); // 3 requests per minute
    
    if (!success) {
      return NextResponse.json(
        { error: 'Too many requests. Try again later.' },
        { status: 429 }
      );
    }

    const body = await req.json().catch(() => ({}));
    const { identifier } = body;

    if (typeof identifier !== 'string' || !identifier.trim()) {
      return NextResponse.json({ code: 'BAD_REQUEST', message: 'Email is required' }, { status: 400 });
    }
    const email = identifier.trim().toLowerCase();
    if (!(await rateLimit(`forgot:${email}`, 3, 60 * 60 * 1000)).success)
      return NextResponse.json({ message: publicMessage });

    // Recovery is email-only; student and registration numbers are not credentials.
    const user = await db.user.findUnique({ where: { email } });

    if (!user) {
      // Return success anyway to prevent user enumeration
      return NextResponse.json({ message: publicMessage });
    }

    // Generate OTP
    const otp = createOtp();
    const expiresAt = new Date(Date.now() + 15 * 60 * 1000); // 15 minutes

    await db.user.update({
      where: { id: user.id },
      data: {
        resetToken: hashOtp(otp),
        resetTokenExpires: expiresAt
      }
    });

    // Send the OTP via email
    const delivery = await sendEmail({
      to: user.email,
      subject: 'Password Reset Request',
      html: `
        <div style="font-family: Arial, sans-serif; padding: 20px;">
          <h2>Password Reset</h2>
          <p>Hi ${escapeHtml(user.fullName)},</p>
          <p>We received a request to reset your password. Here is your 6-digit code:</p>
          <h1 style="color: #4F46E5; letter-spacing: 2px;">${otp}</h1>
          <p>This code will expire in 15 minutes.</p>
          <p>If you didn't request this, please ignore this email.</p>
        </div>
      `
    });
    if (!delivery.success) logApiError('Password reset email delivery failed', 'EMAIL_DELIVERY_FAILED', { request: req, userId: user.id, module: 'Auth', action: 'FORGOT_PASSWORD_EMAIL' });
    return NextResponse.json({ message: publicMessage });
  } catch (error) {
    logApiError('Password reset request failed', error, { request: req, module: 'Auth', action: 'FORGOT_PASSWORD' });
    return NextResponse.json({ code: 'INTERNAL_ERROR', message: 'An error occurred while submitting the request' }, { status: 500 });
  }
}
