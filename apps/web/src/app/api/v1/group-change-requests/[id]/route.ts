import { addGroupMember, removeGroupMember, transferGroupMember } from '@/lib/group-membership';
import { loadCurrentScope, canManageOffering, UnauthorizedError } from '@/lib/authorization';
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
    const body = await request.json();

    const changeRequest = await db.groupChangeRequest.findUnique({
      where: { id: (await params).id },
      include: {
        group: { include: { offering: true } }
      }
    });

    if (!changeRequest) return NextResponse.json({ code: 'NOT_FOUND', message: 'Request not found' }, { status: 404 });
    if (changeRequest.status !== 'PENDING') {
      return NextResponse.json({ code: 'CONFLICT', message: 'Request is already processed' }, { status: 409 });
    }

    const isRep = await canManageOffering(scope, changeRequest.group.offeringId);
    let isLeader = changeRequest.group.leaderId === scope.userId;
    
    // For transfers, the target group leader must approve
    if (changeRequest.targetGroupId) {
      const targetGroup = await db.group.findUnique({ where: { id: changeRequest.targetGroupId } });
      if (!targetGroup || targetGroup.offeringId !== changeRequest.group.offeringId) return NextResponse.json({ error: 'Invalid target group' }, { status: 400 });
      if (targetGroup?.leaderId === scope.userId) {
        isLeader = true;
      } else {
        // Origin group leader cannot approve transfers, only the target can (and reps)
        isLeader = false;
      }
    }

    if (!isRep && !isLeader) {
      return NextResponse.json({ code: 'FORBIDDEN', message: 'Only Class Reps or the Target Group Leader can process transfer requests' }, { status: 403 });
    }

    const { status } = body;
    if (!status || !['APPROVED', 'REJECTED'].includes(status)) {
      return NextResponse.json({ code: 'BAD_REQUEST', message: 'Invalid status' }, { status: 400 });
    }

    // Process transaction if approved
    if (status === 'APPROVED') {
      // Check if student has a current membership in this offering
      const existingMembership = await db.groupMembership.findUnique({
        where: {
          studentId_offeringId: {
            studentId: changeRequest.studentId,
            offeringId: changeRequest.group.offeringId
          }
        }
      });
      if (existingMembership && existingMembership.groupId !== changeRequest.groupId) return NextResponse.json({ error: 'Student has changed groups since this request' }, { status: 409 });

      if (!existingMembership) {
        await addGroupMember(changeRequest.groupId, changeRequest.studentId, async tx => {
          await tx.groupChangeRequest.update({ where: { id: changeRequest.id }, data: { status: 'APPROVED' } });
          await tx.groupChangeRequest.updateMany({
            where: { studentId: changeRequest.studentId, status: 'PENDING', id: { not: changeRequest.id },
              group: { offeringId: changeRequest.group.offeringId } },
            data: { status: 'REJECTED' },
          });
        });
      } else if (changeRequest.targetGroupId) {
        await transferGroupMember(changeRequest.groupId, changeRequest.targetGroupId,
          changeRequest.studentId, changeRequest.group.offeringId, scope.userId,
          tx => tx.groupChangeRequest.update({ where: { id: changeRequest.id }, data: { status: 'APPROVED' } }));
      } else {
        // Explicit removal requested by an existing group member.
        if (changeRequest.group.leaderId === changeRequest.studentId) {
          return NextResponse.json({ error: 'Transfer leadership before removing the leader' }, { status: 409 });
        }
        const removal = await removeGroupMember(changeRequest.groupId, changeRequest.studentId, scope.userId, {
          onRemoved: tx => tx.groupChangeRequest.update({ where: { id: changeRequest.id }, data: { status: 'APPROVED' } }),
        });
        if (removal.kind !== 'removed') return NextResponse.json({ error: 'Student is no longer in this group' }, { status: 409 });
      }
    } else {
      // Reject
      await db.groupChangeRequest.update({
        where: { id: changeRequest.id },
        data: { status: 'REJECTED' }
      });
    }

    return NextResponse.json({ message: 'Request processed successfully' });
  } catch (error) {
    if (error instanceof UnauthorizedError) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    console.error('Error processing group change request:', error);
    return NextResponse.json({ code: 'INTERNAL_ERROR' }, { status: 500 });
  }
}
