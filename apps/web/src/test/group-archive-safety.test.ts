import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DELETE } from '../app/api/v1/groups/[id]/route';
import { db } from '@talora/database';
import { canManageOffering } from '@/lib/authorization';

const tx = {
  group: { findUnique: vi.fn(), updateMany: vi.fn(), count: vi.fn() },
  groupMembership: { findMany: vi.fn(), updateMany: vi.fn() },
  groupChangeRequest: { findMany: vi.fn(), updateMany: vi.fn() },
  userRole: { deleteMany: vi.fn() },
  notification: { createMany: vi.fn() },
  auditLog: { create: vi.fn() },
};

vi.mock('@talora/database', () => ({
  db: {
    group: { findUnique: vi.fn(), update: vi.fn() },
    groupMembership: { count: vi.fn() },
    groupChangeRequest: { updateMany: vi.fn() },
    $transaction: vi.fn(),
  },
}));

vi.mock('@/lib/authorization', () => ({
  loadCurrentScope: async () => ({ userId: 'rep', roles: [{ role: 'CLASS_REPRESENTATIVE' }] }),
  canManageOffering: vi.fn(),
  UnauthorizedError: class extends Error {},
}));

const request = () => new Request('https://talora.test/api/v1/groups/group-1', {
  method: 'DELETE',
  headers: { 'x-user-scope': 'verified' },
});
const params = { params: Promise.resolve({ id: 'group-1' }) };

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(canManageOffering).mockResolvedValue(true);
  vi.mocked(db.group.findUnique).mockResolvedValue({ id: 'group-1', offeringId: 'offering-1', status: 'FORMING' } as never);
  vi.mocked(db.$transaction).mockImplementation(async (callback: any) => callback(tx));
  tx.group.findUnique.mockResolvedValue({
    id: 'group-1',
    name: 'Group 1',
    offeringId: 'offering-1',
    leaderId: 'leader-1',
    status: 'FORMING',
    offering: { classId: 'class-1' },
  });
  tx.group.updateMany.mockResolvedValue({ count: 1 });
  tx.group.count.mockResolvedValue(0);
  tx.groupMembership.findMany.mockResolvedValue([]);
  tx.groupMembership.updateMany.mockResolvedValue({ count: 0 });
  tx.groupChangeRequest.findMany.mockResolvedValue([]);
  tx.groupChangeRequest.updateMany.mockResolvedValue({ count: 0 });
  tx.userRole.deleteMany.mockResolvedValue({ count: 1 });
  tx.notification.createMany.mockResolvedValue({ count: 0 });
  tx.auditLog.create.mockResolvedValue({ id: 'audit-1' });
});

describe('archive membership lifecycle', () => {
  it('archives a group with active members, retains history rows with activeOfferingId=null, closes requests both ways, notifies affected students, and cleans up GROUP_LEADER role', async () => {
    tx.groupMembership.findMany.mockResolvedValue([
      { studentId: 'leader-1' },
      { studentId: 'member-2' },
    ]);
    tx.groupChangeRequest.findMany.mockResolvedValue([
      { studentId: 'member-2' },
      { studentId: 'requester-3' },
    ]);
    tx.groupMembership.updateMany.mockResolvedValue({ count: 2 });
    tx.groupChangeRequest.updateMany.mockResolvedValue({ count: 2 });

    const response = await DELETE(request(), params);
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload).toMatchObject({ archived: true, archivedMemberCount: 2 });
    expect(tx.group.updateMany).toHaveBeenCalledWith({
      where: { id: 'group-1', status: { not: 'ARCHIVED' } },
      data: { status: 'ARCHIVED', isOpen: false, isLocked: true },
    });
    expect(tx.groupMembership.updateMany).toHaveBeenCalledWith({
      where: { groupId: 'group-1', archivedAt: null },
      data: expect.objectContaining({ activeOfferingId: null, archivedAt: expect.any(Date) }),
    });
    expect(tx.groupChangeRequest.updateMany).toHaveBeenCalledWith({
      where: { OR: [{ groupId: 'group-1' }, { targetGroupId: 'group-1' }], status: 'PENDING' },
      data: { status: 'GROUP_ARCHIVED' },
    });
    expect(tx.userRole.deleteMany).toHaveBeenCalledWith({
      where: { userId: 'leader-1', role: 'GROUP_LEADER', classId: 'class-1' },
    });
    expect(tx.notification.createMany).toHaveBeenCalledWith({
      data: [
        expect.objectContaining({
          userId: 'leader-1',
          referenceId: 'group-1',
          referenceType: 'GROUP_ARCHIVED',
          deliveryChannel: 'IN_APP',
          deliveryStatus: 'DELIVERED',
          dedupeKey: 'group-archived:group-1:leader-1',
        }),
        expect.objectContaining({
          userId: 'member-2',
          referenceId: 'group-1',
          referenceType: 'GROUP_ARCHIVED',
          deliveryChannel: 'IN_APP',
          deliveryStatus: 'DELIVERED',
          dedupeKey: 'group-archived:group-1:member-2',
        }),
        expect.objectContaining({
          userId: 'requester-3',
          referenceId: 'group-1',
          referenceType: 'GROUP_ARCHIVED',
          deliveryChannel: 'IN_APP',
          deliveryStatus: 'DELIVERED',
          dedupeKey: 'group-archived:group-1:requester-3',
        }),
      ],
      skipDuplicates: true,
    });
    expect(tx.auditLog.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ action: 'GROUP_ARCHIVED' }),
    }));
  });

  it('archives an empty group and returns idempotently if already archived', async () => {
    const response = await DELETE(request(), params);
    expect(response.status).toBe(200);
    expect(tx.notification.createMany).not.toHaveBeenCalled();

    vi.mocked(db.group.findUnique).mockResolvedValueOnce({ id: 'group-1', offeringId: 'offering-1', status: 'ARCHIVED' } as never);
    const replay = await DELETE(request(), params);
    expect(replay.status).toBe(200);
    expect(await replay.json()).toMatchObject({ archived: true });
  });
});
