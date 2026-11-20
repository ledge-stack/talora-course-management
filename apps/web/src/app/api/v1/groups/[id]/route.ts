import { canManageOffering, loadCurrentScope, UnauthorizedError } from '@/lib/authorization';
import { buildNotificationDedupeKey, recordInAppNotifications } from '@/lib/notifications';
import { logApiError } from '@/lib/api-logging';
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
    if (body.leaderId !== undefined) {
      return NextResponse.json({ error: 'Use the transfer-leadership action to change the group leader' }, { status: 400 });
    }

    const updated = await db.group.update({ where: { id: group.id }, data });

    return NextResponse.json({ data: updated });
  } catch (error) {
    if (error instanceof UnauthorizedError) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    logApiError('Error updating group', error, { request, module: 'Groups', action: 'UPDATE' });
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

    let result: { missing?: boolean; alreadyArchived?: boolean; archivedMemberCount: number } | undefined;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        result = await db.$transaction(async tx => {
          const current = await tx.group.findUnique({
            where: { id: group.id },
            select: {
              id: true,
              name: true,
              offeringId: true,
              leaderId: true,
              status: true,
              offering: { select: { classId: true } },
            },
          });
          if (!current) return { missing: true, archivedMemberCount: 0 };
          if (current.status === 'ARCHIVED') return { alreadyArchived: true, archivedMemberCount: 0 };

          const [activeMembers, pendingRequests] = await Promise.all([
            tx.groupMembership.findMany({
              where: { groupId: current.id, archivedAt: null },
              select: { studentId: true },
            }),
            tx.groupChangeRequest.findMany({
              where: { OR: [{ groupId: current.id }, { targetGroupId: current.id }], status: 'PENDING' },
              select: { studentId: true },
            }),
          ]);

          const archivedGroup = await tx.group.updateMany({
            where: { id: current.id, status: { not: 'ARCHIVED' } },
            data: { status: 'ARCHIVED', isOpen: false, isLocked: true },
          });
          if (archivedGroup.count !== 1) return { alreadyArchived: true, archivedMemberCount: 0 };

          const now = new Date();
          const archivedMemberships = await tx.groupMembership.updateMany({
            where: { groupId: current.id, archivedAt: null },
            data: { activeOfferingId: null, archivedAt: now },
          });
          const closedRequests = await tx.groupChangeRequest.updateMany({
            where: { OR: [{ groupId: current.id }, { targetGroupId: current.id }], status: 'PENDING' },
            data: { status: 'GROUP_ARCHIVED' },
          });

          const remainingLedGroups = await tx.group.count({
            where: {
              leaderId: current.leaderId,
              status: { not: 'ARCHIVED' },
              offering: { classId: current.offering.classId },
            },
          });
          if (remainingLedGroups === 0) {
            await tx.userRole.deleteMany({
              where: { userId: current.leaderId, role: 'GROUP_LEADER', classId: current.offering.classId },
            });
          }

          const affectedStudentIds = Array.from(new Set([
            ...activeMembers.map(member => member.studentId),
            ...pendingRequests.map(req => req.studentId),
          ]));
          if (affectedStudentIds.length > 0) {
            await recordInAppNotifications(
              tx,
              affectedStudentIds.map(studentId => ({
                userId: studentId,
                title: 'Group archived',
                message: `${current.name} was archived. You can now join or create another active group.`,
                referenceId: current.id,
                referenceType: 'GROUP_ARCHIVED',
                dedupeKey: buildNotificationDedupeKey(['group-archived', current.id, studentId]),
              })),
            );
          }

          await tx.auditLog.create({
            data: {
              userId: scope.userId,
              action: 'GROUP_ARCHIVED',
              details: JSON.stringify({
                groupId: current.id,
                offeringId: current.offeringId,
                archivedMemberCount: archivedMemberships.count,
                closedRequestCount: closedRequests.count,
              }),
            },
          });

          return { archivedMemberCount: archivedMemberships.count };
        }, { isolationLevel: 'Serializable' });
        break;
      } catch (err) {
        if ((err as { code?: string }).code === 'P2034' && attempt < 2) continue;
        throw err;
      }
    }

    if (result?.missing) {
      return NextResponse.json({ code: 'NOT_FOUND', message: 'Group not found' }, { status: 404 });
    }
    if (result?.alreadyArchived) {
      return NextResponse.json({ message: 'Group is already archived', archived: true });
    }

    return NextResponse.json({
      message: 'Group archived',
      archived: true,
      archivedMemberCount: result?.archivedMemberCount ?? 0,
    });
  } catch (error) {
    if (error instanceof UnauthorizedError) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    logApiError('Error archiving group', error, { request, module: 'Groups', action: 'ARCHIVE' });
    return NextResponse.json({ code: 'INTERNAL_ERROR' }, { status: 500 });
  }
}
