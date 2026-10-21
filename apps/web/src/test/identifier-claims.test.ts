import { beforeEach, describe, expect, it, vi } from 'vitest';
import { GET as listClaims } from '../app/api/v1/admin/identifier-claims/route';
import { PATCH as reviewClaim } from '../app/api/v1/admin/identifier-claims/[id]/route';
import { NextRequest } from 'next/server';
import { db } from '@talora/database';
import { loadCurrentScope } from '@/lib/authorization';

vi.mock('@talora/database', () => ({
  db: {
    identifierClaim: { findMany: vi.fn(), findFirst: vi.fn(), updateMany: vi.fn() },
    user: { findUnique: vi.fn(), findFirst: vi.fn(), update: vi.fn() },
    auditLog: { create: vi.fn() },
    $transaction: vi.fn(),
  },
}));

vi.mock('@/lib/authorization', () => ({
  loadCurrentScope: vi.fn(),
  UnauthorizedError: class UnauthorizedError extends Error {},
}));

const request = (body?: unknown) => new NextRequest('https://talora.test/api/v1/admin/identifier-claims', {
  headers: { 'x-user-scope': 'admin-scope', ...(body ? { 'content-type': 'application/json' } : {}) },
  ...(body ? { method: 'PATCH', body: JSON.stringify(body) } : {}),
});

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(loadCurrentScope).mockResolvedValue({ userId: 'admin-1', roles: [{ role: 'PLATFORM_ADMIN' }] } as never);
  vi.mocked(db.user.findUnique).mockResolvedValue({
    id: 'admin-1', institutionId: 'institution-1', roles: [{ role: 'PLATFORM_ADMIN' }],
  } as never);
  vi.mocked(db.identifierClaim.findMany).mockResolvedValue([] as never);
});

describe('identifier claim review API', () => {
  it('lists only pending claims from the administrator’s institution', async () => {
    const response = await listClaims(request());

    expect(response.status).toBe(200);
    expect(db.identifierClaim.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { institutionId: 'institution-1', status: 'PENDING' },
      take: 100,
    }));
  });

  it('denies claim access to users without an institution admin role', async () => {
    vi.mocked(db.user.findUnique).mockResolvedValue({
      id: 'admin-1', institutionId: 'institution-1', roles: [{ role: 'STUDENT' }],
    } as never);

    const response = await listClaims(request());

    expect(response.status).toBe(403);
    expect(db.identifierClaim.findMany).not.toHaveBeenCalled();
  });

  it('requires an audit reason before accepting a review decision', async () => {
    const response = await reviewClaim(request({ action: 'APPROVE', reason: ' ' }), { params: Promise.resolve({ id: 'claim-1' }) });

    expect(response.status).toBe(400);
    expect(db.identifierClaim.findFirst).not.toHaveBeenCalled();
  });
});
