import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockRateLimit = vi.hoisted(() => vi.fn());
vi.mock('@/lib/rateLimit', () => ({ rateLimit: mockRateLimit }));
import { POST } from '../app/api/v1/roster-import/execute/route';
import { db } from '@talora/database';
import { commitImportEnrollment } from '../lib/roster-import-enrollment';
import { addGroupMember, createOrJoinImportedGroup, transferGroupMember } from '../lib/group-membership';
vi.mock('../lib/roster-import-enrollment', () => ({ commitImportEnrollment: vi.fn(), ImportEnrollmentConflict: class extends Error {} }));
vi.mock('../lib/authorization', () => ({ loadCurrentScope: vi.fn(async () => ({ userId: 'rep', roles: [{ role: 'CLASS_REPRESENTATIVE' }] })), canManageOffering: vi.fn(async () => true), UnauthorizedError: class extends Error {} }));
vi.mock('../lib/group-membership', () => ({ createOrJoinImportedGroup: vi.fn(), ImportedGroupConflict: class extends Error {}, addGroupMember: vi.fn(), transferGroupMember: vi.fn() }));
vi.mock('@talora/database', () => ({ db: {
  courseOffering: { findUnique: vi.fn() }, institution: { findUnique: vi.fn() }, user: { findFirst: vi.fn() },
  enrollment: { findUnique: vi.fn(), create: vi.fn() }, group: { findFirst: vi.fn(), findUnique: vi.fn(), update: vi.fn() },
  groupMembership: { findUnique: vi.fn(), create: vi.fn(), update: vi.fn(), count: vi.fn() },
  auditLog: { create: vi.fn() },
} }));
function request(dryRun: boolean, rows = 'Sample,24/U/123,Group A\n') {
  const form = new FormData();
  form.append('file', new File([`Name,Number,Group\n${rows}`], 'sample.csv', { type: 'text/csv' }));
  form.append('offeringId', 'offering'); form.append('importType', 'COURSE_ENROLLMENT'); form.append('structureType', 'FLAT'); form.append('dryRun', String(dryRun));
  form.append('mapping', JSON.stringify({ 0: 'fullName', 1: 'studentNumber', 2: 'groupName' }));
  return new Request('http://localhost', { method: 'POST', headers: { 'x-user-scope': 'trusted' }, body: form });
}
beforeEach(() => {
  vi.resetAllMocks();
  mockRateLimit.mockResolvedValue({ success: true, limit: 5, remaining: 4, reset: Date.now() + 3600_000 });
  vi.mocked(commitImportEnrollment).mockResolvedValue({ userId: 'student', created: false });
  vi.mocked(createOrJoinImportedGroup).mockResolvedValue({ joined: true });
  vi.mocked(db.courseOffering.findUnique).mockResolvedValue({ id: 'offering', classId: 'class', class: { year: 2024 }, term: { institutionId: 'institution' }, enrollmentRequiresApproval: null, maxGroupSize: 2, minGroupSize: 1 } as never);
  vi.mocked(db.institution.findUnique).mockResolvedValue({ enrollmentRequiresApproval: false } as never);
  vi.mocked(db.user.findFirst).mockResolvedValue({ id: 'student' } as never);
  vi.mocked(db.enrollment.findUnique).mockResolvedValue({ status: 'ACTIVE' } as never);
  vi.mocked(db.groupMembership.findUnique).mockResolvedValue(null);
  vi.mocked(db.groupMembership.count).mockResolvedValue(1);
  vi.mocked(db.group.findFirst).mockResolvedValue({ id: 'target', offeringId: 'offering', name: 'Group A', leaderId: 'leader', status: 'FORMING', isLocked: false, _count: { memberships: 1, placeholders: 0 } } as never);
});
describe('roster import group rules', () => {
  it('reports a full group including reserved places during simulation without writing', async () => {
    vi.mocked(db.group.findFirst).mockResolvedValue({ id: 'target', offeringId: 'offering', name: 'Group A', leaderId: 'leader', status: 'FORMING', isLocked: false, _count: { memberships: 1, placeholders: 1 } } as never);
    const body = await (await POST(request(true))).json();
    expect(body.data.errors).toBe(1);
    expect(db.groupMembership.create).not.toHaveBeenCalled();
    expect(addGroupMember).not.toHaveBeenCalled();
  });
  it('does not promise the same remaining place to two rows', async () => {
    vi.mocked(db.user.findFirst).mockImplementation((async ({ where }: any) => ({ id: where.studentNumber })) as never);
    const body = await (await POST(request(true, 'One,24/U/1,Group A\nTwo,24/U/2,Group A\n'))).json();
    expect(body.data.updated).toBe(1);
    expect(body.data.errors).toBe(1);
  });
  it('tracks the capacity of a new simulated group across rows', async () => {
    vi.mocked(db.courseOffering.findUnique).mockResolvedValue({ id: 'offering', classId: 'class', class: { year: 2024 }, term: { institutionId: 'institution' }, enrollmentRequiresApproval: null, maxGroupSize: 1, minGroupSize: 1 } as never);
    vi.mocked(db.user.findFirst).mockImplementation((async ({ where }: any) => ({ id: where.studentNumber })) as never);
    vi.mocked(db.group.findFirst).mockResolvedValue(null);
    const body = await (await POST(request(true, 'One,24/U/1,Group A\nTwo,24/U/2,Group A\n'))).json();
    expect(body.data.updated).toBe(1);
    expect(body.data.errors).toBe(1);
  });
  it('reports an enrollment already written when a later group join fails', async () => {
    vi.mocked(db.enrollment.findUnique).mockResolvedValue(null);
    vi.mocked(commitImportEnrollment).mockResolvedValue({ userId: 'student', created: true });
    vi.mocked(addGroupMember).mockRejectedValue(new Error('capacity changed'));
    const body = await (await POST(request(false))).json();
    expect(body.data.enrolled).toBe(1);
    expect(body.data.errors).toBe(1);
  });
  it('reports a leadership conflict before a simulated move', async () => {
    vi.mocked(db.groupMembership.findUnique).mockResolvedValue({ groupId: 'source' } as never);
    vi.mocked(db.group.findUnique).mockResolvedValue({ id: 'source', name: 'Group B', offeringId: 'offering', status: 'FORMING', isLocked: false, leaderId: 'student', _count: { memberships: 2, placeholders: 0 } } as never);
    const body = await (await POST(request(true))).json();
    expect(body.data.errors).toBe(1);
    expect(body.data.details[0].error).toContain('Transfer leadership');
    expect(transferGroupMember).not.toHaveBeenCalled();
  });
  it('reports a locked source before a simulated move', async () => {
    vi.mocked(db.groupMembership.findUnique).mockResolvedValue({ groupId: 'source' } as never);
    vi.mocked(db.group.findUnique).mockResolvedValue({ id: 'source', name: 'Group B', offeringId: 'offering', status: 'FORMING', isLocked: true, leaderId: 'leader', _count: { memberships: 2, placeholders: 0 } } as never);
    const body = await (await POST(request(true))).json();
    expect(body.data.errors).toBe(1);
    expect(body.data.details[0].error).toContain('current group is unavailable');
    expect(transferGroupMember).not.toHaveBeenCalled();
  });
  it('does not create a new group for a student who is already in one', async () => {
    vi.mocked(db.groupMembership.findUnique).mockResolvedValue({ groupId: 'source' } as never);
    vi.mocked(db.group.findFirst).mockResolvedValue(null);
    const body = await (await POST(request(false))).json();
    expect(body.data.errors).toBe(1);
    expect(body.data.details[0].error).toContain('Create the target group');
    expect(createOrJoinImportedGroup).not.toHaveBeenCalled();
  });
  it('rejects an archived target during simulation', async () => {
    vi.mocked(db.group.findFirst).mockResolvedValue({ id: 'target', offeringId: 'offering', name: 'Group A', status: 'ARCHIVED', isLocked: false, _count: { memberships: 0, placeholders: 0 } } as never);
    const body = await (await POST(request(true))).json();
    expect(body.data.errors).toBe(1);
    expect(db.groupMembership.create).not.toHaveBeenCalled();
  });
  it('uses the shared helper for an available committed join', async () => {
    const body = await (await POST(request(false))).json();
    expect(addGroupMember).toHaveBeenCalledWith('target', 'student');
    expect(body.data.updated).toBe(1);
    expect(db.groupMembership.create).not.toHaveBeenCalled();
  });
  it('creates a new group with its first member using the shared allocator', async () => {
    vi.mocked(db.group.findFirst).mockResolvedValue(null);
    const body = await (await POST(request(false))).json();
    expect(createOrJoinImportedGroup).toHaveBeenCalledWith('offering', 'student', 'Group A');
    expect(db.group.update).not.toHaveBeenCalled();
    expect(body.data.updated).toBe(1);
    expect(db.groupMembership.create).not.toHaveBeenCalled();
  });
  it('uses the transactional helper for a committed join and reports a changed capacity', async () => {
    vi.mocked(addGroupMember).mockRejectedValue(new Error('Group is full'));
    const body = await (await POST(request(false))).json();
    expect(addGroupMember).toHaveBeenCalledWith('target', 'student');
    expect(body.data.errors).toBe(1);
    expect(db.groupMembership.create).not.toHaveBeenCalled();
  });
  it('uses the transactional helper for a committed move', async () => {
    vi.mocked(db.groupMembership.findUnique).mockResolvedValue({ groupId: 'source' } as never);
    vi.mocked(db.group.findUnique).mockResolvedValue({ id: 'source', offeringId: 'offering', status: 'FORMING', leaderId: 'leader', _count: { memberships: 2 } } as never);
    const body = await (await POST(request(false))).json();
    expect(transferGroupMember).toHaveBeenCalledWith('source', 'target', 'student', 'offering', 'rep');
    expect(body.data.updated).toBe(1);
    expect(db.groupMembership.update).not.toHaveBeenCalled();
  });
});
