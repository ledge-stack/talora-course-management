import { loadCurrentScope, canViewOffering, UnauthorizedError } from '@/lib/authorization';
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
      include: {
        memberships: {
          include: {
            student: {
              select: {
                id: true,
                fullName: true,
                studentNumber: true,
                phoneNumber: true
              }
            }
          }
        }
      }
    });

    if (!group) return NextResponse.json({ code: 'NOT_FOUND', message: 'Group not found' }, { status: 404 });
    if (!(await canViewOffering(scope, group.offeringId))) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

    const offering = await db.courseOffering.findUnique({ where: { id: group.offeringId }, select: { classId: true } });
    const isPrivileged = scope.roles.some((role) =>
      role.role === 'PLATFORM_ADMIN' ||
      (role.role === 'CLASS_REPRESENTATIVE' && role.classId === offering?.classId)
    );
    const isMember = group.memberships.some((membership) => membership.studentId === scope.userId);
    if (!isPrivileged && !isMember) return NextResponse.json({ error: 'Join this group to view its members' }, { status: 403 });
    
    const members = group.memberships.map(m => ({
      id: m.student.id,
      fullName: m.student.fullName,
      studentNumber: m.student.studentNumber,
      phoneNumber: isPrivileged || m.student.id === group.leaderId ? m.student.phoneNumber : null,
      isLeader: m.student.id === group.leaderId
    }));

    return NextResponse.json({ data: members });
  } catch (error) {
    if (error instanceof UnauthorizedError) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    console.error('Error fetching group members:', error);
    return NextResponse.json({ code: 'INTERNAL_ERROR' }, { status: 500 });
  }
}
