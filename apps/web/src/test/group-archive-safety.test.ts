import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DELETE } from '../app/api/v1/groups/[id]/route';
import { db } from '@talora/database';
import { canManageOffering, loadCurrentScope } from '@/lib/authorization';

vi.mock('@/lib/authorization', () => ({ canManageOffering: vi.fn(), loadCurrentScope: vi.fn(), UnauthorizedError: class extends Error {} }));
vi.mock('@talora/database', () => ({ db: {
  group: { findUnique: vi.fn(), update: vi.fn() },
  groupMembership: { count: vi.fn() }, groupChangeRequest: { updateMany: vi.fn() },
  auditLog: { create: vi.fn() }, $transaction: vi.fn(),
} }));
const request = () => new Request('https://talora.test/api/v1/groups/group-1', { method: 'DELETE', headers: { 'x-user-scope': 'scope' } });
const params = { params: Promise.resolve({ id: 'group-1' }) };
beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(loadCurrentScope).mockResolvedValue({ userId: 'rep', roles: [{ role: 'STUDENT' }, { role: 'CLASS_REPRESENTATIVE' }] } as never);
  vi.mocked(canManageOffering).mockResolvedValue(true);
  vi.mocked(db.group.findUnique).mockResolvedValue({ id: 'group-1', offeringId: 'offering', status: 'FORMING' } as never);
  vi.mocked(db.$transaction).mockImplementation((async (fn: (tx: typeof db) => Promise<unknown>) => fn(db)) as never);
});
describe('archive membership safety', () => {
  it('rejects archiving a group with members without changing it', async () => {
    vi.mocked(db.groupMembership.count).mockResolvedValue(1);
    const response = await DELETE(request(), params);
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ code: 'GROUP_HAS_MEMBERS' });
    expect(db.group.update).not.toHaveBeenCalled();
    expect(db.groupChangeRequest.updateMany).not.toHaveBeenCalled();
  });
  it('archives an empty group and closes its pending requests', async () => {
    vi.mocked(db.groupMembership.count).mockResolvedValue(0);
    const response = await DELETE(request(), params);
    expect(response.status).toBe(200);
    expect(db.group.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: 'ARCHIVED' }) }));
    expect(db.groupChangeRequest.updateMany).toHaveBeenCalledWith(expect.objectContaining({ where: { OR: [{ groupId: 'group-1' }, { targetGroupId: 'group-1' }], status: 'PENDING' } }));
    expect(db.$transaction).toHaveBeenCalledWith(expect.any(Function), { isolationLevel: 'Serializable' });
  });
});
