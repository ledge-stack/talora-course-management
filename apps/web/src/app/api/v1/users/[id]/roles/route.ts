import { loadCurrentScope, UnauthorizedError } from '@/lib/authorization';
import { NextRequest, NextResponse } from 'next/server';
import { logApiError } from '@/lib/api-logging';
import { db } from '@talora/database';
import type { UserScope } from '@talora/auth';

export const dynamic = 'force-dynamic';

export async function PUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const scopeHeader = req.headers.get('x-user-scope');
    if (!scopeHeader) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const scope = await loadCurrentScope(scopeHeader) as UserScope;

    const caller = await db.user.findUnique({
      where: { id: scope.userId },
      include: { roles: true }
    });

    if (!caller) {
      return NextResponse.json({ error: 'User not found' }, { status: 404 });
    }

    const isPlatformAdmin = caller.roles.some(r => r.role === 'PLATFORM_ADMIN');
    if (!isPlatformAdmin) {
      return NextResponse.json({ error: 'Forbidden. Requires PLATFORM_ADMIN role.' }, { status: 403 });
    }

    const targetUserId = (await params).id;
    const body = await req.json();
    // roles is now an array of { role, classId? } objects
    const { roles } = body;

    if (!Array.isArray(roles)) {
      return NextResponse.json({ error: 'Roles must be an array' }, { status: 400 });
    }

    // Enforce: CLASS_REPRESENTATIVE must always have a classId
    const repWithoutClass = roles.find(
      (r: any) => r.role === 'CLASS_REPRESENTATIVE' && !r.classId
    );
    if (repWithoutClass) {
      return NextResponse.json(
        { error: 'A class must be selected when assigning the CLASS_REPRESENTATIVE role.' },
        { status: 400 }
      );
    }
    if (roles.some((r: any) => !['PLATFORM_ADMIN', 'CLASS_REPRESENTATIVE', 'GROUP_LEADER', 'STUDENT'].includes(r.role)))
      return NextResponse.json({ error: 'Invalid role' }, { status: 400 });
    const distinctClasses = Array.from(new Set(roles.map((r: any) => r.classId).filter(Boolean))) as string[];
    const existingClasses = distinctClasses.length
      ? await db.classCohort.count({
          where: {
            id: { in: distinctClasses },
            OR: [
              { institutionId: caller.institutionId },
              { offerings: { some: { term: { institutionId: caller.institutionId } } } },
            ],
          },
        })
      : 0;
    if (existingClasses !== distinctClasses.length) return NextResponse.json({ error: 'Invalid class' }, { status: 400 });

    const targetUser = await db.user.findUnique({ where: { id: targetUserId } });
    if (!targetUser) {
      return NextResponse.json({ error: 'Target user not found' }, { status: 404 });
    }

    if (targetUser.institutionId !== caller.institutionId) {
      return NextResponse.json({ error: 'Cannot modify users outside your institution' }, { status: 403 });
    }

    // Prevent removing your own PLATFORM_ADMIN role to avoid locking yourself out
    if (caller.id === targetUserId && !roles.some((r: any) => r.role === 'PLATFORM_ADMIN')) {
      return NextResponse.json({ error: 'You cannot remove your own PLATFORM_ADMIN role' }, { status: 400 });
    }

    await db.$transaction(async (tx) => {
      await tx.userRole.deleteMany({ where: { userId: targetUserId } });

      if (roles.length > 0) {
        await tx.userRole.createMany({
          data: roles.map((r: any) => ({
            userId: targetUserId,
            role: r.role,
            classId: r.classId || null,
          }))
        });
      }
      await tx.mobileSession.updateMany({
        where: { userId: targetUserId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      await tx.user.update({ where: { id: targetUserId }, data: { sessionVersion: { increment: 1 } } });
      await tx.auditLog.create({
        data: {
          userId: scope.userId,
          action: 'USER_ROLES_UPDATED',
          details: JSON.stringify({
            targetUserId,
            roles: roles.map((r: any) => ({ role: r.role, classId: r.classId || null })),
          }),
        },
      });
    });

    const updatedUser = await db.user.findUnique({
      where: { id: targetUserId },
      select: { id: true, fullName: true, email: true, studentNumber: true,
        roles: { include: { class: true } } }
    });

    return NextResponse.json({ success: true, data: updatedUser }, { status: 200 });

  } catch (error) {
    if (error instanceof UnauthorizedError) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    logApiError('Failed to update user roles', error, {
      request: req,
      route: '/api/v1/users/[id]/roles',
      action: 'UPDATE',
    });
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
