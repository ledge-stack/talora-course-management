import { canManageOffering, canViewOffering, loadCurrentScope, UnauthorizedError } from '@/lib/authorization';
import { ALLOWED_ISSUE_TRANSITIONS, type IssueStatus, validateUpdateIssueInput } from '@/lib/academic-work-validation';
import { buildNotificationDedupeKey, recordInAppNotification } from '@/lib/notifications';
import { logApiError } from '@/lib/api-logging';
import { NextResponse } from 'next/server';
import { db } from '@talora/database';
import type { UserScope } from '@talora/auth';

export const dynamic = 'force-dynamic';

type DecisionOutcome =
  | { kind: 'not_found' }
  | { kind: 'stale'; currentStatus: string; currentUpdatedAt: string }
  | { kind: 'invalid_transition'; currentStatus: string; targetStatus: string }
  | { kind: 'unchanged'; issue: Record<string, unknown> }
  | { kind: 'updated'; issue: Record<string, unknown> };

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const scopeHeader = request.headers.get('x-user-scope');
    if (!scopeHeader) return NextResponse.json({ code: 'UNAUTHORIZED' }, { status: 401 });

    const scope = await loadCurrentScope(scopeHeader) as UserScope;
    const { id } = await params;

    const issue = await db.issue.findUnique({
      where: { id },
      select: {
        id: true,
        studentId: true,
        offeringId: true,
        category: true,
        title: true,
        description: true,
        resolutionNotes: true,
        status: true,
        createdAt: true,
        updatedAt: true,
        student: { select: { id: true, fullName: true, studentNumber: true } },
      },
    });

    if (!issue) {
      return NextResponse.json({ code: 'NOT_FOUND', message: 'Issue not found' }, { status: 404 });
    }

    if (!(await canViewOffering(scope, issue.offeringId))) {
      return NextResponse.json({ code: 'NOT_FOUND', message: 'Issue not found' }, { status: 404 });
    }

    const isManager = await canManageOffering(scope, issue.offeringId);
    if (!isManager && issue.studentId !== scope.userId) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    return NextResponse.json({ data: issue });
  } catch (error) {
    if (error instanceof UnauthorizedError) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    logApiError('Error fetching issue detail', error, { request, module: 'Issues', action: 'DETAIL' });
    return NextResponse.json({ code: 'INTERNAL_ERROR' }, { status: 500 });
  }
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const scopeHeader = request.headers.get('x-user-scope');
    if (!scopeHeader) return NextResponse.json({ code: 'UNAUTHORIZED' }, { status: 401 });

    const scope = await loadCurrentScope(scopeHeader) as UserScope;
    const { id } = await params;

    let rawBody: unknown;
    try {
      rawBody = await request.json();
    } catch {
      return NextResponse.json({ code: 'BAD_REQUEST', message: 'Invalid JSON request body.' }, { status: 400 });
    }

    const parsed = validateUpdateIssueInput(rawBody);
    if (!parsed.ok) {
      return NextResponse.json({ code: 'BAD_REQUEST', message: parsed.error }, { status: 400 });
    }

    const resource = await db.issue.findUnique({
      where: { id },
      select: { offeringId: true },
    });
    if (!resource) {
      return NextResponse.json({ code: 'NOT_FOUND', message: 'Issue not found' }, { status: 404 });
    }
    if (!(await canManageOffering(scope, resource.offeringId))) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const outcome: DecisionOutcome = await db.$transaction(async tx => {
      const current = await tx.issue.findUnique({
        where: { id },
        select: {
          id: true,
          title: true,
          status: true,
          studentId: true,
          offeringId: true,
          resolutionNotes: true,
          updatedAt: true,
        },
      });
      if (!current) return { kind: 'not_found' };

      if (
        (parsed.data.expectedStatus && current.status !== parsed.data.expectedStatus) ||
        (parsed.data.expectedUpdatedAt && current.updatedAt.toISOString() !== parsed.data.expectedUpdatedAt)
      ) {
        return {
          kind: 'stale',
          currentStatus: current.status,
          currentUpdatedAt: current.updatedAt.toISOString(),
        };
      }

      const currentNotes = current.resolutionNotes ?? null;
      const nextNotes = parsed.data.resolutionNotes !== undefined ? parsed.data.resolutionNotes : currentNotes;
      if (
        current.status === parsed.data.status &&
        (parsed.data.resolutionNotes === undefined || parsed.data.resolutionNotes === currentNotes)
      ) {
        return { kind: 'unchanged', issue: current };
      }

      const currentStatus = current.status as IssueStatus;
      if (
        currentStatus !== parsed.data.status &&
        !ALLOWED_ISSUE_TRANSITIONS[currentStatus].includes(parsed.data.status)
      ) {
        return {
          kind: 'invalid_transition',
          currentStatus: current.status,
          targetStatus: parsed.data.status,
        };
      }

      if (currentStatus === parsed.data.status && (currentStatus === 'RESOLVED' || currentStatus === 'REJECTED')) {
        return {
          kind: 'invalid_transition',
          currentStatus: current.status,
          targetStatus: parsed.data.status,
        };
      }

      const updateResult = await tx.issue.updateMany({
        where: { id, status: current.status },
        data: {
          status: parsed.data.status,
          ...(parsed.data.resolutionNotes !== undefined ? { resolutionNotes: parsed.data.resolutionNotes } : {}),
        },
      });

      if (updateResult.count !== 1) {
        const latest = await tx.issue.findUnique({
          where: { id },
          select: { status: true, updatedAt: true },
        });
        if (!latest) return { kind: 'not_found' };
        return {
          kind: 'stale',
          currentStatus: latest.status,
          currentUpdatedAt: latest.updatedAt.toISOString(),
        };
      }

      const updatedIssue = await tx.issue.findUnique({
        where: { id },
        select: {
          id: true,
          studentId: true,
          offeringId: true,
          category: true,
          title: true,
          description: true,
          resolutionNotes: true,
          status: true,
          createdAt: true,
          updatedAt: true,
        },
      });
      if (!updatedIssue) return { kind: 'not_found' };

      if (current.studentId) {
        const noteSuffix = nextNotes ? ` Note: ${nextNotes}` : '';
        await recordInAppNotification(tx, {
          userId: current.studentId,
          title: 'Issue Updated',
          message: `Your issue "${current.title}" is now marked as ${parsed.data.status}.${noteSuffix}`,
          referenceId: id,
          referenceType: 'ISSUE',
          dedupeKey: buildNotificationDedupeKey([
            'issue',
            id,
            parsed.data.status,
            updatedIssue.updatedAt.toISOString(),
            current.studentId,
          ]),
        });
      }

      await tx.auditLog.create({
        data: {
          userId: scope.userId,
          action: 'ISSUE_STATUS_UPDATED',
          details: JSON.stringify({
            issueId: id,
            offeringId: current.offeringId,
            previousStatus: current.status,
            status: parsed.data.status,
            hasResolutionNotes: Boolean(nextNotes),
          }),
        },
      });

      return { kind: 'updated', issue: updatedIssue };
    });

    if (outcome.kind === 'not_found') {
      return NextResponse.json({ code: 'NOT_FOUND', message: 'Issue not found' }, { status: 404 });
    }
    if (outcome.kind === 'stale') {
      return NextResponse.json(
        {
          code: 'STALE_DECISION',
          message: 'This issue was updated by someone else. Refresh to see the latest status.',
          currentStatus: outcome.currentStatus,
          currentUpdatedAt: outcome.currentUpdatedAt,
        },
        { status: 409 },
      );
    }
    if (outcome.kind === 'invalid_transition') {
      return NextResponse.json(
        {
          code: 'INVALID_TRANSITION',
          message: `Cannot move an issue from ${outcome.currentStatus} to ${outcome.targetStatus}.`,
          currentStatus: outcome.currentStatus,
        },
        { status: 409 },
      );
    }
    if (outcome.kind === 'unchanged') {
      return NextResponse.json({ data: outcome.issue, unchanged: true });
    }

    return NextResponse.json({ data: outcome.issue });
  } catch (error) {
    if (error instanceof UnauthorizedError) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    logApiError('Error updating issue', error, { request, module: 'Issues', action: 'UPDATE' });
    return NextResponse.json({ code: 'INTERNAL_ERROR' }, { status: 500 });
  }
}
