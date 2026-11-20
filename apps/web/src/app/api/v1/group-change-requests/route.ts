import { GroupRequestConflict, savePendingGroupRequest } from '@/lib/group-requests';
import { UnauthorizedError } from '@/lib/authorization';
import { loadCurrentScope, canManageOffering, canViewOffering } from '@/lib/authorization';
import { NextResponse } from 'next/server';
import { logApiError } from '@/lib/api-logging';
import { db } from '@talora/database';
import type { UserScope } from '@talora/auth';

export const dynamic = 'force-dynamic';


export async function GET(request: Request) {
  try {
    const scopeHeader = request.headers.get('x-user-scope');
    if (!scopeHeader) return NextResponse.json({ code: 'UNAUTHORIZED' }, { status: 401 });

    const scope = await loadCurrentScope(scopeHeader) as UserScope;
    
    // Determine context based on URL search params (e.g. ?offeringId=123)
    const url = new URL(request.url);
    const offeringId = url.searchParams.get('offeringId');

    if (!offeringId) {
      return NextResponse.json({ code: 'BAD_REQUEST', message: 'offeringId is required' }, { status: 400 });
    }

    if (!(await canViewOffering(scope, offeringId))) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    const isRep = await canManageOffering(scope, offeringId);

    // A Rep sees all requests for the offering. A Student sees only their own requests.
    const whereClause: any = {
      group: { offeringId }
    };

    if (!isRep) {
      whereClause.studentId = scope.userId;
    }

    const requests = await db.groupChangeRequest.findMany({
      where: whereClause,
      include: {
        group: { select: { id: true, name: true, leaderId: true } },
      }
    });

    // Fetch target group names and student names manually to compose a nice response
    const targetGroupIds = requests.map(r => r.targetGroupId).filter(Boolean) as string[];
    const targetGroups = await db.group.findMany({ where: { id: { in: targetGroupIds } }, select: { id: true, name: true } });
    const targetGroupMap = new Map(targetGroups.map(g => [g.id, g.name]));

    const studentIds = requests.map(r => r.studentId);
    const students = await db.user.findMany({ where: { id: { in: studentIds } }, select: { id: true, fullName: true, studentNumber: true } });
    const studentMap = new Map(students.map(s => [s.id, s]));

    const mapped = requests.map(r => ({
      id: r.id,
      studentId: r.studentId,
      studentName: studentMap.get(r.studentId)?.fullName || 'Unknown',
      studentNumber: studentMap.get(r.studentId)?.studentNumber,
      fromGroupId: r.group.id,
      fromGroupName: r.group.name,
      targetGroupId: r.targetGroupId,
      targetGroupName: r.targetGroupId ? targetGroupMap.get(r.targetGroupId) : null,
      reason: r.reason,
      status: r.status,
      createdAt: r.createdAt
    }));

    return NextResponse.json({ data: mapped });
  } catch (error) {
    if (error instanceof GroupRequestConflict) return NextResponse.json({ code: 'CONFLICT', message: error.message }, { status: 409 });
    if (error instanceof UnauthorizedError) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    logApiError('Failed to fetch group change requests', error, {
      route: '/api/v1/group-change-requests',
      action: 'LIST',
    });
    return NextResponse.json({ code: 'INTERNAL_ERROR' }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const scopeHeader = request.headers.get('x-user-scope');
    if (!scopeHeader) return NextResponse.json({ code: 'UNAUTHORIZED' }, { status: 401 });

    const scope = await loadCurrentScope(scopeHeader) as UserScope;
    const body: unknown = await request.json().catch(() => null);
    if (!body || typeof body !== 'object' || Array.isArray(body))
      return NextResponse.json({ code: 'BAD_REQUEST', message: 'Provide valid group request details.' }, { status: 400 });
    const groupId = 'groupId' in body && typeof body.groupId === 'string' ? body.groupId.trim() : '';
    const targetGroupId = 'targetGroupId' in body ? body.targetGroupId : null;
    const reason = 'reason' in body && typeof body.reason === 'string' ? body.reason.trim() : '';
    if (!groupId || groupId.length > 100 || !reason || reason.length > 1000 ||
      (targetGroupId !== null && (typeof targetGroupId !== 'string' || !targetGroupId.trim() || targetGroupId.length > 100))) {
      return NextResponse.json({ code: 'BAD_REQUEST', message: 'groupId and reason are required' }, { status: 400 });
    }

    // Determine if it's a join or a transfer
    // If targetGroupId is provided, it's a transfer. The student MUST be in `groupId`.
    // If targetGroupId is not provided, it's a join request to `groupId`. The student MUST NOT be in `groupId` already.
    const group = await db.group.findUnique({ where: { id: groupId } });
    if (!group) return NextResponse.json({ code: 'NOT_FOUND', message: 'Group not found' }, { status: 404 });
    if (!(await canViewOffering(scope, group.offeringId))) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    if (group.status === 'ARCHIVED') {
      return NextResponse.json({ code: 'CONFLICT', message: 'This group has been archived and is not accepting requests.' }, { status: 409 });
    }
    if (targetGroupId) {
      const target = await db.group.findUnique({ where: { id: targetGroupId } });
      if (!target || target.offeringId !== group.offeringId) return NextResponse.json({ error: 'Target group must be in the same offering' }, { status: 400 });
      if (target.status === 'ARCHIVED') {
        return NextResponse.json({ code: 'CONFLICT', message: 'The target group has been archived and is not accepting requests.' }, { status: 409 });
      }
    }

    const existingMembership = await db.groupMembership.findFirst({
      where: {
        studentId: scope.userId,
        activeOfferingId: group.offeringId,
        archivedAt: null
      }
    });

    if (targetGroupId) {
      if (!existingMembership || existingMembership.groupId !== groupId) {
        return NextResponse.json({ code: 'FORBIDDEN', message: 'You must be in the origin group to request a transfer' }, { status: 403 });
      }
    } else {
      if (existingMembership) {
        return NextResponse.json({ code: 'FORBIDDEN', message: 'You are already in a group. Use transfer instead.' }, { status: 403 });
      }
    }

    const result = await savePendingGroupRequest(scope.userId, groupId, targetGroupId as string | null, reason);
    return NextResponse.json({ data: result.request }, { status: result.created ? 201 : 200 });
  } catch (error) {
    if (error instanceof GroupRequestConflict) return NextResponse.json({ code: 'CONFLICT', message: error.message }, { status: 409 });
    if (error instanceof UnauthorizedError) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    logApiError('Failed to create group change request', error, {
      route: '/api/v1/group-change-requests',
      action: 'CREATE',
    });
    return NextResponse.json({ code: 'INTERNAL_ERROR' }, { status: 500 });
  }
}
