import { loadCurrentScope, canManageOffering, canViewOffering, UnauthorizedError } from '@/lib/authorization';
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
    if (!scopeHeader) return NextResponse.json({ code: 'UNAUTHORIZED' }, { status: 401 });

    const scope = await loadCurrentScope(scopeHeader) as UserScope;

    const group = await db.group.findUnique({
      where: { id: (await params).id },
      select: { id: true, offeringId: true, leaderId: true, status: true, offering: { select: { classId: true } } },
    });

    if (!group) return NextResponse.json({ code: 'NOT_FOUND', message: 'Group not found' }, { status: 404 });
    if (!(await canViewOffering(scope, group.offeringId))) return NextResponse.json({ code: 'NOT_FOUND', message: 'Group not found' }, { status: 404 });

    const isPrivileged = await canManageOffering(scope, group.offeringId);
    const ownMembership = group.status === 'ARCHIVED'
      ? await db.groupMembership.findUnique({
          where: { groupId_studentId: { groupId: group.id, studentId: scope.userId } },
          select: { groupId: true },
        })
      : await db.groupMembership.findUnique({
          where: { studentId_activeOfferingId: { studentId: scope.userId, activeOfferingId: group.offeringId } },
          select: { groupId: true },
        });
    const isMember = ownMembership?.groupId === group.id;
    if (!isPrivileged && !isMember) return NextResponse.json({ error: 'Join this group to view its members' }, { status: 403 });

    const memberships = await db.groupMembership.findMany({
      where: group.status === 'ARCHIVED' ? { groupId: group.id } : { groupId: group.id, archivedAt: null },
      orderBy: [{ joinedAt: 'asc' }, { id: 'asc' }],
      select: {
        student: { select: { id: true, fullName: true, studentNumber: true, registrationNumber: true, phoneNumber: true } },
      },
    });
    const members = memberships.map(({ student }) => ({
      id: student.id,
      fullName: student.fullName,
      isLeader: student.id === group.leaderId,
      ...(isPrivileged ? {
        studentNumber: student.studentNumber,
        registrationNumber: student.registrationNumber,
        phoneNumber: student.phoneNumber,
      } : {}),
    }));

    return NextResponse.json({ data: members });
  } catch (error) {
    if (error instanceof UnauthorizedError) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    logApiError('Error fetching group members', error, { request, module: 'Groups', action: 'LIST_MEMBERS' });
    return NextResponse.json({ code: 'INTERNAL_ERROR' }, { status: 500 });
  }
}
