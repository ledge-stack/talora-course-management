import { beforeEach, describe, expect, it, vi } from 'vitest';
import { GET } from '../app/api/v1/offerings/[id]/work-queue/route';
import { canManageOffering, loadCurrentScope } from '../lib/authorization';
import { db } from '@talora/database';

vi.mock('../lib/authorization', () => ({
  canManageOffering: vi.fn(),
  loadCurrentScope: vi.fn(),
  UnauthorizedError: class extends Error {},
}));

vi.mock('../lib/api-logging', () => ({
  logApiError: vi.fn(),
}));

vi.mock('@talora/database', () => ({
  db: {
    enrollment: { count: vi.fn(), findMany: vi.fn() },
    group: { findMany: vi.fn() },
    groupMembership: { findMany: vi.fn() },
    groupChangeRequest: { count: vi.fn(), findMany: vi.fn() },
    issue: { count: vi.fn(), findMany: vi.fn() },
    courseOffering: { findUnique: vi.fn() },
    user: { findMany: vi.fn() },
  },
}));

const req = () => new Request('http://localhost/api/v1/offerings/offering-1/work-queue', {
  headers: { 'x-user-scope': 'trusted' },
});
const params = { params: Promise.resolve({ id: 'offering-1' }) };

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(loadCurrentScope).mockResolvedValue({ userId: 'representative', roles: [] } as never);
  vi.mocked(canManageOffering).mockResolvedValue(true);
  vi.mocked(db.enrollment.count).mockResolvedValue(2);
  vi.mocked(db.groupChangeRequest.count).mockResolvedValue(1);
  vi.mocked(db.issue.count).mockResolvedValue(1);
  vi.mocked(db.courseOffering.findUnique).mockResolvedValue({
    id: 'offering-1',
    unit: { code: 'CSC2100', title: 'Systems Programming' },
    class: { name: 'BSCS Year 2' },
    term: { name: 'Semester 1 2026/2027' },
  } as never);
  vi.mocked(db.enrollment.findMany).mockResolvedValue([]);
  vi.mocked(db.groupChangeRequest.findMany).mockResolvedValue([]);
  vi.mocked(db.issue.findMany).mockResolvedValue([]);
  vi.mocked(db.user.findMany).mockResolvedValue([]);
});

