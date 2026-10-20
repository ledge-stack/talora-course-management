import { beforeEach, describe, expect, it, vi } from 'vitest';
import { GET as getAssignments } from '../app/api/v1/assignments/route';
import { POST as submitAssignment } from '../app/api/v1/assignments/[id]/submissions/route';
import { canViewOffering, loadCurrentScope } from '../lib/authorization';
import { db } from '@talora/database';

vi.mock('../lib/authorization', () => ({
  canViewOffering: vi.fn(),
  loadCurrentScope: vi.fn(),
  UnauthorizedError: class UnauthorizedError extends Error {},
}));

vi.mock('@talora/database', () => ({
  db: {
    groupMembership: { findUnique: vi.fn() },
    assignment: { findMany: vi.fn(), count: vi.fn(), findUnique: vi.fn() },
    submission: { upsert: vi.fn() },
  },
}));

const scope = { userId: 'student-1', roles: [{ role: 'STUDENT', offeringId: 'offering-1' }] } as never;

function request(url: string, init?: RequestInit) {
  const headers = new Headers(init?.headers);
  headers.set('x-user-scope', 'validated-scope');
  headers.set('content-type', 'application/json');
  return new Request(url, {
    ...init,
    headers,
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(loadCurrentScope).mockResolvedValue(scope);
  vi.mocked(canViewOffering).mockResolvedValue(true);
  vi.mocked(db.groupMembership.findUnique).mockResolvedValue({ groupId: 'group-1' } as never);
  vi.mocked(db.assignment.findMany).mockResolvedValue([] as never);
  vi.mocked(db.assignment.count).mockResolvedValue(0 as never);
  vi.mocked(db.assignment.findUnique).mockResolvedValue({
    id: 'assignment-1',
    offeringId: 'offering-1',
    dueDate: new Date(Date.now() + 60_000),
  } as never);
  vi.mocked(db.submission.upsert).mockResolvedValue({ id: 'submission-1' } as never);
});

describe('mobile assignment privacy and submissions', () => {
  it('returns a student only their own group submission link', async () => {
    const response = await getAssignments(request('https://talora.test/api/v1/assignments?offeringId=offering-1'));

    expect(response.status).toBe(200);
    expect(db.assignment.findMany).toHaveBeenCalledWith(expect.objectContaining({
      include: expect.objectContaining({
        submissions: {
          where: { groupId: 'group-1' },
          select: { fileUrl: true, submittedAt: true },
        },
      }),
    }));
  });

  it('does not query assignments or group submissions without offering access', async () => {
    vi.mocked(canViewOffering).mockResolvedValue(false);

    const response = await getAssignments(request('https://talora.test/api/v1/assignments?offeringId=offering-1'));

    expect(response.status).toBe(403);
    expect(db.groupMembership.findUnique).not.toHaveBeenCalled();
    expect(db.assignment.findMany).not.toHaveBeenCalled();
  });

  it('rejects non-HTTPS links before writing a submission', async () => {
    const response = await submitAssignment(
      request('https://talora.test/api/v1/assignments/assignment-1/submissions', {
        method: 'POST',
        body: JSON.stringify({ fileUrl: 'javascript:alert(1)' }),
      }) as never,
      { params: Promise.resolve({ id: 'assignment-1' }) },
    );

    expect(response.status).toBe(400);
    expect(db.submission.upsert).not.toHaveBeenCalled();
  });

  it('requires the student to be allowed to view the offering before submission', async () => {
    vi.mocked(canViewOffering).mockResolvedValue(false);

    const response = await submitAssignment(
      request('https://talora.test/api/v1/assignments/assignment-1/submissions', {
        method: 'POST',
        body: JSON.stringify({ fileUrl: 'https://files.example.edu/group-work.pdf' }),
      }) as never,
      { params: Promise.resolve({ id: 'assignment-1' }) },
    );

    expect(response.status).toBe(403);
    expect(db.groupMembership.findUnique).not.toHaveBeenCalled();
    expect(db.submission.upsert).not.toHaveBeenCalled();
  });
});
