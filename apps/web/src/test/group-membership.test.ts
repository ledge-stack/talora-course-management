import { describe, expect, it, vi } from 'vitest';
import { addGroupMember, createGroupWithNextNumber, removeGroupMember } from '../lib/group-membership';
import { db } from '@talora/database';

vi.mock('@talora/database', () => ({ db: { $transaction: vi.fn() } }));

describe('group membership transaction', () => {
  it('allocates a group number and creates the group and membership in one serializable transaction', async () => {
    const groupCreate = vi.fn().mockResolvedValue({ id: 'new-group', sequenceNumber: 8, name: 'Group 8' });
    const tx = {
      courseOffering: { update: vi.fn().mockResolvedValue({ nextGroupSequence: 9, classId: 'class' }) },
      group: { create: groupCreate },
      groupMembership: { create: vi.fn() },
      userRole: { findFirst: vi.fn().mockResolvedValue(null), create: vi.fn() },
    };
    vi.mocked(db.$transaction).mockImplementationOnce(async (operation: any, options: any) => {
      expect(options.isolationLevel).toBe('Serializable');
      return operation(tx);
    });

    await createGroupWithNextNumber('offering', 'leader', { addLeaderAsMember: true });

    expect(tx.courseOffering.update).toHaveBeenCalledWith({
      where: { id: 'offering' },
      data: { nextGroupSequence: { increment: 1 } },
      select: { nextGroupSequence: true, classId: true },
    });
    expect(groupCreate).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({
      offeringId: 'offering', sequenceNumber: 8, name: 'Group 8', leaderId: 'leader',
    }) }));
    expect(tx.groupMembership.create).toHaveBeenCalledWith({ data: { groupId: 'new-group', studentId: 'leader', offeringId: 'offering' } });
    expect(tx.userRole.create).toHaveBeenCalled();
  });

  it('does not mutate a group when a requested member is absent', async () => {
    const membershipDelete = vi.fn();
    const groupUpdate = vi.fn();
    const tx = {
      group: { findUnique: vi.fn().mockResolvedValue({ id: 'group', offeringId: 'offering', leaderId: 'leader', isLocked: false, status: 'FORMING', offering: { minGroupSize: 3 } }), update: groupUpdate },
      groupMembership: { findUnique: vi.fn().mockResolvedValue(null), count: vi.fn(), delete: membershipDelete, findMany: vi.fn() },
      groupChangeRequest: { updateMany: vi.fn() },
      auditLog: { create: vi.fn() },
    };
    vi.mocked(db.$transaction).mockImplementationOnce(async (operation: any) => operation(tx));

    await expect(removeGroupMember('group', 'missing-student', 'rep')).resolves.toEqual({ kind: 'missing' });
    expect(membershipDelete).not.toHaveBeenCalled();
    expect(groupUpdate).not.toHaveBeenCalled();
    expect(tx.auditLog.create).not.toHaveBeenCalled();
  });

  it('rejects a full group including placeholder reservations before insertion', async () => {
    const create = vi.fn();
    vi.mocked(db.$transaction).mockImplementationOnce(async (operation: any, options: any) => {
      expect(options.isolationLevel).toBe('Serializable');
      return operation({
        group: { findUnique: async () => ({ id: 'group', isLocked: false, offeringId: 'offering',
          offering: { maxGroupSize: 5 }, _count: { memberships: 4, placeholders: 1 } }) },
        enrollment: { findUnique: async () => ({ id: 'enrollment' }) },
        groupMembership: { create },
      });
    });
    await expect(addGroupMember('group', 'student')).rejects.toThrow('full');
    expect(create).not.toHaveBeenCalled();
  });
});
