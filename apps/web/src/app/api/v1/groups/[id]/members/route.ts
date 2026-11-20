import { canManageOffering, canViewOffering, loadCurrentScope, UnauthorizedError } from '@/lib/authorization';
import { logApiError } from '@/lib/api-logging';
import { NextResponse } from 'next/server';
import { db } from '@talora/database';
import type { UserScope } from '@talora/auth';
import { addGroupMember } from '@/lib/group-membership';

export const dynamic = 'force-dynamic';


export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const scopeHeader = request.headers.get('x-user-scope');
    if (!scopeHeader) return NextResponse.json({ code: 'UNAUTHORIZED' }, { status: 401 });

    const scope = await loadCurrentScope(scopeHeader) as UserScope;
    
    let studentId = scope.userId;
    const body = await request.json().catch(() => ({}));

    const group = await db.group.findUnique({
      where: { id: (await params).id },
      include: {
        offering: { include: { term: true } },
        _count: { select: { memberships: true } }
      }
    });

    if (!group) return NextResponse.json({ code: 'NOT_FOUND', message: 'Group not found' }, { status: 404 });
    if (!(await canViewOffering(scope, group.offeringId))) return NextResponse.json({ code: 'NOT_FOUND', message: 'Group not found' }, { status: 404 });
    const isRep = await canManageOffering(scope, group.offeringId);
    const isLeader = group.leaderId === scope.userId;
    if ((body.studentId || body.studentNumber) && !isRep && !isLeader) {
      return NextResponse.json({ code: 'FORBIDDEN', message: 'Only the Group Leader or an assigned representative can add another member' }, { status: 403 });
    }

    if (body.studentId) {
      studentId = typeof body.studentId === 'string' ? body.studentId.trim() : body.studentId;
    } else if (body.studentNumber) {
      const trimmedStudentNumber = typeof body.studentNumber === 'string' ? body.studentNumber.trim() : body.studentNumber;
      const student = await db.user.findFirst({
        where: { studentNumber: trimmedStudentNumber, institutionId: group.offering.term.institutionId },
        select: { id: true },
      });
      if (!student) return NextResponse.json({ code: 'NOT_FOUND', message: 'No student found with that student number' }, { status: 404 });
      studentId = student.id;
    }

    const student = await db.user.findUnique({ where: { id: studentId }, select: { institutionId: true } });
    if (!student || student.institutionId !== group.offering.term.institutionId) return NextResponse.json({ error: 'Student is outside this institution' }, { status: 403 });
    const enrollment = await db.enrollment.findUnique({ where: { studentId_offeringId: { studentId, offeringId: group.offeringId }, status: 'ACTIVE' } });
    if (!enrollment) return NextResponse.json({ error: 'Student must enroll before joining a group' }, { status: 403 });
    
    if (group.isLocked) {
      return NextResponse.json({ code: 'FORBIDDEN', message: 'Group is locked' }, { status: 403 });
    }

    const reservations = await db.groupPlaceholder.count({ where: { groupId: group.id } });
    if (group._count.memberships + reservations >= group.offering.maxGroupSize) {
      return NextResponse.json({ code: 'CONFLICT', message: 'Group is full' }, { status: 409 });
    }

    if (studentId !== scope.userId) {
      // Trying to add someone else
      if (!isRep && !isLeader) {
        return NextResponse.json({ code: 'FORBIDDEN', message: 'Only the Group Leader or a Class Rep can add members directly' }, { status: 403 });
      }
    } else {
      // Trying to join themselves
      if (!group.isOpen && !isRep) {
        return NextResponse.json({ code: 'FORBIDDEN', message: 'Group is invite-only' }, { status: 403 });
      }
    }

    const membership = await addGroupMember(group.id, studentId, async tx => {
      await tx.groupChangeRequest.updateMany({
        where: { studentId, status: 'PENDING', group: { offeringId: group.offeringId } },
        data: { status: 'REJECTED' },
      });
      await tx.auditLog.create({
        data: {
          userId: scope.userId,
          action: 'GROUP_MEMBER_ADDED',
          details: JSON.stringify({
            groupId: group.id,
            offeringId: group.offeringId,
            memberId: studentId,
            addedByOverride: isRep || studentId !== scope.userId,
          }),
        },
      });
    });

    return NextResponse.json({ data: membership }, { status: 201 });
  } catch (error: any) {
    if (error instanceof UnauthorizedError) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    if (error.code === 'P2002') {
      return NextResponse.json({ code: 'CONFLICT', message: 'Already a member of a group in this offering' }, { status: 409 });
    }
    logApiError('Error joining group', error, { request, module: 'Groups', action: 'ADD_MEMBER' });
    return NextResponse.json({ code: 'INTERNAL_ERROR' }, { status: 500 });
  }
}
