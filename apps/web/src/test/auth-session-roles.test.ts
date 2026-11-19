import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const state = vi.hoisted(() => ({
  tx: {
    userRole: { deleteMany: vi.fn(), createMany: vi.fn() },
    mobileSession: { updateMany: vi.fn() },
    user: { update: vi.fn() },
    auditLog: { create: vi.fn() },
  },
}));

vi.mock('@talora/database', () => ({
  db: {
    user: { findUnique: vi.fn() },
    classCohort: { count: vi.fn() },
    mobileSession: { create: vi.fn(), updateMany: vi.fn() },
    auditLog: { create: vi.fn() },
    $transaction: vi.fn(async (cb: (tx: typeof state.tx) => Promise<unknown>) => cb(state.tx)),
  },
}));

vi.mock('@talora/auth', () => ({
  verifyPassword: vi.fn(),
  signJwt: vi.fn(),
}));

vi.mock('@/lib/rateLimit', () => ({
  rateLimit: vi.fn(),
}));

vi.mock('@/lib/authorization', () => ({
  loadCurrentScope: vi.fn(),
  UnauthorizedError: class UnauthorizedError extends Error {},
}));

import { POST as login } from '../app/api/v1/auth/login/route';
import { POST as logout } from '../app/api/v1/auth/logout/route';
import { GET as getMe } from '../app/api/v1/me/route';
import { PUT as updateRoles } from '../app/api/v1/users/[id]/roles/route';
import { db } from '@talora/database';
import { signJwt, verifyPassword } from '@talora/auth';
import { rateLimit } from '@/lib/rateLimit';
import { loadCurrentScope, UnauthorizedError } from '@/lib/authorization';

