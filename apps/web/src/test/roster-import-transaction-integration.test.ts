import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockRateLimit = vi.hoisted(() => vi.fn());
vi.mock('@/lib/rateLimit', () => ({ rateLimit: mockRateLimit }));
import { POST } from '../app/api/v1/roster-import/execute/route';
import { db } from '@talora/database';
vi.mock('../lib/authorization', () => ({ loadCurrentScope: vi.fn(async () => ({ userId: 'rep', roles: [{ role: 'CLASS_REPRESENTATIVE' }] })), canManageOffering: vi.fn(async () => true), UnauthorizedError: class extends Error {} }));
vi.mock('../lib/group-membership', () => ({ createOrJoinImportedGroup: vi.fn(), ImportedGroupConflict: class extends Error {}, addGroupMember: vi.fn(), transferGroupMember: vi.fn() }));
vi.mock('@talora/database', () => ({ db: {
  $transaction: vi.fn(), courseOffering: { findUnique: vi.fn() }, institution: { findUnique: vi.fn() },
  user: { findFirst: vi.fn() }, enrollment: { findUnique: vi.fn() }, groupMembership: { create: vi.fn(), update: vi.fn() },
  auditLog: { create: vi.fn() },
} }));
const request = () => {
  const form = new FormData(); form.append('file', new File(['Name,Number\nSample,24/U/123\n'], 'sample.csv', { type: 'text/csv' }));
  form.append('offeringId', 'offering'); form.append('importType', 'CLASS_ROSTER'); form.append('structureType', 'FLAT'); form.append('dryRun', 'false'); form.append('mapping', JSON.stringify({ 0: 'fullName', 1: 'studentNumber' }));
  return new Request('http://localhost', { method: 'POST', headers: { 'x-user-scope': 'trusted' }, body: form });
};
function txState(status: string | null, approval = false) {
  return {
    courseOffering: { findUnique: vi.fn().mockResolvedValue({ classId: 'class', enrollmentRequiresApproval: null, term: { institutionId: 'institution' } }) },
    institution: { findUnique: vi.fn().mockResolvedValue({ enrollmentRequiresApproval: approval }) },
    user: { findFirst: vi.fn().mockResolvedValue({ id: 'student' }), create: vi.fn() },
    enrollment: { findUnique: vi.fn().mockResolvedValue(status ? { id: 'enrollment', status } : null), create: vi.fn().mockResolvedValue({ id: 'new-enrollment' }) },
    enrollmentEvent: { create: vi.fn() }, userRole: { findFirst: vi.fn().mockResolvedValue(null), create: vi.fn() },
  };
}
beforeEach(() => {
  vi.resetAllMocks();
  mockRateLimit.mockResolvedValue({ success: true, limit: 5, remaining: 4, reset: Date.now() + 3600_000 });
  vi.mocked(db.courseOffering.findUnique).mockResolvedValue({ id: 'offering', classId: 'class', class: { year: 2024 }, term: { institutionId: 'institution' }, enrollmentRequiresApproval: null, maxGroupSize: 5 } as never);
  vi.mocked(db.institution.findUnique).mockResolvedValue({ enrollmentRequiresApproval: false } as never);
  vi.mocked(db.user.findFirst).mockResolvedValue({ id: 'student' } as never);
});
describe('roster import transaction rechecks', () => {
  it('does not create a class role after an enrollment becomes removed', async () => {
    vi.mocked(db.enrollment.findUnique).mockResolvedValue({ id: 'enrollment', status: 'ACTIVE' } as never);
    const tx = txState('REMOVED');
    vi.mocked(db.$transaction).mockImplementationOnce(async (operation: any) => operation(tx));
    const body = await (await POST(request())).json();
    expect(body.data.errors).toBe(1); expect(body.data.details[0].error).toContain('not active');
    expect(tx.userRole.create).not.toHaveBeenCalled(); expect(tx.enrollment.create).not.toHaveBeenCalled();
  });
  it('does not create an enrollment after approval becomes required', async () => {
    vi.mocked(db.enrollment.findUnique).mockResolvedValue(null);
    const tx = txState(null, true);
    vi.mocked(db.$transaction).mockImplementationOnce(async (operation: any) => operation(tx));
    const body = await (await POST(request())).json();
    expect(body.data.errors).toBe(1); expect(body.data.details[0].error).toContain('requires enrollment approval');
    expect(tx.enrollment.create).not.toHaveBeenCalled(); expect(tx.userRole.create).not.toHaveBeenCalled();
  });
  it('records an event for a new accepted enrollment', async () => {
    vi.mocked(db.enrollment.findUnique).mockResolvedValue(null);
    const tx = txState(null);
    vi.mocked(db.$transaction).mockImplementationOnce(async (operation: any) => operation(tx));
    const body = await (await POST(request())).json();
    expect(body.data.enrolled).toBe(1); expect(body.data.errors).toBe(0);
    expect(tx.enrollmentEvent.create).toHaveBeenCalledWith({ data: { enrollmentId: 'new-enrollment', actorId: 'rep', status: 'ACTIVE', action: 'ENROLLMENT_IMPORTED' } });
    expect(tx.userRole.create).toHaveBeenCalledOnce();
  });
});
