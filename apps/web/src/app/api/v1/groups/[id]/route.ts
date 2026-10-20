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
    const body = await request.json();

    const group = await db.group.findUnique({
      where: { id: (await params).id }
    });

    if (!group) return NextResponse.json({ code: 'NOT_FOUND', message: 'Group not found' }, { status: 404 });
    const isRep = await canManageOffering(scope, group.offeringId);
    const isLeader = group.leaderId === scope.userId;
    if (!isRep && !isLeader) {
      return NextResponse.json({ code: 'NOT_FOUND', message: 'Group not found' }, { status: 404 });
    }
    if (group.status === 'ARCHIVED') return NextResponse.json({ error: 'Archived groups cannot be changed' }, { status: 409 });

    // Prepare update data
    const data: any = {};
    if (body.name !== undefined && (isLeader || isRep)) {
      if (typeof body.name !== 'string' || !body.name.trim() || body.name.trim().length > 80) {
        return NextResponse.json({ error: 'Group name must be between 1 and 80 characters' }, { status: 400 });
      }
      data.name = body.name.trim();
    }
    if (body.status !== undefined) {
      if (!isRep) return NextResponse.json({ error: 'Only an assigned representative can change group status' }, { status: 403 });
      if (!['FORMING', 'COMPLETE', 'INCOMPLETE', 'LOCKED'].includes(body.status)) {
        return NextResponse.json({ error: 'Use the archive action to archive a group' }, { status: 400 });
      }
      data.status = body.status;
    }
    if (body.isLocked !== undefined && isRep) data.isLocked = body.isLocked; // Only Rep can lock
    if (body.isOpen !== undefined && (isRep || isLeader)) data.isOpen = body.isOpen; // Leader/Rep can toggle Open/Closed
    if (body.leaderId && (isRep || isLeader)) {
      // Transfer leadership
      // Verify new leader is in the group
      const newLeaderMembership = await db.groupMembership.findFirst({
        where: {
          groupId: group.id,
          studentId: body.leaderId
        }
      });
      if (!newLeaderMembership) {
        return NextResponse.json({ code: 'BAD_REQUEST', message: 'New leader must be a group member' }, { status: 400 });
      }
      data.leaderId = body.leaderId;
    }

    const updated = await db.$transaction(async tx => {
      const changed = await tx.group.update({ where: { id: group.id }, data });
      if (data.leaderId && data.leaderId !== group.leaderId) {
        await tx.auditLog.create({
          data: { userId: scope.userId, action: 'GROUP_LEADERSHIP_TRANSFERRED', details: JSON.stringify({ groupId: group.id, offeringId: group.offeringId, previousLeaderId: group.leaderId, nextLeaderId: data.leaderId }) },
        });
      }
      return changed;
    });

    return NextResponse.json({ data: updated });
  } catch (error) {
    if (error instanceof UnauthorizedError) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    console.error('Error updating group:', error);
    return NextResponse.json({ code: 'INTERNAL_ERROR' }, { status: 500 });
  }
}

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const scopeHeader = request.headers.get('x-user-scope');
    if (!scopeHeader) return NextResponse.json({ code: 'UNAUTHORIZED' }, { status: 401 });

    const scope = await loadCurrentScope(scopeHeader) as UserScope;

    const group = await db.group.findUnique({
      where: { id: (await params).id }
    });

    if (!group) return NextResponse.json({ code: 'NOT_FOUND', message: 'Group not found' }, { status: 404 });
    if (!(await canManageOffering(scope, group.offeringId))) {
      return NextResponse.json({ code: 'NOT_FOUND', message: 'Group not found' }, { status: 404 });
    }
    if (group.status === 'ARCHIVED') return NextResponse.json({ message: 'Group is already archived', archived: true });

    await db.$transaction(async tx => {
      await tx.group.update({ where: { id: group.id }, data: { status: 'ARCHIVED', isOpen: false, isLocked: true } });
      await tx.groupChangeRequest.updateMany({
        where: { groupId: group.id, status: 'PENDING' },
        data: { status: 'GROUP_ARCHIVED' },
      });
      await tx.auditLog.create({
        data: {
          userId: scope.userId,
          action: 'GROUP_ARCHIVED',
          details: JSON.stringify({ groupId: group.id, offeringId: group.offeringId }),
        },
      });
    }, { isolationLevel: 'Serializable' });

    return NextResponse.json({ message: 'Group archived; history has been retained', archived: true });
  } catch (error) {
    if (error instanceof UnauthorizedError) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    console.error('Error deleting group:', error);
    return NextResponse.json({ code: 'INTERNAL_ERROR' }, { status: 500 });
  }
}
