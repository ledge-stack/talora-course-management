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
const request = (dryRun: boolean) => {
  const csv = 'Name,Number,Registration,Group\nA,24/U/111,REG-X,Group A\nB,24 / U / 111,REG-Y,Group B\nC,24/U/333, r e g - x ,Group C\nD,24/U/444,REG-Z,\n';
  const form = new FormData(); form.append('file', new File([csv], 'sample.csv', { type: 'text/csv' }));
  form.append('offeringId', 'offering'); form.append('importType', 'COURSE_ENROLLMENT'); form.append('structureType', 'FLAT'); form.append('dryRun', String(dryRun)); form.append('mapping', JSON.stringify({ 0: 'fullName', 1: 'studentNumber', 2: 'registrationNumber', 3: 'groupName' }));
  return new Request('http://localhost', { method: 'POST', headers: { 'x-user-scope': 'trusted' }, body: form });
};
beforeEach(() => {
  vi.resetAllMocks();
  mockRateLimit.mockResolvedValue({ success: true, limit: 5, remaining: 4, reset: Date.now() + 3600_000 });
  vi.mocked(db.courseOffering.findUnique).mockResolvedValue({ id: 'offering', classId: 'class', class: { year: 2024 }, term: { institutionId: 'institution' }, enrollmentRequiresApproval: null, maxGroupSize: 5 } as never);
  vi.mocked(db.institution.findUnique).mockResolvedValue({ enrollmentRequiresApproval: false } as never);
  vi.mocked(db.user.findFirst).mockResolvedValue({ id: 'unique', registrationNumber: 'REG-Z' } as never);
  vi.mocked(db.enrollment.findUnique).mockResolvedValue({ id: 'enrollment', status: 'ACTIVE' } as never);
  vi.mocked(commitImportEnrollment).mockResolvedValue({ userId: 'unique', created: false });
});
describe('duplicate import rows', () => {
  it('ignores absent identifiers and marks all normalized duplicates', () => {
    const duplicates = duplicateImportRowIndexes([{ studentNumber: ' 12 3 ', registrationNumber: ' a / b ' }, { studentNumber: '123' }, { registrationNumber: 'A/B' }, null, {}, { registrationNumber: '' }]);
    expect(Array.from(duplicates).sort()).toEqual([0, 1, 2]);
  });
  it.each([true, false])('reports each duplicate and processes only the unrelated row (dry run: %s)', async dryRun => {
    const response = await POST(request(dryRun)); const body = await response.json();
    expect(response.status).toBe(200); expect(body.data.errors).toBe(3); expect(body.data.unchanged).toBe(1);
    expect(body.data.details).toHaveLength(3);
    expect(body.data.details.every((detail: { error: string }) => detail.error.includes('Duplicate student number, registration number, or email'))).toBe(true);
    expect(db.user.findFirst).toHaveBeenCalledTimes(2);
    expect(db.user.findFirst).toHaveBeenNthCalledWith(1, { where: { studentNumber: '24/U/444', institutionId: 'institution' }, select: { id: true, registrationNumber: true, email: true } });
    expect(commitImportEnrollment).toHaveBeenCalledTimes(dryRun ? 0 : 1);
  });
});
