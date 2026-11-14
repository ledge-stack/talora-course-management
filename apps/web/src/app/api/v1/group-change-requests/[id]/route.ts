import { addGroupMember, GroupTransferStateConflict, removeGroupMember, transferGroupMember } from '@/lib/group-membership';
import { loadCurrentScope, canManageOffering, UnauthorizedError } from '@/lib/authorization';
import { NextResponse } from 'next/server';
import { db } from '@talora/database';
import type { UserScope } from '@talora/auth';
import type { Prisma } from '@prisma/client';

class RequestStateConflict extends Error {}
async function finishRequest(tx: Prisma.TransactionClient, id: string, status: string) {
  const result = await tx.groupChangeRequest.updateMany({ where: { id, status: 'PENDING' }, data: { status } });
  if (result.count !== 1) throw new RequestStateConflict();
}

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const header = request.headers.get('x-user-scope');
    if (!header) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const scope = await loadCurrentScope(header);
    const { id } = await params;
    const result = await db.groupChangeRequest.updateMany({
      where: { id, studentId: scope.userId, status: 'PENDING' }, data: { status: 'CANCELLED' },
    });
    if (!result.count) {
      const saved = await db.groupChangeRequest.findFirst({ where: { id, studentId: scope.userId }, select: { status: true } });
      if (!saved) return NextResponse.json({ error: 'Request not found' }, { status: 404 });
      if (saved.status !== 'CANCELLED') return NextResponse.json({ error: 'This request has already been decided. Reload your groups.' }, { status: 409 });
    }
    return NextResponse.json({ status: 'CANCELLED' });
  } catch (error) {
    if (error instanceof UnauthorizedError) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    return NextResponse.json({ error: 'Could not cancel this request. Try again.' }, { status: 500 });
  }
}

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
    const isRep = await canManageOffering(scope, changeRequest.group.offeringId);
    let isLeader = changeRequest.group.leaderId === scope.userId;
    let invalidTarget = false;
    
    // For transfers, the target group leader must approve
    if (changeRequest.targetGroupId) {
      const targetGroup = await db.group.findUnique({ where: { id: changeRequest.targetGroupId } });
      invalidTarget = !targetGroup || targetGroup.offeringId !== changeRequest.group.offeringId;
      if (!invalidTarget && targetGroup?.leaderId === scope.userId) {
        isLeader = true;
      } else {
        // Origin group leader cannot approve transfers, only the target can (and reps)
        isLeader = false;
      }
    }

    if (!isRep && !isLeader) {
      return NextResponse.json({ code: 'NOT_FOUND', message: 'Request not found' }, { status: 404 });
    }
    if (invalidTarget) return NextResponse.json({ error: 'Invalid target group' }, { status: 400 });
    if (changeRequest.status !== 'PENDING') {
      return NextResponse.json({ code: 'CONFLICT', message: 'Request is already processed' }, { status: 409 });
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
          await finishRequest(tx, changeRequest.id, 'APPROVED');
          await tx.groupChangeRequest.updateMany({
            where: { studentId: changeRequest.studentId, status: 'PENDING', id: { not: changeRequest.id },
              group: { offeringId: changeRequest.group.offeringId } },
            data: { status: 'REJECTED' },
          });
        });
      } else if (changeRequest.targetGroupId) {
        await transferGroupMember(changeRequest.groupId, changeRequest.targetGroupId,
          changeRequest.studentId, changeRequest.group.offeringId, scope.userId,
          tx => finishRequest(tx, changeRequest.id, 'APPROVED'));
      } else {
        // Explicit removal requested by an existing group member.
        if (changeRequest.group.leaderId === changeRequest.studentId) {
          return NextResponse.json({ error: 'Transfer leadership before removing the leader' }, { status: 409 });
        }
        const removal = await removeGroupMember(changeRequest.groupId, changeRequest.studentId, scope.userId, {
          onRemoved: tx => finishRequest(tx, changeRequest.id, 'APPROVED'),
        });
        if (removal.kind !== 'removed') return NextResponse.json({ error: 'Student is no longer in this group' }, { status: 409 });
      }
    } else {
      // Reject
      await finishRequest(db, changeRequest.id, 'REJECTED');
    }

    return NextResponse.json({ message: 'Request processed successfully' });
  } catch (error) {
    if (error instanceof RequestStateConflict) return NextResponse.json({ error: 'This request changed while you were deciding it. Reload and try again.' }, { status: 409 });
    if (error instanceof GroupTransferStateConflict) return NextResponse.json({ error: 'The enrollment or a group changed. Refresh requests before deciding.' }, { status: 409 });
    if (error instanceof UnauthorizedError) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    console.error('Error processing group change request:', error);
    return NextResponse.json({ code: 'INTERNAL_ERROR' }, { status: 500 });
  }
}