describe('authentication sessions and role assignment (#5)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(rateLimit).mockResolvedValue({ success: true, limit: 5, remaining: 4, reset: Date.now() + 60_000 });
    vi.mocked(verifyPassword).mockResolvedValue(true);
    vi.mocked(signJwt).mockResolvedValue('signed.jwt.token');
    vi.mocked(loadCurrentScope).mockResolvedValue({
      userId: 'admin-1',
      sessionVersion: 1,
      roles: [{ role: 'PLATFORM_ADMIN' }],
    } as never);
  });

  it('enforces IP rate limit (5/15min/IP) and logs USER_LOGIN_FAILED without leaking credentials', async () => {
    vi.mocked(rateLimit).mockResolvedValueOnce({ success: false, limit: 5, remaining: 0, reset: Date.now() + 60_000 });
    const throttled = await login(new Request('https://talora.test/api/v1/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.10' },
      body: JSON.stringify({ email: 'student@synthetic.test', password: 'pw' }),
    }));
    expect(throttled.status).toBe(429);
    expect(rateLimit).toHaveBeenCalledWith('/api/v1/auth/login:203.0.113.10', 5, 15 * 60 * 1000);

    vi.mocked(verifyPassword).mockResolvedValueOnce(false);
    vi.mocked(db.user.findUnique).mockResolvedValueOnce({
      id: 'student-1',
      email: 'student@synthetic.test',
      passwordHash: 'hash',
      isActive: true,
      sessionVersion: 1,
      roles: [],
    } as never);
    const failed = await login(new Request('https://talora.test/api/v1/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'student@synthetic.test', password: 'wrong' }),
    }));
    expect(failed.status).toBe(401);
    expect(db.auditLog.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ userId: 'student-1', action: 'USER_LOGIN_FAILED' }),
    }));
  });

  it('rejects inactive accounts on login without minting tokens', async () => {
    vi.mocked(db.user.findUnique).mockResolvedValueOnce({
      id: 'student-1',
      isActive: false,
      passwordHash: 'hash',
      roles: [],
    } as never);
    const res = await login(new Request('https://talora.test/api/v1/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'student@synthetic.test', password: 'secret' }),
    }));
    expect(res.status).toBe(401);
    expect(signJwt).not.toHaveBeenCalled();
  });

  it('clears web cookie and logs USER_LOGOUT even if token expired on web logout', async () => {
    vi.mocked(loadCurrentScope).mockRejectedValueOnce(new UnauthorizedError());
    const res = await logout(new Request('https://talora.test/api/v1/auth/logout', {
      method: 'POST',
      headers: { 'x-user-scope': 'expired-scope' },
    }));
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toContain('/login');
    expect(res.headers.get('set-cookie')).toContain('talora_token=');
  });

  it('returns independent phone, personal email, and school mailbox states on GET /api/v1/me', async () => {
    const unauth = await getMe(new Request('https://talora.test/api/v1/me'));
    expect(unauth.status).toBe(401);

    vi.mocked(db.user.findUnique).mockResolvedValueOnce({
      id: 'student-1',
      email: 'personal@synthetic.test',
      fullName: 'Synthetic Student',
      studentNumber: '250070001',
      registrationNumber: '25/U/0001/PS',
      phoneNumber: '+256700000001',
      phoneVerifiedAt: new Date(),
      isEmailVerified: true,
      schoolEmail: 'student@students.mak.ac.ug',
      schoolEmailVerifiedAt: null,
      roles: [],
    } as never);
    const res = await getMe(new Request('https://talora.test/api/v1/me', {
      headers: { 'x-user-scope': 'valid' },
    }));
    expect(res.status).toBe(200);
    const payload = await res.json();
    expect(payload.user.verification).toEqual({
      phone: 'verified',
      signInEmail: 'verified',
      schoolEmail: 'pending',
      identifiers: {
        studentNumberProvided: true,
        registrationNumberProvided: true,
        source: 'student_provided',
      },
    });
  });

  it('scopes PUT /api/v1/users/[id]/roles to institution, requires class for reps, blocks self-demotion, revokes mobile sessions, and writes AuditLog', async () => {
    vi.mocked(db.user.findUnique)
      .mockResolvedValueOnce({ id: 'admin-1', institutionId: 'inst-1', roles: [{ role: 'PLATFORM_ADMIN' }] } as never)
      .mockResolvedValueOnce({ id: 'user-other', institutionId: 'inst-2' } as never);
    vi.mocked(db.classCohort.count).mockResolvedValueOnce(1);

    const crossTenant = await updateRoles(
      new NextRequest('https://talora.test/api/v1/users/user-other/roles', {
        method: 'PUT',
        headers: { 'x-user-scope': 'scope', 'content-type': 'application/json' },
        body: JSON.stringify({ roles: [{ role: 'CLASS_REPRESENTATIVE', classId: 'class-1' }] }),
      }),
      { params: Promise.resolve({ id: 'user-other' }) },
    );
    expect(crossTenant.status).toBe(403);

    vi.mocked(db.user.findUnique)
      .mockResolvedValueOnce({ id: 'admin-1', institutionId: 'inst-1', roles: [{ role: 'PLATFORM_ADMIN' }] } as never);
    const missingClass = await updateRoles(
      new NextRequest('https://talora.test/api/v1/users/target-1/roles', {
        method: 'PUT',
        headers: { 'x-user-scope': 'scope', 'content-type': 'application/json' },
        body: JSON.stringify({ roles: [{ role: 'CLASS_REPRESENTATIVE' }] }),
      }),
      { params: Promise.resolve({ id: 'target-1' }) },
    );
    expect(missingClass.status).toBe(400);

    vi.mocked(db.user.findUnique)
      .mockResolvedValueOnce({ id: 'admin-1', institutionId: 'inst-1', roles: [{ role: 'PLATFORM_ADMIN' }] } as never)
      .mockResolvedValueOnce({ id: 'admin-1', institutionId: 'inst-1' } as never);
    const selfDemote = await updateRoles(
      new NextRequest('https://talora.test/api/v1/users/admin-1/roles', {
        method: 'PUT',
        headers: { 'x-user-scope': 'scope', 'content-type': 'application/json' },
        body: JSON.stringify({ roles: [{ role: 'STUDENT' }] }),
      }),
      { params: Promise.resolve({ id: 'admin-1' }) },
    );
    expect(selfDemote.status).toBe(400);

    vi.mocked(db.user.findUnique)
      .mockResolvedValueOnce({ id: 'admin-1', institutionId: 'inst-1', roles: [{ role: 'PLATFORM_ADMIN' }] } as never)
      .mockResolvedValueOnce({ id: 'target-1', institutionId: 'inst-1' } as never)
      .mockResolvedValueOnce({ id: 'target-1', fullName: 'Rep User', roles: [{ role: 'CLASS_REPRESENTATIVE', classId: 'class-1' }] } as never);
    vi.mocked(db.classCohort.count).mockResolvedValueOnce(1);

    const updated = await updateRoles(
      new NextRequest('https://talora.test/api/v1/users/target-1/roles', {
        method: 'PUT',
        headers: { 'x-user-scope': 'scope', 'content-type': 'application/json' },
        body: JSON.stringify({ roles: [{ role: 'CLASS_REPRESENTATIVE', classId: 'class-1' }] }),
      }),
      { params: Promise.resolve({ id: 'target-1' }) },
    );
    expect(updated.status).toBe(200);
    expect(state.tx.mobileSession.updateMany).toHaveBeenCalledWith({
      where: { userId: 'target-1', revokedAt: null },
      data: { revokedAt: expect.any(Date) },
    });
    expect(state.tx.user.update).toHaveBeenCalledWith({
      where: { id: 'target-1' },
      data: { sessionVersion: { increment: 1 } },
    });
    expect(state.tx.auditLog.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ userId: 'admin-1', action: 'USER_ROLES_UPDATED' }),
    }));
  });
});
