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
    if (!(await canManageOffering(scope, group.offeringId)) && group.leaderId !== scope.userId) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

    // Only reps or the group leader can update the group
    const isRep = scope.roles.some(r => r.role === 'CLASS_REPRESENTATIVE' || r.role === 'PLATFORM_ADMIN');
    const isLeader = group.leaderId === scope.userId;

    if (!isRep && !isLeader) {
      return NextResponse.json({ code: 'FORBIDDEN', message: 'Not authorized to modify this group' }, { status: 403 });
    }

    // Prepare update data
    const data: any = {};
    if (body.name && (isLeader || isRep)) data.name = body.name; // Leader/Rep can rename
    if (body.status && isRep) data.status = body.status; // Only Rep can force status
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

    const updated = await db.group.update({
      where: { id: (await params).id },
      data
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
    if (!(await canManageOffering(scope, group.offeringId)) && group.leaderId !== scope.userId) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

    const isRep = scope.roles.some(r => r.role === 'CLASS_REPRESENTATIVE' || r.role === 'PLATFORM_ADMIN');
    const isLeader = group.leaderId === scope.userId;

    if (!isRep && !isLeader) {
      return NextResponse.json({ code: 'FORBIDDEN', message: 'Not authorized to delete this group' }, { status: 403 });
    }
    if (!isRep && await db.groupMembership.count({ where: { groupId: group.id } }) > 0)
      return NextResponse.json({ error: 'Only a class representative can delete a group with members' }, { status: 403 });
    if (await db.submission.count({ where: { groupId: group.id } }) > 0)
      return NextResponse.json({ error: 'This group has submissions. Archive it instead of deleting it.' }, { status: 409 });

    await db.group.delete({ where: { id: group.id } });

    // Renumber remaining standard "Group N" groups for this offering
    const allGroups = await db.group.findMany({
      where: { offeringId: group.offeringId },
      orderBy: { createdAt: 'asc' }
    });

    let number = 1;
    for (const g of allGroups) {
      if (/^Group \d+$/i.test(g.name)) {
         await db.group.update({
            where: { id: g.id },
            data: { name: `Group ${number}` }
         });
         number++;
      }
    }

    return NextResponse.json({ message: 'Group deleted successfully' });
  } catch (error) {
    if (error instanceof UnauthorizedError) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    console.error('Error deleting group:', error);
    return NextResponse.json({ code: 'INTERNAL_ERROR' }, { status: 500 });
  }
}
