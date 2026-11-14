import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PATCH } from '../app/api/v1/group-change-requests/[id]/route';
import { canManageOffering, loadCurrentScope } from '../lib/authorization';
import { db } from '@talora/database';

vi.mock('../lib/authorization', () => ({ loadCurrentScope: vi.fn(), canManageOffering: vi.fn(), UnauthorizedError: class extends Error {} }));
vi.mock('../lib/group-membership', () => ({ addGroupMember: vi.fn(), removeGroupMember: vi.fn(), transferGroupMember: vi.fn() }));
vi.mock('@talora/database', () => ({ db: { groupChangeRequest: { findUnique: vi.fn(), updateMany: vi.fn() }, group: { findUnique: vi.fn() } } }));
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
  it('lets an authorized representative reject a pending request', async () => {
    vi.mocked(canManageOffering).mockResolvedValue(true);
    vi.mocked(db.groupChangeRequest.findUnique).mockResolvedValue({ id: 'request', status: 'PENDING', group: { offeringId: 'offering', leaderId: 'other' }, targetGroupId: null } as never);
    vi.mocked(db.groupChangeRequest.updateMany).mockResolvedValue({ count: 1 });
    expect((await PATCH(request(), params)).status).toBe(200);
  });
});
