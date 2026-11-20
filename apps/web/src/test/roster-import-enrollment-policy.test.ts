import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockRateLimit = vi.hoisted(() => vi.fn());
vi.mock('@/lib/rateLimit', () => ({ rateLimit: mockRateLimit }));
import { POST } from '../app/api/v1/roster-import/execute/route';
import { db } from '@talora/database';
import { commitImportEnrollment } from '../lib/roster-import-enrollment';
import { getImportEnrollmentBlockReason } from '../lib/enrollment-policy';

vi.mock('../lib/roster-import-enrollment', () => ({ commitImportEnrollment: vi.fn(), ImportEnrollmentConflict: class extends Error {} }));
vi.mock('../lib/authorization', () => ({ loadCurrentScope: vi.fn(async () => ({ userId: 'rep', roles: [{ role: 'CLASS_REPRESENTATIVE' }] })), canManageOffering: vi.fn(async () => true), UnauthorizedError: class extends Error {} }));
vi.mock('../lib/group-membership', () => ({ createOrJoinImportedGroup: vi.fn(), ImportedGroupConflict: class extends Error {} }));
vi.mock('@talora/database', () => ({ db: {
  courseOffering: { findUnique: vi.fn() }, institution: { findUnique: vi.fn() },
  user: { findFirst: vi.fn(), create: vi.fn() }, userRole: { findFirst: vi.fn(), create: vi.fn() },
  enrollment: { findUnique: vi.fn(), create: vi.fn() },
  group: { findFirst: vi.fn(), update: vi.fn() }, groupMembership: { findUnique: vi.fn(), create: vi.fn(), update: vi.fn(), count: vi.fn() },
  auditLog: { create: vi.fn() },
} }));
function request(dryRun: boolean, group = 'Group A', importType = 'COURSE_ENROLLMENT') {
  const form = new FormData();
  form.append('file', new File([`Name,Number,Group\nSample,24/U/123,${group}\n`], 'sample.csv', { type: 'text/csv' }));
  form.append('offeringId', 'offering'); form.append('importType', importType); form.append('structureType', 'FLAT'); form.append('dryRun', String(dryRun));
  form.append('mapping', JSON.stringify({ 0: 'fullName', 1: 'studentNumber', 2: 'groupName' }));
  return new Request('http://localhost', { method: 'POST', headers: { 'x-user-scope': 'trusted' }, body: form });
}
beforeEach(() => {
  vi.resetAllMocks();
  mockRateLimit.mockResolvedValue({ success: true, limit: 5, remaining: 4, reset: Date.now() + 3600_000 });
  vi.mocked(commitImportEnrollment).mockResolvedValue({ userId: 'student', created: false });
  vi.mocked(db.courseOffering.findUnique).mockResolvedValue({ id: 'offering', classId: 'class', class: { year: 2024 }, term: { institutionId: 'institution' }, enrollmentRequiresApproval: null, maxGroupSize: 5 } as never);
  vi.mocked(db.institution.findUnique).mockResolvedValue({ enrollmentRequiresApproval: false } as never);
  vi.mocked(db.user.findFirst).mockResolvedValue({ id: 'student' } as never);
});
describe('roster import enrollment policy', () => {
  it.each(['PENDING', 'DENIED', 'REMOVED', 'WITHDRAWN'])('does not assign groups to a %s enrollment during simulation or commit', async status => {
    vi.mocked(db.enrollment.findUnique).mockResolvedValue({ status } as never);
    for (const dryRun of [true, false]) {
      const response = await POST(request(dryRun));
      expect(response.status).toBe(200);
      const body = await response.json();
      expect(body.data.errors).toBe(1);
      expect(db.group.findFirst).not.toHaveBeenCalled();
      expect(db.groupMembership.create).not.toHaveBeenCalled();
      expect(db.groupMembership.update).not.toHaveBeenCalled();
    }
  });
  it('does not create a class role for a denied enrollment in a roster import', async () => {
    vi.mocked(db.enrollment.findUnique).mockResolvedValue({ status: 'DENIED' } as never);
    const body = await (await POST(request(false, 'Group A', 'CLASS_ROSTER'))).json();
    expect(body.data.errors).toBe(1);
    expect(db.userRole.findFirst).not.toHaveBeenCalled();
    expect(db.userRole.create).not.toHaveBeenCalled();
  });
  it('keeps an existing active enrollment unchanged', async () => {
    vi.mocked(db.enrollment.findUnique).mockResolvedValue({ status: 'ACTIVE' } as never);
    const body = await (await POST(request(false, ''))).json();
    expect(body.data.unchanged).toBe(1);
    expect(body.data.errors).toBe(0);
    expect(db.enrollment.create).not.toHaveBeenCalled();
  });
  it('allows automatic enrollment when the offering overrides the institution default', async () => {
    vi.mocked(db.institution.findUnique).mockResolvedValue({ enrollmentRequiresApproval: true } as never);
    vi.mocked(db.courseOffering.findUnique).mockResolvedValue({ id: 'offering', classId: 'class', class: { year: 2024 }, term: { institutionId: 'institution' }, enrollmentRequiresApproval: false, maxGroupSize: 5 } as never);
    vi.mocked(db.enrollment.findUnique).mockResolvedValue(null);
    vi.mocked(commitImportEnrollment).mockResolvedValue({ userId: 'student', created: true });
    const body = await (await POST(request(false, ''))).json();
    expect(body.data.enrolled).toBe(1);
    expect(commitImportEnrollment).toHaveBeenCalled();
  });
  it('does not return or log internal exception details', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(db.user.findFirst).mockRejectedValue(new Error('synthetic-private-account-detail'));
    try {
      const response = await POST(request(false));
      const body = await response.json();
      expect(body.data.errors).toBe(1);
      expect(body.data.details[0].error).toBe('Could not process this row. Check the supplied details before trying again.');
      expect(JSON.stringify(body)).not.toContain('synthetic-private-account-detail');
      expect(JSON.stringify(log.mock.calls)).not.toContain('synthetic-private-account-detail');
    } finally { log.mockRestore(); }
  });
  it('respects an offering override requiring approval', async () => {
    vi.mocked(db.courseOffering.findUnique).mockResolvedValue({ id: 'offering', classId: 'class', class: { year: 2024 }, term: { institutionId: 'institution' }, enrollmentRequiresApproval: true, maxGroupSize: 5 } as never);
    vi.mocked(db.enrollment.findUnique).mockResolvedValue(null);
    const body = await (await POST(request(true))).json();
    expect(body.data.errors).toBe(1);
    expect(db.group.findFirst).not.toHaveBeenCalled();
  });
  it('does not automatically activate a new enrollment when approval is required', async () => {
    vi.mocked(db.institution.findUnique).mockResolvedValue({ enrollmentRequiresApproval: true } as never);
    vi.mocked(db.enrollment.findUnique).mockResolvedValue(null);
    const response = await POST(request(false));
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.data.errors).toBe(1);
    expect(db.enrollment.create).not.toHaveBeenCalled();
    expect(db.group.findFirst).not.toHaveBeenCalled();
  });
  it('blocks withdrawn enrollments flagged with requiresReapplicationApproval identically in simulation and commit', async () => {
    vi.mocked(db.enrollment.findUnique).mockResolvedValue({ status: 'WITHDRAWN', requiresReapplicationApproval: true } as never);
    const simBody = await (await POST(request(true))).json();
    const execBody = await (await POST(request(false))).json();
    expect(simBody.data.errors).toBe(1);
    expect(execBody.data.errors).toBe(1);
    expect(simBody.data.details[0].error).toContain('Reapplication approval is required');
    expect(execBody.data.details[0].error).toBe(simBody.data.details[0].error);
    expect(commitImportEnrollment).not.toHaveBeenCalled();
  });
  it('distinguishes reapplication, pending, withdrawn, and approval-required policy reasons', () => {
    expect(getImportEnrollmentBlockReason({ status: 'ACTIVE', requiresReapplicationApproval: false }, true)).toBeNull();
    expect(getImportEnrollmentBlockReason({ status: 'PENDING' }, false)).toContain('pending approval');
    expect(getImportEnrollmentBlockReason({ status: 'WITHDRAWN', requiresReapplicationApproval: true }, false)).toContain('Reapplication approval');
    expect(getImportEnrollmentBlockReason({ status: 'WITHDRAWN', requiresReapplicationApproval: false }, false)).toContain('Enrollment is not active');
    expect(getImportEnrollmentBlockReason(null, true)).toContain('requires enrollment approval');
    expect(getImportEnrollmentBlockReason(null, false)).toBeNull();
  });
  it('marks partial enrollment-saved errors clearly when committed group assignment fails', async () => {
    vi.mocked(db.enrollment.findUnique).mockResolvedValue(null);
    vi.mocked(commitImportEnrollment).mockResolvedValue({ userId: 'student', created: true });
    vi.mocked(db.group.findFirst).mockResolvedValue(null);
    const body = await (await POST(request(false, 'Group A'))).json();
    expect(body.data.enrolled).toBe(1);
    expect(body.data.errors).toBe(1);
    expect(body.data.details[0].error).toContain('Enrollment saved, but group assignment failed:');
  });
});
