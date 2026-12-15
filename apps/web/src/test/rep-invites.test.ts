import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  tx: {
    classRepInvite: {
      create: vi.fn(),
      updateMany: vi.fn(),
    },
    userRole: {
      findMany: vi.fn(),
      create: vi.fn(),
    },
    auditLog: {
      create: vi.fn(),
    },
  },
}));

vi.mock('@talora/database', () => ({
  db: {
    user: { findUnique: vi.fn() },
    classCohort: { findMany: vi.fn(), findFirst: vi.fn() },
    classRepInvite: {
      findMany: vi.fn(),
      findFirst: vi.fn(),
      findUnique: vi.fn(),
    },
    $transaction: vi.fn(async (cb: (tx: typeof state.tx) => Promise<unknown>) => cb(state.tx)),
  },
}));

vi.mock('@/lib/authorization', () => ({
  loadCurrentScope: vi.fn(),
  UnauthorizedError: class UnauthorizedError extends Error {},
}));

vi.mock('@/lib/rateLimit', () => ({
  rateLimit: vi.fn(),
}));

import { db } from '@talora/database';
import { loadCurrentScope, UnauthorizedError } from '@/lib/authorization';
import { rateLimit } from '@/lib/rateLimit';
import { hashOtp } from '@/lib/otp';
import {
  createRepInviteToken,
  deriveRepInviteStatus,
  hashRepInviteToken,
  safeRedirectPath,
} from '@/lib/rep-invites';
import { GET as listAdminInvites, POST as createAdminInvite } from '@/app/api/v1/admin/rep-invites/route';
import { DELETE as revokeAdminInvite } from '@/app/api/v1/admin/rep-invites/[id]/route';
import { POST as previewInvite } from '@/app/api/v1/rep-invites/preview/route';
import { POST as claimInvite } from '@/app/api/v1/rep-invites/claim/route';

const ORIGINAL_SECRET = process.env.JWT_SECRET;
const ORIGINAL_APP_URL = process.env.NEXT_PUBLIC_APP_URL;

