import { loadCurrentScope, UnauthorizedError } from '@/lib/authorization';
import { NextResponse } from 'next/server';
import { db } from '@talora/database';
import { logApiError } from '@/lib/api-logging';
import type { UserScope } from '@talora/auth';

export const dynamic = 'force-dynamic';


export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const scopeHeader = request.headers.get('x-user-scope');
    if (!scopeHeader) return NextResponse.json({ code: 'UNAUTHORIZED' }, { status: 401 });
    
    const scope = await loadCurrentScope(scopeHeader) as UserScope;
    const [caller, target] = await Promise.all([
      db.user.findUnique({ where: { id: scope.userId }, select: { institutionId: true } }),
      db.user.findUnique({ where: { id: (await params).id }, include: { roles: true } }),
    ]);
    const canEdit = !!caller && !!target && caller.institutionId === target.institutionId &&
      scope.roles.some(r => r.role === 'PLATFORM_ADMIN' ||
        (r.role === 'CLASS_REPRESENTATIVE' && target.roles.some(t => t.classId === r.classId && t.role === 'STUDENT')));
    if (!canEdit) return NextResponse.json({ code: 'FORBIDDEN' }, { status: 403 });

    const body = await request.json();
    const { tookGapYear } = body;

    const updatedUser = await db.user.update({
      where: { id: (await params).id },
      data: { tookGapYear: Boolean(tookGapYear) },
      select: { id: true, tookGapYear: true },
    });

    return NextResponse.json({ data: updatedUser });
  } catch (error) {
    if (error instanceof UnauthorizedError) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    logApiError('Failed to update gap year status', error, {
      request,
      route: '/api/v1/users/[id]/gap-year',
      action: 'UPDATE',
    });
    return NextResponse.json({ code: 'INTERNAL_ERROR' }, { status: 500 });
  }
}
