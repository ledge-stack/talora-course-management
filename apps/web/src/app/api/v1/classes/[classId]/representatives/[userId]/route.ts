import { NextResponse } from 'next/server';
import { db } from '@talora/database';
import { loadCurrentScope, UnauthorizedError } from '@/lib/authorization';
import { logApiError } from '@/lib/api-logging';
import { resolveClassRepManagementAccess } from '@/lib/class-representatives';
import { rateLimit } from '@/lib/rateLimit';

export const dynamic = 'force-dynamic';

class NotClassRepError extends Error {}
class LastClassRepError extends Error {}

function isRetryConflictError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === 'P2034'
  );
}

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ classId: string; userId: string }> },
) {
  try {
    const scopeHeader = request.headers.get('x-user-scope');
    if (!scopeHeader) {
      return NextResponse.json({ code: 'UNAUTHORIZED', message: 'Unauthorized' }, { status: 401 });
    }

    const scope = await loadCurrentScope(scopeHeader);
    const { classId, userId } = await params;
    const access = await resolveClassRepManagementAccess(scope, classId);

    if (!access.ok) {
      return NextResponse.json({ code: access.code, message: access.message }, { status: access.status });
    }

    const limitResult = await rateLimit(`class-rep-revoke:${scope.userId}`, 20, 15 * 60 * 1000);
    if (!limitResult.success) {
      return NextResponse.json(
        { code: 'TOO_MANY_REQUESTS', message: 'Too many requests. Please wait before trying again.' },
        { status: 429 },
      );
    }

    const targetUserId = userId.trim();
    if (!targetUserId) {
      return NextResponse.json({ code: 'BAD_REQUEST', message: 'User ID is required.' }, { status: 400 });
    }

    const { isPlatformAdmin, institutionId, classCohort } = access;

    const targetUser = await db.user.findFirst({
      where: { id: targetUserId, institutionId },
      select: { id: true },
    });

    if (!targetUser) {
      return NextResponse.json({ code: 'NOT_FOUND', message: 'User not found in this institution.' }, { status: 404 });
    }

    await db.$transaction(
      async (tx) => {
        const repRole = await tx.userRole.findFirst({
          where: {
            userId: targetUserId,
            role: 'CLASS_REPRESENTATIVE',
            classId: classCohort.id,
          },
          select: { id: true },
        });

        if (!repRole) {
          throw new NotClassRepError();
        }

        const activeRepCount = await tx.user.count({
          where: {
            institutionId,
            isActive: true,
            roles: {
              some: {
                role: 'CLASS_REPRESENTATIVE',
                classId: classCohort.id,
              },
            },
          },
        });

        if (!isPlatformAdmin && activeRepCount <= 1) {
          throw new LastClassRepError();
        }

        await tx.userRole.deleteMany({
          where: {
            userId: targetUserId,
            role: 'CLASS_REPRESENTATIVE',
            classId: classCohort.id,
          },
        });

        await tx.mobileSession.updateMany({
          where: { userId: targetUserId, revokedAt: null },
          data: { revokedAt: new Date() },
        });

        await tx.user.update({
          where: { id: targetUserId },
          data: { sessionVersion: { increment: 1 } },
        });

        await tx.auditLog.create({
          data: {
            userId: scope.userId,
            action: 'CLASS_REP_REVOKED',
            details: JSON.stringify({
              targetUserId,
              classId: classCohort.id,
              selfRemoval: targetUserId === scope.userId,
            }),
          },
        });
      },
      { isolationLevel: 'Serializable' },
    );

    return NextResponse.json(
      {
        success: true,
        selfRemoved: targetUserId === scope.userId,
      },
      { status: 200 },
    );
  } catch (error) {
    if (error instanceof UnauthorizedError) {
      return NextResponse.json({ code: 'UNAUTHORIZED', message: 'Unauthorized' }, { status: 401 });
    }
    if (error instanceof NotClassRepError) {
      return NextResponse.json(
        { code: 'NOT_FOUND', message: 'User is not a Class Representative for this class.' },
        { status: 404 },
      );
    }
    if (error instanceof LastClassRepError) {
      return NextResponse.json(
        {
          code: 'LAST_CLASS_REP',
          message: 'Cannot remove the last remaining Class Representative for this class. Appoint a co-rep first or contact an institution administrator.',
        },
        { status: 409 },
      );
    }
    if (isRetryConflictError(error)) {
      return NextResponse.json(
        { code: 'CONFLICT', message: 'Representative roles changed concurrently. Refresh and try again.' },
        { status: 409 },
      );
    }
    logApiError('Failed to remove class representative', error, {
      request,
      module: 'ClassRepresentatives',
      action: 'REVOKE',
    });
    return NextResponse.json(
      { code: 'INTERNAL_ERROR', message: 'Failed to remove class representative' },
      { status: 500 },
    );
  }
}
