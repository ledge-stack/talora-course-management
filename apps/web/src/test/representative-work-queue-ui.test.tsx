import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { db } from '@talora/database';
import { canManageOffering, canViewOffering, loadCurrentScope } from '@/lib/authorization';
import { resolveAuthorizedOffering } from '@/lib/getActiveOffering';
import {
  buildQueueItemHref,
  prioritizeWorkQueueItems,
  type WorkQueueItem,
} from '@/lib/work-queue';
import RepresentativeWorkQueue from '../app/(dashboard)/RepresentativeWorkQueue';
import EnrollmentRequestsPanel from '../app/(dashboard)/roster/EnrollmentRequestsPanel';
import RequestActionButtons from '../app/(dashboard)/groups/requests/RequestActionButtons';
import IssueActionButtons from '../app/(dashboard)/issues/IssueActionButtons';
import IssuesPage from '../app/(dashboard)/issues/page';
import GroupRequestsPage from '../app/(dashboard)/groups/requests/page';
import { PATCH as updateIssue } from '../app/api/v1/issues/[id]/route';

vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));
vi.mock('next/headers', () => ({
  headers: vi.fn(async () => new Headers({ 'x-user-scope': 'synthetic-scope' })),
}));
vi.mock('next/navigation', () => ({
  redirect: vi.fn((path: string) => {
    throw new Error(`redirect:${path}`);
  }),
  useRouter: () => ({
    push: vi.fn(),
    replace: vi.fn(),
    refresh: vi.fn(),
  }),
}));
vi.mock('../app/(dashboard)/issues/CreateIssueButton', () => ({
  default: () => null,
}));
vi.mock('@/lib/authorization', () => ({
  loadCurrentScope: vi.fn(),
  canManageOffering: vi.fn(),
  canViewOffering: vi.fn(),
  UnauthorizedError: class UnauthorizedError extends Error {
    statusCode = 401;
  },
}));
vi.mock('@/lib/getActiveOffering', () => ({
  resolveAuthorizedOffering: vi.fn(),
}));
vi.mock('@talora/observability', () => ({
  logError: vi.fn(),
}));
vi.mock('@/lib/api-logging', () => ({
  logApiError: vi.fn(),
}));
vi.mock('@/lib/notifications', () => ({
  buildNotificationDedupeKey: vi.fn(() => 'dedupe-key'),
  recordInAppNotification: vi.fn(),
}));

const txMock = {
  issue: { findUnique: vi.fn(), updateMany: vi.fn() },
  notification: { create: vi.fn() },
  auditLog: { create: vi.fn() },
};

vi.mock('@talora/database', () => ({
  db: {
    issue: { findMany: vi.fn(), findUnique: vi.fn() },
    groupChangeRequest: { findMany: vi.fn() },
    group: { findMany: vi.fn() },
    groupMembership: { findMany: vi.fn() },
    user: { findMany: vi.fn() },
    $transaction: vi.fn(async (fn: (tx: typeof txMock) => unknown) => fn(txMock)),
  },
}));

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(loadCurrentScope).mockResolvedValue({
    userId: 'rep-1',
    roles: [{ role: 'CLASS_REPRESENTATIVE', classId: 'class-1' }],
  } as never);
  vi.mocked(canManageOffering).mockResolvedValue(true);
  vi.mocked(canViewOffering).mockResolvedValue(true);
  vi.mocked(resolveAuthorizedOffering).mockResolvedValue({
    id: 'off-1',
    unit: { title: 'Algorithms' },
    term: { name: 'Semester 1' },
    class: { name: 'BSCS Year 2' },
  } as never);
});

