import { beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '@talora/database';
import { commitImportEnrollment, ImportEnrollmentConflict } from '../lib/roster-import-enrollment';
vi.mock('@talora/database', () => ({ db: { $transaction: vi.fn() } }));
const input = { offeringId: 'offering', institutionId: 'institution', classId: 'class', studentNumber: '24/U/123', fullName: 'Sample', email: 'sample@example.test', registrationNumber: '24/U/123', passwordHash: 'synthetic-hash', addClassRole: true, actorId: 'rep' };
function transaction() {
  return {
    courseOffering: { findUnique: vi.fn().mockResolvedValue({ classId: 'class', enrollmentRequiresApproval: null, term: { institutionId: 'institution' } }) },
    institution: { findUnique: vi.fn().mockResolvedValue({ enrollmentRequiresApproval: false }) },
    user: { findFirst: vi.fn().mockResolvedValue({ id: 'student', registrationNumber: '24/U/123', email: 'sample@example.test' }), create: vi.fn().mockResolvedValue({ id: 'new-student' }) },
    enrollment: { findUnique: vi.fn().mockResolvedValue({ id: 'enrollment', status: 'ACTIVE' }), create: vi.fn().mockResolvedValue({ id: 'new-enrollment' }) },
    enrollmentEvent: { create: vi.fn() }, userRole: { findFirst: vi.fn().mockResolvedValue(null), create: vi.fn() },
  };
}
beforeEach(() => vi.resetAllMocks());
describe('atomic roster import enrollment', () => {
  it('checks and creates the account, enrollment event and role in a serializable transaction', async () => {
    const tx = transaction(); tx.user.findFirst.mockResolvedValue(null as never);
    vi.mocked(db.$transaction).mockImplementationOnce(async (operation: any, options: any) => { expect(options.isolationLevel).toBe('Serializable'); return operation(tx); });
    await expect(commitImportEnrollment(input)).resolves.toEqual({ userId: 'new-student', created: true });
    expect(tx.user.create).toHaveBeenCalledOnce();
    expect(tx.enrollment.create).toHaveBeenCalledWith(expect.objectContaining({ data: { studentId: 'new-student', offeringId: 'offering', status: 'ACTIVE' } }));
    expect(tx.enrollmentEvent.create).toHaveBeenCalledWith({ data: { enrollmentId: 'new-enrollment', actorId: 'rep', status: 'ACTIVE', action: 'ENROLLMENT_IMPORTED' } });
    expect(tx.userRole.create).toHaveBeenCalledOnce();
  });
  it('normalizes a new account email before writing it', async () => {
    const tx = transaction(); tx.user.findFirst.mockResolvedValue(null as never);
    vi.mocked(db.$transaction).mockImplementationOnce(async (operation: any) => operation(tx));
    await commitImportEnrollment({ ...input, email: '  Sample@Example.Test  ' });
    expect(tx.user.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ email: 'sample@example.test' }) }));
  });
  it('rechecks identifier ownership before writing and returns a generic conflict', async () => {
    const tx = transaction();
    tx.user.findFirst.mockResolvedValueOnce({ id: 'student', registrationNumber: '24/U/123', email: 'sample@example.test' }).mockResolvedValueOnce({ id: 'other', registrationNumber: '24/U/123', email: 'other@example.test' });
    vi.mocked(db.$transaction).mockImplementationOnce(async (operation: any) => operation(tx));
    await expect(commitImportEnrollment(input)).rejects.toThrow('The student and registration numbers need administrator review.');
    expect(tx.enrollment.create).not.toHaveBeenCalled(); expect(tx.userRole.create).not.toHaveBeenCalled();
    expect(tx.user.findFirst).toHaveBeenLastCalledWith({ where: { registrationNumber: '24/U/123', institutionId: 'institution' }, select: { id: true } });
  });
  it('rechecks email ownership without exposing the other account', async () => {
    const tx = transaction();
    tx.user.findFirst.mockResolvedValueOnce({ id: 'student', registrationNumber: '24/U/123', email: 'sample@example.test' }).mockResolvedValueOnce({ id: 'student', registrationNumber: '24/U/123', email: 'sample@example.test' }).mockResolvedValueOnce({ id: 'private-account', registrationNumber: 'OTHER', email: 'sample@example.test' });
    vi.mocked(db.$transaction).mockImplementationOnce(async (operation: any) => operation(tx));
    await expect(commitImportEnrollment(input)).rejects.toThrow('The email address needs administrator review.');
    expect(tx.enrollment.create).not.toHaveBeenCalled(); expect(tx.userRole.create).not.toHaveBeenCalled();
    expect(tx.user.findFirst).toHaveBeenLastCalledWith({ where: { email: { equals: 'sample@example.test', mode: 'insensitive' }, id: { not: 'student' } }, select: { id: true } });
  });
  it('does not write when approval became required after preview', async () => {
    const tx = transaction(); tx.enrollment.findUnique.mockResolvedValue(null as never); tx.institution.findUnique.mockResolvedValue({ enrollmentRequiresApproval: true });
    vi.mocked(db.$transaction).mockImplementationOnce(async (operation: any) => operation(tx));
    await expect(commitImportEnrollment(input)).rejects.toBeInstanceOf(ImportEnrollmentConflict);
    expect(tx.user.create).not.toHaveBeenCalled(); expect(tx.enrollment.create).not.toHaveBeenCalled(); expect(tx.userRole.create).not.toHaveBeenCalled();
  });
  it.each(['PENDING', 'DENIED', 'REMOVED', 'WITHDRAWN'])('does not write after enrollment became %s', async status => {
    const tx = transaction(); tx.enrollment.findUnique.mockResolvedValue({ id: 'enrollment', status });
    vi.mocked(db.$transaction).mockImplementationOnce(async (operation: any) => operation(tx));
    await expect(commitImportEnrollment(input)).rejects.toBeInstanceOf(ImportEnrollmentConflict);
    expect(tx.enrollment.create).not.toHaveBeenCalled(); expect(tx.userRole.create).not.toHaveBeenCalled();
  });
  it('allows an existing active enrollment even when approval is required', async () => {
    const tx = transaction(); tx.institution.findUnique.mockResolvedValue({ enrollmentRequiresApproval: true });
    vi.mocked(db.$transaction).mockImplementationOnce(async (operation: any) => operation(tx));
    await expect(commitImportEnrollment(input)).resolves.toEqual({ userId: 'student', created: false });
    expect(tx.enrollment.create).not.toHaveBeenCalled();
  });
  it('rechecks state after serialization conflicts', async () => {
    const tx = transaction(); tx.enrollment.findUnique.mockResolvedValue({ id: 'enrollment', status: 'REMOVED' });
    vi.mocked(db.$transaction).mockRejectedValueOnce({ code: 'P2034' } as never).mockImplementationOnce(async (operation: any) => operation(tx));
    await expect(commitImportEnrollment(input)).rejects.toBeInstanceOf(ImportEnrollmentConflict);
    expect(db.$transaction).toHaveBeenCalledTimes(2); expect(tx.userRole.create).not.toHaveBeenCalled();
  });
  it('rechecks an enrollment created concurrently without duplicating it', async () => {
    const tx = transaction();
    vi.mocked(db.$transaction).mockRejectedValueOnce({ code: 'P2002', meta: { target: ['studentId', 'offeringId'] } } as never).mockImplementationOnce(async (operation: any) => operation(tx));
    await expect(commitImportEnrollment(input)).resolves.toEqual({ userId: 'student', created: false });
    expect(db.$transaction).toHaveBeenCalledTimes(2); expect(tx.enrollment.create).not.toHaveBeenCalled();
  });
  it('does not retry unrelated identifier uniqueness conflicts', async () => {
    vi.mocked(db.$transaction).mockRejectedValueOnce({ code: 'P2002', meta: { target: ['institutionId', 'studentNumber'] } } as never);
    await expect(commitImportEnrollment(input)).rejects.toMatchObject({ code: 'P2002' });
    expect(db.$transaction).toHaveBeenCalledTimes(1);
  });
  it('rejects an offering that moved outside the authorized scope', async () => {
    const tx = transaction(); tx.courseOffering.findUnique.mockResolvedValue({ classId: 'other', enrollmentRequiresApproval: false, term: { institutionId: 'institution' } });
    vi.mocked(db.$transaction).mockImplementationOnce(async (operation: any) => operation(tx));
    await expect(commitImportEnrollment(input)).rejects.toBeInstanceOf(ImportEnrollmentConflict);
    expect(tx.user.findFirst).not.toHaveBeenCalled();
  });
});
