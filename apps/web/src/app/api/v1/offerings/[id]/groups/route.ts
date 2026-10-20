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
    const scope = await loadCurrentScope(scopeHeader);
    if (!(await canViewOffering(scope, (await params).id))) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

    const groups = await db.group.findMany({
      where: { offeringId: (await params).id },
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
      select: { id: true, fullName: true, phoneNumber: true },
    });
    const leaderMap = new Map(leaders.map(l => [l.id, { name: l.fullName, phone: l.phoneNumber }]));

    const mapped = groups.map(g => {
      const leaderInfo = leaderMap.get(g.leaderId) || { name: 'Unknown', phone: null };
      return {
        id: g.id,
        name: g.name,
        leader: leaderInfo.name,
        leaderPhone: leaderInfo.phone,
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
      where: { studentId_offeringId: { studentId: scope.userId, offeringId: offering.id } },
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

    const existingGroups = await db.group.findMany({
      where: { offeringId: offering.id },
      select: { name: true }
    });
    let maxNumber = 0;
    for (const g of existingGroups) {
      const match = g.name.match(/Group (\d+)/i);
      if (match) {
        const num = parseInt(match[1], 10);
        if (num > maxNumber) maxNumber = num;
      }
    }
    const autoName = `Group ${maxNumber + 1}`;

    const newGroup = await db.group.create({
      data: {
        name: autoName,
        offeringId: offering.id,
        leaderId: scope.userId,
        status: 'FORMING',
        ...(isStudent ? {
          memberships: {
            create: [
              { studentId: scope.userId }
            ]
          }
        } : {})
      },
    });

    return NextResponse.json({ data: newGroup }, { status: 201 });
  } catch (error) {
    if (error instanceof UnauthorizedError) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    console.error('Error creating group:', error);
    return NextResponse.json({ code: 'INTERNAL_ERROR' }, { status: 500 });
  }
}
