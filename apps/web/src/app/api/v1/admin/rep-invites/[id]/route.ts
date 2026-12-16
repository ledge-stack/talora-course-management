import { NextResponse } from 'next/server';
import { db } from '@talora/database';
import { loadCurrentScope, UnauthorizedError } from '@/lib/authorization';
import { logApiError } from '@/lib/api-logging';

export const dynamic = 'force-dynamic';

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const scopeHeader = request.headers.get('x-user-scope');
    if (!scopeHeader) {
      return NextResponse.json({ code: 'UNAUTHORIZED', message: 'Unauthorized' }, { status: 401 });
    }

    const scope = await loadCurrentScope(scopeHeader);
    if (!scope.roles.some((r) => r.role === 'PLATFORM_ADMIN')) {
      return NextResponse.json({ code: 'FORBIDDEN', message: 'Platform admin role required' }, { status: 403 });
    }

    const caller = await db.user.findUnique({
      where: { id: scope.userId },
      select: { institutionId: true },
    });
    if (!caller) {
      return NextResponse.json({ code: 'NOT_FOUND', message: 'User not found' }, { status: 404 });
    }

    const { id } = await params;
    const invite = await db.classRepInvite.findFirst({
      where: { id, institutionId: caller.institutionId },
      select: { id: true, classId: true, claimedAt: true, revokedAt: true },
    });

    if (!invite) {
      return NextResponse.json({ code: 'NOT_FOUND', message: 'Invite not found' }, { status: 404 });
    }

    if (invite.claimedAt) {
      return NextResponse.json(
        { code: 'INVITE_ALREADY_CLAIMED', message: 'This invite has already been claimed and cannot be revoked.' },
        { status: 409 },
      );
    }

    if (invite.revokedAt) {
      return NextResponse.json({ success: true, alreadyRevoked: true }, { status: 200 });
    }

    const revoked = await db.$transaction(async (tx) => {
      const updated = await tx.classRepInvite.updateMany({
        where: {
          id: invite.id,
          institutionId: caller.institutionId,
          claimedAt: null,
          revokedAt: null,
        },
        data: { revokedAt: new Date() },
      });

      if (updated.count !== 1) {
        return false;
      }

      await tx.auditLog.create({
        data: {
          userId: scope.userId,
          action: 'REP_INVITE_REVOKED',
          details: JSON.stringify({
            inviteId: invite.id,
            classId: invite.classId,
          }),
        },
      });

      return true;
    });

    if (!revoked) {
      return NextResponse.json(
        { code: 'INVITE_UNAVAILABLE', message: 'Invite could not be revoked because its status changed.' },
        { status: 409 },
      );
    }

    return NextResponse.json({ success: true }, { status: 200 });
  } catch (error) {
    if (error instanceof UnauthorizedError) {
      return NextResponse.json({ code: 'UNAUTHORIZED', message: 'Unauthorized' }, { status: 401 });
    }
    logApiError('Failed to revoke representative invite', error, { request, module: 'AdminRepInvites', action: 'REVOKE' });
    return NextResponse.json({ code: 'INTERNAL_ERROR', message: 'Failed to revoke representative invite' }, { status: 500 });
  }
}
