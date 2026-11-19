import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const state = vi.hoisted(() => ({
  tx: {
    enrollment: { findUnique: vi.fn(), create: vi.fn(), update: vi.fn(), updateMany: vi.fn() },
    enrollmentEvent: { create: vi.fn() },
    groupChangeRequest: { updateMany: vi.fn() },
    auditLog: { create: vi.fn() },
    notification: { create: vi.fn() },
  },
}));

vi.mock('@talora/database', () => ({
  db: {
    courseOffering: { findUnique: vi.fn() },
    user: { findUnique: vi.fn() },
    institution: { findUnique: vi.fn() },
    enrollment: { findUnique: vi.fn() },
    groupMembership: { findUnique: vi.fn() },
    $transaction: vi.fn(async (cb: (tx: typeof state.tx) => Promise<unknown>) => cb(state.tx)),
  },
}));

vi.mock('@/lib/authorization', () => ({
  loadCurrentScope: vi.fn(),
  canManageOffering: vi.fn(),
  UnauthorizedError: class UnauthorizedError extends Error {},
}));

vi.mock('@/lib/group-membership', () => ({
  removeGroupMember: vi.fn(),
}));

import { POST as enroll } from '../app/api/v1/me/enrollments/route';
import { DELETE as withdraw } from '../app/api/v1/me/enrollments/[offeringId]/route';
import { DELETE as removeStudent } from '../app/api/v1/offerings/[id]/enrollments/[studentId]/route';
import { db } from '@talora/database';
import { canManageOffering, loadCurrentScope } from '@/lib/authorization';
import { removeGroupMember } from '@/lib/group-membership';

describe('enrollment transitions and group consequences (#21)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(loadCurrentScope).mockResolvedValue({ userId: 'student-1', roles: [{ role: 'STUDENT' }] } as never);
    vi.mocked(canManageOffering).mockResolvedValue(true);
    vi.mocked(db.courseOffering.findUnique).mockResolvedValue({
      id: 'off-1',
      enrollmentRequiresApproval: null,
      term: { institutionId: 'inst-1' },
    } as never);
    vi.mocked(db.institution.findUnique).mockResolvedValue({ enrollmentRequiresApproval: false } as never);
    vi.mocked(db.user.findUnique).mockResolvedValue({
      institutionId: 'inst-1',
      phoneVerifiedAt: new Date(),
    } as never);
  });

  it('rejects enrollment across institution boundaries', async () => {
    vi.mocked(db.user.findUnique).mockResolvedValueOnce({
      institutionId: 'inst-2',
      phoneVerifiedAt: new Date(),
    } as never);

    const res = await enroll(new NextRequest('https://talora.test/api/v1/me/enrollments', {
      method: 'POST',
      headers: { 'x-user-scope': 'scope', 'content-type': 'application/json' },
      body: JSON.stringify({ offeringId: 'off-1' }),
    }));
    expect(res.status).toBe(403);
    expect(state.tx.enrollment.create).not.toHaveBeenCalled();
  });

  it('atomically removes active group membership via shared helper when withdrawing', async () => {
    vi.mocked(db.enrollment.findUnique).mockResolvedValueOnce({ id: 'enr-1', status: 'ACTIVE' } as never);
    vi.mocked(db.groupMembership.findUnique).mockResolvedValueOnce({ groupId: 'group-1' } as never);
    state.tx.enrollment.updateMany.mockResolvedValueOnce({ count: 1 });
    vi.mocked(removeGroupMember).mockImplementationOnce(async (_groupId, _studentId, _actorId, options) => {
      if (options?.onRemoved) await options.onRemoved(state.tx as never);
      return { kind: 'removed', archived: false, remainingCount: 2 };
    });

    const res = await withdraw(
      new NextRequest('https://talora.test/api/v1/me/enrollments/off-1', {
        method: 'DELETE',
        headers: { 'x-user-scope': 'scope', 'content-type': 'application/json' },
        body: JSON.stringify({ reason: 'Changed elective' }),
      }),
      { params: Promise.resolve({ offeringId: 'off-1' }) },
    );

    expect(res.status).toBe(200);
    expect(removeGroupMember).toHaveBeenCalledWith('group-1', 'student-1', 'student-1', expect.objectContaining({
      allowLocked: true,
      allowArchived: true,
      allowLeaderRemoval: true,
    }));
    expect(state.tx.enrollment.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'enr-1', status: 'ACTIVE' },
      data: expect.objectContaining({ status: 'WITHDRAWN' }),
    }));
    expect(state.tx.enrollmentEvent.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ action: 'ENROLLMENT_WITHDRAWN', status: 'WITHDRAWN' }),
    }));
  });

  it('removes group membership, records history, and notifies the student when a representative removes an active enrollment', async () => {
    vi.mocked(loadCurrentScope).mockResolvedValueOnce({ userId: 'rep-1', roles: [{ role: 'CLASS_REPRESENTATIVE' }] } as never);
    vi.mocked(db.enrollment.findUnique).mockResolvedValueOnce({ id: 'enr-1', status: 'ACTIVE' } as never);
    vi.mocked(db.groupMembership.findUnique).mockResolvedValueOnce({ groupId: 'group-1' } as never);
    state.tx.enrollment.updateMany.mockResolvedValueOnce({ count: 1 });
    vi.mocked(removeGroupMember).mockImplementationOnce(async (_groupId, _studentId, _actorId, options) => {
      if (options?.onRemoved) await options.onRemoved(state.tx as never);
      return { kind: 'removed', archived: true, remainingCount: 0 };
    });

    const res = await removeStudent(
      new Request('https://talora.test/api/v1/offerings/off-1/enrollments/student-2', {
        method: 'DELETE',
        headers: { 'x-user-scope': 'scope', 'content-type': 'application/json' },
        body: JSON.stringify({ reason: 'Not registered for section' }),
      }),
      { params: Promise.resolve({ id: 'off-1', studentId: 'student-2' }) },
    );

    expect(res.status).toBe(200);
    expect(removeGroupMember).toHaveBeenCalledWith('group-1', 'student-2', 'rep-1', expect.objectContaining({
      allowLeaderRemoval: true,
      allowLocked: true,
      allowArchived: true,
    }));
    expect(state.tx.enrollment.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ status: 'REMOVED', requiresReapplicationApproval: true }),
    }));
    expect(state.tx.notification.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ userId: 'student-2', referenceId: 'off-1', referenceType: 'ENROLLMENT' }),
    }));
    expect(state.tx.auditLog.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ action: 'ENROLLMENT_REMOVED' }),
    }));
  });

  it('returns 409 conflict on serialization retry exhaustion during student removal', async () => {
    vi.mocked(loadCurrentScope).mockResolvedValueOnce({ userId: 'rep-1', roles: [{ role: 'CLASS_REPRESENTATIVE' }] } as never);
    vi.mocked(db.enrollment.findUnique).mockResolvedValueOnce({ id: 'enr-1', status: 'ACTIVE' } as never);
    vi.mocked(db.groupMembership.findUnique).mockResolvedValueOnce(null);
    vi.mocked(db.$transaction).mockRejectedValueOnce(Object.assign(new Error('serialization failure'), { code: 'P2034' }));

    const res = await removeStudent(
      new Request('https://talora.test/api/v1/offerings/off-1/enrollments/student-2', {
        method: 'DELETE',
        headers: { 'x-user-scope': 'scope', 'content-type': 'application/json' },
        body: JSON.stringify({ reason: 'Concurrent update test' }),
      }),
      { params: Promise.resolve({ id: 'off-1', studentId: 'student-2' }) },
    );

    expect(res.status).toBe(409);
  });
});