describe('Rep invite links domain, security, and concurrency', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.JWT_SECRET = 'synthetic-test-secret-with-at-least-32-chars';
    process.env.NEXT_PUBLIC_APP_URL = 'https://talora.test';
    vi.mocked(rateLimit).mockResolvedValue({
      success: true,
      limit: 20,
      remaining: 19,
      reset: Date.now() + 60_000,
    });
    vi.mocked(loadCurrentScope).mockResolvedValue({
      userId: 'admin-1',
      sessionVersion: 1,
      roles: [{ role: 'PLATFORM_ADMIN' }],
    } as never);
  });

  afterEach(() => {
    process.env.JWT_SECRET = ORIGINAL_SECRET;
    process.env.NEXT_PUBLIC_APP_URL = ORIGINAL_APP_URL;
  });

  it('validates safe same-origin redirect paths and rejects open redirects', () => {
    expect(safeRedirectPath('/invite/rep/abc123')).toBe('/invite/rep/abc123');
    expect(safeRedirectPath('/class-rep?tab=groups')).toBe('/class-rep?tab=groups');
    expect(safeRedirectPath('https://evil.example.com/invite')).toBeNull();
    expect(safeRedirectPath('//evil.example.com/invite')).toBeNull();
    expect(safeRedirectPath('/\\evil.example.com')).toBeNull();
    expect(safeRedirectPath('javascript:alert(1)')).toBeNull();
    expect(safeRedirectPath('/invite\r\nSet-Cookie: a=1')).toBeNull();
    expect(safeRedirectPath('')).toBeNull();
    expect(safeRedirectPath(null)).toBeNull();
  });

  it('hashes invite tokens with domain separation and rejects weak secrets', () => {
    const rawToken = createRepInviteToken();
    expect(rawToken.length).toBeGreaterThanOrEqual(32);

    const hashA = hashRepInviteToken(rawToken);
    const hashB = hashRepInviteToken(`  ${rawToken}  `);
    expect(hashA).toBe(hashB);
    expect(hashA).not.toBe(rawToken);
    expect(hashA).not.toBe(hashOtp(rawToken));

    process.env.JWT_SECRET = 'too-short';
    expect(() => hashRepInviteToken(rawToken)).toThrow('JWT_SECRET');
  });

  it('derives invite statuses accurately', () => {
    const now = new Date('2027-01-10T12:00:00Z');
    expect(deriveRepInviteStatus({ claimedAt: now, revokedAt: null, expiresAt: new Date('2027-01-12T12:00:00Z') }, now)).toBe('CLAIMED');
    expect(deriveRepInviteStatus({ claimedAt: null, revokedAt: now, expiresAt: new Date('2027-01-12T12:00:00Z') }, now)).toBe('REVOKED');
    expect(deriveRepInviteStatus({ claimedAt: null, revokedAt: null, expiresAt: new Date('2027-01-10T12:00:00Z') }, now)).toBe('EXPIRED');
    expect(deriveRepInviteStatus({ claimedAt: null, revokedAt: null, expiresAt: new Date('2027-01-12T12:00:00Z') }, now)).toBe('ACTIVE');
  });

  it('enforces admin-only creation, institution isolation, hashed persistence, and audit redaction', async () => {
    vi.mocked(loadCurrentScope).mockResolvedValueOnce({
      userId: 'student-1',
      sessionVersion: 1,
      roles: [{ role: 'STUDENT' }, { role: 'CLASS_REPRESENTATIVE', classId: 'class-1' }],
    } as never);

    const forbidden = await createAdminInvite(
      new Request('https://talora.test/api/v1/admin/rep-invites', {
        method: 'POST',
        headers: { 'x-user-scope': 'scope', 'content-type': 'application/json' },
        body: JSON.stringify({ classId: 'class-1' }),
      }),
    );
    expect(forbidden.status).toBe(403);

    vi.mocked(db.user.findUnique).mockResolvedValueOnce({ institutionId: 'inst-1' } as never);
    vi.mocked(db.classCohort.findFirst).mockResolvedValueOnce(null);

    const crossInstitution = await createAdminInvite(
      new Request('https://talora.test/api/v1/admin/rep-invites', {
        method: 'POST',
        headers: { 'x-user-scope': 'scope', 'content-type': 'application/json' },
        body: JSON.stringify({ classId: 'foreign-class-99' }),
      }),
    );
    expect(crossInstitution.status).toBe(404);

    vi.mocked(db.user.findUnique).mockResolvedValueOnce({ institutionId: 'inst-1' } as never);
    vi.mocked(db.classCohort.findFirst).mockResolvedValueOnce({
      id: 'class-1',
      name: 'BSSE-2',
      year: 2027,
    } as never);
    state.tx.classRepInvite.create.mockResolvedValueOnce({
      id: 'inv-1',
      classId: 'class-1',
      note: 'BSSE Y2 rep',
      expiresAt: new Date('2027-01-13T12:00:00Z'),
      createdAt: new Date('2027-01-10T12:00:00Z'),
    });

    const created = await createAdminInvite(
      new Request('https://talora.test/api/v1/admin/rep-invites', {
        method: 'POST',
        headers: { 'x-user-scope': 'scope', 'content-type': 'application/json' },
        body: JSON.stringify({ classId: 'class-1', expiresInHours: 72, note: 'BSSE Y2 rep' }),
      }),
    );
    expect(created.status).toBe(201);
    const createdPayload = await created.json();
    expect(createdPayload.data.inviteUrl).toMatch(/^https:\/\/talora\.test\/invite\/rep\/.+/);
    const rawToken = createdPayload.data.inviteUrl.split('/invite/rep/')[1];

    const createCall = state.tx.classRepInvite.create.mock.calls[0]?.[0];
    expect(createCall.data.tokenHash).toBe(hashRepInviteToken(decodeURIComponent(rawToken)));
    expect(createCall.data.tokenHash).not.toBe(rawToken);

    const auditCall = state.tx.auditLog.create.mock.calls[0]?.[0];
    expect(auditCall.data.action).toBe('REP_INVITE_CREATED');
    expect(auditCall.data.details).not.toContain(decodeURIComponent(rawToken));
    expect(auditCall.data.details).not.toContain(createCall.data.tokenHash);
  });

  it('lists invites without exposing token hashes and revokes active invites safely', async () => {
    vi.mocked(db.user.findUnique).mockResolvedValueOnce({ institutionId: 'inst-1' } as never);
    vi.mocked(db.classCohort.findMany).mockResolvedValueOnce([
      { id: 'class-1', name: 'BSSE-2', year: 2027, studyYear: 2 },
    ] as never);
    vi.mocked(db.classRepInvite.findMany).mockResolvedValueOnce([
      {
        id: 'inv-1',
        classId: 'class-1',
        note: 'BSSE rep',
        expiresAt: new Date(Date.now() + 3600_000),
        claimedAt: null,
        revokedAt: null,
        createdAt: new Date(),
        class: { id: 'class-1', name: 'BSSE-2', year: 2027 },
        createdBy: { id: 'admin-1', fullName: 'Platform Admin' },
        claimedBy: null,
      },
    ] as never);

    const listRes = await listAdminInvites(
      new Request('https://talora.test/api/v1/admin/rep-invites', {
        headers: { 'x-user-scope': 'scope' },
      }),
    );
    expect(listRes.status).toBe(200);
    const listBody = await listRes.json();
    expect(listBody.data[0].status).toBe('ACTIVE');
    expect(listBody.data[0]).not.toHaveProperty('tokenHash');

    // Revoke blocks already claimed invite
    vi.mocked(db.user.findUnique).mockResolvedValueOnce({ institutionId: 'inst-1' } as never);
    vi.mocked(db.classRepInvite.findFirst).mockResolvedValueOnce({
      id: 'inv-claimed',
      classId: 'class-1',
      claimedAt: new Date(),
      revokedAt: null,
    } as never);
    const conflictRes = await revokeAdminInvite(
      new Request('https://talora.test/api/v1/admin/rep-invites/inv-claimed', {
        method: 'DELETE',
        headers: { 'x-user-scope': 'scope' },
      }),
      { params: Promise.resolve({ id: 'inv-claimed' }) },
    );
    expect(conflictRes.status).toBe(409);

    // Revoke active invite succeeds
    vi.mocked(db.user.findUnique).mockResolvedValueOnce({ institutionId: 'inst-1' } as never);
    vi.mocked(db.classRepInvite.findFirst).mockResolvedValueOnce({
      id: 'inv-1',
      classId: 'class-1',
      claimedAt: null,
      revokedAt: null,
    } as never);
    state.tx.classRepInvite.updateMany.mockResolvedValueOnce({ count: 1 });
    const revokeRes = await revokeAdminInvite(
      new Request('https://talora.test/api/v1/admin/rep-invites/inv-1', {
        method: 'DELETE',
        headers: { 'x-user-scope': 'scope' },
      }),
      { params: Promise.resolve({ id: 'inv-1' }) },
    );
    expect(revokeRes.status).toBe(200);
    expect(state.tx.auditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ action: 'REP_INVITE_REVOKED' }),
      }),
    );
  });

  it('rate-limits public preview and returns normalized 404 for inactive tokens without PII', async () => {
    vi.mocked(rateLimit).mockResolvedValueOnce({
      success: false,
      limit: 20,
      remaining: 0,
      reset: Date.now() + 60_000,
    });
    const throttled = await previewInvite(
      new Request('https://talora.test/api/v1/rep-invites/preview', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.5' },
        body: JSON.stringify({ token: 'a'.repeat(32) }),
      }),
    );
    expect(throttled.status).toBe(429);

    vi.mocked(db.classRepInvite.findUnique).mockResolvedValueOnce({
      id: 'inv-expired',
      expiresAt: new Date(Date.now() - 10_000),
      claimedAt: null,
      revokedAt: null,
      institution: { name: 'Synthetic University' },
      class: { id: 'class-1', name: 'BSSE-2', year: 2027 },
    } as never);

    const expiredRes = await previewInvite(
      new Request('https://talora.test/api/v1/rep-invites/preview', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ token: 'b'.repeat(32) }),
      }),
    );
    expect(expiredRes.status).toBe(404);

    vi.mocked(db.classRepInvite.findUnique).mockResolvedValueOnce({
      id: 'inv-active',
      expiresAt: new Date(Date.now() + 3600_000),
      claimedAt: null,
      revokedAt: null,
      institution: { name: 'Synthetic University' },
      class: { id: 'class-1', name: 'BSSE-2', year: 2027 },
    } as never);

    const activeRes = await previewInvite(
      new Request('https://talora.test/api/v1/rep-invites/preview', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ token: 'c'.repeat(32) }),
      }),
    );
    expect(activeRes.status).toBe(200);
    const activeBody = await activeRes.json();
    expect(activeBody.data).toEqual(
      expect.objectContaining({
        institutionName: 'Synthetic University',
        classId: 'class-1',
        className: 'BSSE-2',
        classYear: 2027,
      }),
    );
    expect(activeBody.data).not.toHaveProperty('note');
    expect(activeBody.data).not.toHaveProperty('createdByName');
  });

  it('rejects unauthenticated, cross-institution, or unverified claims without burning the invite', async () => {
    vi.mocked(loadCurrentScope).mockRejectedValueOnce(new UnauthorizedError('Invalid session'));
    const unauth = await claimInvite(
      new Request('https://talora.test/api/v1/rep-invites/claim', {
        method: 'POST',
        headers: { 'x-user-scope': 'bad', 'content-type': 'application/json' },
        body: JSON.stringify({ token: 'd'.repeat(32) }),
      }),
    );
    expect(unauth.status).toBe(401);

    const rawToken = createRepInviteToken();
    const activeInvite = {
      id: 'inv-1',
      institutionId: 'inst-1',
      classId: 'class-1',
      expiresAt: new Date(Date.now() + 3600_000),
      claimedAt: null,
      revokedAt: null,
      class: { id: 'class-1', name: 'BSSE-2', year: 2027 },
    };

    // Cross-institution user -> 403, does NOT consume invite
    vi.mocked(loadCurrentScope).mockResolvedValueOnce({
      userId: 'foreign-user',
      sessionVersion: 1,
      roles: [{ role: 'STUDENT' }],
    } as never);
    vi.mocked(db.classRepInvite.findUnique).mockResolvedValueOnce(activeInvite as never);
    vi.mocked(db.user.findUnique).mockResolvedValueOnce({
      id: 'foreign-user',
      institutionId: 'inst-foreign',
      isActive: true,
      phoneVerifiedAt: new Date(),
      schoolEmailVerifiedAt: new Date(),
      roles: [{ role: 'STUDENT', classId: null }],
    } as never);

    const crossInstRes = await claimInvite(
      new Request('https://talora.test/api/v1/rep-invites/claim', {
        method: 'POST',
        headers: { 'x-user-scope': 'scope', 'content-type': 'application/json' },
        body: JSON.stringify({ token: rawToken }),
      }),
    );
    expect(crossInstRes.status).toBe(403);
    expect(state.tx.classRepInvite.updateMany).not.toHaveBeenCalled();

    // Missing school webmail verification -> 403 VERIFICATION_REQUIRED, does NOT consume invite
    vi.mocked(loadCurrentScope).mockResolvedValueOnce({
      userId: 'student-unverified',
      sessionVersion: 1,
      roles: [{ role: 'STUDENT' }],
    } as never);
    vi.mocked(db.classRepInvite.findUnique).mockResolvedValueOnce(activeInvite as never);
    vi.mocked(db.user.findUnique).mockResolvedValueOnce({
      id: 'student-unverified',
      institutionId: 'inst-1',
      isActive: true,
      phoneVerifiedAt: new Date(),
      schoolEmailVerifiedAt: null,
      roles: [{ role: 'STUDENT', classId: null }],
    } as never);

    const unverifiedRes = await claimInvite(
      new Request('https://talora.test/api/v1/rep-invites/claim', {
        method: 'POST',
        headers: { 'x-user-scope': 'scope', 'content-type': 'application/json' },
        body: JSON.stringify({ token: rawToken }),
      }),
    );
    expect(unverifiedRes.status).toBe(403);
    const unverifiedBody = await unverifiedRes.json();
    expect(unverifiedBody.code).toBe('VERIFICATION_REQUIRED');
    expect(unverifiedBody.missing).toEqual({ phone: false, schoolEmail: true });
    expect(state.tx.classRepInvite.updateMany).not.toHaveBeenCalled();
  });

  it('atomically grants STUDENT + class-scoped CLASS_REPRESENTATIVE and rejects concurrent second claim', async () => {
    const rawToken = createRepInviteToken();
    const activeInvite = {
      id: 'inv-1',
      institutionId: 'inst-1',
      classId: 'class-bsse-2',
      expiresAt: new Date(Date.now() + 3600_000),
      claimedAt: null,
      revokedAt: null,
      class: { id: 'class-bsse-2', name: 'BSSE-2', year: 2027 },
    };

    vi.mocked(loadCurrentScope).mockResolvedValueOnce({
      userId: 'student-verified',
      sessionVersion: 1,
      roles: [],
    } as never);
    vi.mocked(db.classRepInvite.findUnique).mockResolvedValueOnce(activeInvite as never);
    vi.mocked(db.user.findUnique).mockResolvedValueOnce({
      id: 'student-verified',
      institutionId: 'inst-1',
      isActive: true,
      phoneVerifiedAt: new Date(),
      schoolEmailVerifiedAt: new Date(),
      roles: [],
    } as never);
    state.tx.classRepInvite.updateMany.mockResolvedValueOnce({ count: 1 });
    state.tx.userRole.findMany.mockResolvedValueOnce([]);

    const okRes = await claimInvite(
      new Request('https://talora.test/api/v1/rep-invites/claim', {
        method: 'POST',
        headers: { 'x-user-scope': 'scope', 'content-type': 'application/json' },
        body: JSON.stringify({ token: rawToken }),
      }),
    );
    expect(okRes.status).toBe(200);
    const okBody = await okRes.json();
    expect(okBody).toEqual({
      success: true,
      classId: 'class-bsse-2',
      className: 'BSSE-2',
      redirectTo: '/class-rep',
    });

    expect(state.tx.userRole.create).toHaveBeenCalledTimes(2);
    expect(state.tx.userRole.create).toHaveBeenCalledWith({
      data: { userId: 'student-verified', role: 'STUDENT', classId: null },
    });
    expect(state.tx.userRole.create).toHaveBeenCalledWith({
      data: { userId: 'student-verified', role: 'CLASS_REPRESENTATIVE', classId: 'class-bsse-2' },
    });
    const claimAudit = state.tx.auditLog.create.mock.calls[0]?.[0];
    expect(claimAudit.data.action).toBe('REP_INVITE_CLAIMED');
    expect(claimAudit.data.details).not.toContain(rawToken);

    // Concurrent second attempt loses race when atomic updateMany matches 0 rows
    vi.mocked(loadCurrentScope).mockResolvedValueOnce({
      userId: 'student-2',
      sessionVersion: 1,
      roles: [{ role: 'STUDENT' }],
    } as never);
    vi.mocked(db.classRepInvite.findUnique).mockResolvedValueOnce(activeInvite as never);
    vi.mocked(db.user.findUnique).mockResolvedValueOnce({
      id: 'student-2',
      institutionId: 'inst-1',
      isActive: true,
      phoneVerifiedAt: new Date(),
      schoolEmailVerifiedAt: new Date(),
      roles: [{ role: 'STUDENT', classId: null }],
    } as never);
    state.tx.classRepInvite.updateMany.mockResolvedValueOnce({ count: 0 });

    const raceRes = await claimInvite(
      new Request('https://talora.test/api/v1/rep-invites/claim', {
        method: 'POST',
        headers: { 'x-user-scope': 'scope', 'content-type': 'application/json' },
        body: JSON.stringify({ token: rawToken }),
      }),
    );
    expect(raceRes.status).toBe(409);
    const raceBody = await raceRes.json();
    expect(raceBody.code).toBe('INVITE_UNAVAILABLE');
  });
});
