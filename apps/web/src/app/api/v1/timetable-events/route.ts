import { canManageOffering, canViewOffering, loadCurrentScope, UnauthorizedError } from '@/lib/authorization';
import { NextResponse } from 'next/server';
import { db } from '@talora/database';
import type { UserScope } from '@talora/auth';

export const dynamic = 'force-dynamic';


export async function GET(request: Request) {
  try {
    const scopeHeader = request.headers.get('x-user-scope');
    if (!scopeHeader) return NextResponse.json({ code: 'UNAUTHORIZED' }, { status: 401 });
    const scope = await loadCurrentScope(scopeHeader) as UserScope;

    const url = new URL(request.url);
    const offeringId = url.searchParams.get('offeringId');
    if (offeringId && !(await canViewOffering(scope, offeringId))) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

    const whereClause: any = {};
    if (offeringId) {
      whereClause.offeringId = offeringId;
    } else {
      // Fetch for all enrolled offerings
      const enrollments = await db.enrollment.findMany({ where: { studentId: scope.userId, status: 'ACTIVE' }, select: { offeringId: true } });
      const access = await Promise.all(enrollments.map(async enrollment => ({
        offeringId: enrollment.offeringId,
        allowed: await canViewOffering(scope, enrollment.offeringId),
      })));
      const offeringIds = access.filter(enrollment => enrollment.allowed).map(enrollment => enrollment.offeringId);
      whereClause.offeringId = { in: offeringIds };
    }

    const events = await db.timetableEvent.findMany({
      where: whereClause,
      orderBy: [
        { dayOfWeek: 'asc' },
        { startTime: 'asc' }
      ]
    });

    return NextResponse.json({ data: events });
  } catch (error) {
    if (error instanceof UnauthorizedError) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    console.error('Error fetching timetable events:', error);
    return NextResponse.json({ code: 'INTERNAL_ERROR' }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const scopeHeader = request.headers.get('x-user-scope');
    if (!scopeHeader) return NextResponse.json({ code: 'UNAUTHORIZED' }, { status: 401 });
    
    const scope = await loadCurrentScope(scopeHeader) as UserScope;
    const canEdit = scope.roles.some(r => r.role === 'CLASS_REPRESENTATIVE' || r.role === 'PLATFORM_ADMIN');
    if (!canEdit) return NextResponse.json({ code: 'FORBIDDEN' }, { status: 403 });

    const body = await request.json();
    const { offeringId, title, location, dayOfWeek, startTime, endTime } = body;
    if (!(await canManageOffering(scope, offeringId))) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

    const newEvent = await db.timetableEvent.create({
      data: {
        offeringId,
        title,
        location,
        dayOfWeek: Number(dayOfWeek),
        startTime,
        endTime,
      }
    });

    return NextResponse.json({ data: newEvent }, { status: 201 });
  } catch (error) {
    if (error instanceof UnauthorizedError) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    console.error('Error creating timetable event:', error);
    return NextResponse.json({ code: 'INTERNAL_ERROR' }, { status: 500 });
  }
}
