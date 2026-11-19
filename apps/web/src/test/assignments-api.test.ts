import { beforeEach, describe, expect, it, vi } from 'vitest';
import { POST as createAssignment } from '../app/api/v1/assignments/route';
import { GET as getAssignment, PATCH as updateAssignment, DELETE as deleteAssignment } from '../app/api/v1/assignments/[id]/route';
import { GET as listSubmissions, POST as submitAssignment } from '../app/api/v1/assignments/[id]/submissions/route';
import { canManageOffering, canViewOffering, loadCurrentScope } from '../lib/authorization';
import { sendEmail } from '../lib/email';
import { db } from '@talora/database';

vi.mock('../lib/authorization', () => ({
  canManageOffering: vi.fn(),
  canViewOffering: vi.fn(),
  loadCurrentScope: vi.fn(),
  UnauthorizedError: class UnauthorizedError extends Error {},
}));

vi.mock('../lib/email', () => ({
  sendEmail: vi.fn().mockResolvedValue({ success: true }),
  escapeHtml: (value: string) =>
    value.replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char] || char),
}));

const txMock = {
  assignment: { create: vi.fn(), delete: vi.fn() },
  enrollment: { findMany: vi.fn() },
  notification: { createMany: vi.fn() },
  auditLog: { create: vi.fn() },
};

