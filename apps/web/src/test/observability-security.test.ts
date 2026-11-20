import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import {
  isValidRequestId,
  logRequestEnd,
  logRequestStart,
  redactSensitiveString,
  redactSensitiveValue,
  resolveRequestId,
} from '@talora/observability';
import { buildSecurityHeaders } from '../lib/security-headers.mjs';

const mockRateLimit = vi.hoisted(() => vi.fn());
const mockLoadCurrentScope = vi.hoisted(() => vi.fn());
const mockCanManageOffering = vi.hoisted(() => vi.fn());
const mockVerifyPassword = vi.hoisted(() => vi.fn());
const mockHashPassword = vi.hoisted(() => vi.fn());
const mockCommitImportEnrollment = vi.hoisted(() => vi.fn());

const mockDb = vi.hoisted(() => ({
  $transaction: vi.fn(),
  courseOffering: { findUnique: vi.fn() },
  institution: { findUnique: vi.fn() },
  user: { findUnique: vi.fn(), findFirst: vi.fn(), findMany: vi.fn(), update: vi.fn() },
  enrollment: { findUnique: vi.fn() },
  mobileSession: { updateMany: vi.fn() },
  auditLog: { create: vi.fn() },
}));

vi.mock('@talora/database', () => ({ db: mockDb }));

vi.mock('@talora/auth', () => ({
  verifyPassword: mockVerifyPassword,
  hashPassword: mockHashPassword,
}));

vi.mock('@/lib/authorization', () => ({
  loadCurrentScope: mockLoadCurrentScope,
  canManageOffering: mockCanManageOffering,
  UnauthorizedError: class extends Error {},
}));

vi.mock('@/lib/rateLimit', () => ({
  rateLimit: mockRateLimit,
}));

vi.mock('@/lib/roster-import-enrollment', () => ({
  commitImportEnrollment: mockCommitImportEnrollment,
  ImportEnrollmentConflict: class extends Error {},
}));

vi.mock('@/lib/group-membership', () => ({
  createOrJoinImportedGroup: vi.fn(),
  addGroupMember: vi.fn(),
  transferGroupMember: vi.fn(),
  ImportedGroupConflict: class extends Error {},
}));

import { middleware } from '../middleware';
import { GET as exportRoster } from '../app/api/v1/offerings/[id]/export/route';
import { GET as exportGroups } from '../app/api/v1/offerings/[id]/groups/export/route';
import { POST as executeImport } from '../app/api/v1/roster-import/execute/route';
import { PUT as changePassword } from '../app/api/v1/auth/change-password/route';
import { GET as listUsers } from '../app/api/v1/users/route';

