import { beforeEach, describe, expect, it, vi } from 'vitest';
import { POST } from '../app/api/v1/offerings/[id]/groups/route';
import { canViewOffering, loadCurrentScope } from '../lib/authorization';
import { createGroupWithNextNumber, GroupCreationStateConflict } from '../lib/group-membership';
import { db } from '@talora/database';
vi.mock('../lib/authorization', () => ({ loadCurrentScope: vi.fn(), canViewOffering: vi.fn(), UnauthorizedError: class extends Error {} }));
vi.mock('../lib/group-membership', () => ({ createGroupWithNextNumber: vi.fn(), GroupCreationStateConflict: class extends Error {} }));
vi.mock('@talora/database', () => ({ db: { courseOffering: { findUnique: vi.fn() }, enrollment: { findUnique: vi.fn() }, groupMembership: { findUnique: vi.fn() } } }));
beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(loadCurrentScope).mockResolvedValue({ userId: 'student', roles: [{ role: 'STUDENT' }] } as never);
  vi.mocked(canViewOffering).mockResolvedValue(true);
  vi.mocked(db.courseOffering.findUnique).mockResolvedValue({ id: 'offering', classId: 'class' } as never);
  vi.mocked(db.enrollment.findUnique).mockResolvedValue({ id: 'enrollment' } as never);
  vi.mocked(db.groupMembership.findUnique).mockResolvedValue(null);
});
describe('group creation conflict', () => {
  it('returns a recoverable conflict if enrollment changes during creation', async () => {
    vi.mocked(createGroupWithNextNumber).mockRejectedValue(new GroupCreationStateConflict('synthetic internal detail'));
    const response = await POST(new Request('http://localhost', { method: 'POST', headers: { 'x-user-scope': 'trusted' } }), { params: Promise.resolve({ id: 'offering' }) });
    expect(response.status).toBe(409);
    const body = await response.json();
    expect(body.error).toContain('Refresh');
    expect(JSON.stringify(body)).not.toContain('synthetic internal detail');
  });
});
