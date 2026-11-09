import { beforeEach, describe, expect, it, vi } from 'vitest';
import { canManageOffering, canViewOffering, loadCurrentScope } from '../lib/authorization';
import { db } from '@talora/database';

vi.mock('@talora/database', () => ({
  db: {
    courseOffering: { findUnique: vi.fn() },
    user: { findUnique: vi.fn() },
    enrollment: { findUnique: vi.fn() },
  },
}));

const studentScope = { userId: 'student', roles: [{ role: 'STUDENT' }] } as never;

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(db.courseOffering.findUnique).mockResolvedValue({ classId: 'class', term: { institutionId: 'institution' } } as never);
  vi.mocked(db.enrollment.findUnique).mockResolvedValue({ id: 'enrollment' } as never);
});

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

describe('private offering access', () => {
  it('denies an enrolled student until school webmail is verified', async () => {
    vi.mocked(db.user.findUnique)
      .mockResolvedValueOnce({ institutionId: 'institution' } as never)
      .mockResolvedValueOnce({ institutionId: 'institution', schoolEmailVerifiedAt: null } as never);

    await expect(canViewOffering(studentScope, 'offering')).resolves.toBe(false);
    expect(db.enrollment.findUnique).not.toHaveBeenCalled();
  });

  it('allows an enrolled student after school webmail verification', async () => {
    vi.mocked(db.user.findUnique)
      .mockResolvedValueOnce({ institutionId: 'institution' } as never)
      .mockResolvedValueOnce({ institutionId: 'institution', schoolEmailVerifiedAt: new Date(), phoneVerifiedAt: new Date() } as never);

    await expect(canViewOffering(studentScope, 'offering')).resolves.toBe(true);
    expect(db.enrollment.findUnique).toHaveBeenCalledWith(expect.objectContaining({
      where: { studentId_offeringId: { studentId: 'student', offeringId: 'offering' }, status: 'ACTIVE' },
    }));
  });

  it('withholds private offering data while enrollment approval is pending', async () => {
    vi.mocked(db.user.findUnique)
      .mockResolvedValueOnce({ institutionId: 'institution' } as never)
      .mockResolvedValueOnce({ institutionId: 'institution', schoolEmailVerifiedAt: new Date(), phoneVerifiedAt: new Date() } as never);
    vi.mocked(db.enrollment.findUnique).mockResolvedValue(null);

    await expect(canViewOffering(studentScope, 'offering')).resolves.toBe(false);
    expect(db.enrollment.findUnique).toHaveBeenCalledWith(expect.objectContaining({
      where: { studentId_offeringId: { studentId: 'student', offeringId: 'offering' }, status: 'ACTIVE' },
    }));
  });

  it('requires a verified phone number before revealing private offering data', async () => {
    vi.mocked(db.user.findUnique)
      .mockResolvedValueOnce({ institutionId: 'institution' } as never)
      .mockResolvedValueOnce({ institutionId: 'institution', schoolEmailVerifiedAt: new Date(), phoneVerifiedAt: null } as never);

    await expect(canViewOffering(studentScope, 'offering')).resolves.toBe(false);
    expect(db.enrollment.findUnique).not.toHaveBeenCalled();
  });
});
