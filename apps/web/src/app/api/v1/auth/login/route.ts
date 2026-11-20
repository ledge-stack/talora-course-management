import { NextResponse } from 'next/server';
import { db } from '@talora/database';
import { verifyPassword, signJwt } from '@talora/auth';
import type { UserScope, Role } from '@talora/auth';
import { rateLimit } from '@/lib/rateLimit';
import { logApiError } from '@/lib/api-logging';

export const dynamic = 'force-dynamic';


function getClientIp(request: Request): string {
  return (
    request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    request.headers.get('x-real-ip')?.trim() ||
    '127.0.0.1'
  );
}

export async function POST(request: Request) {
  try {
    const ip = getClientIp(request);
    const { success } = await rateLimit(`${new URL(request.url).pathname}:${ip}`, 5, 15 * 60 * 1000); // 5 requests per 15 minutes
    
    if (!success) {
      return NextResponse.json(
        { code: 'TOO_MANY_REQUESTS', message: 'Too many login attempts. Try again later.' },
        { status: 429 }
      );
    }

    const body = await request.json();
    const { email, password, rememberMe } = body;
    const isMobileClient = request.headers.get('x-talora-client') === 'mobile';

    if (!email || !password) {
      return NextResponse.json(
        { code: 'BAD_REQUEST', message: 'Email and password are required' },
        { status: 400 }
      );
    }
    if (!(await rateLimit(`login:${String(email).trim().toLowerCase()}`, 10, 15 * 60 * 1000)).success)
      return NextResponse.json({ code: 'TOO_MANY_REQUESTS' }, { status: 429 });

    const user = await db.user.findUnique({
      where: { email: String(email).trim().toLowerCase() },
      include: {
        roles: true,
      },
    });

    if (!user || !user.isActive) {
      return NextResponse.json(
        { code: 'UNAUTHORIZED', message: 'Invalid email or password' },
        { status: 401 }
      );
    }



    const isPasswordValid = await verifyPassword(password, user.passwordHash);

    if (!isPasswordValid) {
      await db.auditLog.create({
        data: {
          userId: user.id,
          action: 'USER_LOGIN_FAILED',
          details: JSON.stringify({ reason: 'INVALID_CREDENTIALS', client: isMobileClient ? 'mobile' : 'web' }),
        },
      });
      return NextResponse.json(
        { code: 'UNAUTHORIZED', message: 'Invalid email or password' },
        { status: 401 }
      );
    }

    // Newly registered accounts keep a pending email challenge. Let a returning
    // student resume verification with their password, without issuing a session.
    // Legacy/imported accounts without a challenge retain their existing path.
    if (!user.isEmailVerified && user.verificationToken) {
      return NextResponse.json({
        code: 'EMAIL_VERIFICATION_REQUIRED',
        message: 'Verify your sign-in email to continue.',
        requiresVerification: true,
      }, { status: 403 });
    }

    // Construct the UserScope payload for the JWT
    const payload: UserScope = {
      userId: user.id,
      sessionVersion: user.sessionVersion,
      roles: user.roles.map(r => ({
        role: r.role as Role,
        classId: r.classId || undefined,
        // offeringId and groupId would ideally be mapped here if we expanded the UserRole model
        // For MVP, we'll keep it simple and base it off what's in the DB.
      })),
    };

    const mobileSession = isMobileClient
      ? await db.mobileSession.create({
          data: {
            userId: user.id,
            sessionVersion: user.sessionVersion,
            expiresAt: new Date(Date.now() + 12 * 60 * 60 * 1000),
          },
          select: { id: true, expiresAt: true },
        })
      : null;
    const token = await signJwt({
      ...payload,
      ...(mobileSession ? { mobileSessionId: mobileSession.id } : {}),
    }, mobileSession ? '12h' : rememberMe ? '30d' : '7d');

    await db.auditLog.create({
      data: {
        userId: user.id,
        action: 'USER_LOGIN',
        details: JSON.stringify({ client: mobileSession ? 'mobile' : 'web' }),
      },
    });

    const response = NextResponse.json({
      message: 'Logged in successfully',
      token: token,
      user: {
        id: user.id,
        email: user.email,
        fullName: user.fullName,
        roles: payload.roles,
      },
    });

    if (!mobileSession) {
      // Keep the existing browser session cookie behavior unchanged.
      response.cookies.set({
        name: 'talora_token',
        value: token,
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'lax',
        path: '/',
        maxAge: rememberMe ? 60 * 60 * 24 * 30 : 60 * 60 * 24 * 7,
      });
    }

    return response;
  } catch (error) {
    logApiError('Login error', error, { request, module: 'Auth', action: 'LOGIN' });
    return NextResponse.json(
      { code: 'INTERNAL_ERROR', message: 'An unexpected error occurred' },
      { status: 500 }
    );
  }
}
