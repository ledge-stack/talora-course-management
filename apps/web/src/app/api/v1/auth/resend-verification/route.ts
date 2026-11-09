import { NextRequest, NextResponse } from 'next/server';
import { db } from '@talora/database';
import { sendEmail, escapeHtml } from '@/lib/email';
import { rateLimit } from '@/lib/rateLimit';
import { createOtp, hashOtp } from '@/lib/otp';

export const dynamic = 'force-dynamic';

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
      return NextResponse.json({ error: 'Too many requests. Please wait before requesting another code.' }, { status: 429 });
    }

    const user = await db.user.findUnique({ where: { email: normalizedEmail } });

    if (!user) {
      return NextResponse.json({ error: 'User not found.' }, { status: 404 });
    }

    if (user.isEmailVerified) {
      return NextResponse.json({ error: 'Email is already verified. Please log in.' }, { status: 400 });
    }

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
          <h1 style="color: #4F46E5; letter-spacing: 2px;">${otp}</h1>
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
      return NextResponse.json({ error: 'Failed to resend verification email. Please check your email configuration or try again.' }, { status: 500 });
    }

    return NextResponse.json({ success: true, message: 'A new verification code has been sent.' }, { status: 200 });
  } catch (err: any) {
    console.error('Resend Verification Error:', err);
    return NextResponse.json({ error: 'Internal server error.' }, { status: 500 });
  }
}
