import { canViewOffering, loadCurrentScope, UnauthorizedError } from '@/lib/authorization';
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
    const studentId = scope.userId;
    const targetGroupId = (await params).id;

    // 1. Get the group
    const group = await db.group.findUnique({
      where: { id: targetGroupId },
      include: {
        _count: { select: { memberships: true } },
        offering: true
      }
    });

    if (!group) return NextResponse.json({ code: 'NOT_FOUND', message: 'Group not found' }, { status: 404 });
    if (!(await canViewOffering(scope, group.offeringId)))
      return NextResponse.json({ code: 'FORBIDDEN', message: 'This offering is not available to your account.' }, { status: 403 });
    if (group.status === 'ARCHIVED')
      return NextResponse.json({ code: 'CONFLICT', message: 'This group is archived and is not accepting members or requests.' }, { status: 409 });
    const enrollment = await db.enrollment.findUnique({ where: { studentId_offeringId: { studentId, offeringId: group.offeringId }, status: 'ACTIVE' } });
    if (!enrollment) return NextResponse.json({ code: 'FORBIDDEN', message: 'Enroll in this course first' }, { status: 403 });

    // 2. Check if student is already in a group for this offering
    const existingMembership = await db.groupMembership.findFirst({
      where: {
        studentId,
        offeringId: group.offeringId
      }
    });

    if (existingMembership) {
      return NextResponse.json({ code: 'CONFLICT', message: 'You are already in a group for this course' }, { status: 409 });
    }

    // 3. Check group capacity
    const reservations = await db.groupPlaceholder.count({ where: { groupId: group.id } });
    if (group._count.memberships + reservations >= group.offering.maxGroupSize) {
      return NextResponse.json({ code: 'BAD_REQUEST', message: 'Group is full' }, { status: 400 });
    }

    if (group.isLocked) {
      return NextResponse.json({ code: 'FORBIDDEN', message: 'Group is locked' }, { status: 403 });
    }

    // 4. If OPEN, join immediately
    if (group.isOpen) {
      const membership = await addGroupMember(group.id, studentId, async tx => {
        await tx.groupChangeRequest.updateMany({
          where: { studentId, status: 'PENDING', group: { offeringId: group.offeringId } },
          data: { status: 'REJECTED' },
        });
      });
      return NextResponse.json({ data: membership, message: 'Successfully joined group' });
    } else {
      // 5. If CLOSED (Invite Only), create a join request
      // Prevent duplicate pending requests to the same group
      const existingRequest = await db.groupChangeRequest.findFirst({
        where: {
          studentId,
          groupId: group.id,
          status: 'PENDING'
        }
      });

      if (existingRequest) {
        return NextResponse.json({ code: 'CONFLICT', message: 'You already have a pending request for this group' }, { status: 409 });
      }

      const request = await db.groupChangeRequest.create({
        data: {
          groupId: group.id,
          studentId,
          reason: 'Student requested to join'
        }
      });

      return NextResponse.json({ data: request, message: 'Request sent to group leader' });
    }
  } catch (error) {
    if (error instanceof UnauthorizedError) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    return NextResponse.json({ code: 'INTERNAL_ERROR', message: 'Unable to join this group. Reload the group list and try again.' }, { status: 500 });
  }
}
