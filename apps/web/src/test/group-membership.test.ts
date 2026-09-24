import { describe, expect, it, vi } from 'vitest';
import { addGroupMember } from '../lib/group-membership';
import { db } from '@talora/database';

vi.mock('@talora/database', () => ({ db: { $transaction: vi.fn() } }));

describe('group membership transaction', () => {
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
