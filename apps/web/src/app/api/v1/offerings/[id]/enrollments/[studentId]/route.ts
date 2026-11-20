import { canManageOffering, loadCurrentScope, UnauthorizedError } from '@/lib/authorization';
import { buildNotificationDedupeKey, recordInAppNotification } from '@/lib/notifications';
import { NextResponse } from 'next/server';
import { logApiError } from '@/lib/api-logging';
import { db } from '@talora/database';
import { removeGroupMember } from '@/lib/group-membership';

export const dynamic = 'force-dynamic';

class EnrollmentStateConflictError extends Error {}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string, studentId: string }> }
) {
  try {
    const scopeHeader = request.headers.get('x-user-scope');
    if (!scopeHeader) return NextResponse.json({ code: 'UNAUTHORIZED' }, { status: 401 });
    const scope = await loadCurrentScope(scopeHeader);
    const { id: offeringId, studentId } = await params;
    if (!(await canManageOffering(scope, offeringId))) return NextResponse.json({ error: 'Not found' }, { status: 404 });
    const body: unknown = await request.json().catch(() => null);
    if (!body || typeof body !== 'object' || Array.isArray(body)) return NextResponse.json({ error: 'Provide a valid enrollment decision.' }, { status: 400 });
    const action = 'action' in body ? body.action : null;
    const reason = 'reason' in body && typeof body.reason === 'string' ? body.reason.trim() : '';
    if ((action !== 'APPROVE' && action !== 'DENY') || reason.length > 500 || (action === 'DENY' && reason.length < 3))
      return NextResponse.json({ error: 'Choose approve or deny. Denial requires a reason of 3–500 characters.' }, { status: 400 });

    const nextStatus = action === 'APPROVE' ? 'ACTIVE' : 'DENIED';
    const updated = await db.$transaction(async tx => {
      const decidedAt = new Date();
      const result = await tx.enrollment.updateMany({
        where: { studentId, offeringId, status: 'PENDING' },
        data: { status: nextStatus, requiresReapplicationApproval: action === 'DENY', decidedAt, decidedById: scope.userId, decisionReason: reason },
      });
      if (result.count !== 1) return false;
      const enrollment = await tx.enrollment.findUnique({
        where: { studentId_offeringId: { studentId, offeringId } },
        select: { id: true },
      });
      if (!enrollment) throw new Error('Enrollment disappeared during decision.');
      const event = await tx.enrollmentEvent.create({
        data: { enrollmentId: enrollment.id, actorId: scope.userId, status: nextStatus, action: `ENROLLMENT_${action}`, reason },
      });
      await tx.auditLog.create({
        data: { userId: scope.userId, action: `ENROLLMENT_${action}`, details: JSON.stringify({ offeringId, studentId }) },
      });
      await recordInAppNotification(tx, {
        userId: studentId,
        title: action === 'APPROVE' ? 'Enrollment approved' : 'Enrollment request denied',
        message: action === 'APPROVE' ? 'Your request to join this course was approved.' : `Your request was denied. ${reason}`,
        referenceId: offeringId,
        referenceType: 'ENROLLMENT',
        dedupeKey: buildNotificationDedupeKey([
          'enrollment-decision',
          event?.id ?? decidedAt.toISOString(),
          studentId,
        ]),
      }, decidedAt);
      return true;
    }, { isolationLevel: 'Serializable' });

    if (!updated) return NextResponse.json({ error: 'No pending enrollment request was found.' }, { status: 409 });
    return NextResponse.json({ success: true, status: nextStatus });
  } catch (error) {
    if (error instanceof UnauthorizedError) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    if ((error as { code?: string }).code === 'P2034') return NextResponse.json({ error: 'Enrollment request changed while you were reviewing it. Reload and try again.' }, { status: 409 });
    return NextResponse.json({ error: 'Unable to review enrollment request.' }, { status: 500 });
  }
}


