import { NextRequest, NextResponse } from 'next/server';
import { db } from '@talora/database';
import { verifyPassword, hashPassword } from '@talora/auth';
import { loadCurrentScope, UnauthorizedError } from '@/lib/authorization';
import { rateLimit } from '@/lib/rateLimit';
import { logApiError } from '@/lib/api-logging';

export const dynamic = 'force-dynamic';

export async function PUT(req: NextRequest) {
  let userId: string | undefined;
  try {
    const scopeHeader = req.headers.get('x-user-scope');
    if (!scopeHeader) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const scope = await loadCurrentScope(scopeHeader);
    userId = scope.userId;

    const rl = await rateLimit(`change-password:${userId}`, 5, 15 * 60 * 1000);
    if (!rl.success) {
      return NextResponse.json(
        { error: 'Too many password change attempts. Try again later.' },
        {
          status: 429,
          headers: { 'Retry-After': String(Math.max(1, Math.ceil((rl.reset - Date.now()) / 1000))) },
        },
      );
    }

    const body = await req.json().catch(() => null);
    const currentPassword = body && typeof body === 'object' ? (body as { currentPassword?: unknown }).currentPassword : undefined;
    const newPassword = body && typeof body === 'object' ? (body as { newPassword?: unknown }).newPassword : undefined;

    if (typeof currentPassword !== 'string' || !currentPassword || typeof newPassword !== 'string' || !newPassword) {
      return NextResponse.json({ error: 'Current password and new password are required' }, { status: 400 });
    }

    if (newPassword.length < 8) {
      return NextResponse.json({ error: 'New password must be at least 8 characters long' }, { status: 400 });
    }

    const user = await db.user.findUnique({
      where: { id: userId },
    });

    if (!user) {
      return NextResponse.json({ error: 'User not found' }, { status: 404 });
    }

    const isPasswordValid = await verifyPassword(currentPassword, user.passwordHash);

    if (!isPasswordValid) {
      return NextResponse.json({ error: 'Incorrect current password' }, { status: 400 });
    }

    const newPasswordHash = await hashPassword(newPassword);
    const now = new Date();

    await db.$transaction(async tx => {
      await tx.user.update({
        where: { id: userId },
        data: { passwordHash: newPasswordHash, sessionVersion: { increment: 1 } },
      });
      await tx.mobileSession.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: now },
      });
      await tx.auditLog.create({
        data: {
          userId,
          action: 'USER_PASSWORD_CHANGED',
          details: '{}',
        },
      });
    });

    return NextResponse.json({ message: 'Password updated successfully' });
  } catch (err: unknown) {
    if (err instanceof UnauthorizedError) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    logApiError('Password change failed', err, { request: req, userId, module: 'Auth', action: 'CHANGE_PASSWORD' });
    return NextResponse.json({ error: 'An unexpected error occurred' }, { status: 500 });
  }
}
