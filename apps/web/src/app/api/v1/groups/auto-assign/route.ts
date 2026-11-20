import { canViewOffering, loadCurrentScope, UnauthorizedError } from '@/lib/authorization';
import { logApiError } from '@/lib/api-logging';
import { NextResponse } from 'next/server';
import { db } from '@talora/database';
import type { UserScope } from '@talora/auth';
import { addGroupMember, createGroupWithNextNumber } from '@/lib/group-membership';

export const dynamic = 'force-dynamic';


export async function POST(request: Request) {
  try {
    const scopeHeader = request.headers.get('x-user-scope');
    if (!scopeHeader) return NextResponse.json({ code: 'UNAUTHORIZED' }, { status: 401 });

    const scope = await loadCurrentScope(scopeHeader) as UserScope;
    const studentId = scope.userId;
    const body = await request.json();
    const { offeringId } = body;

    if (!offeringId) {
      return NextResponse.json({ code: 'BAD_REQUEST', message: 'offeringId is required' }, { status: 400 });
    }

    const offering = await db.courseOffering.findUnique({
      where: { id: offeringId }
    });

    if (!offering) return NextResponse.json({ code: 'NOT_FOUND', message: 'Offering not found' }, { status: 404 });
    if (!(await canViewOffering(scope, offeringId))) return NextResponse.json({ code: 'NOT_FOUND', message: 'Offering not found' }, { status: 404 });
    const enrollment = await db.enrollment.findUnique({ where: { studentId_offeringId: { studentId, offeringId }, status: 'ACTIVE' } });
    if (!enrollment) return NextResponse.json({ error: 'Enroll in this course first' }, { status: 403 });

    // Check if already in an active group
    const existingMembership = await db.groupMembership.findFirst({
      where: { studentId, activeOfferingId: offeringId, archivedAt: null }
    });

    if (existingMembership) {
      return NextResponse.json({ code: 'CONFLICT', message: 'You are already in a group' }, { status: 409 });
    }

    // Find all groups that are active, open, not locked, and have space
    const groups = await db.group.findMany({
      where: {
        offeringId,
        status: { not: 'ARCHIVED' },
        isOpen: true,
        isLocked: false
      },
      include: {
        _count: { select: { memberships: { where: { archivedAt: null } }, placeholders: true } }
      }
    });

    const openGroupsWithSpace = groups.filter(g => g._count.memberships + g._count.placeholders < offering.maxGroupSize);

    if (openGroupsWithSpace.length > 0) {
      // Pick a random open group
      const targetGroup = openGroupsWithSpace[Math.floor(Math.random() * openGroupsWithSpace.length)];
      
      const membership = await addGroupMember(targetGroup.id, studentId);
      return NextResponse.json({ data: membership, message: `Auto-assigned to group ${targetGroup.name}` });
    }

    // No open groups available, create a new one
    const newGroup = await createGroupWithNextNumber(offeringId, studentId, { addLeaderAsMember: true });

    return NextResponse.json({ data: newGroup, message: 'Created a new group for you' });

  } catch (error: unknown) {
    if (error instanceof UnauthorizedError) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    logApiError('Group auto-assign failed', error, { request, module: 'Groups', action: 'AUTO_ASSIGN' });
    return NextResponse.json({ code: 'INTERNAL_ERROR', message: 'Unable to auto-assign group' }, { status: 500 });
  }
}
