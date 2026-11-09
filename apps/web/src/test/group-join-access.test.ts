import { beforeEach, describe, expect, it, vi } from 'vitest';
import { POST } from '../app/api/v1/groups/[id]/join/route';
import { db } from '@talora/database';
import { canViewOffering, loadCurrentScope } from '../lib/authorization';
import { addGroupMember } from '../lib/group-membership';

vi.mock('../lib/authorization', () => ({ loadCurrentScope: vi.fn(), canViewOffering: vi.fn(), UnauthorizedError: class extends Error {} }));
vi.mock('../lib/group-membership', () => ({ addGroupMember: vi.fn() }));
vi.mock('@talora/database', () => ({ db: {
  group: { findUnique: vi.fn() }, enrollment: { findUnique: vi.fn() },
  groupMembership: { findFirst: vi.fn() }, groupPlaceholder: { count: vi.fn() },
  groupChangeRequest: { findFirst: vi.fn(), create: vi.fn() },
} }));

const request = () => new Request('http://localhost/api/v1/groups/group-1/join', { method: 'POST', headers: { 'x-user-scope': 'trusted' } });
const params = { params: Promise.resolve({ id: 'group-1' }) };
beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(loadCurrentScope).mockResolvedValue({ userId: 'student-1', roles: [] } as never);
  vi.mocked(canViewOffering).mockResolvedValue(true);
  vi.mocked(db.group.findUnique).mockResolvedValue({ id: 'group-1', offeringId: 'offering-1', status: 'FORMING', isOpen: true, isLocked: false, _count: { memberships: 0 }, offering: { maxGroupSize: 5 } } as never);
  vi.mocked(db.enrollment.findUnique).mockResolvedValue({ id: 'enrollment-1' } as never);
  vi.mocked(db.groupPlaceholder.count).mockResolvedValue(0);
});

describe('group join access', () => {
  it('denies private offering access before reading membership or creating a request', async () => {
    vi.mocked(canViewOffering).mockResolvedValue(false);
    expect((await POST(request(), params)).status).toBe(403);
    expect(canViewOffering).toHaveBeenCalledWith(expect.objectContaining({ userId: 'student-1' }), 'offering-1');
    expect(db.enrollment.findUnique).not.toHaveBeenCalled();
    expect(addGroupMember).not.toHaveBeenCalled();
    expect(db.groupChangeRequest.create).not.toHaveBeenCalled();
  });

  it.each([true, false])('rejects an archived group when isOpen=%s even if it is unlocked', async isOpen => {
    vi.mocked(db.group.findUnique).mockResolvedValue({ id: 'group-1', offeringId: 'offering-1', status: 'ARCHIVED', isOpen, isLocked: false } as never);
    expect((await POST(request(), params)).status).toBe(409);
    expect(addGroupMember).not.toHaveBeenCalled();
    expect(db.groupChangeRequest.create).not.toHaveBeenCalled();
  });

  it('does not return provider or database failure details', async () => {
    vi.mocked(addGroupMember).mockRejectedValue(new Error('synthetic internal database detail'));
    const response = await POST(request(), params);
    expect(response.status).toBe(500);
    expect(await response.text()).not.toContain('database detail');
  });
});
