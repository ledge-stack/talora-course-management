import { canManageOffering } from '@/lib/authorization';
import { loadCurrentScope, UnauthorizedError } from '@/lib/authorization';
import { NextResponse } from 'next/server';
import { db } from '@talora/database';
import { removeGroupMember } from '@/lib/group-membership';

export const dynamic = 'force-dynamic';


export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string, studentId: string }> }
) {
  try {
    const scopeHeader = request.headers.get('x-user-scope');
    if (!scopeHeader) return NextResponse.json({ code: 'UNAUTHORIZED' }, { status: 401 });
    const scope = await loadCurrentScope(scopeHeader);
    const { id: offeringId, studentId } = await params;
    if (!(await canManageOffering(scope, offeringId))) return NextResponse.json({ error: 'Not found' }, { status: 404 });
    if (scope.userId === studentId) {
      return NextResponse.json({ code: 'FORBIDDEN', message: 'You cannot unenroll yourself from the roster. Please contact an admin.' }, { status: 403 });
    }

    const enrollment = await db.enrollment.findUnique({ where: { studentId_offeringId: { studentId, offeringId } }, select: { id: true } });
    if (!enrollment) return NextResponse.json({ error: 'Enrollment not found' }, { status: 404 });
    const membership = await db.groupMembership.findUnique({ where: { studentId_offeringId: { studentId, offeringId } }, select: { groupId: true } });
    if (membership) {
      const result = await removeGroupMember(membership.groupId, studentId, scope.userId, {
        allowLeaderRemoval: true,
        allowLocked: true,
        allowArchived: true,
        onRemoved: async tx => {
          await tx.groupChangeRequest.updateMany({ where: { studentId, group: { offeringId }, status: 'PENDING' }, data: { status: 'REJECTED' } });
          await tx.enrollment.delete({ where: { studentId_offeringId: { studentId, offeringId } } });
        },
      });
      if (result.kind !== 'removed') return NextResponse.json({ error: 'Enrollment changed; reload and retry' }, { status: 409 });
    } else {
      await db.$transaction(async tx => {
        await tx.groupChangeRequest.updateMany({ where: { studentId, group: { offeringId }, status: 'PENDING' }, data: { status: 'REJECTED' } });
        await tx.enrollment.delete({ where: { studentId_offeringId: { studentId, offeringId } } });
      }, { isolationLevel: 'Serializable' });
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    if (error instanceof UnauthorizedError) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    console.error('Error removing student from offering:', error);
    return NextResponse.json({ code: 'INTERNAL_ERROR' }, { status: 500 });
  }
}