export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string, studentId: string }> }
) {
  try {
    const scopeHeader = request.headers.get('x-user-scope');
    if (!scopeHeader) return NextResponse.json({ code: 'UNAUTHORIZED' }, { status: 401 });
    const scope = await loadCurrentScope(scopeHeader);
    const { id: offeringId, studentId } = await params;
    if (!(await canManageOffering(scope, offeringId))) return NextResponse.json({ error: 'Not found' }, { status: 404 });
    if (scope.userId === studentId) {
      return NextResponse.json({ code: 'FORBIDDEN', message: 'You cannot unenroll yourself from the roster. Please contact an admin.' }, { status: 403 });
    }

    const body = await request.json().catch(() => ({}));
    const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
    if (reason.length < 3 || reason.length > 500) return NextResponse.json({ error: 'Provide a removal reason (3–500 characters).' }, { status: 400 });
    const enrollment = await db.enrollment.findUnique({ where: { studentId_offeringId: { studentId, offeringId } }, select: { id: true, status: true } });
    if (!enrollment || enrollment.status !== 'ACTIVE') return NextResponse.json({ error: 'Active enrollment not found' }, { status: 404 });
    const membership = await db.groupMembership.findUnique({ where: { studentId_activeOfferingId: { studentId, activeOfferingId: offeringId } }, select: { groupId: true } });
    if (membership) {
      const result = await removeGroupMember(membership.groupId, studentId, scope.userId, {
        allowLeaderRemoval: true,
        allowLocked: true,
        allowArchived: true,
        onRemoved: async tx => {
          const removedAt = new Date();
          await tx.groupChangeRequest.updateMany({ where: { studentId, group: { offeringId }, status: 'PENDING' }, data: { status: 'REJECTED' } });
          const changed = await tx.enrollment.updateMany({ where: { id: enrollment.id, status: 'ACTIVE' }, data: { status: 'REMOVED', requiresReapplicationApproval: true, removedAt, decidedById: scope.userId, decidedAt: removedAt, decisionReason: reason } });
          if (changed.count !== 1) throw new EnrollmentStateConflictError();
          const event = await tx.enrollmentEvent.create({ data: { enrollmentId: enrollment.id, actorId: scope.userId, status: 'REMOVED', action: 'ENROLLMENT_REMOVED', reason } });
          await tx.auditLog.create({ data: { userId: scope.userId, action: 'ENROLLMENT_REMOVED', details: JSON.stringify({ offeringId, studentId }) } });
          await recordInAppNotification(tx, {
            userId: studentId,
            title: 'Removed from course roster',
            message: 'You were removed from this course offering. Reapplication requires approval.',
            referenceId: offeringId,
            referenceType: 'ENROLLMENT',
            dedupeKey: buildNotificationDedupeKey([
              'enrollment-removed',
              event?.id ?? removedAt.toISOString(),
              studentId,
            ]),
          }, removedAt);
        },
      });
      if (result.kind !== 'removed') return NextResponse.json({ error: 'Enrollment changed; reload and retry' }, { status: 409 });
    } else {
      await db.$transaction(async tx => {
        const removedAt = new Date();
        await tx.groupChangeRequest.updateMany({ where: { studentId, group: { offeringId }, status: 'PENDING' }, data: { status: 'REJECTED' } });
        const changed = await tx.enrollment.updateMany({ where: { id: enrollment.id, status: 'ACTIVE' }, data: { status: 'REMOVED', requiresReapplicationApproval: true, removedAt, decidedById: scope.userId, decidedAt: removedAt, decisionReason: reason } });
        if (changed.count !== 1) throw new EnrollmentStateConflictError();
        const event = await tx.enrollmentEvent.create({ data: { enrollmentId: enrollment.id, actorId: scope.userId, status: 'REMOVED', action: 'ENROLLMENT_REMOVED', reason } });
        await tx.auditLog.create({ data: { userId: scope.userId, action: 'ENROLLMENT_REMOVED', details: JSON.stringify({ offeringId, studentId }) } });
        await recordInAppNotification(tx, {
          userId: studentId,
          title: 'Removed from course roster',
          message: 'You were removed from this course offering. Reapplication requires approval.',
          referenceId: offeringId,
          referenceType: 'ENROLLMENT',
          dedupeKey: buildNotificationDedupeKey([
            'enrollment-removed',
            event?.id ?? removedAt.toISOString(),
            studentId,
          ]),
        }, removedAt);
      }, { isolationLevel: 'Serializable' });
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    if (error instanceof UnauthorizedError) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    if (error instanceof EnrollmentStateConflictError || (error as { code?: string }).code === 'P2034')
      return NextResponse.json({ error: 'Enrollment changed while you were removing it. Reload and try again.' }, { status: 409 });
    logApiError('Failed to remove student from offering', error, {
      request,
      route: '/api/v1/offerings/[id]/enrollments/[studentId]',
      action: 'DELETE',
    });
    return NextResponse.json({ code: 'INTERNAL_ERROR' }, { status: 500 });
  }
}
