import { canManageOffering, loadCurrentScope, UnauthorizedError } from '@/lib/authorization';
import { logApiError } from '@/lib/api-logging';
import {
  buildQueueItemHref,
  isWaitingOver48Hours,
  prioritizeWorkQueueItems,
  type WorkQueueItem,
  type WorkQueueKind,
  type WorkQueueOfferingContext,
} from '@/lib/work-queue';
import { db } from '@talora/database';
import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

function toIsoString(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const header = request.headers.get('x-user-scope');
    if (!header) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const scope = await loadCurrentScope(header);
    const { id } = await params;
    if (!(await canManageOffering(scope, id))) return NextResponse.json({ error: 'Not found' }, { status: 404 });

    const results = await Promise.allSettled([
      db.enrollment.count({ where: { offeringId: id, status: 'PENDING' } }),
      db.groupChangeRequest.count({ where: { group: { offeringId: id }, status: 'PENDING' } }),
      db.issue.count({ where: { offeringId: id, status: { in: ['OPEN', 'TRIAGED', 'IN_PROGRESS'] } } }),
      db.courseOffering?.findUnique
        ? db.courseOffering.findUnique({
            where: { id },
            select: {
              id: true,
              unit: { select: { code: true, title: true } },
              class: { select: { name: true } },
              term: { select: { name: true } },
            },
          })
        : Promise.resolve(null),
      db.enrollment?.findMany
        ? db.enrollment.findMany({
            where: { offeringId: id, status: 'PENDING' },
            orderBy: { createdAt: 'asc' },
            take: 10,
            select: {
              id: true,
              studentId: true,
              createdAt: true,
              student: { select: { fullName: true } },
            },
          })
        : Promise.resolve([]),
      db.groupChangeRequest?.findMany
        ? db.groupChangeRequest.findMany({
            where: { group: { offeringId: id }, status: 'PENDING' },
            orderBy: { createdAt: 'asc' },
            take: 10,
            select: {
              id: true,
              studentId: true,
              groupId: true,
              targetGroupId: true,
              createdAt: true,
              group: { select: { name: true } },
            },
          })
        : Promise.resolve([]),
      db.issue?.findMany
        ? db.issue.findMany({
            where: { offeringId: id, status: { in: ['OPEN', 'TRIAGED', 'IN_PROGRESS'] } },
            orderBy: { createdAt: 'asc' },
            take: 10,
            select: {
              id: true,
              title: true,
              category: true,
              status: true,
              createdAt: true,
            },
          })
        : Promise.resolve([]),
    ]);

    const result = (index: number) =>
      results[index].status === 'fulfilled'
        ? { status: 'ready' as const, count: (results[index] as PromiseFulfilledResult<number>).value }
        : { status: 'unavailable' as const, count: null };

    const enrollmentCount = result(0);
    const groupsCount = result(1);
    const issuesCount = result(2);

    const offeringRecord =
      results[3].status === 'fulfilled'
        ? (
            results[3] as PromiseFulfilledResult<{
              id: string;
              unit: { code: string; title: string };
              class: { name: string };
              term: { name: string };
            } | null>
          ).value
        : null;

    const context: WorkQueueOfferingContext | null = offeringRecord
      ? {
          offeringId: offeringRecord.id,
          unitCode: offeringRecord.unit.code,
          unitTitle: offeringRecord.unit.title,
          className: offeringRecord.class.name,
          termName: offeringRecord.term.name,
          label: `${offeringRecord.term.name} · ${offeringRecord.unit.code} — ${offeringRecord.unit.title} · ${offeringRecord.class.name}`,
        }
      : null;

    const nowMs = Date.now();
    const rawItems: WorkQueueItem[] = [];
    const unavailableCategories: WorkQueueKind[] = [];

    if (results[4].status === 'fulfilled') {
      const enrollments = (
        results[4] as PromiseFulfilledResult<
          Array<{
            id: string;
            studentId: string;
            createdAt: Date | string;
            student?: { fullName?: string | null } | null;
          }>
        >
      ).value;

      for (const item of enrollments) {
        const createdAt = toIsoString(item.createdAt);
        rawItems.push({
          id: `enrollment:${item.id}`,
          kind: 'enrollment',
          title: item.student?.fullName?.trim() || 'Student enrollment request',
          summary: 'Awaiting enrollment approval in this offering',
          priority: 'high',
          createdAt,
          href: buildQueueItemHref('enrollment', item.studentId),
        });
      }
    } else {
      unavailableCategories.push('enrollment');
    }

    if (results[5].status === 'fulfilled') {
      const groupRequests = (
        results[5] as PromiseFulfilledResult<
          Array<{
            id: string;
            studentId: string;
            groupId: string;
            targetGroupId: string | null;
            createdAt: Date | string;
            group?: { name?: string | null } | null;
          }>
        >
      ).value;

      const studentIds = Array.from(new Set(groupRequests.map(req => req.studentId).filter(Boolean)));
      const studentNameById = new Map<string, string>();
      if (studentIds.length > 0 && db.user?.findMany) {
        try {
          const users = await db.user.findMany({
            where: { id: { in: studentIds } },
            select: { id: true, fullName: true },
          });
          for (const user of users) {
            if (user.fullName) studentNameById.set(user.id, user.fullName);
          }
        } catch {
          // Keep group queue items readable even if name lookup fails.
        }
      }

      const targetIds = groupRequests.flatMap(item => item.targetGroupId ? [item.targetGroupId] : []);
      const [targets, memberships] = await Promise.allSettled([
        targetIds.length && db.group?.findMany
          ? db.group.findMany({ where: { id: { in: targetIds }, offeringId: id }, select: { id: true, name: true } }) : [],
        studentIds.length && db.groupMembership?.findMany
          ? db.groupMembership.findMany({
            where: { offeringId: id, studentId: { in: studentIds }, archivedAt: null },
            select: { studentId: true, groupId: true },
          }) : [],
      ]);
      const targetNames = new Map(targets.status === 'fulfilled' ? targets.value.map(group => [group.id, group.name]) : []);
      const currentGroups = new Map(memberships.status === 'fulfilled'
        ? memberships.value.map(membership => [membership.studentId, membership.groupId]) : []);

      for (const item of groupRequests) {
        const createdAt = toIsoString(item.createdAt);
        const storedName = studentNameById.get(item.studentId) || 'Student';
        const studentName = storedName === storedName.toLowerCase()
          ? storedName.replace(new RegExp("(^|[\\s'-])\\p{Ll}", "gu"), letter => letter.toUpperCase())
          : storedName;
        const groupName = item.group?.name || 'Group request';
        rawItems.push({
          id: `group:${item.id}`,
          kind: 'group',
          title: studentName,
          summary: item.targetGroupId
            ? `${groupName} → ${targetNames.get(item.targetGroupId) ?? 'Target group unavailable'}`
            : memberships.status === 'rejected' ? groupName
            : currentGroups.get(item.studentId) === item.groupId ? `Leave ${groupName}` : `Join ${groupName}`,
          priority: isWaitingOver48Hours(createdAt, nowMs) ? 'high' : 'normal',
          createdAt,
          href: buildQueueItemHref('group', item.id),
        });
      }
    } else {
      unavailableCategories.push('group');
    }

    if (results[6].status === 'fulfilled') {
      const issues = (
        results[6] as PromiseFulfilledResult<
          Array<{
            id: string;
            title: string;
            category: string;
            status: string;
            createdAt: Date | string;
          }>
        >
      ).value;

      for (const item of issues) {
        const createdAt = toIsoString(item.createdAt);
        const normalizedStatus = item.status === 'IN_PROGRESS' ? 'In progress' : item.status.charAt(0) + item.status.slice(1).toLowerCase();
        rawItems.push({
          id: `issue:${item.id}`,
          kind: 'issue',
          title: item.title,
          summary: `${item.category} · ${normalizedStatus}`,
          priority: item.status === 'OPEN' || isWaitingOver48Hours(createdAt, nowMs) ? 'high' : 'normal',
          createdAt,
          href: buildQueueItemHref('issue', item.id),
        });
      }
    } else {
      unavailableCategories.push('issue');
    }

    if (enrollmentCount.status === 'unavailable' && !unavailableCategories.includes('enrollment')) {
      unavailableCategories.push('enrollment');
    }
    if (groupsCount.status === 'unavailable' && !unavailableCategories.includes('group')) {
      unavailableCategories.push('group');
    }
    if (issuesCount.status === 'unavailable' && !unavailableCategories.includes('issue')) {
      unavailableCategories.push('issue');
    }

    const partialFailure = unavailableCategories.length > 0;

    return NextResponse.json({
      data: {
        enrollment: enrollmentCount,
        groups: groupsCount,
        issues: issuesCount,
        context,
        items: prioritizeWorkQueueItems(rawItems, 15),
        partialFailure,
        unavailableCategories,
      },
    });
  } catch (error) {
    if (error instanceof UnauthorizedError) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    logApiError('Unable to load representative work queue', error, { request, module: 'WorkQueue', action: 'GET' });
    return NextResponse.json({ error: 'Unable to load the work queue.' }, { status: 500 });
  }
}
