import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockRateLimit = vi.hoisted(() => vi.fn());
vi.mock('@/lib/rateLimit', () => ({ rateLimit: mockRateLimit }));
import { POST } from '../app/api/v1/roster-import/execute/route';
import { duplicateImportRowIndexes } from '../lib/roster-import-identifiers';
import { commitImportEnrollment } from '../lib/roster-import-enrollment';
import { db } from '@talora/database';
vi.mock('../lib/authorization', () => ({ loadCurrentScope: vi.fn(async () => ({ userId: 'rep', roles: [{ role: 'CLASS_REPRESENTATIVE' }] })), canManageOffering: vi.fn(async () => true), UnauthorizedError: class extends Error {} }));
vi.mock('../lib/group-membership', () => ({ createOrJoinImportedGroup: vi.fn(), addGroupMember: vi.fn(), transferGroupMember: vi.fn(), ImportedGroupConflict: class extends Error {} }));
vi.mock('../lib/roster-import-enrollment', () => ({ commitImportEnrollment: vi.fn(), ImportEnrollmentConflict: class extends Error {} }));
vi.mock('@talora/database', () => ({ db: { courseOffering: { findUnique: vi.fn() }, institution: { findUnique: vi.fn() }, user: { findFirst: vi.fn() }, enrollment: { findUnique: vi.fn() }, auditLog: { create: vi.fn() } } }));
const request = (email: string, dryRun = false) => {
  const form = new FormData(); form.append('file', new File([`Name,Number,Email\nSample,24/U/123,${email}\n`], 'sample.csv', { type: 'text/csv' }));
  form.append('offeringId', 'offering'); form.append('importType', 'COURSE_ENROLLMENT'); form.append('structureType', 'FLAT'); form.append('dryRun', String(dryRun)); form.append('mapping', JSON.stringify({ 0: 'fullName', 1: 'studentNumber', 2: 'email' }));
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
describe('roster import email reconciliation', () => {
  it('marks all duplicate emails regardless of case or surrounding whitespace', () => {
    expect(Array.from(duplicateImportRowIndexes([{ email: ' Student@Example.test ' }, { email: 'student@example.test' }, { email: '' }])).sort()).toEqual([0, 1]);
  });
  it('normalizes a matching email before the transactional recheck', async () => {
    vi.mocked(db.user.findFirst).mockResolvedValueOnce({ id: 'student', registrationNumber: null, email: 'student@example.test' } as never).mockResolvedValueOnce(null);
    const body = await (await POST(request(' Student@Example.Test '))).json();
    expect(body.data.errors).toBe(0); expect(commitImportEnrollment).toHaveBeenCalledWith(expect.objectContaining({ email: 'student@example.test' }));
    expect(db.user.findFirst).toHaveBeenNthCalledWith(2, { where: { email: { equals: 'student@example.test', mode: 'insensitive' }, id: { not: 'student' } }, select: { id: true } });
  });
  it('reports an existing account email mismatch without changing it', async () => {
    vi.mocked(db.user.findFirst).mockResolvedValueOnce({ id: 'student', registrationNumber: null, email: 'old@example.test' } as never).mockResolvedValueOnce(null);
    const body = await (await POST(request('new@example.test'))).json();
    expect(body.data.errors).toBe(1); expect(body.data.details[0].error).toBe('The email address needs administrator review.');
    expect(commitImportEnrollment).not.toHaveBeenCalled();
  });
  it('does not expose another account when the supplied email is already claimed', async () => {
    vi.mocked(db.user.findFirst).mockResolvedValueOnce(null).mockResolvedValueOnce({ id: 'private-account' } as never);
    const body = await (await POST(request('claimed@example.test', true))).json();
    expect(body.data.errors).toBe(1); expect(JSON.stringify(body)).not.toContain('private-account');
    expect(commitImportEnrollment).not.toHaveBeenCalled();
  });
});
