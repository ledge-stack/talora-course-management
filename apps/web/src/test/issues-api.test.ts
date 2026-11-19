import { beforeEach, describe, expect, it, vi } from 'vitest';
import { GET as listIssues, POST as createIssue } from '../app/api/v1/issues/route';
import { GET as getIssue, PATCH as updateIssue } from '../app/api/v1/issues/[id]/route';
import { canManageOffering, canViewOffering, loadCurrentScope } from '../lib/authorization';
import { db } from '@talora/database';

vi.mock('../lib/authorization', () => ({
  canManageOffering: vi.fn(),
  canViewOffering: vi.fn(),
  loadCurrentScope: vi.fn(),
  UnauthorizedError: class UnauthorizedError extends Error {},
}));

const txMock = {
  issue: {
    findUnique: vi.fn(),
    updateMany: vi.fn(),
  },
  notification: { create: vi.fn() },
  auditLog: { create: vi.fn() },
};

vi.mock('@talora/database', () => ({
  Prisma: {},
  db: {
    issue: {
      findMany: vi.fn(),
      count: vi.fn(),
      create: vi.fn(),
      findUnique: vi.fn(),
    },
    $transaction: vi.fn(async (fn: (tx: typeof txMock) => unknown) => fn(txMock)),
  },
}));

function req(url: string, init?: RequestInit) {
  const headers = new Headers(init?.headers);
  headers.set('x-user-scope', 'trusted-scope');
  if (init?.body && !headers.has('content-type')) {
    headers.set('content-type', 'application/json');
  }
  return new Request(url, { ...init, headers });
}

const studentScope = { userId: 'student-1', roles: [{ role: 'STUDENT' }] } as never;
const adminScope = { userId: 'admin-1', roles: [{ role: 'PLATFORM_ADMIN' }] } as never;
const repScope = { userId: 'rep-1', roles: [{ role: 'CLASS_REPRESENTATIVE', classId: 'class-1' }] } as never;

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(loadCurrentScope).mockResolvedValue(studentScope);
  vi.mocked(canViewOffering).mockResolvedValue(true);
  vi.mocked(canManageOffering).mockResolvedValue(false);
  vi.mocked(db.issue.findMany).mockResolvedValue([] as never);
  vi.mocked(db.issue.count).mockResolvedValue(0 as never);
  vi.mocked(db.$transaction).mockImplementation((async (fn: (tx: typeof txMock) => Promise<unknown>) => fn(txMock)) as never);
});

