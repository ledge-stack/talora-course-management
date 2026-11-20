import { canManageOffering, canViewOffering, loadCurrentScope, UnauthorizedError } from '@/lib/authorization';
import { parsePositiveInt, validateCreateAssignmentInput } from '@/lib/academic-work-validation';
import { buildNotificationDedupeKey, recordInAppNotifications } from '@/lib/notifications';
import { logApiError } from '@/lib/api-logging';
import { NextResponse } from 'next/server';
import { db } from '@talora/database';
import type { UserScope } from '@talora/auth';
import { escapeHtml, sendEmail } from '@/lib/email';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  try {
    const scopeHeader = request.headers.get('x-user-scope');
    if (!scopeHeader) return NextResponse.json({ code: 'UNAUTHORIZED' }, { status: 401 });

    const url = new URL(request.url);
    const offeringId = url.searchParams.get('offeringId')?.trim() ?? '';
    const page = parsePositiveInt(url.searchParams.get('page'), 1, 10000);
    const limit = parsePositiveInt(url.searchParams.get('limit'), 25, 50);
    const skip = (page - 1) * limit;

    if (!offeringId) {
      return NextResponse.json({ code: 'BAD_REQUEST', message: 'offeringId is required' }, { status: 400 });
    }
    const scope = await loadCurrentScope(scopeHeader);
    if (!(await canViewOffering(scope, offeringId))) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

    const activeMembership = await db.groupMembership.findUnique({
      where: { studentId_activeOfferingId: { studentId: scope.userId, activeOfferingId: offeringId } },
      select: { groupId: true },
    });
    const archivedMemberships = typeof db.groupMembership.findMany === 'function'
      ? await db.groupMembership.findMany({
          where: { studentId: scope.userId, offeringId, archivedAt: { not: null } },
          select: { groupId: true },
        })
      : [];
    const visibleGroupIds = Array.from(new Set([
      ...(activeMembership?.groupId ? [activeMembership.groupId] : []),
      ...archivedMemberships.map(m => m.groupId),
    ]));
    const submissionGroupWhere = visibleGroupIds.length === 0
      ? { groupId: '__no_group__' }
      : visibleGroupIds.length === 1
        ? { groupId: visibleGroupIds[0] }
        : { groupId: { in: visibleGroupIds } };

    const [assignments, total] = await Promise.all([
      db.assignment.findMany({
        where: { offeringId },
        orderBy: { dueDate: 'asc' },
        include: {
          _count: { select: { submissions: true } },
          submissions: {
            where: submissionGroupWhere,
            select: { fileUrl: true, submittedAt: true },
          },
        },
        skip,
        take: limit,
      }),
      db.assignment.count({ where: { offeringId } }),
    ]);

    return NextResponse.json({
      data: assignments,
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit), hasMore: skip + limit < total },
    });
  } catch (error) {
    if (error instanceof UnauthorizedError) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    logApiError('Error fetching assignments', error, { request, module: 'Assignments', action: 'LIST' });
    return NextResponse.json({ code: 'INTERNAL_ERROR' }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const scopeHeader = request.headers.get('x-user-scope');
    if (!scopeHeader) return NextResponse.json({ code: 'UNAUTHORIZED' }, { status: 401 });

    const scope = await loadCurrentScope(scopeHeader) as UserScope;

    let rawBody: unknown;
    try {
      rawBody = await request.json();
    } catch {
      return NextResponse.json({ code: 'BAD_REQUEST', message: 'Invalid JSON request body.' }, { status: 400 });
    }

    const parsed = validateCreateAssignmentInput(rawBody);
    if (!parsed.ok) {
      return NextResponse.json({ code: 'BAD_REQUEST', message: parsed.error }, { status: 400 });
    }

    if (!(await canManageOffering(scope, parsed.data.offeringId))) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const { assignment, bccList } = await db.$transaction(async tx => {
      const created = await tx.assignment.create({
        data: {
          offeringId: parsed.data.offeringId,
          title: parsed.data.title,
          description: parsed.data.description,
          dueDate: parsed.data.dueDate,
          type: parsed.data.type,
        },
      });

      const enrollments = await tx.enrollment.findMany({
        where: {
          offeringId: parsed.data.offeringId,
          status: 'ACTIVE',
          student: { schoolEmailVerifiedAt: { not: null }, phoneVerifiedAt: { not: null } },
        },
        include: { student: { select: { email: true } } },
      });

      if (enrollments.length > 0) {
        await recordInAppNotifications(
          tx,
          enrollments.map(enrollment => ({
            userId: enrollment.studentId,
            title: `New Assignment: ${parsed.data.title}`,
            message: `A new ${parsed.data.type.toLowerCase()} has been posted. Due: ${parsed.data.dueDate.toLocaleDateString()}`,
            referenceId: created.id,
            referenceType: 'ASSIGNMENT',
            dedupeKey: buildNotificationDedupeKey(['assignment', created.id, enrollment.studentId]),
          })),
        );
      }

      await tx.auditLog.create({
        data: {
          userId: scope.userId,
          action: 'ASSIGNMENT_CREATED',
          details: JSON.stringify({
            assignmentId: created.id,
            offeringId: parsed.data.offeringId,
            type: parsed.data.type,
            notifiedCount: enrollments.length,
          }),
        },
      });

      return {
        assignment: created,
        bccList: enrollments.map(enrollment => enrollment.student.email).filter(Boolean),
      };
    });

    if (bccList.length > 0) {
      let safeAppOrigin: string | null = null;
      const rawAppUrl = process.env.NEXT_PUBLIC_APP_URL?.trim();
      if (rawAppUrl) {
        try {
          const parsedUrl = new URL(rawAppUrl);
          if (parsedUrl.protocol === 'http:' || parsedUrl.protocol === 'https:') {
            safeAppOrigin = parsedUrl.origin;
          }
        } catch {
          safeAppOrigin = null;
        }
      }
      const escapedTitle = escapeHtml(parsed.data.title);
      const escapedType = escapeHtml(parsed.data.type.toLowerCase());
      const escapedDescription = escapeHtml(parsed.data.description);
      const formattedDue = escapeHtml(parsed.data.dueDate.toISOString());
      const ctaMarkup = safeAppOrigin
        ? `<a href="${escapeHtml(safeAppOrigin)}/assignments" style="background-color: #d95d24; color: white; padding: 10px 20px; text-decoration: none; border-radius: 5px;">View on Talora</a>`
        : '<p>Sign in to Talora to view the full assignment details.</p>';

      void Promise.resolve(
        sendEmail({
          bcc: bccList,
          subject: `New Assignment Posted: ${parsed.data.title}`,
          html: `
            <div style="font-family: system-ui, -apple-system, sans-serif; padding: 20px;">
              <h2>New Assignment: ${escapedTitle}</h2>
              <p>A new <strong>${escapedType}</strong> has been posted for your class.</p>
              <p><strong>Due Date (UTC):</strong> ${formattedDue}</p>
              <p><strong>Description:</strong> ${escapedDescription}</p>
              <br/>
              ${ctaMarkup}
            </div>
          `,
        }),
      ).catch((mailErr: unknown) => {
        logApiError('Failed to dispatch assignment notification emails', mailErr, {
          request,
          userId: scope.userId,
          module: 'Assignments',
          action: 'EMAIL_DISPATCH',
        });
      });
    }

    return NextResponse.json({ data: assignment }, { status: 201 });
  } catch (error) {
    if (error instanceof UnauthorizedError) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    logApiError('Error creating assignment', error, { request, module: 'Assignments', action: 'CREATE' });
    return NextResponse.json({ code: 'INTERNAL_ERROR' }, { status: 500 });
  }
}
