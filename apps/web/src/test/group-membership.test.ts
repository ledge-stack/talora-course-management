import { describe, expect, it, vi } from 'vitest';
import { addGroupMember, createGroupWithNextNumber, removeGroupMember, transferGroupLeadership, transferGroupMember, createOrJoinImportedGroup } from '../lib/group-membership';
import { db } from '@talora/database';

vi.mock('@talora/database', () => ({ db: { $transaction: vi.fn() } }));

describe('group membership transaction', () => {
  it('records an explicit removal decision before closing other pending requests', async () => {
    let approved = false;
    const tx = {
      group: { findUnique: vi.fn().mockResolvedValue({ id: 'group', offeringId: 'offering', leaderId: 'leader', status: 'FORMING', isLocked: false, offering: { minGroupSize: 3 } }), update: vi.fn() },
      groupMembership: { findUnique: vi.fn().mockResolvedValue({ groupId: 'group' }), count: vi.fn().mockResolvedValue(2), delete: vi.fn(), findMany: vi.fn().mockResolvedValue([{ studentId: 'leader' }]) },
      groupChangeRequest: { updateMany: vi.fn(async () => { expect(approved).toBe(true); return { count: 1 }; }) },
      auditLog: { create: vi.fn() },
    };
    vi.mocked(db.$transaction).mockImplementationOnce(async operation =>
      (operation as unknown as (client: typeof tx) => Promise<unknown>)(tx) as never);
    await expect(removeGroupMember('group', 'student', 'rep', { onRemoved: async () => { approved = true; } })).resolves.toMatchObject({ kind: 'removed' });
    expect(tx.groupChangeRequest.updateMany).toHaveBeenCalled();
  });
  it('rejects an unlocked archived group inside the membership transaction', async () => {
    const create = vi.fn();
    const tx = {
      group: { findUnique: vi.fn().mockResolvedValue({ status: 'ARCHIVED', isLocked: false }) },
      groupMembership: { create },
    };
    vi.mocked(db.$transaction).mockImplementationOnce(async operation =>
      (operation as unknown as (client: typeof tx) => Promise<unknown>)(tx) as never);
    await expect(addGroupMember('group', 'student')).rejects.toThrow('Group unavailable');
    expect(create).not.toHaveBeenCalled();
  });
  it('allocates a group number and creates the group and membership in one serializable transaction', async () => {
    const groupCreate = vi.fn().mockResolvedValue({ id: 'new-group', sequenceNumber: 8, name: 'Group 8' });
    const tx = {
      courseOffering: { update: vi.fn().mockResolvedValue({ nextGroupSequence: 9, classId: 'class', maxGroupSize: 5 }) },
      enrollment: { findUnique: vi.fn().mockResolvedValue({ id: 'enrollment' }) },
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
      select: { nextGroupSequence: true, classId: true, maxGroupSize: true },
    });
    expect(groupCreate).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({
      offeringId: 'offering', sequenceNumber: 8, name: 'Group 8', leaderId: 'leader',
    }) }));
    expect(tx.groupMembership.create).toHaveBeenCalledWith({ data: { groupId: 'new-group', studentId: 'leader', offeringId: 'offering', activeOfferingId: 'offering' } });
    expect(tx.userRole.create).toHaveBeenCalled();
  });

  it.each([{ active: false, capacity: 5 }, { active: true, capacity: 0 }])('rejects first-member creation when enrollment or capacity is unavailable', async ({ active, capacity }) => {
    const tx = {
      courseOffering: { update: vi.fn().mockResolvedValue({ nextGroupSequence: 9, classId: 'class', maxGroupSize: capacity }) },
      enrollment: { findUnique: vi.fn().mockResolvedValue(active ? { id: 'enrollment' } : null) },
      group: { create: vi.fn() },
    };
    vi.mocked(db.$transaction).mockImplementationOnce(async (operation: any, options: any) => {
      expect(options.isolationLevel).toBe('Serializable');
      return operation(tx);
    });
    await expect(createGroupWithNextNumber('offering', 'leader', { addLeaderAsMember: true })).rejects.toThrow('Enrollment or group capacity changed');
    expect(tx.group.create).not.toHaveBeenCalled();
    expect(tx.enrollment.findUnique).toHaveBeenCalledWith({ where: { studentId_offeringId: { studentId: 'leader', offeringId: 'offering' }, status: 'ACTIVE' }, select: { id: true } });
  });
  it('writes an imported group name as part of creation before adding its first member', async () => {
    const tx = {
      courseOffering: { update: vi.fn().mockResolvedValue({ nextGroupSequence: 9, classId: 'class', maxGroupSize: 5 }) },
      enrollment: { findUnique: vi.fn().mockResolvedValue({ id: 'enrollment' }) },
      group: { create: vi.fn().mockResolvedValue({ id: 'new-group' }) },
      groupMembership: { create: vi.fn() }, userRole: { findFirst: vi.fn().mockResolvedValue({ id: 'role' }), create: vi.fn() },
    };
    vi.mocked(db.$transaction).mockImplementationOnce(async (operation: any) => operation(tx));
    await createGroupWithNextNumber('offering', 'leader', { addLeaderAsMember: true, displayName: '  Project team  ' });
    expect(tx.group.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ sequenceNumber: 8, name: 'Project team' }) }));
    expect(tx.groupMembership.create).toHaveBeenCalledOnce();
  });
  it('preserves empty group creation for a representative without enrollment', async () => {
    const tx = {
      courseOffering: { update: vi.fn().mockResolvedValue({ nextGroupSequence: 9, classId: 'class', maxGroupSize: 5 }) },
      enrollment: { findUnique: vi.fn() }, group: { create: vi.fn().mockResolvedValue({ id: 'new-group' }) },
    };
    vi.mocked(db.$transaction).mockImplementationOnce(async (operation: any) => operation(tx));
    await expect(createGroupWithNextNumber('offering', 'rep')).resolves.toEqual({ id: 'new-group' });
    expect(tx.enrollment.findUnique).not.toHaveBeenCalled();
  });
  it('rechecks enrollment after a serialization retry before creating membership', async () => {
    const groupCreate = vi.fn();
    vi.mocked(db.$transaction).mockRejectedValueOnce({ code: 'P2034' } as never).mockImplementationOnce(async (operation: any) => operation({
      courseOffering: { update: vi.fn().mockResolvedValue({ nextGroupSequence: 9, classId: 'class', maxGroupSize: 5 }) },
      enrollment: { findUnique: vi.fn().mockResolvedValue(null) }, group: { create: groupCreate },
    }));
    await expect(createGroupWithNextNumber('offering', 'leader', { addLeaderAsMember: true })).rejects.toThrow('Enrollment or group capacity changed');
    expect(groupCreate).not.toHaveBeenCalled();
  });

  it('rechecks imported group state after a raw-query serialization failure', async () => {
    vi.mocked(db.$transaction).mockClear();
    const tx = {
      $queryRaw: vi.fn(),
      courseOffering: { findUnique: vi.fn().mockResolvedValue({ id: 'offering', classId: 'class', minGroupSize: 1, maxGroupSize: 5 }) },
      enrollment: { findUnique: vi.fn().mockResolvedValue({ id: 'enrollment' }) },
      group: { findFirst: vi.fn().mockResolvedValue({ id: 'group', status: 'FORMING', isLocked: false, _count: { memberships: 1, placeholders: 0 } }) },
      groupMembership: { findUnique: vi.fn().mockResolvedValue({ groupId: 'group' }) },
    };
    vi.mocked(db.$transaction).mockRejectedValueOnce({ code: 'P2010', meta: { code: '40001' } } as never).mockImplementationOnce(async (operation: any) => operation(tx));
    await expect(createOrJoinImportedGroup('offering', 'student', 'Group A')).resolves.toEqual({ joined: false });
    expect(db.$transaction).toHaveBeenCalledTimes(2);
  });
  it('does not look up or create an imported group for an inactive student', async () => {
    const tx = {
      $queryRaw: vi.fn(),
      courseOffering: { findUnique: vi.fn().mockResolvedValue({ id: 'offering', classId: 'class', minGroupSize: 1, maxGroupSize: 5 }) },
      enrollment: { findUnique: vi.fn().mockResolvedValue(null) }, group: { findFirst: vi.fn(), create: vi.fn() },
    };
    vi.mocked(db.$transaction).mockImplementationOnce(async (operation: any) => operation(tx));
    await expect(createOrJoinImportedGroup('offering', 'student', 'Group A')).rejects.toThrow('Enrollment is not active');
    expect(tx.group.findFirst).not.toHaveBeenCalled(); expect(tx.group.create).not.toHaveBeenCalled();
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

  it.each([
    { sourceStatus: 'FORMING', sourceLocked: false, targetStatus: 'FORMING', active: false },
    { sourceStatus: 'ARCHIVED', sourceLocked: false, targetStatus: 'FORMING', active: true },
    { sourceStatus: 'FORMING', sourceLocked: true, targetStatus: 'FORMING', active: true },
    { sourceStatus: 'FORMING', sourceLocked: false, targetStatus: 'ARCHIVED', active: true },
  ])('rejects transfers without an active enrollment or with an unavailable group', async ({ sourceStatus, sourceLocked, targetStatus, active }) => {
    const move = vi.fn();
    const tx = {
      group: { findUnique: vi.fn(async ({ where }: any) => where.id === 'source'
        ? { id: 'source', offeringId: 'offering', status: sourceStatus, isLocked: sourceLocked, leaderId: 'leader', offering: { maxGroupSize: 5 }, _count: { memberships: 2 } }
        : { id: 'target', offeringId: 'offering', status: targetStatus, isLocked: false, _count: { memberships: 1, placeholders: 0 } }) },
      groupMembership: { findUnique: vi.fn().mockResolvedValue({ groupId: 'source' }), update: move },
      enrollment: { findUnique: vi.fn().mockResolvedValue(active ? { id: 'enrollment' } : null) },
    };
    vi.mocked(db.$transaction).mockImplementationOnce(async (operation: any, options: any) => {
      expect(options.isolationLevel).toBe('Serializable');
      return operation(tx);
    });
    await expect(transferGroupMember('source', 'target', 'student', 'offering', 'rep')).rejects.toThrow();
    expect(move).not.toHaveBeenCalled();
    expect(tx.enrollment.findUnique).toHaveBeenCalledWith({ where: { studentId_offeringId: { studentId: 'student', offeringId: 'offering' }, status: 'ACTIVE' }, select: { id: true } });
  });
  it('transfers an active student between active groups inside the transaction', async () => {
    const tx = {
      group: { findUnique: vi.fn(async ({ where }: any) => where.id === 'source'
        ? { id: 'source', offeringId: 'offering', status: 'FORMING', leaderId: 'leader', offering: { maxGroupSize: 5, minGroupSize: 2 }, _count: { memberships: 2 } }
        : { id: 'target', offeringId: 'offering', status: 'FORMING', isLocked: false, _count: { memberships: 1, placeholders: 0 } }), update: vi.fn() },
      groupMembership: { findUnique: vi.fn().mockResolvedValue({ groupId: 'source' }), update: vi.fn().mockResolvedValue({ groupId: 'target' }) },
      enrollment: { findUnique: vi.fn().mockResolvedValue({ id: 'enrollment' }) },
      auditLog: { create: vi.fn() },
    };
    vi.mocked(db.$transaction).mockImplementationOnce(async (operation: any) => operation(tx));
    await expect(transferGroupMember('source', 'target', 'student', 'offering', 'rep')).resolves.toEqual({ groupId: 'target' });
    expect(tx.groupMembership.update).toHaveBeenCalledOnce();
    expect(tx.auditLog.create).toHaveBeenCalledOnce();
  });

  it('transfers leadership atomically while preserving membership and writing an audit record', async () => {
    const tx = {
      group: {
        findUnique: vi.fn().mockResolvedValue({ id: 'group', leaderId: 'old', offeringId: 'offering', status: 'FORMING', offering: { classId: 'class' } }),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        count: vi.fn().mockResolvedValue(0),
      },
      groupMembership: { findUnique: vi.fn().mockResolvedValue({ groupId: 'group' }) },
      user: { findUnique: vi.fn().mockResolvedValue({ isActive: true }) },
      userRole: { deleteMany: vi.fn(), findFirst: vi.fn().mockResolvedValue(null), create: vi.fn() },
      auditLog: { create: vi.fn() },
    };
    vi.mocked(db.$transaction).mockImplementationOnce(async (operation: any, options: any) => {
      expect(options.isolationLevel).toBe('Serializable');
      return operation(tx);
    });

    await expect(transferGroupLeadership('group', 'old', 'new')).resolves.toEqual({
      kind: 'transferred', previousLeaderId: 'old', newLeaderId: 'new',
    });
    expect(tx.groupMembership.findUnique).toHaveBeenCalled();
    expect(tx.group.updateMany).toHaveBeenCalled();
    expect(tx.userRole.deleteMany).toHaveBeenCalled();
    expect(tx.userRole.create).toHaveBeenCalledWith({ data: { userId: 'new', role: 'GROUP_LEADER', classId: 'class' } });
    expect(tx.auditLog.create).toHaveBeenCalled();
  });

  it('rejects an inactive or non-member leadership target without mutating roles', async () => {
    const tx = {
      group: { findUnique: vi.fn().mockResolvedValue({ id: 'group', leaderId: 'old', offeringId: 'offering', status: 'FORMING', offering: { classId: 'class' } }) },
      groupMembership: { findUnique: vi.fn().mockResolvedValue(null) },
      user: { findUnique: vi.fn().mockResolvedValue({ isActive: true }) },
      userRole: { deleteMany: vi.fn(), findFirst: vi.fn(), create: vi.fn() },
      auditLog: { create: vi.fn() },
    };
    vi.mocked(db.$transaction).mockImplementationOnce(async (operation: any) => operation(tx));

    await expect(transferGroupLeadership('group', 'old', 'outsider')).resolves.toEqual({ kind: 'invalid_member' });
    expect(tx.userRole.deleteMany).not.toHaveBeenCalled();
    expect(tx.auditLog.create).not.toHaveBeenCalled();
  });
});