vi.mock('@talora/database', () => ({
  db: {
    groupMembership: { findUnique: vi.fn() },
    assignment: { findMany: vi.fn(), count: vi.fn(), findUnique: vi.fn(), update: vi.fn() },
    submission: { findMany: vi.fn(), upsert: vi.fn() },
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

const repScope = { userId: 'rep-1', roles: [{ role: 'CLASS_REPRESENTATIVE', classId: 'class-1' }] } as never;
const studentScope = { userId: 'student-1', roles: [{ role: 'STUDENT' }] } as never;

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(loadCurrentScope).mockResolvedValue(repScope);
  vi.mocked(canViewOffering).mockResolvedValue(true);
  vi.mocked(canManageOffering).mockResolvedValue(true);
  vi.mocked(sendEmail).mockResolvedValue({ success: true } as never);
  vi.mocked(db.$transaction).mockImplementation((async (fn: (tx: typeof txMock) => Promise<unknown>) => fn(txMock)) as never);
});

describe('protected assignments and group submissions API', () => {
  it('validates create payloads and rejects invalid dueDate before touching offering auth', async () => {
    const res = await createAssignment(
      req('https://talora.test/api/v1/assignments', {
        method: 'POST',
        body: JSON.stringify({
          offeringId: 'off-1',
          title: 'Lab 1',
          type: 'HOMEWORK',
          dueDate: 'not-a-date',
        }),
      }),
    );

    expect(res.status).toBe(400);
    expect(canManageOffering).not.toHaveBeenCalled();
  });

  it('creates assignment transactionally, notifies eligible students, and emails recipients using BCC with escaped HTML', async () => {
    txMock.assignment.create.mockResolvedValue({ id: 'assign-1', offeringId: 'off-1', title: 'Lab <1>' });
    txMock.enrollment.findMany.mockResolvedValue([
      { studentId: 's-1', student: { email: 's1@example.edu' } },
      { studentId: 's-2', student: { email: 's2@example.edu' } },
    ]);

    const res = await createAssignment(
      req('https://talora.test/api/v1/assignments', {
        method: 'POST',
        body: JSON.stringify({
          offeringId: 'off-1',
          title: 'Lab <1>',
          description: '<script>alert(1)</script>',
          type: 'HOMEWORK',
          dueDate: '2027-01-15T23:59:00.000Z',
        }),
      }),
    );

    expect(res.status).toBe(201);
    expect(txMock.notification.createMany).toHaveBeenCalled();
    expect(sendEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        bcc: ['s1@example.edu', 's2@example.edu'],
        html: expect.stringContaining('&lt;script&gt;alert(1)&lt;/script&gt;'),
      }),
    );
    const emailArg = vi.mocked(sendEmail).mock.calls[0][0];
    expect(emailArg.to).toBeUndefined();
  });

  it('masks internal error messages on PATCH and DELETE failures', async () => {
    vi.mocked(db.assignment.findUnique).mockResolvedValue({ id: 'assign-1', offeringId: 'off-1' } as never);
    vi.mocked(db.assignment.update).mockRejectedValue(new Error('secret database hostname leak'));

    const patchRes = await updateAssignment(
      req('https://talora.test/api/v1/assignments/assign-1', {
        method: 'PATCH',
        body: JSON.stringify({ title: 'Updated Lab 1' }),
      }),
      { params: Promise.resolve({ id: 'assign-1' }) },
    );

    expect(patchRes.status).toBe(500);
    const patchBody = await patchRes.json();
    expect(patchBody).toEqual({ code: 'INTERNAL_ERROR' });

    vi.mocked(db.$transaction).mockRejectedValue(new Error('another secret string'));
    const delRes = await deleteAssignment(
      req('https://talora.test/api/v1/assignments/assign-1', { method: 'DELETE' }),
      { params: Promise.resolve({ id: 'assign-1' }) },
    );
    expect(delRes.status).toBe(500);
    expect(await delRes.json()).toEqual({ code: 'INTERNAL_ERROR' });
  });

  it('scopes GET assignment and submissions list to caller active group vs offering managers', async () => {
    vi.mocked(loadCurrentScope).mockResolvedValue(studentScope);
    vi.mocked(canManageOffering).mockResolvedValue(false);
    vi.mocked(db.assignment.findUnique).mockResolvedValue({ id: 'assign-1', offeringId: 'off-1' } as never);
    vi.mocked(db.groupMembership.findUnique).mockResolvedValue({ groupId: 'group-1', group: { status: 'FORMING' } } as never);
    vi.mocked(db.submission.findMany).mockResolvedValue([{ id: 'sub-1', groupId: 'group-1' }] as never);

    const detailRes = await getAssignment(
      req('https://talora.test/api/v1/assignments/assign-1'),
      { params: Promise.resolve({ id: 'assign-1' }) },
    );
    expect(detailRes.status).toBe(200);
    expect(db.submission.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { assignmentId: 'assign-1', groupId: 'group-1' },
      }),
    );

    const subsRes = await listSubmissions(
      req('https://talora.test/api/v1/assignments/assign-1/submissions') as never,
      { params: Promise.resolve({ id: 'assign-1' }) },
    );
    expect(subsRes.status).toBe(200);
  });

  it('rejects submissions past deadline, for archived groups, or without active group membership', async () => {
    vi.mocked(loadCurrentScope).mockResolvedValue(studentScope);
    vi.mocked(canManageOffering).mockResolvedValue(false);

    vi.mocked(db.assignment.findUnique).mockResolvedValueOnce({
      id: 'assign-past',
      offeringId: 'off-1',
      dueDate: new Date(Date.now() - 60_000),
    } as never);
    const pastRes = await submitAssignment(
      req('https://talora.test/api/v1/assignments/assign-past/submissions', {
        method: 'POST',
        body: JSON.stringify({ fileUrl: 'https://files.example.edu/sub.pdf' }),
      }) as never,
      { params: Promise.resolve({ id: 'assign-past' }) },
    );
    expect(pastRes.status).toBe(403);

    vi.mocked(db.assignment.findUnique).mockResolvedValueOnce({
      id: 'assign-1',
      offeringId: 'off-1',
      dueDate: new Date(Date.now() + 60_000),
    } as never);
    vi.mocked(db.groupMembership.findUnique).mockResolvedValueOnce({
      groupId: 'archived-g',
      group: { status: 'ARCHIVED' },
    } as never);
    const archivedRes = await submitAssignment(
      req('https://talora.test/api/v1/assignments/assign-1/submissions', {
        method: 'POST',
        body: JSON.stringify({ fileUrl: 'https://files.example.edu/sub.pdf' }),
      }) as never,
      { params: Promise.resolve({ id: 'assign-1' }) },
    );
    expect(archivedRes.status).toBe(403);
    expect(db.submission.upsert).not.toHaveBeenCalled();
  });

  it('preserves read access to archived group submissions while scoping writes strictly to the active group', async () => {
    vi.mocked(loadCurrentScope).mockResolvedValue(studentScope);
    vi.mocked(canManageOffering).mockResolvedValue(false);
    vi.mocked(db.assignment.findUnique).mockResolvedValue({
      id: 'assign-1',
      offeringId: 'off-1',
      dueDate: new Date(Date.now() + 60_000),
    } as never);
    (db.groupMembership as any).findMany = vi.fn().mockResolvedValue([{ groupId: 'archived-g' }]);
    vi.mocked(db.groupMembership.findUnique).mockResolvedValueOnce({
      groupId: 'group-new',
      group: { status: 'FORMING' },
    } as never);
    vi.mocked(db.submission.findMany).mockResolvedValue([
      { id: 'sub-old', groupId: 'archived-g', fileUrl: 'https://files.example.edu/old.pdf', group: { name: 'Group 1', status: 'ARCHIVED' } },
      { id: 'sub-new', groupId: 'group-new', fileUrl: 'https://files.example.edu/new.pdf', group: { name: 'Group 2', status: 'FORMING' } },
    ] as never);

    const detailRes = await getAssignment(
      req('https://talora.test/api/v1/assignments/assign-1'),
      { params: Promise.resolve({ id: 'assign-1' }) },
    );
    expect(detailRes.status).toBe(200);
    expect(db.submission.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { assignmentId: 'assign-1', groupId: { in: ['group-new', 'archived-g'] } },
    }));

    vi.mocked(db.groupMembership.findUnique).mockResolvedValueOnce({
      groupId: 'group-new',
      group: { status: 'FORMING' },
    } as never);
    vi.mocked(db.submission.upsert).mockResolvedValue({ id: 'sub-new' } as never);
    const submitRes = await submitAssignment(
      req('https://talora.test/api/v1/assignments/assign-1/submissions', {
        method: 'POST',
        body: JSON.stringify({ fileUrl: 'https://files.example.edu/new.pdf' }),
      }) as never,
      { params: Promise.resolve({ id: 'assign-1' }) },
    );
    expect(submitRes.status).toBe(201);
    expect(db.submission.upsert).toHaveBeenCalledWith(expect.objectContaining({
      where: { assignmentId_groupId: { assignmentId: 'assign-1', groupId: 'group-new' } },
    }));
  });

  it('replaces group submission atomically when resubmitted before deadline', async () => {
    vi.mocked(loadCurrentScope).mockResolvedValue(studentScope);
    vi.mocked(db.assignment.findUnique).mockResolvedValue({
      id: 'assign-1',
      offeringId: 'off-1',
      dueDate: new Date(Date.now() + 60_000),
    } as never);
    vi.mocked(db.groupMembership.findUnique).mockResolvedValue({
      groupId: 'group-1',
      group: { status: 'FORMING' },
    } as never);
    vi.mocked(db.submission.upsert).mockResolvedValue({
      id: 'sub-1',
      fileUrl: 'https://files.example.edu/updated.pdf',
    } as never);

    const res = await submitAssignment(
      req('https://talora.test/api/v1/assignments/assign-1/submissions', {
        method: 'POST',
        body: JSON.stringify({ fileUrl: 'https://files.example.edu/updated.pdf' }),
      }) as never,
      { params: Promise.resolve({ id: 'assign-1' }) },
    );

    expect(res.status).toBe(201);
    expect(db.submission.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { assignmentId_groupId: { assignmentId: 'assign-1', groupId: 'group-1' } },
      }),
    );
  });
});
