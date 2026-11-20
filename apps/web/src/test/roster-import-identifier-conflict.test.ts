import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockRateLimit = vi.hoisted(() => vi.fn());
vi.mock('@/lib/rateLimit', () => ({ rateLimit: mockRateLimit }));
import { POST } from '../app/api/v1/roster-import/execute/route';
import { commitImportEnrollment } from '../lib/roster-import-enrollment';
import { db } from '@talora/database';
vi.mock('../lib/authorization', () => ({ loadCurrentScope: vi.fn(async () => ({ userId: 'rep', roles: [{ role: 'CLASS_REPRESENTATIVE' }] })), canManageOffering: vi.fn(async () => true), UnauthorizedError: class extends Error {} }));
vi.mock('../lib/group-membership', () => ({ createOrJoinImportedGroup: vi.fn(), addGroupMember: vi.fn(), transferGroupMember: vi.fn(), ImportedGroupConflict: class extends Error {} }));
vi.mock('../lib/roster-import-enrollment', () => ({ commitImportEnrollment: vi.fn(), ImportEnrollmentConflict: class extends Error {} }));
vi.mock('@talora/database', () => ({ db: { courseOffering: { findUnique: vi.fn() }, institution: { findUnique: vi.fn() }, user: { findFirst: vi.fn() }, enrollment: { findUnique: vi.fn() }, auditLog: { create: vi.fn() } } }));
const request = (dryRun: boolean, registration = 'REG-B', student = '24/U/123') => {
  const form = new FormData(); form.append('file', new File([`Name,Number,Registration\nSample,${student},${registration}\n`], 'sample.csv', { type: 'text/csv' }));
  form.append('offeringId', 'offering'); form.append('importType', 'COURSE_ENROLLMENT'); form.append('structureType', 'FLAT'); form.append('dryRun', String(dryRun)); form.append('mapping', JSON.stringify({ 0: 'fullName', 1: 'studentNumber', 2: 'registrationNumber' }));
  return new Request('http://localhost', { method: 'POST', headers: { 'x-user-scope': 'trusted' }, body: form });
};
beforeEach(() => {
  vi.resetAllMocks();
  mockRateLimit.mockResolvedValue({ success: true, limit: 5, remaining: 4, reset: Date.now() + 3600_000 });
  vi.mocked(db.courseOffering.findUnique).mockResolvedValue({ id: 'offering', classId: 'class', class: { year: 2024 }, term: { institutionId: 'institution' }, enrollmentRequiresApproval: null, maxGroupSize: 5 } as never);
  vi.mocked(db.institution.findUnique).mockResolvedValue({ enrollmentRequiresApproval: false } as never);
  vi.mocked(db.enrollment.findUnique).mockResolvedValue({ id: 'enrollment', status: 'ACTIVE' } as never);
  vi.mocked(commitImportEnrollment).mockResolvedValue({ userId: 'student', created: false });
});
describe('roster import identifier conflicts', () => {
  it.each([true, false])('rejects mismatched identifiers without disclosing the other account (dry run: %s)', async dryRun => {
    vi.mocked(db.user.findFirst).mockResolvedValueOnce({ id: 'student', registrationNumber: 'REG-A' } as never).mockResolvedValueOnce({ id: 'private-account' } as never);
    const body = await (await POST(request(dryRun))).json();
    expect(body.data.errors).toBe(1); expect(body.data.details[0].error).toBe('The student and registration numbers need administrator review.');
    expect(JSON.stringify(body)).not.toContain('private-account'); expect(commitImportEnrollment).not.toHaveBeenCalled();
    expect(db.user.findFirst).toHaveBeenNthCalledWith(2, { where: { registrationNumber: 'REG-B', institutionId: 'institution' }, select: { id: true } });
  });
  it('normalizes whitespace and registration-number case before looking up an account', async () => {
    vi.mocked(db.user.findFirst).mockResolvedValueOnce({ id: 'student', registrationNumber: 'REG-B' } as never).mockResolvedValueOnce({ id: 'student' } as never);
    const body = await (await POST(request(false, ' reg - b ', '24 / U / 123'))).json();
    expect(body.data.errors).toBe(0);
    expect(db.user.findFirst).toHaveBeenNthCalledWith(1, { where: { studentNumber: '24/U/123', institutionId: 'institution' }, select: { id: true, registrationNumber: true, email: true } });
    expect(commitImportEnrollment).toHaveBeenCalledWith(expect.objectContaining({ studentNumber: '24/U/123', registrationNumber: 'REG-B' }));
  });
  it('does not silently fill a missing registration number on an existing account', async () => {
    vi.mocked(db.user.findFirst).mockResolvedValueOnce({ id: 'student', registrationNumber: null } as never).mockResolvedValueOnce(null);
    const body = await (await POST(request(true))).json();
    expect(body.data.errors).toBe(1); expect(commitImportEnrollment).not.toHaveBeenCalled();
  });
  it('does not create a student when the registration number is already claimed', async () => {
    vi.mocked(db.user.findFirst).mockResolvedValueOnce(null).mockResolvedValueOnce({ id: 'private-account' } as never);
    const body = await (await POST(request(false))).json();
    expect(body.data.errors).toBe(1);
    expect(JSON.stringify(body)).not.toContain('private-account');
    expect(commitImportEnrollment).not.toHaveBeenCalled();
  });
  it('allows matching identifiers through to the transactional recheck', async () => {
    vi.mocked(db.user.findFirst).mockResolvedValueOnce({ id: 'student', registrationNumber: 'REG-B' } as never).mockResolvedValueOnce({ id: 'student' } as never);
    const body = await (await POST(request(false))).json();
    expect(body.data.errors).toBe(0); expect(commitImportEnrollment).toHaveBeenCalledWith(expect.objectContaining({ registrationNumber: 'REG-B' }));
  });
});