beforeEach(() => {
  vi.resetAllMocks();
  mockLoadCurrentScope.mockResolvedValue({
    userId: 'user-rep-1',
    institutionId: 'inst-1',
    roles: [{ role: 'CLASS_REPRESENTATIVE', classId: 'class-1' }],
  });
  mockCanManageOffering.mockResolvedValue(true);
  mockRateLimit.mockResolvedValue({
    success: true,
    limit: 5,
    remaining: 4,
    reset: Date.now() + 3_600_000,
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('@talora/observability', () => {
  it('validates and resolves request IDs safely', () => {
    expect(isValidRequestId('req_1234-abcd')).toBe(true);
    expect(isValidRequestId('bad\r\nid')).toBe(false);
    expect(isValidRequestId('a'.repeat(200))).toBe(false);

    expect(resolveRequestId(new Headers({ 'x-request-id': 'req-valid-001' }))).toBe('req-valid-001');
    const replaced = resolveRequestId({ get: () => 'invalid header\ninjection' });
    expect(replaced).not.toContain('invalid');
    expect(isValidRequestId(replaced)).toBe(true);
  });

  it('redacts sensitive fields, tokens, identifiers, credentials, and handles circular structures', () => {
    const raw = redactSensitiveString(
      'Bearer tok.abc.def postgres://syntheticuser:syntheticpass@db.example.test:5432/talora mail=student@synthetic.example.test tel=+256700123456 studentNumber=2500700011 reg=25/U/00011',
    );
    expect(raw).not.toContain('tok.abc.def');
    expect(raw).not.toContain('syntheticpass');
    expect(raw).not.toContain('student@synthetic.example.test');
    expect(raw).not.toContain('+256700123456');
    expect(raw).not.toContain('2500700011');
    expect(raw).not.toContain('25/U/00011');

    const payload: Record<string, unknown> = {
      action: 'TEST_AUDIT',
      password: 'SyntheticPassword123',
      studentNumber: '26/SYN/001',
      registrationNumber: '26/U/SYN/001',
      phoneNumber: '+256700123456',
      nested: {
        token: 'secret-token-value',
      },
    };
    payload.self = payload;

    const redacted = redactSensitiveValue(payload) as Record<string, unknown>;
    const serialized = JSON.stringify(redacted);
    expect(serialized).not.toContain('SyntheticPassword123');
    expect(serialized).not.toContain('26/SYN/001');
    expect(serialized).not.toContain('26/U/SYN/001');
    expect(serialized).not.toContain('+256700123456');
    expect(serialized).not.toContain('secret-token-value');
    expect(redacted.action).toBe('TEST_AUDIT');
  });

  it('logs API start/end without query strings', () => {
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    const rawPath = '/api/v1/users?token=secret-token-123&email=test@example.test';

    logRequestStart({ method: 'GET', path: rawPath, requestId: 'req-trace-1' });
    logRequestEnd({ method: 'GET', path: rawPath, status: 200, durationMs: 12, requestId: 'req-trace-1' });

    const logged = logSpy.mock.calls.map(c => c.join(' ')).join('\n');
    expect(logged).toContain('req-trace-1');
    expect(logged).toContain('/api/v1/users');
    expect(logged).not.toContain('secret-token-123');
    expect(logged).not.toContain('test@example.test');
  });
});

describe('middleware request ID propagation', () => {
  it('propagates valid x-request-id and replaces malformed ones without logging query strings', async () => {
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});

    const validReq = new NextRequest('http://localhost/api/v1/health?secretQuery=shouldNotLog', {
      headers: { 'x-request-id': 'trace-valid-999' },
    });
    const validRes = await middleware(validReq);
    expect(validRes.headers.get('x-request-id')).toBe('trace-valid-999');
    expect(validRes.headers.get('x-middleware-request-x-request-id')).toBe('trace-valid-999');

    const invalidReq = new NextRequest('http://localhost/api/v1/health', {
      headers: { 'x-request-id': 'bad$id$with$invalid$chars' },
    });
    const invalidRes = await middleware(invalidReq);
    const assigned = invalidRes.headers.get('x-request-id');
    expect(assigned).toBeTruthy();
    expect(assigned).not.toContain('$');
    expect(isValidRequestId(assigned)).toBe(true);

    const output = logSpy.mock.calls.map(c => c.join(' ')).join('\n');
    expect(output).toContain('trace-valid-999');
    expect(output).not.toContain('shouldNotLog');
  });
});

describe('security headers', () => {
  it('enforces hardened CSP and HSTS in production and allows unsafe-eval only in dev', () => {
    const prodHeaders = Object.fromEntries(buildSecurityHeaders(true).map(h => [h.key, h.value]));
    expect(prodHeaders['Content-Security-Policy']).toContain("frame-ancestors 'none'");
    expect(prodHeaders['Content-Security-Policy']).toContain("object-src 'none'");
    expect(prodHeaders['Content-Security-Policy']).toContain('https://*.r2.cloudflarestorage.com');
    expect(prodHeaders['Content-Security-Policy']).toContain('https://identitytoolkit.googleapis.com');
    expect(prodHeaders['Content-Security-Policy']).toContain('https://fonts.gstatic.com');
    expect(prodHeaders['Content-Security-Policy']).toContain('https://va.vercel-scripts.com');
    expect(prodHeaders['Content-Security-Policy']).not.toContain("'unsafe-eval'");
    expect(prodHeaders['Strict-Transport-Security']).toContain('max-age=63072000');
    expect(prodHeaders['X-Frame-Options']).toBe('DENY');
    expect(prodHeaders['X-Content-Type-Options']).toBe('nosniff');
    expect(prodHeaders['Referrer-Policy']).toBe('strict-origin-when-cross-origin');
    expect(prodHeaders['Permissions-Policy']).toBe('camera=(), microphone=(), geolocation=()');
    expect(prodHeaders['Cross-Origin-Opener-Policy']).toBe('same-origin-allow-popups');

    const devHeaders = Object.fromEntries(buildSecurityHeaders(false).map(h => [h.key, h.value]));
    expect(devHeaders['Content-Security-Policy']).toContain("'unsafe-eval'");
    expect(devHeaders['Strict-Transport-Security']).toBeUndefined();
  });
});

describe('API route rate limits, audit trails, and error masking', () => {
  it('returns 429 with Retry-After when offering export or group export exceeds rate limit', async () => {
    mockRateLimit.mockResolvedValue({
      success: false,
      limit: 5,
      remaining: 0,
      reset: Date.now() + 45_000,
    });

    const rosterRes = await exportRoster(
      new NextRequest('http://localhost/api/v1/offerings/off-1/export', { headers: { 'x-user-scope': 'synthetic' } }),
      { params: Promise.resolve({ id: 'off-1' }) },
    );
    expect(rosterRes.status).toBe(429);
    expect(Number(rosterRes.headers.get('Retry-After'))).toBeGreaterThanOrEqual(1);

    const groupsRes = await exportGroups(
      new NextRequest('http://localhost/api/v1/offerings/off-1/groups/export', { headers: { 'x-user-scope': 'synthetic' } }),
      { params: Promise.resolve({ id: 'off-1' }) },
    );
    expect(groupsRes.status).toBe(429);
    expect(Number(groupsRes.headers.get('Retry-After'))).toBeGreaterThanOrEqual(1);
  });

  it('rate-limits and audits roster import commits without storing student PII, while skipping both on dryRun', async () => {
    const buildImportReq = (dryRun: boolean) => {
      const csv = 'Name,Number,Email\nSynthetic Alice,26/SYN/777,alice.syn@example.test\n';
      const form = new FormData();
      form.append('file', new File([csv], 'roster.csv', { type: 'text/csv' }));
      form.append('offeringId', 'off-1');
      form.append('importType', 'COURSE_ENROLLMENT');
      form.append('structureType', 'FLAT');
      form.append('dryRun', String(dryRun));
      form.append('mapping', JSON.stringify({ 0: 'fullName', 1: 'studentNumber', 2: 'email' }));
      return new Request('http://localhost/api/v1/roster-import/execute', {
        method: 'POST',
        headers: { 'x-user-scope': 'synthetic' },
        body: form,
      });
    };

    mockDb.courseOffering.findUnique.mockResolvedValue({
      id: 'off-1',
      classId: 'class-1',
      class: { year: 2026 },
      term: { institutionId: 'inst-1' },
      enrollmentRequiresApproval: null,
      maxGroupSize: 5,
    });
    mockDb.institution.findUnique.mockResolvedValue({ enrollmentRequiresApproval: false });
    mockDb.user.findFirst.mockResolvedValue({ id: 'stu-1', registrationNumber: null, email: 'alice.syn@example.test' });
    mockDb.enrollment.findUnique.mockResolvedValue({ id: 'enr-1', status: 'ACTIVE' });
    mockCommitImportEnrollment.mockResolvedValue({ userId: 'stu-1', created: false });

    const dryRes = await executeImport(buildImportReq(true));
    expect(dryRes.status).toBe(200);
    expect(mockRateLimit).not.toHaveBeenCalled();
    expect(mockDb.auditLog.create).not.toHaveBeenCalled();

    const commitRes = await executeImport(buildImportReq(false));
    expect(commitRes.status).toBe(200);
    expect(mockRateLimit).toHaveBeenCalledTimes(1);
    expect(mockDb.auditLog.create).toHaveBeenCalledTimes(1);
    const auditArg = mockDb.auditLog.create.mock.calls[0][0];
    expect(auditArg.data.action).toBe('ROSTER_IMPORT_COMMITTED');
    expect(auditArg.data.details).not.toContain('alice.syn@example.test');
    expect(auditArg.data.details).not.toContain('26/SYN/777');
    expect(auditArg.data.details).not.toContain('Synthetic Alice');

    mockRateLimit.mockResolvedValueOnce({
      success: false,
      limit: 5,
      remaining: 0,
      reset: Date.now() + 30_000,
    });
    const throttledRes = await executeImport(buildImportReq(false));
    expect(throttledRes.status).toBe(429);
    expect(Number(throttledRes.headers.get('Retry-After'))).toBeGreaterThanOrEqual(1);
  });

  it('rate-limits password change and transactionally revokes mobile sessions plus writes AuditLog', async () => {
    mockRateLimit.mockResolvedValueOnce({
      success: false,
      limit: 5,
      remaining: 0,
      reset: Date.now() + 60_000,
    });
    const throttled = await changePassword(
      new NextRequest('http://localhost/api/v1/auth/change-password', {
        method: 'PUT',
        headers: { 'x-user-scope': 'synthetic', 'content-type': 'application/json' },
        body: JSON.stringify({ currentPassword: 'OldPass#123', newPassword: 'NewPass#1234' }),
      }),
    );
    expect(throttled.status).toBe(429);
    expect(Number(throttled.headers.get('Retry-After'))).toBeGreaterThanOrEqual(1);

    mockRateLimit.mockResolvedValueOnce({
      success: true,
      limit: 5,
      remaining: 4,
      reset: Date.now() + 60_000,
    });
    mockDb.user.findUnique.mockResolvedValue({ id: 'user-rep-1', passwordHash: 'hashed-old' });
    mockVerifyPassword.mockResolvedValue(true);
    mockHashPassword.mockResolvedValue('hashed-new');

    const tx = {
      user: { update: vi.fn() },
      mobileSession: { updateMany: vi.fn() },
      auditLog: { create: vi.fn() },
    };
    mockDb.$transaction.mockImplementation(async (fn: (client: typeof tx) => Promise<unknown>) => fn(tx));

    const okRes = await changePassword(
      new NextRequest('http://localhost/api/v1/auth/change-password', {
        method: 'PUT',
        headers: { 'x-user-scope': 'synthetic', 'content-type': 'application/json' },
        body: JSON.stringify({ currentPassword: 'OldPass#123', newPassword: 'NewPass#1234' }),
      }),
    );
    expect(okRes.status).toBe(200);
    expect(tx.user.update).toHaveBeenCalledWith({
      where: { id: 'user-rep-1' },
      data: { passwordHash: 'hashed-new', sessionVersion: { increment: 1 } },
    });
    expect(tx.mobileSession.updateMany).toHaveBeenCalledWith({
      where: { userId: 'user-rep-1', revokedAt: null },
      data: { revokedAt: expect.any(Date) },
    });
    expect(tx.auditLog.create).toHaveBeenCalledWith({
      data: { userId: 'user-rep-1', action: 'USER_PASSWORD_CHANGED', details: '{}' },
    });
  });

  it('masks internal errors and stack traces on GET /api/v1/users failures', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    mockLoadCurrentScope.mockResolvedValue({
      userId: 'admin-1',
      institutionId: 'inst-1',
      roles: [{ role: 'PLATFORM_ADMIN', classId: null }],
    });
    mockDb.user.findUnique.mockResolvedValue({ id: 'admin-1', institutionId: 'inst-1' });
    mockDb.user.findMany.mockRejectedValue(new Error('INTERNAL_PG_CONNECTION_DETAIL'));

    const res = await listUsers(
      new NextRequest('http://localhost/api/v1/users', {
        headers: { 'x-user-scope': 'synthetic' },
      }),
    );
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body).toEqual({ error: 'Unable to fetch users' });
    expect(JSON.stringify(body)).not.toContain('INTERNAL_PG_CONNECTION_DETAIL');
    expect(JSON.stringify(body)).not.toContain('stack');
  });
});