describe('representative work queue UI, contextual decisions, and error preservation', () => {
  it('orders prioritized items deterministically and preserves queue return links', () => {
    const sample: WorkQueueItem[] = [
      {
        id: 'issue:2',
        kind: 'issue',
        title: 'Triaged issue',
        summary: 'ACADEMIC · Triaged',
        priority: 'normal',
        createdAt: '2026-10-01T08:00:00.000Z',
        href: buildQueueItemHref('issue', '2'),
      },
      {
        id: 'group:1',
        kind: 'group',
        title: 'Group join',
        summary: 'Group request',
        priority: 'high',
        createdAt: '2026-10-02T08:00:00.000Z',
        href: buildQueueItemHref('group', '1'),
      },
      {
        id: 'enrollment:1',
        kind: 'enrollment',
        title: 'Pending enrollment',
        summary: 'Awaiting enrollment approval',
        priority: 'high',
        createdAt: '2026-10-05T08:00:00.000Z',
        href: buildQueueItemHref('enrollment', 'student-1'),
      },
    ];

    const prioritized = prioritizeWorkQueueItems(sample, 10);
    expect(prioritized.map(item => item.id)).toEqual(['enrollment:1', 'group:1', 'issue:2']);
    expect(buildQueueItemHref('enrollment', 'stu-9')).toBe('/roster?from=queue&focusEnrollment=stu-9#enrollment-requests');
    expect(buildQueueItemHref('group', 'req-9')).toBe('/groups/requests?from=queue&focusRequest=req-9#request-req-9');
    expect(buildQueueItemHref('issue', 'iss-9')).toBe('/issues?from=queue&focusIssue=iss-9#issue-iss-9');
  });

  it('renders RepresentativeWorkQueue, EnrollmentRequestsPanel, RequestActionButtons, and IssueActionButtons without browser prompts', () => {
    const queueMarkup = renderToStaticMarkup(
      <RepresentativeWorkQueue offeringId="off-1" offeringLabel="Semester 1 · Algorithms · BSCS Year 2" />,
    );
    expect(queueMarkup).toContain('Work needing attention');
    expect(queueMarkup).toContain('Semester 1 · Algorithms · BSCS Year 2');
    expect(queueMarkup).toContain('/roster?from=queue&amp;offering=off-1#enrollment-requests');
    expect(queueMarkup).toContain('/groups/requests?from=queue');
    expect(queueMarkup).toContain('/issues?from=queue');

    const enrollPanelMarkup = renderToStaticMarkup(
      <EnrollmentRequestsPanel offeringId="off-1" offeringLabel="Semester 1 · Algorithms" fromQueue={true} />,
    );
    expect(enrollPanelMarkup).toContain('Back to work queue');
    expect(enrollPanelMarkup).toContain('href="/class-rep?offering=off-1#work-queue-title"');
    expect(enrollPanelMarkup).toContain('Enrollment requests awaiting review');
    expect(enrollPanelMarkup).toContain('Loading requests');

    const groupBtnMarkup = renderToStaticMarkup(
      <RequestActionButtons
        requestId="req-1"
        studentName="Synthetic Student"
        fromGroup="Group 1"
        targetGroup="Group 2"
        kind="transfer"
      />,
    );
    expect(groupBtnMarkup).toContain('Approve');
    expect(groupBtnMarkup).toContain('Reject');
    expect(groupBtnMarkup).toContain('Approve request from Synthetic Student');

    const openIssueMarkup = renderToStaticMarkup(
      <IssueActionButtons issueId="iss-1" currentStatus="OPEN" issueTitle="Lab printer jam" updatedAt="2026-11-01T00:00:00.000Z" />,
    );
    expect(openIssueMarkup).toContain('Mark triaged');
    expect(openIssueMarkup).toContain('Start work');
    expect(openIssueMarkup).toContain('Resolve');
    expect(openIssueMarkup).toContain('Reject');

    const resolvedIssueMarkup = renderToStaticMarkup(
      <IssueActionButtons issueId="iss-2" currentStatus="RESOLVED" issueTitle="Closed issue" />,
    );
    expect(resolvedIssueMarkup).toContain('Resolved');
    expect(resolvedIssueMarkup).not.toContain('Resolve</button>');
  });

  it('renders contextual return link, focus highlight, student scoping, and truthful error states on IssuesPage and GroupRequestsPage', async () => {
    vi.mocked(db.issue.findMany).mockResolvedValueOnce([
      {
        id: 'iss-1',
        title: 'Lab access locked',
        description: 'Keycard not working',
        resolutionNotes: null,
        category: 'FACILITY',
        status: 'OPEN',
        student: { fullName: 'Synthetic Student' },
        createdAt: new Date('2026-11-01T00:00:00.000Z'),
        updatedAt: new Date('2026-11-01T00:00:00.000Z'),
      },
    ] as never);

    const repIssuesMarkup = renderToStaticMarkup(
      await IssuesPage({ searchParams: Promise.resolve({ from: 'queue', focusIssue: 'iss-1' }) }),
    );
    expect(repIssuesMarkup).toContain('Back to work queue');
    expect(repIssuesMarkup).toContain('id="issue-iss-1"');
    expect(repIssuesMarkup).toContain('Selected from queue');
    expect(repIssuesMarkup).toContain('Lab access locked');
    expect(repIssuesMarkup).not.toContain('eyebrow');

    // DB failure shows explicit alert instead of fake "No issues found."
    vi.mocked(db.issue.findMany).mockRejectedValueOnce(new Error('DB connection error'));
    const errorIssuesMarkup = renderToStaticMarkup(
      await IssuesPage({ searchParams: Promise.resolve({ from: 'queue' }) }),
    );
    expect(errorIssuesMarkup).toContain('Issues unavailable');
    expect(errorIssuesMarkup).not.toContain('No issues found.');

    // Student sees only own issues without rep actions
    vi.mocked(loadCurrentScope).mockResolvedValueOnce({
      userId: 'student-1',
      roles: [{ role: 'STUDENT' }],
    } as never);
    vi.mocked(canManageOffering).mockResolvedValueOnce(false);
    vi.mocked(db.issue.findMany).mockResolvedValueOnce([]);
    const studentIssuesMarkup = renderToStaticMarkup(await IssuesPage());
    expect(studentIssuesMarkup).toContain('My issues');
    expect(studentIssuesMarkup).toContain('No issues found.');
    expect(db.issue.findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: { offeringId: 'off-1', studentId: 'student-1' },
      }),
    );

    // GroupRequestsPage queue return & DB error handling
    vi.mocked(db.groupChangeRequest.findMany).mockResolvedValueOnce([
      {
        id: 'req-1',
        groupId: 'grp-1',
        studentId: 'student-1',
        targetGroupId: null,
        group: { id: 'grp-1', name: 'Group 1' },
        reason: 'Join study group',
        status: 'PENDING',
        createdAt: new Date('2026-11-01T00:00:00.000Z'),
      },
    ] as never);
    vi.mocked(db.group.findMany).mockResolvedValueOnce([]);
    vi.mocked(db.user.findMany).mockResolvedValueOnce([{ id: 'student-1', fullName: 'Synthetic Student', studentNumber: '260001' }] as never);
    vi.mocked(db.groupMembership.findMany).mockResolvedValueOnce([]);

    const groupReqMarkup = renderToStaticMarkup(
      await GroupRequestsPage({ searchParams: Promise.resolve({ from: 'queue', focusRequest: 'req-1' }) }),
    );
    expect(groupReqMarkup).toContain('Back to work queue');
    expect(groupReqMarkup).toContain('id="request-req-1"');
    expect(groupReqMarkup).toContain('Selected from queue');
    expect(groupReqMarkup).not.toContain('class="eyebrow"');

    vi.mocked(db.groupChangeRequest.findMany).mockRejectedValueOnce(new Error('DB connection error'));
    const groupErrMarkup = renderToStaticMarkup(
      await GroupRequestsPage({ searchParams: Promise.resolve({ from: 'queue' }) }),
    );
    expect(groupErrMarkup).toContain('Group requests unavailable');
    expect(groupErrMarkup).not.toContain('No group change requests found.');
  });

  it('rejects duplicate or stale concurrent decisions on PATCH /api/v1/issues/[id] with 409', async () => {
    vi.mocked(db.issue.findUnique).mockResolvedValueOnce({ offeringId: 'off-1' } as never);
    txMock.issue.findUnique.mockResolvedValueOnce({
      id: 'iss-1',
      title: 'Lab access locked',
      status: 'RESOLVED',
      studentId: 'student-1',
      offeringId: 'off-1',
      resolutionNotes: 'Handled',
      updatedAt: new Date('2026-11-02T00:00:00.000Z'),
    } as never);

    const response = await updateIssue(
      new Request('https://talora.test/api/v1/issues/iss-1', {
        method: 'PATCH',
        headers: { 'x-user-scope': 'synthetic-scope', 'content-type': 'application/json' },
        body: JSON.stringify({
          status: 'TRIAGED',
          expectedStatus: 'OPEN',
          resolutionNotes: 'Preserved rep note',
        }),
      }),
      { params: Promise.resolve({ id: 'iss-1' }) },
    );

    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ code: 'STALE_DECISION', currentStatus: 'RESOLVED' });
    expect(txMock.issue.updateMany).not.toHaveBeenCalled();
  });
});
