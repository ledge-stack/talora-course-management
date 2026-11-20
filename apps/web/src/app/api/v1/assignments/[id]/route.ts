import { canManageOffering, canViewOffering, loadCurrentScope, UnauthorizedError } from '@/lib/authorization';
import { validateUpdateAssignmentInput } from '@/lib/academic-work-validation';
import { logApiError } from '@/lib/api-logging';
import { NextResponse } from 'next/server';
import { db } from '@talora/database';
import type { UserScope } from '@talora/auth';

export const dynamic = 'force-dynamic';

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const scopeHeader = request.headers.get('x-user-scope');
    if (!scopeHeader) return NextResponse.json({ code: 'UNAUTHORIZED' }, { status: 401 });

    const scope = await loadCurrentScope(scopeHeader) as UserScope;
    const { id } = await params;

    const assignment = await db.assignment.findUnique({
      where: { id },
      include: { _count: { select: { submissions: true } } },
    });
    if (!assignment) {
      return NextResponse.json({ code: 'NOT_FOUND', message: 'Assignment not found' }, { status: 404 });
    }
    if (!(await canViewOffering(scope, assignment.offeringId))) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const isManager = await canManageOffering(scope, assignment.offeringId);
    let submissions: Array<{
      id: string;
      groupId: string;
      fileUrl: string;
      submittedAt: Date;
      group: { name: string; status?: string };
      student: { fullName: string };
    }> = [];

    if (isManager) {
      submissions = await db.submission.findMany({
        where: { assignmentId: assignment.id },
        orderBy: { submittedAt: 'desc' },
        select: {
          id: true,
          groupId: true,
          fileUrl: true,
          submittedAt: true,
          group: { select: { name: true, status: true } },
          student: { select: { fullName: true } },
        },
      });
    } else {
      const membership = await db.groupMembership.findUnique({
        where: { studentId_activeOfferingId: { studentId: scope.userId, activeOfferingId: assignment.offeringId } },
        select: { groupId: true, group: { select: { status: true } } },
      });
      const archivedMemberships = typeof db.groupMembership.findMany === 'function'
        ? await db.groupMembership.findMany({
            where: { studentId: scope.userId, offeringId: assignment.offeringId, archivedAt: { not: null } },
            select: { groupId: true },
          })
        : [];
      const visibleGroupIds = Array.from(new Set([
        ...(membership && membership.group?.status !== 'ARCHIVED' ? [membership.groupId] : []),
        ...archivedMemberships.map(m => m.groupId),
      ]));
      if (visibleGroupIds.length > 0) {
        submissions = await db.submission.findMany({
          where: {
            assignmentId: assignment.id,
            groupId: visibleGroupIds.length === 1 ? visibleGroupIds[0] : { in: visibleGroupIds },
          },
          select: {
            id: true,
            groupId: true,
            fileUrl: true,
            submittedAt: true,
            group: { select: { name: true, status: true } },
            student: { select: { fullName: true } },
          },
        });
      }
    }

    return NextResponse.json({ data: { ...assignment, submissions } });
  } catch (error) {
    if (error instanceof UnauthorizedError) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    logApiError('Error fetching assignment', error, { request, module: 'Assignments', action: 'DETAIL' });
    return NextResponse.json({ code: 'INTERNAL_ERROR' }, { status: 500 });
  }
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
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

    const parsed = validateUpdateAssignmentInput(rawBody);
    if (!parsed.ok) {
      return NextResponse.json({ code: 'BAD_REQUEST', message: parsed.error }, { status: 400 });
    }

    const existing = await db.assignment.findUnique({
      where: { id },
      select: { id: true, offeringId: true },
    });
    if (!existing) {
      return NextResponse.json({ code: 'NOT_FOUND', message: 'Assignment not found' }, { status: 404 });
    }
    if (!(await canManageOffering(scope, existing.offeringId))) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const updatedAssignment = await db.assignment.update({
      where: { id },
      data: {
        ...(parsed.data.title !== undefined ? { title: parsed.data.title } : {}),
        ...(parsed.data.description !== undefined ? { description: parsed.data.description } : {}),
        ...(parsed.data.dueDate !== undefined ? { dueDate: parsed.data.dueDate } : {}),
        ...(parsed.data.type !== undefined ? { type: parsed.data.type } : {}),
      },
    });

    return NextResponse.json({ data: updatedAssignment }, { status: 200 });
  } catch (error) {
    if (error instanceof UnauthorizedError) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    logApiError('Error updating assignment', error, { request, module: 'Assignments', action: 'UPDATE' });
    return NextResponse.json({ code: 'INTERNAL_ERROR' }, { status: 500 });
  }
}

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const scopeHeader = request.headers.get('x-user-scope');
    if (!scopeHeader) return NextResponse.json({ code: 'UNAUTHORIZED' }, { status: 401 });

    const scope = await loadCurrentScope(scopeHeader) as UserScope;
    const { id } = await params;

    const existing = await db.assignment.findUnique({
      where: { id },
      select: { id: true, offeringId: true },
    });
    if (!existing) {
      return NextResponse.json({ code: 'NOT_FOUND', message: 'Assignment not found' }, { status: 404 });
    }
    if (!(await canManageOffering(scope, existing.offeringId))) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    await db.$transaction(async tx => {
      await tx.assignment.delete({ where: { id } });
      await tx.auditLog.create({
        data: {
          userId: scope.userId,
          action: 'ASSIGNMENT_DELETED',
          details: JSON.stringify({ assignmentId: id, offeringId: existing.offeringId }),
        },
      });
    });

    return NextResponse.json({ success: true }, { status: 200 });
  } catch (error) {
    if (error instanceof UnauthorizedError) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    logApiError('Error deleting assignment', error, { request, module: 'Assignments', action: 'DELETE' });
    return NextResponse.json({ code: 'INTERNAL_ERROR' }, { status: 500 });
  }
}
