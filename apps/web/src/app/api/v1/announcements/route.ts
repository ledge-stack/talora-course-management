import { canManageOffering, canViewOffering, loadCurrentScope, UnauthorizedError } from '@/lib/authorization';
import { validateCreateAnnouncement } from '@/lib/communication-validation';
import { buildNotificationDedupeKey, recordInAppNotifications } from '@/lib/notifications';
import { logApiError } from '@/lib/api-logging';
import { db } from '@talora/database';
import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  try {
    const scopeHeader = request.headers.get('x-user-scope');
    if (!scopeHeader) return NextResponse.json({ code: 'UNAUTHORIZED' }, { status: 401 });

    const url = new URL(request.url);
    const offeringId = url.searchParams.get('offeringId');
    const rawPage = Number.parseInt(url.searchParams.get('page') ?? '1', 10);
    const rawLimit = Number.parseInt(url.searchParams.get('limit') ?? '20', 10);
    const page = Number.isFinite(rawPage) && rawPage > 0 ? rawPage : 1;
    const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(50, rawLimit) : 20;
    const skip = (page - 1) * limit;

    if (!offeringId) {
      return NextResponse.json({ code: 'BAD_REQUEST', message: 'offeringId is required' }, { status: 400 });
    }
    const scope = await loadCurrentScope(scopeHeader);
    if (!(await canViewOffering(scope, offeringId))) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const [announcements, total] = await Promise.all([
      db.announcement.findMany({
        where: { offeringId },
        orderBy: { createdAt: 'desc' },
        include: {
          author: { select: { id: true, fullName: true } },
        },
        skip,
        take: limit,
      }),
      db.announcement.count({ where: { offeringId } }),
    ]);

    return NextResponse.json({
      data: announcements,
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit), hasMore: skip + limit < total },
    });
  } catch (error: unknown) {
    if (error instanceof UnauthorizedError) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    logApiError('Error fetching announcements', error, { request, module: 'Announcements', action: 'LIST' });
    return NextResponse.json({ code: 'INTERNAL_ERROR', message: 'Unable to load announcements' }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const scopeHeader = request.headers.get('x-user-scope');
    if (!scopeHeader) return NextResponse.json({ code: 'UNAUTHORIZED' }, { status: 401 });

    const scope = await loadCurrentScope(scopeHeader);
    const isRep = scope.roles.some(r => r.role === 'CLASS_REPRESENTATIVE' || r.role === 'PLATFORM_ADMIN');
    if (!isRep) {
      return NextResponse.json({ code: 'FORBIDDEN', message: 'Not authorized to create announcements' }, { status: 403 });
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ code: 'BAD_REQUEST', message: 'Invalid request body' }, { status: 400 });
    }

    const validation = validateCreateAnnouncement(body);
    if (!validation.ok) {
      return NextResponse.json({ code: 'BAD_REQUEST', message: validation.message }, { status: 400 });
    }

    const { title, content, offeringId, tag } = validation.data;
    if (!(await canManageOffering(scope, offeringId))) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const announcement = await db.$transaction(async tx => {
      const created = await tx.announcement.create({
        data: {
          title,
          content,
          tag,
          offeringId,
          authorId: scope.userId,
        },
        include: {
          author: { select: { id: true, fullName: true } },
        },
      });

      const enrollments = await tx.enrollment.findMany({
        where: {
          offeringId,
          status: 'ACTIVE',
          student: { schoolEmailVerifiedAt: { not: null }, phoneVerifiedAt: { not: null } },
        },
        select: { studentId: true },
      });

      if (enrollments.length > 0) {
        await recordInAppNotifications(
          tx,
          enrollments.map(e => ({
            userId: e.studentId,
            title: 'New Announcement',
            message: title,
            referenceId: created.id,
            referenceType: 'ANNOUNCEMENT',
            dedupeKey: buildNotificationDedupeKey(['announcement', created.id, e.studentId]),
          })),
        );
      }

      return created;
    });

    return NextResponse.json({ data: announcement }, { status: 201 });
  } catch (error: unknown) {
    if (error instanceof UnauthorizedError) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    logApiError('Error creating announcement', error, { request, module: 'Announcements', action: 'CREATE' });
    return NextResponse.json({ code: 'INTERNAL_ERROR', message: 'Unable to create announcement' }, { status: 500 });
  }
}
