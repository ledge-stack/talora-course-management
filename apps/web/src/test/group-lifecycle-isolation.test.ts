import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PATCH as decideRequest } from '../app/api/v1/group-change-requests/[id]/route';
import { POST as createRequest } from '../app/api/v1/group-change-requests/route';
import { addGroupMember } from '@/lib/group-membership';
import { canManageOffering, canViewOffering, loadCurrentScope } from '@/lib/authorization';
import { db } from '@talora/database';

vi.mock('@talora/database', () => ({
  db: {
    groupChangeRequest: { findUnique: vi.fn(), updateMany: vi.fn(), findFirst: vi.fn(), create: vi.fn() },
    group: { findUnique: vi.fn() },
    groupMembership: { findUnique: vi.fn(), findFirst: vi.fn() },
    auditLog: { create: vi.fn() },
    notification: { create: vi.fn() },
    $transaction: vi.fn(async (callback: (tx: unknown) => Promise<unknown>) => callback(db)),
  },
}));

vi.mock('@/lib/authorization', () => ({
  loadCurrentScope: vi.fn(),
  canManageOffering: vi.fn(),
  canViewOffering: vi.fn(),
  UnauthorizedError: class UnauthorizedError extends Error {},
}));

vi.mock('@/lib/group-membership', () => ({
  addGroupMember: vi.fn(),
  removeGroupMember: vi.fn(),
  transferGroupMember: vi.fn(),
  GroupTransferStateConflict: class GroupTransferStateConflict extends Error {},
}));

describe('group lifecycle isolation and request notifications', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(loadCurrentScope).mockResolvedValue({ userId: 'rep-1', roles: [{ role: 'CLASS_REPRESENTATIVE' }] } as never);
    vi.mocked(canManageOffering).mockResolvedValue(true);
    vi.mocked(canViewOffering).mockResolvedValue(true);
    vi.mocked(db.groupChangeRequest.updateMany).mockResolvedValue({ count: 1 } as never);
    vi.mocked(db.auditLog.create).mockResolvedValue({ id: 'audit-1' } as never);
    vi.mocked(db.notification.create).mockResolvedValue({ id: 'notif-1' } as never);
  });

  it('rejects new group-change requests targeting archived groups', async () => {
    vi.mocked(loadCurrentScope).mockResolvedValue({ userId: 'student-1', roles: [{ role: 'STUDENT' }] } as never);
    vi.mocked(db.group.findUnique).mockResolvedValue({ id: 'group-arch', offeringId: 'off-1', status: 'ARCHIVED' } as never);

    const res = await createRequest(new Request('https://talora.test/api/v1/group-change-requests', {
      method: 'POST',
      headers: { 'x-user-scope': 'scope', 'content-type': 'application/json' },
      body: JSON.stringify({ groupId: 'group-arch', reason: 'Want to join archived group' }),
    }));

    expect(res.status).toBe(409);
    expect(db.groupMembership.findFirst).not.toHaveBeenCalled();
  });

  it('rejects approving a pending request when the group was archived', async () => {
    vi.mocked(db.groupChangeRequest.findUnique).mockResolvedValue({
      id: 'req-1',
      studentId: 'student-1',
      groupId: 'group-arch',
      targetGroupId: null,
      status: 'PENDING',
      group: { id: 'group-arch', name: 'Group 1', offeringId: 'off-1', leaderId: 'leader-1', status: 'ARCHIVED', offering: {} },
    } as never);

    const res = await decideRequest(
      new Request('https://talora.test/api/v1/group-change-requests/req-1', {
        method: 'PATCH',
        headers: { 'x-user-scope': 'scope', 'content-type': 'application/json' },
        body: JSON.stringify({ status: 'APPROVED' }),
      }),
      { params: Promise.resolve({ id: 'req-1' }) },
    );

    expect(res.status).toBe(409);
    expect(addGroupMember).not.toHaveBeenCalled();
  });

  it('records atomic audit log and student notification on approval and rejection', async () => {
    vi.mocked(db.groupChangeRequest.findUnique).mockResolvedValue({
      id: 'req-join',
      studentId: 'student-1',
      groupId: 'group-1',
      targetGroupId: null,
      status: 'PENDING',
      group: { id: 'group-1', name: 'Group 1', offeringId: 'off-1', leaderId: 'leader-1', status: 'FORMING', offering: {} },
    } as never);
    vi.mocked(db.groupMembership.findUnique).mockResolvedValue(null);
    vi.mocked(addGroupMember).mockImplementation(async (_groupId, _studentId, onAdded) => {
      if (onAdded) await onAdded(db as never);
      return { id: 'mem-1' } as never;
    });

    const approved = await decideRequest(
      new Request('https://talora.test/api/v1/group-change-requests/req-join', {
        method: 'PATCH',
        headers: { 'x-user-scope': 'scope', 'content-type': 'application/json' },
        body: JSON.stringify({ status: 'APPROVED' }),
      }),
      { params: Promise.resolve({ id: 'req-join' }) },
    );

    expect(approved.status).toBe(200);
    expect(db.auditLog.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ action: 'GROUP_CHANGE_REQUEST_APPROVED' }),
    }));
    expect(db.notification.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        userId: 'student-1',
        referenceId: 'req-join',
        referenceType: 'GROUP_CHANGE_REQUEST',
      }),
    }));

    vi.clearAllMocks();
    vi.mocked(loadCurrentScope).mockResolvedValue({ userId: 'rep-1', roles: [{ role: 'CLASS_REPRESENTATIVE' }] } as never);
    vi.mocked(canManageOffering).mockResolvedValue(true);
    vi.mocked(db.groupChangeRequest.updateMany).mockResolvedValue({ count: 1 } as never);
    vi.mocked(db.groupChangeRequest.findUnique).mockResolvedValue({
      id: 'req-reject',
      studentId: 'student-2',
      groupId: 'group-1',
      targetGroupId: null,
      status: 'PENDING',
      group: { id: 'group-1', name: 'Group 1', offeringId: 'off-1', leaderId: 'leader-1', status: 'FORMING', offering: {} },
    } as never);

    const rejected = await decideRequest(
      new Request('https://talora.test/api/v1/group-change-requests/req-reject', {
        method: 'PATCH',
        headers: { 'x-user-scope': 'scope', 'content-type': 'application/json' },
        body: JSON.stringify({ status: 'REJECTED' }),
      }),
      { params: Promise.resolve({ id: 'req-reject' }) },
    );

    expect(rejected.status).toBe(200);
    expect(db.auditLog.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ action: 'GROUP_CHANGE_REQUEST_REJECTED' }),
    }));
    expect(db.notification.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        userId: 'student-2',
        referenceId: 'req-reject',
        referenceType: 'GROUP_CHANGE_REQUEST',
      }),
    }));
  });
});
