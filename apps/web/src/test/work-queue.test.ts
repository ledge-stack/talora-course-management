import { beforeEach, describe, expect, it, vi } from 'vitest';
import { GET } from '../app/api/v1/offerings/[id]/work-queue/route';
import { canManageOffering, loadCurrentScope } from '../lib/authorization';
import { db } from '@talora/database';
vi.mock('../lib/authorization', () => ({ canManageOffering: vi.fn(), loadCurrentScope: vi.fn(), UnauthorizedError: class extends Error {} }));
vi.mock('@talora/database', () => ({ db: { enrollment: { count: vi.fn() }, groupChangeRequest: { count: vi.fn() }, issue: { count: vi.fn() } } }));
const req = () => new Request('http://localhost', { headers: { 'x-user-scope': 'trusted' } });
const params = { params: Promise.resolve({ id: 'offering-1' }) };
beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(loadCurrentScope).mockResolvedValue({ userId: 'representative', roles: [] } as never);
  vi.mocked(canManageOffering).mockResolvedValue(true);
  vi.mocked(db.enrollment.count).mockResolvedValue(2);
  vi.mocked(db.groupChangeRequest.count).mockResolvedValue(1);
  vi.mocked(db.issue.count).mockResolvedValue(0);
});
describe('representative work queue', () => {
  it('does not read foreign work when access is denied', async () => {
    vi.mocked(canManageOffering).mockResolvedValue(false);
    expect((await GET(req(), params)).status).toBe(404);
    expect(db.enrollment.count).not.toHaveBeenCalled();
    expect(db.groupChangeRequest.count).not.toHaveBeenCalled();
    expect(db.issue.count).not.toHaveBeenCalled();
  });
  it('scopes every count and preserves an unavailable category rather than reporting zero', async () => {
    vi.mocked(db.groupChangeRequest.count).mockRejectedValue(new Error('synthetic failure'));
    const response = await GET(req(), params);
    expect(await response.json()).toEqual({ data: { enrollment: { status: 'ready', count: 2 }, groups: { status: 'unavailable', count: null }, issues: { status: 'ready', count: 0 } } });
    expect(db.enrollment.count).toHaveBeenCalledWith({ where: { offeringId: 'offering-1', status: 'PENDING' } });
    expect(db.groupChangeRequest.count).toHaveBeenCalledWith({ where: { group: { offeringId: 'offering-1' }, status: 'PENDING' } });
    expect(db.issue.count).toHaveBeenCalledWith({ where: { offeringId: 'offering-1', status: { in: ['OPEN', 'TRIAGED', 'IN_PROGRESS'] } } });
  });
});
