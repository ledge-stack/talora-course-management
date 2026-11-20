import { canManageOffering, canViewOffering, loadCurrentScope, UnauthorizedError } from '@/lib/authorization';
import { validateCreateTimetableEvent } from '@/lib/communication-validation';
import { db, Prisma } from '@talora/database';
import { NextResponse } from 'next/server';
import { logApiError } from '@/lib/api-logging';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  try {
    const scopeHeader = request.headers.get('x-user-scope');
    if (!scopeHeader) return NextResponse.json({ code: 'UNAUTHORIZED' }, { status: 401 });
    const scope = await loadCurrentScope(scopeHeader);

    const url = new URL(request.url);
    const offeringId = url.searchParams.get('offeringId');
    if (offeringId && !(await canViewOffering(scope, offeringId))) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const whereClause: Prisma.TimetableEventWhereInput = {};
    if (offeringId) {
      whereClause.offeringId = offeringId;
    } else {
      const enrollments = await db.enrollment.findMany({
        where: { studentId: scope.userId, status: 'ACTIVE' },
        select: { offeringId: true },
      });
      const access = await Promise.all(
        enrollments.map(async enrollment => ({
          offeringId: enrollment.offeringId,
          allowed: await canViewOffering(scope, enrollment.offeringId),
        }))
      );
      const offeringIds = access.filter(enrollment => enrollment.allowed).map(enrollment => enrollment.offeringId);
      whereClause.offeringId = { in: offeringIds };
    }

    const events = await db.timetableEvent.findMany({
      where: whereClause,
      orderBy: [{ dayOfWeek: 'asc' }, { startTime: 'asc' }],
    });

    return NextResponse.json({ data: events });
  } catch (error: unknown) {
    if (error instanceof UnauthorizedError) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    logApiError('Failed to fetch timetable events', error, {
      request,
      route: '/api/v1/timetable-events',
      action: 'LIST',
    });
    return NextResponse.json({ code: 'INTERNAL_ERROR', message: 'Unable to load timetable events' }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const scopeHeader = request.headers.get('x-user-scope');
    if (!scopeHeader) return NextResponse.json({ code: 'UNAUTHORIZED' }, { status: 401 });

    const scope = await loadCurrentScope(scopeHeader);
    const canEdit = scope.roles.some(r => r.role === 'CLASS_REPRESENTATIVE' || r.role === 'PLATFORM_ADMIN');
    if (!canEdit) return NextResponse.json({ code: 'FORBIDDEN' }, { status: 403 });

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ code: 'BAD_REQUEST', message: 'Invalid request body' }, { status: 400 });
    }

    const validation = validateCreateTimetableEvent(body);
    if (!validation.ok) {
      return NextResponse.json({ code: 'BAD_REQUEST', message: validation.message }, { status: 400 });
    }

    const { offeringId, title, location, dayOfWeek, startTime, endTime } = validation.data;
    if (!(await canManageOffering(scope, offeringId))) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const overlap = await db.timetableEvent.findFirst({
      where: {
        offeringId,
        dayOfWeek,
        startTime: { lt: endTime },
        endTime: { gt: startTime },
      },
      select: { id: true },
    });
    if (overlap) {
      return NextResponse.json(
        {
          code: 'TIMETABLE_OVERLAP',
          message: 'This event overlaps with an existing scheduled session for this offering.',
        },
        { status: 409 }
      );
    }

    const newEvent = await db.timetableEvent.create({
      data: {
        offeringId,
        title,
        location,
        dayOfWeek,
        startTime,
        endTime,
      },
    });

    return NextResponse.json({ data: newEvent }, { status: 201 });
  } catch (error: unknown) {
    if (error instanceof UnauthorizedError) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    logApiError('Failed to create timetable event', error, {
      request,
      route: '/api/v1/timetable-events',
      action: 'CREATE',
    });
    return NextResponse.json({ code: 'INTERNAL_ERROR', message: 'Unable to create timetable event' }, { status: 500 });
  }
}
