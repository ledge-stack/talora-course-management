import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DELETE, PATCH } from '../app/api/v1/group-change-requests/[id]/route';
import { db } from '@talora/database';
import { addGroupMember } from '../lib/group-membership';
vi.mock('../lib/authorization', () => ({ loadCurrentScope: vi.fn(async () => ({ userId: 'student' })), canManageOffering: vi.fn(async () => true), UnauthorizedError: class extends Error {} }));
vi.mock('../lib/group-membership', () => ({ addGroupMember: vi.fn(), removeGroupMember: vi.fn(), transferGroupMember: vi.fn(), GroupTransferStateConflict: class extends Error {} }));
vi.mock('@talora/database', () => ({ db: {
  groupChangeRequest: { updateMany: vi.fn(), findFirst: vi.fn(), findUnique: vi.fn() },
  groupMembership: { findUnique: vi.fn() },
} }));
const params = { params: Promise.resolve({ id: 'request' }) };
const request = (method = 'DELETE') => new Request('http://localhost/api/v1/group-change-requests/request', {
  method, headers: { 'x-user-scope': 'trusted', 'content-type': 'application/json' },
  ...(method === 'PATCH' ? { body: JSON.stringify({ status: 'APPROVED' }) } : {}),
});
beforeEach(() => { vi.clearAllMocks(); });
describe('own request cancellation', () => {
  it('cancels only the caller’s pending request', async () => {
    vi.mocked(db.groupChangeRequest.updateMany).mockResolvedValue({ count: 1 });
    expect((await DELETE(request(), params)).status).toBe(200);
    expect(db.groupChangeRequest.updateMany).toHaveBeenCalledWith({ where: { id: 'request', studentId: 'student', status: 'PENDING' }, data: { status: 'CANCELLED' } });
  });
  it('returns the saved cancellation on retry', async () => {
    vi.mocked(db.groupChangeRequest.updateMany).mockResolvedValue({ count: 0 });
    vi.mocked(db.groupChangeRequest.findFirst).mockResolvedValue({ status: 'CANCELLED' } as never);
    expect(await (await DELETE(request(), params)).json()).toEqual({ status: 'CANCELLED' });
  });
  it('does not disclose another student’s request', async () => {
    vi.mocked(db.groupChangeRequest.updateMany).mockResolvedValue({ count: 0 });
    vi.mocked(db.groupChangeRequest.findFirst).mockResolvedValue(null);
    expect((await DELETE(request(), params)).status).toBe(404);
    expect(db.groupChangeRequest.findFirst).toHaveBeenCalledWith({ where: { id: 'request', studentId: 'student' }, select: { status: true } });
  });
  it('does not overwrite an approval that won the race', async () => {
    vi.mocked(db.groupChangeRequest.updateMany).mockResolvedValue({ count: 0 });
    vi.mocked(db.groupChangeRequest.findFirst).mockResolvedValue({ status: 'APPROVED' } as never);
    expect((await DELETE(request(), params)).status).toBe(409);
  });
  it('aborts the membership callback when cancellation won the race', async () => {
    vi.mocked(db.groupChangeRequest.findUnique).mockResolvedValue({ id: 'request', status: 'PENDING', studentId: 'student', groupId: 'group', group: { offeringId: 'offering', leaderId: 'leader' } } as never);
    vi.mocked(db.groupMembership.findUnique).mockResolvedValue(null);
    const updateMany = vi.fn().mockResolvedValue({ count: 0 });
    vi.mocked(addGroupMember).mockImplementation(async (_group, _student, onAdded) => {
      await onAdded!({ groupChangeRequest: { updateMany } } as never);
      throw new Error('Expected the stale decision to abort');
    });
    expect((await PATCH(request('PATCH'), params)).status).toBe(409);
    expect(updateMany).toHaveBeenCalledWith({ where: { id: 'request', status: 'PENDING' }, data: { status: 'APPROVED' } });
  });
});
