import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { PATCH } from '../app/api/v1/users/[id]/route';
import { db } from '@talora/database';
import { loadCurrentScope } from '@/lib/authorization';

vi.mock('@talora/database', () => ({
  db: {
    user: { findUnique: vi.fn(), update: vi.fn() },
  },
}));

vi.mock('@/lib/authorization', () => ({
  loadCurrentScope: vi.fn(),
  UnauthorizedError: class UnauthorizedError extends Error {},
}));

const request = (body: unknown) => new NextRequest('https://talora.test/api/v1/users/user-1', {
  method: 'PATCH',
  headers: { 'x-user-scope': 'scope-1', 'content-type': 'application/json' },
  body: JSON.stringify(body),
});

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(loadCurrentScope).mockResolvedValue({ userId: 'admin-1' } as never);
  vi.mocked(db.user.findUnique)
    .mockResolvedValueOnce({
      id: 'admin-1', institutionId: 'institution-1', roles: [{ role: 'PLATFORM_ADMIN' }],
    } as never)
    .mockResolvedValueOnce({
      id: 'user-1', institutionId: 'institution-1', email: 'old@example.edu',
      studentNumber: null, registrationNumber: null,
    } as never);
});

describe('profile email changes', () => {
  it('does not let a platform administrator bypass email verification', async () => {
    const response = await PATCH(request({ email: 'new@example.edu' }), { params: Promise.resolve({ id: 'user-1' }) });

    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ code: 'EMAIL_CHANGE_REQUIRES_VERIFICATION' });
    expect(db.user.update).not.toHaveBeenCalled();
  });
});
