import { loadCurrentScope, canViewOffering, UnauthorizedError } from '@/lib/authorization';
import { logApiError } from '@/lib/api-logging';
import { NextResponse } from 'next/server';
import { db } from '@talora/database';
import type { UserScope } from '@talora/auth';
import { createGroupWithNextNumber, GroupCreationStateConflict } from '@/lib/group-membership';

export const dynamic = 'force-dynamic';


export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const scopeHeader = request.headers.get('x-user-scope');
    if (!scopeHeader) return NextResponse.json({ code: 'UNAUTHORIZED' }, { status: 401 });
    const scope = await loadCurrentScope(scopeHeader);
    const offeringId = (await params).id;
    if (!(await canViewOffering(scope, offeringId))) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

    const [groups, membership, pendingRequests] = await Promise.all([
      db.group.findMany({
        where: { offeringId, status: { not: 'ARCHIVED' } },
        orderBy: { sequenceNumber: 'asc' },
        include: {
          offering: true,
          _count: {
            select: { memberships: { where: { archivedAt: null } }, placeholders: true },
          },
        },
      }),
      db.groupMembership.findUnique({
        where: { studentId_activeOfferingId: { studentId: scope.userId, activeOfferingId: offeringId } },
        select: { groupId: true },
      }),
      db.groupChangeRequest.findMany({
        where: { studentId: scope.userId, status: 'PENDING', group: { offeringId } },
        select: { groupId: true },
      }),
    ]);

    // Need to fetch leader names
    const leaderIds = groups.map(g => g.leaderId);
    const leaders = await db.user.findMany({
      where: { id: { in: leaderIds } },
      select: { id: true, fullName: true },
    });
    const leaderMap = new Map(leaders.map(l => [l.id, l.fullName]));

    const mapped = groups.map(g => {
      const leaderName = leaderMap.get(g.leaderId) || 'Unknown';
      return {
        id: g.id,
        name: g.name,
        sequenceNumber: g.sequenceNumber,
        leader: leaderName,
        members: g._count.memberships,
        reservedSeats: g._count.placeholders,
        capacity: g.offering.maxGroupSize,
        status: g.status,
        isOpen: g.isOpen,
        isLocked: g.isLocked,
        isMember: membership?.groupId === g.id,
        hasPendingRequest: pendingRequests.some(request => request.groupId === g.id),
      };
    });

    return NextResponse.json({ data: mapped });
  } catch (error) {
    if (error instanceof UnauthorizedError) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    logApiError('Error fetching groups', error, { request, module: 'Groups', action: 'LIST' });
    return NextResponse.json({ code: 'INTERNAL_ERROR' }, { status: 500 });
  }
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const scopeHeader = request.headers.get('x-user-scope');
    if (!scopeHeader) return NextResponse.json({ code: 'UNAUTHORIZED' }, { status: 401 });

    const scope = await loadCurrentScope(scopeHeader) as UserScope;
    if (!(await canViewOffering(scope, (await params).id))) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

    const offering = await db.courseOffering.findUnique({
      where: { id: (await params).id }
    });

    if (!offering) {
      return NextResponse.json({ code: 'NOT_FOUND', message: 'Offering not found' }, { status: 404 });
    }
    const enrolled = await db.enrollment.findUnique({
      where: { studentId_offeringId: { studentId: scope.userId, offeringId: offering.id }, status: 'ACTIVE' },
    });
    if (!enrolled && !scope.roles.some(r => r.role === 'PLATFORM_ADMIN' ||
      (r.role === 'CLASS_REPRESENTATIVE' && r.classId === offering.classId)))
      return NextResponse.json({ error: 'Enroll before creating a group' }, { status: 403 });

    const isStudent = scope.roles.some(r => r.role === 'STUDENT');
    if (isStudent) {
      const existingMembership = await db.groupMembership.findUnique({
        where: {
          studentId_activeOfferingId: {
            studentId: scope.userId,
            activeOfferingId: offering.id
          }
        }
      });

      if (existingMembership) {
        return NextResponse.json({ code: 'CONFLICT', message: 'You are already in a group for this offering' }, { status: 409 });
      }
    }

    let displayName: string | undefined;
    let isOpen: boolean | undefined;
    const rawText = await request.text().catch(() => '');
    if (rawText.trim().length > 0) {
      let body: unknown;
      try {
        body = JSON.parse(rawText);
      } catch {
        return NextResponse.json({ code: 'BAD_REQUEST', error: 'Invalid JSON request body.' }, { status: 400 });
      }
      if (!body || typeof body !== 'object' || Array.isArray(body)) {
        return NextResponse.json({ code: 'BAD_REQUEST', error: 'Request body must be a JSON object.' }, { status: 400 });
      }
      const record = body as Record<string, unknown>;
      if (record.displayName !== undefined && record.displayName !== null) {
        if (typeof record.displayName !== 'string') {
          return NextResponse.json({ code: 'BAD_REQUEST', error: 'Display name must be text.' }, { status: 400 });
        }
        const trimmed = record.displayName.trim();
        if (trimmed.length > 60) {
          return NextResponse.json({ code: 'BAD_REQUEST', error: 'Display name must be 60 characters or fewer.' }, { status: 400 });
        }
        if (trimmed.length > 0) displayName = trimmed;
      }
      if (record.isOpen !== undefined) {
        if (typeof record.isOpen !== 'boolean') {
          return NextResponse.json({ code: 'BAD_REQUEST', error: 'isOpen must be a boolean.' }, { status: 400 });
        }
        isOpen = record.isOpen;
      }
    }

    const newGroup = await createGroupWithNextNumber(offering.id, scope.userId, {
      addLeaderAsMember: isStudent,
      ...(displayName !== undefined ? { displayName } : {}),
      ...(isOpen !== undefined ? { isOpen } : {}),
    });

    return NextResponse.json({ data: newGroup }, { status: 201 });
  } catch (error) {
    if (error instanceof UnauthorizedError) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    if (error instanceof GroupCreationStateConflict) return NextResponse.json({ error: 'Enrollment or group capacity changed. Refresh and try again.' }, { status: 409 });
    logApiError('Error creating group', error, { request, module: 'Groups', action: 'CREATE' });
    return NextResponse.json({ code: 'INTERNAL_ERROR' }, { status: 500 });
  }
}
