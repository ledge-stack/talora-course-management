import { loadCurrentScope, UnauthorizedError } from '@/lib/authorization';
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
      select: { offeringId: true, leaderId: true, offering: { select: { classId: true } } }
    });
    if (!group) return NextResponse.json({ error: 'Group not found' }, { status: 404 });

    const isPrivileged = scope.roles.some((role) =>
      role.role === 'PLATFORM_ADMIN' ||
      (role.role === 'CLASS_REPRESENTATIVE' && role.classId === group.offering.classId)
    );
    const isEnrolled = await db.enrollment.findUnique({
      where: { studentId_offeringId: { studentId: scope.userId, offeringId: group.offeringId } },
      select: { studentId: true }
    });
    if (!isPrivileged && !isEnrolled) {
      return NextResponse.json({ error: 'Enroll in this course to view group contact details' }, { status: 403 });
    }

    const leader = await db.user.findUnique({
      where: { id: group.leaderId },
      select: { phoneNumber: true }
    });
    return NextResponse.json({ data: { phoneNumber: leader?.phoneNumber || null } });
  } catch (error) {
    if (error instanceof UnauthorizedError) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    console.error('Error fetching group leader contact:', error);
    return NextResponse.json({ error: 'Unable to load group contact details' }, { status: 500 });
  }
}
