import { canManageOffering, loadCurrentScope, UnauthorizedError } from '@/lib/authorization';
import { validateUpdateTimetableEvent } from '@/lib/communication-validation';
import { db } from '@talora/database';
import { NextResponse } from 'next/server';
import { logApiError } from '@/lib/api-logging';

export const dynamic = 'force-dynamic';

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const scopeHeader = request.headers.get('x-user-scope');
    if (!scopeHeader) return NextResponse.json({ code: 'UNAUTHORIZED' }, { status: 401 });

    const scope = await loadCurrentScope(scopeHeader);
    const canEdit = scope.roles.some(r => r.role === 'CLASS_REPRESENTATIVE' || r.role === 'PLATFORM_ADMIN');
    if (!canEdit) return NextResponse.json({ code: 'FORBIDDEN' }, { status: 403 });

    const { id: eventId } = await params;
    const existing = await db.timetableEvent.findUnique({ where: { id: eventId } });
    if (!existing || !(await canManageOffering(scope, existing.offeringId))) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ code: 'BAD_REQUEST', message: 'Invalid request body' }, { status: 400 });
    }

    const validation = validateUpdateTimetableEvent(body);
    if (!validation.ok) {
      return NextResponse.json({ code: 'BAD_REQUEST', message: validation.message }, { status: 400 });
    }

    const nextDay = validation.data.dayOfWeek ?? existing.dayOfWeek;
    const nextStart = validation.data.startTime ?? existing.startTime;
    const nextEnd = validation.data.endTime ?? existing.endTime;

    if (nextStart >= nextEnd) {
      return NextResponse.json({ code: 'BAD_REQUEST', message: 'End time must be after start time.' }, { status: 400 });
    }

    const overlap = await db.timetableEvent.findFirst({
      where: {
        offeringId: existing.offeringId,
        dayOfWeek: nextDay,
        id: { not: eventId },
        startTime: { lt: nextEnd },
        endTime: { gt: nextStart },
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

    const updated = await db.timetableEvent.update({
      where: { id: eventId },
      data: validation.data,
    });

    return NextResponse.json({ data: updated });
  } catch (error: unknown) {
    if (error instanceof UnauthorizedError) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    logApiError('Failed to update timetable event', error, {
      request,
      route: '/api/v1/timetable-events/[id]',
      action: 'UPDATE',
    });
    return NextResponse.json({ code: 'INTERNAL_ERROR', message: 'Unable to update timetable event' }, { status: 500 });
  }
}

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const scopeHeader = request.headers.get('x-user-scope');
    if (!scopeHeader) return NextResponse.json({ code: 'UNAUTHORIZED' }, { status: 401 });

    const scope = await loadCurrentScope(scopeHeader);
    const { id } = await params;
    const resource = await db.timetableEvent.findUnique({ where: { id }, select: { offeringId: true } });
    if (!resource || !(await canManageOffering(scope, resource.offeringId))) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }
    const canEdit = scope.roles.some(r => r.role === 'CLASS_REPRESENTATIVE' || r.role === 'PLATFORM_ADMIN');
    if (!canEdit) return NextResponse.json({ code: 'FORBIDDEN' }, { status: 403 });

    await db.timetableEvent.delete({
      where: { id },
    });

    return NextResponse.json({ success: true });
  } catch (error: unknown) {
    if (error instanceof UnauthorizedError) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    logApiError('Failed to delete timetable event', error, {
      request,
      route: '/api/v1/timetable-events/[id]',
      action: 'DELETE',
    });
    return NextResponse.json({ code: 'INTERNAL_ERROR', message: 'Unable to delete timetable event' }, { status: 500 });
  }
}