describe('representative work queue', () => {
  it('returns 401 when unauthenticated', async () => {
    const response = await GET(new Request('http://localhost/api/v1/offerings/offering-1/work-queue'), params);
    expect(response.status).toBe(401);
    expect(canManageOffering).not.toHaveBeenCalled();
  });

  it('does not read foreign work when access is denied for wrong-class or wrong-institution callers', async () => {
    vi.mocked(canManageOffering).mockResolvedValue(false);
    expect((await GET(req(), params)).status).toBe(404);
    expect(db.enrollment.count).not.toHaveBeenCalled();
    expect(db.groupChangeRequest.count).not.toHaveBeenCalled();
    expect(db.issue.count).not.toHaveBeenCalled();
    expect(db.enrollment.findMany).not.toHaveBeenCalled();
    expect(db.groupChangeRequest.findMany).not.toHaveBeenCalled();
    expect(db.issue.findMany).not.toHaveBeenCalled();
    expect(db.courseOffering.findUnique).not.toHaveBeenCalled();
  });

  it('handles an empty queue cleanly without inventing items', async () => {
    vi.mocked(db.enrollment.count).mockResolvedValue(0);
    vi.mocked(db.groupChangeRequest.count).mockResolvedValue(0);
    vi.mocked(db.issue.count).mockResolvedValue(0);

    const response = await GET(req(), params);
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.data).toMatchObject({
      enrollment: { status: 'ready', count: 0 },
      groups: { status: 'ready', count: 0 },
      issues: { status: 'ready', count: 0 },
      items: [],
      partialFailure: false,
    });
  });

  it('scopes every count and preserves unavailable category rather than reporting zero on partial failure', async () => {
    vi.mocked(db.groupChangeRequest.count).mockRejectedValue(new Error('synthetic failure'));
    vi.mocked(db.groupChangeRequest.findMany).mockRejectedValue(new Error('synthetic failure'));

    const response = await GET(req(), params);
    expect(response.status).toBe(200);
    const body = await response.json();

    expect(body.data.enrollment).toEqual({ status: 'ready', count: 2 });
    expect(body.data.groups).toEqual({ status: 'unavailable', count: null });
    expect(body.data.issues).toEqual({ status: 'ready', count: 1 });
    expect(body.data.partialFailure).toBe(true);
    expect(body.data.unavailableCategories).toEqual(['group']);
    expect(db.enrollment.count).toHaveBeenCalledWith({ where: { offeringId: 'offering-1', status: 'PENDING' } });
    expect(db.groupChangeRequest.count).toHaveBeenCalledWith({ where: { group: { offeringId: 'offering-1' }, status: 'PENDING' } });
    expect(db.issue.count).toHaveBeenCalledWith({ where: { offeringId: 'offering-1', status: { in: ['OPEN', 'TRIAGED', 'IN_PROGRESS'] } } });
  });

  it('returns prioritized items with offering context and never leaks phone numbers, emails, or student identifiers', async () => {
    const oldDate = new Date('2026-10-01T08:00:00.000Z');
    const midDate = new Date('2026-11-18T08:00:00.000Z');
    const recentDate = new Date(Date.now() - 60 * 60 * 1000);

    vi.mocked(db.enrollment.findMany).mockResolvedValue([
      {
        id: 'enr-1',
        studentId: 'student-1',
        createdAt: midDate,
        student: { fullName: 'Synthetic Applicant' },
      },
    ] as never);
    vi.mocked(db.groupChangeRequest.findMany).mockResolvedValue([
      {
        id: 'req-1',
        studentId: 'student-2',
        targetGroupId: 'grp-2',
        createdAt: recentDate,
        group: { name: 'Group 1' },
      },
    ] as never);
    vi.mocked(db.group.findMany).mockResolvedValue([{ id: 'grp-2', name: 'Group 3' }] as never);
    vi.mocked(db.groupMembership.findMany).mockResolvedValue([]);
    vi.mocked(db.user.findMany).mockResolvedValue([
      { id: 'student-2', fullName: 'synthetic mover' },
    ] as never);
    vi.mocked(db.issue.findMany).mockResolvedValue([
      {
        id: 'iss-1',
        title: 'Timetable clash in lab',
        category: 'ACADEMIC',
        status: 'OPEN',
        createdAt: oldDate,
      },
    ] as never);

    const response = await GET(req(), params);
    expect(response.status).toBe(200);
    const body = await response.json();
    const serialized = JSON.stringify(body);

    expect(body.data.context).toEqual({
      offeringId: 'offering-1',
      unitCode: 'CSC2100',
      unitTitle: 'Systems Programming',
      className: 'BSCS Year 2',
      termName: 'Semester 1 2026/2027',
      label: 'Semester 1 2026/2027 · CSC2100 — Systems Programming · BSCS Year 2',
    });

    // High-priority enrollment first, then high-priority open issue, then normal group transfer.
    expect(body.data.items.map((item: { id: string }) => item.id)).toEqual([
      'enrollment:enr-1',
      'issue:iss-1',
      'group:req-1',
    ]);
    expect(body.data.items[0].href).toBe('/roster?from=queue&focusEnrollment=student-1#enrollment-requests');
    expect(body.data.items[1].href).toBe('/issues?from=queue&focusIssue=iss-1#issue-iss-1');
    expect(body.data.items[2].href).toBe('/groups/requests?from=queue&focusRequest=req-1#request-req-1');

    expect(body.data.items[2]).toMatchObject({ title: 'Synthetic Mover', summary: 'Group 1 → Group 3' });
    expect(db.group.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: { in: ['grp-2'] }, offeringId: 'offering-1' },
    }));
    expect(serialized).not.toContain('phoneNumber');
    expect(serialized).not.toContain('studentNumber');
    expect(serialized).not.toContain('registrationNumber');
    expect(serialized).not.toContain('@');
  });
});
