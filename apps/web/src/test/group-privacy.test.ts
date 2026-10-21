import { beforeEach, describe, expect, it, vi } from 'vitest';
import { GET as listMembers } from '../app/api/v1/groups/[id]/members/list/route';
import { GET as leaderContact } from '../app/api/v1/groups/[id]/contact/route';
import { GET as listOfferingGroups } from '../app/api/v1/offerings/[id]/groups/route';
import { db } from '@talora/database';
import { canManageOffering, canViewOffering, loadCurrentScope } from '@/lib/authorization';

vi.mock('@talora/database', () => ({
  db: {
    group: { findUnique: vi.fn(), findMany: vi.fn() },
    groupMembership: { findUnique: vi.fn(), findMany: vi.fn() },
    groupChangeRequest: { findMany: vi.fn() },
    enrollment: { findUnique: vi.fn() },
    user: { findUnique: vi.fn(), findMany: vi.fn() },
  },
}));

vi.mock('@/lib/authorization', () => ({
  canManageOffering: vi.fn(),
  canViewOffering: vi.fn(),
  loadCurrentScope: vi.fn(),
  UnauthorizedError: class UnauthorizedError extends Error {},
}));

const request = () => new Request('https://talora.test/api/v1/groups/group-1', {
  headers: { 'x-user-scope': 'verified-scope' },
});

const scope = { userId: 'student-1', roles: [{ role: 'STUDENT' }] };

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(loadCurrentScope).mockResolvedValue(scope as never);
  vi.mocked(canViewOffering).mockResolvedValue(true);
  vi.mocked(canManageOffering).mockResolvedValue(false);
});

describe('group privacy API', () => {
  it('returns group join state without exposing student contact details', async () => {
    vi.mocked(db.group.findMany).mockResolvedValue([
      {
        id: 'group-1', name: 'Group 1', sequenceNumber: 1, leaderId: 'leader-1',
        status: 'FORMING', isOpen: false, isLocked: false,
        offering: { maxGroupSize: 6 }, _count: { memberships: 2, placeholders: 1 },
      },
    ] as never);
    vi.mocked(db.groupMembership.findUnique).mockResolvedValue(null);
    vi.mocked(db.groupChangeRequest.findMany).mockResolvedValue([{ groupId: 'group-1' }] as never);
    vi.mocked(db.user.findMany).mockResolvedValue([{ id: 'leader-1', fullName: 'Group Leader' }] as never);

    const response = await listOfferingGroups(request(), { params: Promise.resolve({ id: 'offering-1' }) });
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.data).toEqual([{
      id: 'group-1', name: 'Group 1', sequenceNumber: 1, leader: 'Group Leader',
      members: 2, reservedSeats: 1, capacity: 6, status: 'FORMING', isOpen: false, isLocked: false,
      isMember: false, hasPendingRequest: true,
    }]);
    expect(JSON.stringify(payload)).not.toContain('phoneNumber');
    expect(JSON.stringify(payload)).not.toContain('studentNumber');
    expect(JSON.stringify(payload)).not.toContain('registrationNumber');
  });

  it('returns minimal member details to a member of their own group', async () => {
    vi.mocked(db.group.findUnique).mockResolvedValue({
      id: 'group-1', offeringId: 'offering-1', leaderId: 'student-2', offering: { classId: 'class-1' },
    } as never);
    vi.mocked(db.groupMembership.findUnique).mockResolvedValue({ groupId: 'group-1' } as never);
    vi.mocked(db.groupMembership.findMany).mockResolvedValue([
      { student: { id: 'student-2', fullName: 'Group Leader', studentNumber: 'S-2', registrationNumber: 'R-2', phoneNumber: '+256700000002' } },
      { student: { id: 'student-1', fullName: 'Student One', studentNumber: 'S-1', registrationNumber: 'R-1', phoneNumber: '+256700000001' } },
    ] as never);

    const response = await listMembers(request(), { params: Promise.resolve({ id: 'group-1' }) });
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.data).toEqual([
      { id: 'student-2', fullName: 'Group Leader', isLeader: true },
      { id: 'student-1', fullName: 'Student One', isLeader: false },
    ]);
    expect(JSON.stringify(payload)).not.toContain('phoneNumber');
    expect(JSON.stringify(payload)).not.toContain('studentNumber');
    expect(JSON.stringify(payload)).not.toContain('registrationNumber');
  });

  it('does not return another group member list to a student', async () => {
    vi.mocked(db.group.findUnique).mockResolvedValue({
      id: 'group-1', offeringId: 'offering-1', leaderId: 'student-2', offering: { classId: 'class-1' },
    } as never);
    vi.mocked(db.groupMembership.findUnique).mockResolvedValue({ groupId: 'another-group' } as never);

    const response = await listMembers(request(), { params: Promise.resolve({ id: 'group-1' }) });

    expect(response.status).toBe(403);
    expect(db.groupMembership.findMany).not.toHaveBeenCalled();
  });

  it('reveals only the selected group leader contact to an enrolled, ungrouped student', async () => {
    vi.mocked(db.group.findUnique).mockResolvedValue({
      id: 'group-1', offeringId: 'offering-1', leaderId: 'student-2', isLocked: false, status: 'FORMING',
    } as never);
    vi.mocked(db.enrollment.findUnique).mockResolvedValue({ studentId: 'student-1' } as never);
    vi.mocked(db.groupMembership.findUnique).mockResolvedValue(null);
    vi.mocked(db.user.findUnique).mockResolvedValue({ phoneNumber: '+256700000002', phoneVerifiedAt: new Date() } as never);

    const response = await leaderContact(request(), { params: Promise.resolve({ id: 'group-1' }) });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ data: { phoneNumber: '+256700000002' } });
  });

  it('does not reveal leader contact after the student has joined a group', async () => {
    vi.mocked(db.group.findUnique).mockResolvedValue({
      id: 'group-1', offeringId: 'offering-1', leaderId: 'student-2', isLocked: false, status: 'FORMING',
    } as never);
    vi.mocked(db.enrollment.findUnique).mockResolvedValue({ studentId: 'student-1' } as never);
    vi.mocked(db.groupMembership.findUnique).mockResolvedValue({ groupId: 'other-group' } as never);

    const response = await leaderContact(request(), { params: Promise.resolve({ id: 'group-1' }) });

    expect(response.status).toBe(409);
    expect(db.user.findUnique).not.toHaveBeenCalled();
  });

  it('does not reveal a leader phone number until the leader verifies it', async () => {
    vi.mocked(db.group.findUnique).mockResolvedValue({
      id: 'group-1', offeringId: 'offering-1', leaderId: 'student-2', isLocked: false, status: 'FORMING',
    } as never);
    vi.mocked(db.enrollment.findUnique).mockResolvedValue({ studentId: 'student-1' } as never);
    vi.mocked(db.groupMembership.findUnique).mockResolvedValue(null);
    vi.mocked(db.user.findUnique).mockResolvedValue({ phoneNumber: '+256700000002', phoneVerifiedAt: null } as never);

    const response = await leaderContact(request(), { params: Promise.resolve({ id: 'group-1' }) });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ data: { phoneNumber: null } });
  });
});
