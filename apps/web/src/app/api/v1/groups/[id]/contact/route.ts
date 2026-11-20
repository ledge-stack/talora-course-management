import { canViewOffering, loadCurrentScope, UnauthorizedError } from '@/lib/authorization';
import { logApiError } from '@/lib/api-logging';
import { NextResponse } from 'next/server';
import { db } from '@talora/database';
import type { UserScope } from '@talora/auth';

export const dynamic = 'force-dynamic';

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const scopeHeader = request.headers.get('x-user-scope');
    if (!scopeHeader) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const scope = await loadCurrentScope(scopeHeader) as UserScope;
    const group = await db.group.findUnique({
      where: { id: (await params).id },
      select: { id: true, offeringId: true, leaderId: true, isLocked: true, status: true }
    });
    if (!group) return NextResponse.json({ error: 'Group not found' }, { status: 404 });
    if (!(await canViewOffering(scope, group.offeringId))) return NextResponse.json({ error: 'Group not found' }, { status: 404 });
    if (group.isLocked || group.status === 'ARCHIVED') return NextResponse.json({ error: 'This group is not accepting requests' }, { status: 409 });
    const isEnrolled = await db.enrollment.findUnique({
      where: { studentId_offeringId: { studentId: scope.userId, offeringId: group.offeringId }, status: 'ACTIVE' },
      select: { studentId: true }
    });
    if (!isEnrolled) {
      return NextResponse.json({ error: 'Enroll in this course to view group contact details' }, { status: 403 });
    }
    const existingMembership = await db.groupMembership.findUnique({
      where: { studentId_activeOfferingId: { studentId: scope.userId, activeOfferingId: group.offeringId } },
      select: { groupId: true },
    });
    if (existingMembership) return NextResponse.json({ error: 'You are already in a group for this course' }, { status: 409 });

    const leader = await db.user.findUnique({
      where: { id: group.leaderId },
      select: { phoneNumber: true, phoneVerifiedAt: true }
    });
    return NextResponse.json({ data: { phoneNumber: leader?.phoneVerifiedAt ? leader.phoneNumber : null } });
  } catch (error) {
    if (error instanceof UnauthorizedError) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    logApiError('Error fetching group leader contact', error, { request, module: 'Groups', action: 'LEADER_CONTACT' });
    return NextResponse.json({ error: 'Unable to load group contact details' }, { status: 500 });
  }
}
