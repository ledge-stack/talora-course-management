import { NextRequest, NextResponse } from 'next/server';
import { logApiError } from '@/lib/api-logging';
import { db } from '@talora/database';
import { hashPassword } from '@talora/auth';
import { sendEmail, escapeHtml } from '@/lib/email';
import { rateLimit } from '@/lib/rateLimit';
import { verifyFirebaseToken } from '@/lib/firebase-admin';
import { createOtp, hashOtp } from '@/lib/otp';
import { isSchoolEmailAddress } from '@/lib/school-email';
import { POLICY_VERSION } from '@/lib/policy';

export const dynamic = 'force-dynamic';


export async function POST(req: NextRequest) {
  try {
    const ip = req.headers.get('x-forwarded-for') ?? '127.0.0.1';
    const { success } = await rateLimit(new URL(req.url).pathname + ":" + ip, 3, 60 * 1000); // 3 requests per minute
    
    if (!success) {
      return NextResponse.json(
        { error: 'Too many requests. Try again later.' },
        { status: 429 }
      );
    }

    const body = await req.json();
    // eslint-disable-next-line prefer-const
    let { fullName, email, studentNumber, registrationNumber, phoneNumber, password, schoolEmail } = body;

    if (!fullName || !email || !studentNumber || !registrationNumber || !phoneNumber || !password) {
      return NextResponse.json({ error: 'All fields are required.' }, { status: 400 });
    }
    if (body.acceptedTerms !== true) return NextResponse.json({ error: 'Terms acceptance is required.' }, { status: 400 });



    studentNumber = studentNumber.replace(/\s+/g, '');
    registrationNumber = registrationNumber.replace(/\s+/g, '').toUpperCase();
    email = email.trim().toLowerCase();
    schoolEmail = typeof schoolEmail === 'string' && schoolEmail.trim() ? schoolEmail.trim().toLowerCase() : null;

    if (password.length < 8) {
      return NextResponse.json({ error: 'Password must be at least 8 characters long.' }, { status: 400 });
    }

    // Email domain restriction removed to allow any email

    const studentNumberRegex = /^[1-2][0-9]007\d{5}$/;
    if (!studentNumberRegex.test(studentNumber)) {
      return NextResponse.json({ error: 'Invalid Student Number format. It should look like 2400712345 or 1900712345.' }, { status: 400 });
    }

    const regNumberRegex = /^[1-2][0-9]\/[UXIE]\/\d{4,5}(?:\/(?:EVE|PS|PSA))?$/;
    if (!regNumberRegex.test(registrationNumber)) {
      return NextResponse.json({ error: 'Invalid Registration Number format. It should look like 24/U/12345 or 19/U/0349.' }, { status: 400 });
    }

    const snYear = studentNumber.substring(0, 2);
    const rnYear = registrationNumber.substring(0, 2);
    if (snYear !== rnYear) {
      return NextResponse.json({ error: 'The admission year in your Student Number and Registration Number must match.' }, { status: 400 });
    }

    const existingUser = await db.user.findUnique({ where: { email } });
    if (existingUser) {
      return NextResponse.json({ error: 'An account with this email already exists. Please log in.' }, { status: 400 });
    }

    // Get default institution
    const institution = await db.institution.findFirst();
    if (!institution) {
      return NextResponse.json({ error: 'Platform configuration error: No institution found.' }, { status: 500 });
    }

    if (!schoolEmail && isSchoolEmailAddress(email, institution.schoolEmailDomains)) schoolEmail = email;
    if (schoolEmail && !isSchoolEmailAddress(schoolEmail, institution.schoolEmailDomains)) {
      return NextResponse.json({ error: 'Use your institution’s school webmail address, or leave this field blank and continue with limited access.' }, { status: 400 });
    }

    const { firebaseIdToken } = body;
    if (!firebaseIdToken) {
      return NextResponse.json({ error: 'Phone verification is required. Please verify your phone number first.' }, { status: 400 });
    }

    // Verify Firebase token
    let decodedToken;
    try {
      decodedToken = await verifyFirebaseToken(firebaseIdToken);
    } catch (error) {
      return NextResponse.json({ error: 'Invalid or expired phone verification token.' }, { status: 401 });
    }

    // Optional: check if phone number matches
    // Note: Firebase numbers are in E.164 format (e.g. +256701234567)
    if (decodedToken.phone_number !== phoneNumber) {
      return NextResponse.json({ error: 'The verified phone number does not match the provided phone number.' }, { status: 400 });
    }

    const hashedPassword = await hashPassword(password);
    const emailOtp = createOtp();
    const schoolEmailOtp = schoolEmail && schoolEmail !== email ? createOtp() : null;
    const otpExpiresAt = new Date(Date.now() + 15 * 60 * 1000);

    const newUser = await db.user.create({
      data: {
        fullName,
        email,
        studentNumber,
        registrationNumber,
        phoneNumber,
        phoneVerifiedAt: new Date(),
        schoolEmail,
        schoolEmailVerificationToken: schoolEmailOtp ? hashOtp(schoolEmailOtp) : null,
        schoolEmailVerificationExpires: schoolEmailOtp ? otpExpiresAt : null,
        verificationToken: hashOtp(emailOtp),
        verificationTokenExpires: otpExpiresAt,
        acceptedTerms: body.acceptedTerms,
        passwordHash: hashedPassword,
        institutionId: institution.id,
        isEmailVerified: false,
      }
    });

    // Assign generic STUDENT role (without a specific class for now, they will enroll in offerings manually)
    await db.userRole.create({
      data: {
        userId: newUser.id,
        role: 'STUDENT'
      }
    });

    if (db.auditLog?.create) {
      await db.auditLog.create({
        data: {
          userId: newUser.id,
          action: 'POLICY_CONSENT_RECORDED',
          details: JSON.stringify({
            policyVersion: POLICY_VERSION,
            channel: 'web-register',
          }),
        },
      });
    }

    const emailVerification = await sendEmail({
      to: email,
      subject: 'Verify your Talora email address',
      html: `<p>Hi ${escapeHtml(fullName)},</p><p>Your Talora email verification code is <strong>${emailOtp}</strong>. It expires in 15 minutes.</p>`,
    });
    let schoolEmailVerificationSent = false;
    if (schoolEmail && schoolEmailOtp) {
      const schoolVerification = await sendEmail({
        to: schoolEmail,
        subject: 'Verify your school webmail for Talora',
        html: `<p>Hi ${escapeHtml(fullName)},</p><p>Your school webmail verification code is <strong>${schoolEmailOtp}</strong>. It expires in 15 minutes. This confirms access to the mailbox only; it does not verify your student or registration numbers.</p>`,
      });
      schoolEmailVerificationSent = schoolVerification.success;
    }

    return NextResponse.json({
      success: true,
      userId: newUser.id,
      requiresVerification: true,
      verificationEmailSent: emailVerification.success,
      requiresSchoolEmailVerification: !!schoolEmail,
      schoolEmailVerificationSent,
    }, { status: 201 });
  } catch (err: any) {
    logApiError('Registration error', err, { request: req, module: 'Auth', action: 'REGISTER' });
    if (err.code === 'P2002') {
      return NextResponse.json({ error: 'This Student Number or Registration Number is already registered.' }, { status: 400 });
    }
    return NextResponse.json({ error: 'Internal server error during registration.' }, { status: 500 });
  }
}
