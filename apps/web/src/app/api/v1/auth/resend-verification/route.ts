import { NextRequest, NextResponse } from 'next/server';
import { db } from '@talora/database';
import { sendEmail, escapeHtml } from '@/lib/email';
import { rateLimit } from '@/lib/rateLimit';
import { logApiError } from '@/lib/api-logging';
import { createOtp, hashOtp } from '@/lib/otp';

export const dynamic = 'force-dynamic';
const publicMessage = 'If the account needs verification, a code may be sent. Check your inbox and spam folder, or try again later.';
const publicResponse = () => NextResponse.json({ success: true, message: publicMessage });

export async function POST(req: NextRequest) {
  try {
    const ip = req.headers.get('x-forwarded-for') ?? '127.0.0.1';
    const { success } = await rateLimit(new URL(req.url).pathname + ":" + ip, 3, 60 * 60 * 1000); // Max 3 resend requests per hour
    
    if (!success) {
      return NextResponse.json(
        { error: 'Too many requests. Please wait a while before requesting a new code.' },
        { status: 429 }
      );
    }

    const body = await req.json();
    const { email } = body;

    if (typeof email !== 'string' || !email.trim() || email.length > 254) {
      return NextResponse.json({ error: 'Email is required.' }, { status: 400 });
    }

    const normalizedEmail = email.trim().toLowerCase();
    if (!(await rateLimit(`resend-verification:${normalizedEmail}`, 3, 60 * 60 * 1000)).success) {
      return publicResponse();
    }

    const user = await db.user.findUnique({ where: { email: normalizedEmail } });

    if (!user || user.isEmailVerified) return publicResponse();

    const otp = createOtp();
    const hashedOtp = hashOtp(otp);
    const expiresAt = new Date(Date.now() + 15 * 60 * 1000); // 15 minutes

    await db.user.update({
      where: { id: user.id },
      data: {
        verificationToken: hashedOtp,
        verificationTokenExpires: expiresAt,
      }
    });

    // Send the OTP via email
    const emailResult = await sendEmail({
      to: user.email,
      subject: 'Verify your Talora account',
      html: `
        <div style="font-family: Arial, sans-serif; padding: 20px;">
          <h2>Talora Verification Code</h2>
          <p>Hi ${escapeHtml(user.fullName)},</p>
          <p>Here is your new 6-digit code to verify your email address:</p>
          <h1 style="color: #D9531E; letter-spacing: 2px;">${otp}</h1>
          <p>This code will expire in 15 minutes.</p>
          <p>If you didn't request this, please ignore this email.</p>
        </div>
      `
    });

    if (!emailResult.success) {
      // A failed delivery must not invalidate a still-valid previous code.
      // Restore it only if another resend has not replaced this challenge.
      await db.user.updateMany({
        where: { id: user.id, verificationToken: hashedOtp, isEmailVerified: false },
        data: { verificationToken: user.verificationToken, verificationTokenExpires: user.verificationTokenExpires },
      });
      return publicResponse();
    }

    return publicResponse();
  } catch (error) {
    logApiError('Verification resend failed', error, { request: req, module: 'Auth', action: 'RESEND_VERIFICATION' });
    return NextResponse.json({ error: 'Internal server error.' }, { status: 500 });
  }
}