describe('scoped student issues and triage API', () => {
  it('scopes list queries to own issues for students and avoids NaN pagination failures', async () => {
    const res = await listIssues(
      req('https://talora.test/api/v1/issues?offeringId=off-1&page=abc&limit=notanumber'),
    );

    expect(res.status).toBe(200);
    expect(db.issue.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { offeringId: 'off-1', studentId: 'student-1' },
        skip: 0,
        take: 25,
      }),
    );
    const body = await res.json();
    expect(body.pagination).toEqual({ page: 1, limit: 25, total: 0, totalPages: 0, hasMore: false });
  });

  it('rejects invalid status filters cleanly with 400', async () => {
    const res = await listIssues(req('https://talora.test/api/v1/issues?offeringId=off-1&status=UNKNOWN'));
    expect(res.status).toBe(400);
    expect(db.issue.findMany).not.toHaveBeenCalled();
  });

  it('blocks wrong-class or wrong-institution readers from viewing or creating issues', async () => {
    vi.mocked(canViewOffering).mockResolvedValue(false);

    const listRes = await listIssues(req('https://talora.test/api/v1/issues?offeringId=foreign-off'));
    expect(listRes.status).toBe(403);
    expect(db.issue.findMany).not.toHaveBeenCalled();

    const createRes = await createIssue(
      req('https://talora.test/api/v1/issues', {
        method: 'POST',
        body: JSON.stringify({
          offeringId: 'foreign-off',
          title: 'Schedule clash',
          description: 'Two labs overlap on Tuesday.',
          category: 'ACADEMIC',
        }),
      }),
    );
    expect(createRes.status).toBe(403);
    expect(db.issue.create).not.toHaveBeenCalled();
  });

  it('validates create payload and rejects invalid JSON', async () => {
    const badJson = await createIssue(
      req('https://talora.test/api/v1/issues', { method: 'POST', body: '{bad' }),
    );
    expect(badJson.status).toBe(400);

    const shortTitle = await createIssue(
      req('https://talora.test/api/v1/issues', {
        method: 'POST',
        body: JSON.stringify({
          offeringId: 'off-1',
          title: 'No',
          description: 'Valid detailed description here.',
          category: 'BAD_CAT',
        }),
      }),
    );
    expect(shortTitle.status).toBe(400);
    expect(db.issue.create).not.toHaveBeenCalled();
  });

  it('prevents another student in the same offering from reading someone else’s issue detail', async () => {
    vi.mocked(db.issue.findUnique).mockResolvedValue({
      id: 'issue-1',
      studentId: 'other-student',
      offeringId: 'off-1',
    } as never);

    const res = await getIssue(req('https://talora.test/api/v1/issues/issue-1'), {
      params: Promise.resolve({ id: 'issue-1' }),
    });
    expect(res.status).toBe(403);
  });

  it('hides existence of foreign-offering issues on GET detail', async () => {
    vi.mocked(db.issue.findUnique).mockResolvedValue({
      id: 'issue-1',
      studentId: 'other-student',
      offeringId: 'foreign-off',
    } as never);
    vi.mocked(canViewOffering).mockResolvedValue(false);

    const res = await getIssue(req('https://talora.test/api/v1/issues/issue-1'), {
      params: Promise.resolve({ id: 'issue-1' }),
    });
    expect(res.status).toBe(404);
  });

  it('allows institution admins as well as assigned reps via canManageOffering and creates transactional notifications', async () => {
    vi.mocked(loadCurrentScope).mockResolvedValue(adminScope);
    vi.mocked(canManageOffering).mockResolvedValue(true);
    vi.mocked(db.issue.findUnique).mockResolvedValue({ offeringId: 'off-1' } as never);
    const updatedAt = new Date('2026-11-19T12:00:00.000Z');
    txMock.issue.findUnique
      .mockResolvedValueOnce({
        id: 'issue-1',
        title: 'Room locked',
        status: 'OPEN',
        studentId: 'student-1',
        offeringId: 'off-1',
        resolutionNotes: null,
        updatedAt,
      })
      .mockResolvedValueOnce({
        id: 'issue-1',
        title: 'Room locked',
        status: 'RESOLVED',
        studentId: 'student-1',
        offeringId: 'off-1',
        resolutionNotes: 'Moved to LT2.',
        updatedAt: new Date('2026-11-19T12:05:00.000Z'),
      });
    txMock.issue.updateMany.mockResolvedValue({ count: 1 });

    const res = await updateIssue(
      req('https://talora.test/api/v1/issues/issue-1', {
        method: 'PATCH',
        body: JSON.stringify({
          status: 'RESOLVED',
          resolutionNotes: 'Moved to LT2.',
          expectedStatus: 'OPEN',
        }),
      }),
      { params: Promise.resolve({ id: 'issue-1' }) },
    );

    expect(res.status).toBe(200);
    expect(txMock.issue.updateMany).toHaveBeenCalledWith({
      where: { id: 'issue-1', status: 'OPEN' },
      data: { status: 'RESOLVED', resolutionNotes: 'Moved to LT2.' },
    });
    expect(txMock.notification.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        userId: 'student-1',
        title: 'Issue Updated',
        message: expect.stringContaining('Moved to LT2.'),
      }),
    });
    expect(txMock.auditLog.create).toHaveBeenCalled();
  });

  it('returns 409 STALE_DECISION when concurrent decision already changed the status', async () => {
    vi.mocked(loadCurrentScope).mockResolvedValue(repScope);
    vi.mocked(canManageOffering).mockResolvedValue(true);
    vi.mocked(db.issue.findUnique).mockResolvedValue({ offeringId: 'off-1' } as never);
    txMock.issue.findUnique.mockResolvedValueOnce({
      id: 'issue-1',
      title: 'Room locked',
      status: 'TRIAGED',
      studentId: 'student-1',
      offeringId: 'off-1',
      resolutionNotes: null,
      updatedAt: new Date('2026-11-19T12:00:00.000Z'),
    });

    const res = await updateIssue(
      req('https://talora.test/api/v1/issues/issue-1', {
        method: 'PATCH',
        body: JSON.stringify({ status: 'RESOLVED', expectedStatus: 'OPEN' }),
      }),
      { params: Promise.resolve({ id: 'issue-1' }) },
    );

    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body.code).toBe('STALE_DECISION');
    expect(txMock.notification.create).not.toHaveBeenCalled();
  });

  it('returns 409 INVALID_TRANSITION when reopening a resolved issue', async () => {
    vi.mocked(loadCurrentScope).mockResolvedValue(repScope);
    vi.mocked(canManageOffering).mockResolvedValue(true);
    vi.mocked(db.issue.findUnique).mockResolvedValue({ offeringId: 'off-1' } as never);
    txMock.issue.findUnique.mockResolvedValueOnce({
      id: 'issue-1',
      title: 'Room locked',
      status: 'RESOLVED',
      studentId: 'student-1',
      offeringId: 'off-1',
      resolutionNotes: 'Done',
      updatedAt: new Date('2026-11-19T12:00:00.000Z'),
    });

    const res = await updateIssue(
      req('https://talora.test/api/v1/issues/issue-1', {
        method: 'PATCH',
        body: JSON.stringify({ status: 'OPEN' }),
      }),
      { params: Promise.resolve({ id: 'issue-1' }) },
    );

    expect(res.status).toBe(409);
    expect((await res.json()).code).toBe('INVALID_TRANSITION');
    expect(txMock.issue.updateMany).not.toHaveBeenCalled();
  });

  it('handles idempotent retries without duplicating notifications', async () => {
    vi.mocked(loadCurrentScope).mockResolvedValue(repScope);
    vi.mocked(canManageOffering).mockResolvedValue(true);
    vi.mocked(db.issue.findUnique).mockResolvedValue({ offeringId: 'off-1' } as never);
    txMock.issue.findUnique.mockResolvedValueOnce({
      id: 'issue-1',
      title: 'Room locked',
      status: 'TRIAGED',
      studentId: 'student-1',
      offeringId: 'off-1',
      resolutionNotes: 'Checking room allocation',
      updatedAt: new Date('2026-11-19T12:00:00.000Z'),
    });

    const res = await updateIssue(
      req('https://talora.test/api/v1/issues/issue-1', {
        method: 'PATCH',
        body: JSON.stringify({ status: 'TRIAGED', resolutionNotes: 'Checking room allocation' }),
      }),
      { params: Promise.resolve({ id: 'issue-1' }) },
    );

    expect(res.status).toBe(200);
    expect((await res.json()).unchanged).toBe(true);
    expect(txMock.issue.updateMany).not.toHaveBeenCalled();
    expect(txMock.notification.create).not.toHaveBeenCalled();
  });
});
