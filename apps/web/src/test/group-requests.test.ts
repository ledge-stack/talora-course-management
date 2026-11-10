import { beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '@talora/database';
import { savePendingGroupRequest } from '../lib/group-requests';

vi.mock('@talora/database', () => ({ db: { $transaction: vi.fn() } }));
const tx = {
  group: { findUnique: vi.fn() }, enrollment: { findUnique: vi.fn() },
  groupMembership: { findUnique: vi.fn() },
  groupChangeRequest: { findFirst: vi.fn(), create: vi.fn() },
};
beforeEach(() => {
  vi.resetAllMocks();
  tx.group.findUnique.mockResolvedValue({ id: 'group', offeringId: 'offering', status: 'FORMING', isLocked: false });
  tx.enrollment.findUnique.mockResolvedValue({ id: 'enrollment' });
  tx.groupMembership.findUnique.mockResolvedValue(null);
  tx.groupChangeRequest.findFirst.mockResolvedValue(null);
  tx.groupChangeRequest.create.mockResolvedValue({ id: 'request', status: 'PENDING' });
  vi.mocked(db.$transaction).mockImplementation(async (operation, options) => {
    expect(options).toEqual({ isolationLevel: 'Serializable' });
    return (operation as unknown as (client: typeof tx) => Promise<unknown>)(tx) as never;
  });
});

describe('pending group request recovery', () => {
  it('returns the saved request without replacing its reason on retry', async () => {
    const saved = { id: 'request', status: 'PENDING', reason: 'Original reason' };
    tx.groupChangeRequest.findFirst.mockResolvedValue(saved);
    await expect(savePendingGroupRequest('student', 'group', null, 'Changed reason')).resolves.toEqual({ request: saved, created: false });
    expect(tx.groupChangeRequest.create).not.toHaveBeenCalled();
  });

  it('retries serialization conflicts and reads the request committed by the other attempt', async () => {
    vi.mocked(db.$transaction).mockRejectedValueOnce({ code: 'P2034' });
    const saved = { id: 'concurrent-request', status: 'PENDING' };
    tx.groupChangeRequest.findFirst.mockResolvedValue(saved);
    await expect(savePendingGroupRequest('student', 'group', null, 'Reason')).resolves.toEqual({ request: saved, created: false });
    expect(db.$transaction).toHaveBeenCalledTimes(2);
    expect(tx.groupChangeRequest.create).not.toHaveBeenCalled();
  });

  it('creates a new request when the previous request is no longer pending', async () => {
    await expect(savePendingGroupRequest('student', 'group', null, 'Reason')).resolves.toMatchObject({ created: true });
    expect(tx.groupChangeRequest.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { studentId: 'student', groupId: 'group', targetGroupId: null, status: 'PENDING' } }));
  });

  it('rejects archive and membership changes inside the transaction', async () => {
    tx.group.findUnique.mockResolvedValueOnce({ status: 'ARCHIVED', offeringId: 'offering' });
    await expect(savePendingGroupRequest('student', 'group', null, 'Reason')).rejects.toThrow('not accepting');
    tx.groupMembership.findUnique.mockResolvedValue({ groupId: 'other-group' });
    await expect(savePendingGroupRequest('student', 'group', null, 'Reason')).rejects.toThrow('membership changed');
    expect(tx.groupChangeRequest.create).not.toHaveBeenCalled();
  });

  it('rejects transfers across offerings', async () => {
    tx.group.findUnique.mockResolvedValueOnce({ offeringId: 'one', status: 'FORMING' }).mockResolvedValueOnce({ offeringId: 'two', status: 'FORMING' });
    await expect(savePendingGroupRequest('student', 'group', 'foreign-group', 'Reason')).rejects.toThrow('not accepting');
    expect(tx.groupChangeRequest.create).not.toHaveBeenCalled();
  });
});
