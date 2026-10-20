import { loadCurrentScope, canViewOffering, UnauthorizedError } from '@/lib/authorization';
import { NextResponse } from 'next/server';
import { db } from '@talora/database';
import type { UserScope } from '@talora/auth';
import { createGroupWithNextNumber } from '@/lib/group-membership';

export const dynamic = 'force-dynamic';


export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const scopeHeader = request.headers.get('x-user-scope');
    if (!scopeHeader) return NextResponse.json({ code: 'UNAUTHORIZED' }, { status: 401 });
    const scope = await loadCurrentScope(scopeHeader);
    if (!(await canViewOffering(scope, (await params).id))) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

    const groups = await db.group.findMany({
      where: { offeringId: (await params).id, status: { not: 'ARCHIVED' } },
      orderBy: { sequenceNumber: 'asc' },
      include: {
        offering: true,
        _count: {
          select: { memberships: true },
        },
      },
    });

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
        capacity: g.offering.maxGroupSize,
        status: g.status,
      };
    });

    return NextResponse.json({ data: mapped });
  } catch (error) {
    if (error instanceof UnauthorizedError) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    console.error('Error fetching groups:', error);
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
          studentId_offeringId: {
            studentId: scope.userId,
            offeringId: offering.id
          }
        }
      });

      if (existingMembership) {
        return NextResponse.json({ code: 'CONFLICT', message: 'You are already in a group for this offering' }, { status: 409 });
      }
    }

    const newGroup = await createGroupWithNextNumber(offering.id, scope.userId, {
      addLeaderAsMember: isStudent,
    });

    return NextResponse.json({ data: newGroup }, { status: 201 });
  } catch (error) {
    if (error instanceof UnauthorizedError) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    console.error('Error creating group:', error);
    return NextResponse.json({ code: 'INTERNAL_ERROR' }, { status: 500 });
  }
}
