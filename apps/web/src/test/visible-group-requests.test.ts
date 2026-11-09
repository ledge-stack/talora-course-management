import { beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '@talora/database';
import { loadVisibleGroupRequests } from '../lib/visible-group-requests';
import { canManageOffering, canViewOffering } from '../lib/authorization';

vi.mock('../lib/authorization', () => ({
  canManageOffering: vi.fn(), canViewOffering: vi.fn(),
}));

vi.mock('@talora/database', () => ({
  db: {
    group: { findMany: vi.fn() },
    groupChangeRequest: { findMany: vi.fn() },
    user: { findMany: vi.fn() },
  },
}));

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(canViewOffering).mockResolvedValue(true);
  vi.mocked(canManageOffering).mockResolvedValue(false);
});

const studentScope = { userId: 'student-a', roles: [{ role: 'STUDENT' }] } as never;

describe('rendered group request privacy', () => {
  it('does not query request details for a caller outside the offering', async () => {
    vi.mocked(canViewOffering).mockResolvedValue(false);

    expect(await loadVisibleGroupRequests('offering-a', studentScope)).toEqual([]);
    expect(db.group.findMany).not.toHaveBeenCalled();
    expect(db.groupChangeRequest.findMany).not.toHaveBeenCalled();
  });
});

describe('rendered group request privacy', () => {
  it('does not query request details for a student who leads no group', async () => {
    vi.mocked(db.group.findMany).mockResolvedValue([]);

    expect(await loadVisibleGroupRequests('offering-a', studentScope)).toEqual([]);
    expect(db.group.findMany).toHaveBeenCalledWith({
      where: { offeringId: 'offering-a', leaderId: 'student-a', status: { not: 'ARCHIVED' } },
      select: { id: true },
    });
    expect(db.groupChangeRequest.findMany).not.toHaveBeenCalled();
    expect(db.user.findMany).not.toHaveBeenCalled();
  });

  it('restricts a leader to requests for the group they can decide on', async () => {
    vi.mocked(db.group.findMany).mockResolvedValue([{ id: 'led-group' }] as never);
    vi.mocked(db.groupChangeRequest.findMany).mockResolvedValue([{
      id: 'request-a', groupId: 'led-group', targetGroupId: null,
      studentId: 'applicant-a', reason: 'Please let me join',
    }] as never);
    vi.mocked(db.user.findMany).mockResolvedValue([{
      id: 'applicant-a', fullName: 'Student A', studentNumber: '2400700001',
    }] as never);

    expect(await loadVisibleGroupRequests('offering-a', { userId: 'leader-a' } as never)).toEqual([{
      id: 'request-a', groupId: 'led-group', targetGroupId: null,
      studentName: 'Student A', studentNumber: '2400700001', reason: 'Please let me join',
    }]);
    expect(db.groupChangeRequest.findMany).toHaveBeenCalledWith({
      where: {
        group: { offeringId: 'offering-a' }, status: 'PENDING',
        OR: [
          { groupId: { in: ['led-group'] }, targetGroupId: null },
          { targetGroupId: { in: ['led-group'] } },
        ],
      },
      select: {
        id: true, groupId: true, targetGroupId: true, studentId: true, reason: true,
      },
    });
    expect(db.user.findMany).toHaveBeenCalledWith({
      where: { id: { in: ['applicant-a'] } },
      select: { id: true, fullName: true, studentNumber: true },
    });
  });

  it('limits a manager query to the authorized offering', async () => {
    vi.mocked(canManageOffering).mockResolvedValue(true);
    vi.mocked(db.groupChangeRequest.findMany).mockResolvedValue([]);

    expect(await loadVisibleGroupRequests('offering-a', { userId: 'rep-a' } as never)).toEqual([]);
    expect(db.group.findMany).not.toHaveBeenCalled();
    expect(db.groupChangeRequest.findMany).toHaveBeenCalledWith({
      where: { group: { offeringId: 'offering-a' }, status: 'PENDING' },
      select: { id: true, groupId: true, targetGroupId: true, studentId: true, reason: true },
    });
  });
});
