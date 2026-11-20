import { canManageOffering, canViewOffering, loadCurrentScope, UnauthorizedError } from '@/lib/authorization';
import { validateSubmissionUrl } from '@/lib/academic-work-validation';
import { logApiError } from '@/lib/api-logging';
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@talora/database';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const scopeHeader = req.headers.get('x-user-scope');
    if (!scopeHeader) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const scope = await loadCurrentScope(scopeHeader);
    const { id } = await params;

    const assignment = await db.assignment.findUnique({
      where: { id },
      select: { id: true, offeringId: true },
    });
    if (!assignment) {
      return NextResponse.json({ error: 'Assignment not found' }, { status: 404 });
    }
    if (!(await canViewOffering(scope, assignment.offeringId))) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const isManager = await canManageOffering(scope, assignment.offeringId);
    if (isManager) {
      const submissions = await db.submission.findMany({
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
      return NextResponse.json({ data: submissions });
    }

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
    if (visibleGroupIds.length === 0) {
      return NextResponse.json({ data: [] });
    }

    const submissions = await db.submission.findMany({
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
    return NextResponse.json({ data: submissions });
  } catch (err: unknown) {
    if (err instanceof UnauthorizedError) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    logApiError('Error fetching submissions', err, { request: req, module: 'Submissions', action: 'LIST' });
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const scopeHeader = req.headers.get('x-user-scope');
    if (!scopeHeader) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const scope = await loadCurrentScope(scopeHeader);
    const { id } = await params;

    const assignment = await db.assignment.findUnique({ where: { id } });
    if (!assignment) {
      return NextResponse.json({ error: 'Assignment not found' }, { status: 404 });
    }

    if (!(await canViewOffering(scope, assignment.offeringId))) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    if (assignment.dueDate && new Date() > new Date(assignment.dueDate)) {
      return NextResponse.json({ error: 'Submissions are closed for this assignment.' }, { status: 403 });
    }

    // Submissions are made on behalf of the student's active group for this offering —
    // assignments are submitted once per group and tracked by the submitting student.
    const membership = await db.groupMembership.findUnique({
      where: { studentId_activeOfferingId: { studentId: scope.userId, activeOfferingId: assignment.offeringId } },
      select: { groupId: true, group: { select: { status: true } } },
    });

    if (!membership || membership.group?.status === 'ARCHIVED') {
      return NextResponse.json({ error: 'You must be in a group for this course to submit an assignment.' }, { status: 403 });
    }

    let rawBody: unknown;
    try {
      rawBody = await req.json();
    } catch {
      return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
    }

    const parsedUrl = validateSubmissionUrl(rawBody);
    if (!parsedUrl.ok) {
      return NextResponse.json({ error: parsedUrl.error }, { status: 400 });
    }

    const submission = await db.submission.upsert({
      where: { assignmentId_groupId: { assignmentId: assignment.id, groupId: membership.groupId } },
      update: { fileUrl: parsedUrl.data, studentId: scope.userId, submittedAt: new Date() },
      create: {
        assignmentId: assignment.id,
        groupId: membership.groupId,
        studentId: scope.userId,
        fileUrl: parsedUrl.data,
      },
    });

    return NextResponse.json({ data: submission }, { status: 201 });
  } catch (err: unknown) {
    if (err instanceof UnauthorizedError) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    logApiError('Submission error', err, { request: req, module: 'Submissions', action: 'SUBMIT' });
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
