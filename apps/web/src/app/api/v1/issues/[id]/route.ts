import { canManageOffering } from '@/lib/authorization';
import { loadCurrentScope, UnauthorizedError } from '@/lib/authorization';
import { NextResponse } from 'next/server';
import { db } from '@talora/database';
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
    const resource = await db.issue.findUnique({ where: { id: (await params).id }, select: { offeringId: true } });
    if (!resource || !(await canManageOffering(scope, resource.offeringId))) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    
    const isRep = scope.roles.some(r => r.role === 'CLASS_REPRESENTATIVE');
    if (!isRep) {
      return NextResponse.json({ code: 'FORBIDDEN', message: 'Only Class Reps can update issues' }, { status: 403 });
    }

    const body = await request.json();
    const { status } = body;

    if (!status || !['OPEN', 'TRIAGED', 'IN_PROGRESS', 'RESOLVED', 'REJECTED'].includes(status)) {
      return NextResponse.json({ code: 'BAD_REQUEST', message: 'Invalid status' }, { status: 400 });
    }

    const issue = await db.issue.update({
      where: { id: (await params).id },
      data: { status }
    });

    if (issue.studentId) {
      await db.notification.create({
        data: {
          userId: issue.studentId,
          title: `Issue Updated`,
          message: `Your issue "${issue.title}" is now marked as ${status}.`,
          isRead: false,
        }
      });
    }

    return NextResponse.json({ data: issue });
  } catch (error) {
    if (error instanceof UnauthorizedError) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    console.error('Error updating issue:', error);
    return NextResponse.json({ code: 'INTERNAL_ERROR' }, { status: 500 });
  }
}
