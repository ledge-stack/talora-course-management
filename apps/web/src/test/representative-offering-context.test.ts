import { beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '@talora/database';
import { canViewOffering } from '../lib/authorization';
import { resolveAuthorizedOffering } from '../lib/getActiveOffering';

const state = vi.hoisted(() => ({ cookie: '' }));
vi.mock('next/headers', () => ({ cookies: async () => ({ get: () => state.cookie ? { value: state.cookie } : undefined }) }));
vi.mock('../lib/authorization', () => ({ canViewOffering: vi.fn() }));
vi.mock('@talora/database', () => ({ db: {
  user: { findUnique: vi.fn() }, courseOffering: { findUnique: vi.fn(), findFirst: vi.fn() },
  groupMembership: { findFirst: vi.fn() }, enrollment: { findFirst: vi.fn() },
} }));
const representative = { userId: 'rep', roles: [{ role: 'STUDENT' }, { role: 'CLASS_REPRESENTATIVE', classId: 'class-a' }] } as never;
const studentOffering = { id: 'student-offering' };
const managedOffering = { id: 'managed-offering' };
beforeEach(() => {
  vi.resetAllMocks(); state.cookie = '';
  vi.mocked(db.user.findUnique).mockResolvedValue({ institutionId: 'institution' } as never);
  vi.mocked(db.courseOffering.findFirst).mockResolvedValue(managedOffering as never);
  vi.mocked(db.groupMembership.findFirst).mockResolvedValue({ group: { offering: studentOffering } } as never);
  vi.mocked(db.enrollment.findFirst).mockResolvedValue(null);
});
describe('representative student offering context', () => {
  it('preserves a representative’s authorized student membership', async () => {
    vi.mocked(canViewOffering).mockResolvedValue(true);
    await expect(resolveAuthorizedOffering(representative)).resolves.toEqual(studentOffering);
    expect(db.courseOffering.findFirst).not.toHaveBeenCalled();
    expect(db.groupMembership.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { studentId: 'rep', archivedAt: null, group: { status: { not: 'ARCHIVED' } } } }));
  });
  it('prefers a currently scheduled enrollment on a fresh visit', async () => {
    vi.mocked(db.user.findUnique).mockResolvedValue({
      institutionId: 'institution', phoneVerifiedAt: new Date(), schoolEmailVerifiedAt: new Date(),
    } as never);
    vi.mocked(db.enrollment.findFirst).mockResolvedValue({ offering: studentOffering } as never);
    vi.mocked(canViewOffering).mockResolvedValue(true);
    await expect(resolveAuthorizedOffering(representative)).resolves.toEqual(studentOffering);
    expect(db.enrollment.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: {
        studentId: 'rep', status: 'ACTIVE',
        offering: { term: { institutionId: 'institution', startDate: { lte: expect.any(Date) }, endDate: { gte: expect.any(Date) } } },
      },
    }));
    expect(db.groupMembership.findFirst).not.toHaveBeenCalled();
  });
  it('honors an authorized offering from the cookie', async () => {
    state.cookie = 'chosen';
    vi.mocked(db.courseOffering.findUnique).mockResolvedValue({ id: 'chosen' } as never);
    vi.mocked(canViewOffering).mockResolvedValue(true);
    await expect(resolveAuthorizedOffering(representative)).resolves.toEqual({ id: 'chosen' });
    expect(db.groupMembership.findFirst).not.toHaveBeenCalled();
  });
  it('opens the authorized course in the URL ahead of the cookie and group', async () => {
    state.cookie = 'chosen';
    vi.mocked(canViewOffering).mockResolvedValue(true);
    vi.mocked(db.courseOffering.findUnique).mockResolvedValue(studentOffering as never);
    await expect(resolveAuthorizedOffering(representative, studentOffering.id)).resolves.toEqual(studentOffering);
    expect(canViewOffering).toHaveBeenCalledExactlyOnceWith(representative, studentOffering.id);
    expect(db.groupMembership.findFirst).not.toHaveBeenCalled();
  });
  it('never falls back to another course when an explicit course is denied', async () => {
    state.cookie = 'chosen';
    vi.mocked(canViewOffering).mockResolvedValue(false);
    await expect(resolveAuthorizedOffering(representative, 'inaccessible')).resolves.toBeNull();
    expect(db.courseOffering.findUnique).not.toHaveBeenCalled();
    expect(db.courseOffering.findFirst).not.toHaveBeenCalled();
    expect(db.groupMembership.findFirst).not.toHaveBeenCalled();
  });
  it('falls back to assigned management when student access is unavailable', async () => {
    vi.mocked(canViewOffering).mockResolvedValue(false);
    await expect(resolveAuthorizedOffering(representative)).resolves.toEqual(managedOffering);
    expect(db.courseOffering.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { classId: { in: ['class-a'] }, term: { institutionId: 'institution' } } }));
  });
  it('uses an authorized student enrollment when the representative has no group', async () => {
    vi.mocked(db.groupMembership.findFirst).mockResolvedValue(null);
    vi.mocked(db.enrollment.findFirst).mockResolvedValue({ offering: studentOffering } as never);
    vi.mocked(canViewOffering).mockResolvedValue(true);
    await expect(resolveAuthorizedOffering(representative)).resolves.toEqual(studentOffering);
  });
  it('does not expose an unauthorized student offering', async () => {
    const student = { userId: 'student', roles: [{ role: 'STUDENT' }] } as never;
    vi.mocked(canViewOffering).mockResolvedValue(false);
    await expect(resolveAuthorizedOffering(student)).resolves.toBeNull();
  });
  it('does not treat an administrator without a student role as enrolled', async () => {
    const admin = { userId: 'admin', roles: [{ role: 'PLATFORM_ADMIN' }] } as never;
    await expect(resolveAuthorizedOffering(admin)).resolves.toEqual(managedOffering);
    expect(db.groupMembership.findFirst).not.toHaveBeenCalled();
  });
});
