import { beforeEach, describe, expect, it, vi } from 'vitest';
import { canManageOffering, canViewOffering, loadCurrentScope } from '../lib/authorization';
import { db } from '@talora/database';

vi.mock('@talora/database', () => ({
  db: {
    user: { findUnique: vi.fn() },
    courseOffering: { findUnique: vi.fn() },
    enrollment: { findUnique: vi.fn() },
  },
}));

describe('offering authorization', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(db.user.findUnique).mockResolvedValue({
      id: 'rep', institutionId: 'makerere', isActive: true, sessionVersion: 2,
      roles: [{ role: 'CLASS_REPRESENTATIVE', classId: 'class-a' }],
    } as never);
    vi.mocked(db.courseOffering.findUnique).mockResolvedValue({
      classId: 'class-b', term: { institutionId: 'makerere' },
    } as never);
  });

  it('rejects revoked sessions even if their JWT still contains a rep role', async () => {
    await expect(loadCurrentScope(JSON.stringify({ userId: 'rep', sessionVersion: 1,
      roles: [{ role: 'PLATFORM_ADMIN' }] }))).rejects.toThrow('expired session');
  });

  it('uses current database roles and denies a representative of another class', async () => {
    const scope = await loadCurrentScope(JSON.stringify({ userId: 'rep', sessionVersion: 2,
      roles: [{ role: 'PLATFORM_ADMIN' }] }));
    expect(await canManageOffering(scope, 'offering-b')).toBe(false);
    expect(await canViewOffering(scope, 'offering-b')).toBe(false);
  });

  it('allows the representative of the matching class', async () => {
    vi.mocked(db.courseOffering.findUnique).mockResolvedValue({
      classId: 'class-a', term: { institutionId: 'makerere' },
    } as never);
    const scope = await loadCurrentScope(JSON.stringify({ userId: 'rep', sessionVersion: 2 }));
    expect(await canManageOffering(scope, 'offering-a')).toBe(true);
  });
});
