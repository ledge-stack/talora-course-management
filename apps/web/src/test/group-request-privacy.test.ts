import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PATCH } from '../app/api/v1/group-change-requests/[id]/route';
import { canManageOffering, loadCurrentScope } from '../lib/authorization';
import { db } from '@talora/database';
import { GroupTransferStateConflict, transferGroupMember } from '../lib/group-membership';

vi.mock('../lib/authorization', () => ({ loadCurrentScope: vi.fn(), canManageOffering: vi.fn(), UnauthorizedError: class extends Error {} }));
vi.mock('../lib/group-membership', () => ({ addGroupMember: vi.fn(), removeGroupMember: vi.fn(), transferGroupMember: vi.fn(), GroupTransferStateConflict: class extends Error {} }));
vi.mock('@talora/database', () => ({
  db: {
    groupChangeRequest: { findUnique: vi.fn(), updateMany: vi.fn() },
    group: { findUnique: vi.fn() },
    groupMembership: { findUnique: vi.fn() },
    auditLog: { create: vi.fn() },
    notification: { create: vi.fn() },
    $transaction: vi.fn(async (callback: (tx: unknown) => Promise<unknown>) => callback(db)),
  },
}));
const request = () => new Request('http://localhost', { method: 'PATCH', headers: { 'x-user-scope': 'trusted', 'content-type': 'application/json' }, body: JSON.stringify({ status: 'REJECTED' }) });
const params = { params: Promise.resolve({ id: 'request' }) };
beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(loadCurrentScope).mockResolvedValue({ userId: 'caller', roles: [] } as never);
  vi.mocked(canManageOffering).mockResolvedValue(false);
});
describe('group decision privacy', () => {
  it.each(['PENDING', 'APPROVED'])('does not reveal a foreign request in state %s', async status => {
    vi.mocked(db.groupChangeRequest.findUnique).mockResolvedValue({ id: 'request', status, group: { offeringId: 'foreign', leaderId: 'other' }, targetGroupId: null } as never);
    const response = await PATCH(request(), params);
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ code: 'NOT_FOUND', message: 'Request not found' });
    expect(db.groupChangeRequest.updateMany).not.toHaveBeenCalled();
  });
  it('does not reveal a malformed target to an unrelated caller', async () => {
    vi.mocked(db.groupChangeRequest.findUnique).mockResolvedValue({ id: 'request', status: 'PENDING', group: { offeringId: 'foreign', leaderId: 'other' }, targetGroupId: 'target' } as never);
    vi.mocked(db.group.findUnique).mockResolvedValue(null);
    expect((await PATCH(request(), params)).status).toBe(404);
  });
  it('reports a processed request to the authorized target leader', async () => {
    vi.mocked(db.groupChangeRequest.findUnique).mockResolvedValue({ id: 'request', status: 'APPROVED', group: { offeringId: 'offering', leaderId: 'other' }, targetGroupId: 'target' } as never);
    vi.mocked(db.group.findUnique).mockResolvedValue({ offeringId: 'offering', leaderId: 'caller' } as never);
    expect((await PATCH(request(), params)).status).toBe(409);
  });
  it('reports a concurrent enrollment or group change as a conflict', async () => {
    vi.mocked(canManageOffering).mockResolvedValue(true);
    vi.mocked(db.groupChangeRequest.findUnique).mockResolvedValue({ id: 'request', status: 'PENDING', studentId: 'student', groupId: 'source', group: { offeringId: 'offering', leaderId: 'other' }, targetGroupId: 'target' } as never);
    vi.mocked(db.group.findUnique).mockResolvedValue({ offeringId: 'offering', leaderId: 'other' } as never);
    vi.mocked(db.groupMembership.findUnique).mockResolvedValue({ groupId: 'source' } as never);
    vi.mocked(transferGroupMember).mockRejectedValue(new GroupTransferStateConflict('synthetic detail'));
    const approval = new Request('http://localhost', { method: 'PATCH', headers: { 'x-user-scope': 'trusted', 'content-type': 'application/json' }, body: JSON.stringify({ status: 'APPROVED' }) });
    const response = await PATCH(approval, params);
    expect(response.status).toBe(409);
    expect((await response.json()).error).toContain('Refresh requests');
  });
  it('lets an authorized representative reject a pending request', async () => {
    vi.mocked(canManageOffering).mockResolvedValue(true);
    vi.mocked(db.groupChangeRequest.findUnique).mockResolvedValue({ id: 'request', status: 'PENDING', group: { offeringId: 'offering', leaderId: 'other' }, targetGroupId: null } as never);
    vi.mocked(db.groupChangeRequest.updateMany).mockResolvedValue({ count: 1 });
    expect((await PATCH(request(), params)).status).toBe(200);
  });
});
