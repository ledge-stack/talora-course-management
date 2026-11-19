import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-jwt-secret-must-be-at-least-32-chars';

import { PATCH } from '../app/api/v1/users/[id]/route';
import { POST as CHANGE_EMAIL } from '../app/api/v1/auth/change-email/route';
import { POST as VERIFY_EMAIL_CHANGE } from '../app/api/v1/auth/verify-email-change/route';
import { db } from '@talora/database';
import { loadCurrentScope } from '@/lib/authorization';
import { rateLimit } from '@/lib/rateLimit';
import { hashOtp } from '@/lib/otp';
import { sendEmail } from '@/lib/email';

vi.mock('@talora/database', () => ({
  db: {
    user: { findUnique: vi.fn(), findFirst: vi.fn(), update: vi.fn() },
    pendingEmailChange: { findUnique: vi.fn(), upsert: vi.fn(), deleteMany: vi.fn() },
    mobileSession: { updateMany: vi.fn() },
    auditLog: { create: vi.fn() },
    $transaction: vi.fn(),
  },
}));

vi.mock('@/lib/authorization', () => ({
  loadCurrentScope: vi.fn(),
  UnauthorizedError: class UnauthorizedError extends Error {},
}));

vi.mock('@/lib/rateLimit', () => ({
  rateLimit: vi.fn(),
}));

vi.mock('@/lib/email', () => ({
  sendEmail: vi.fn(),
  escapeHtml: (value: string) => value,
}));

const patchRequest = (body: unknown, id = 'user-1') =>
  new NextRequest(`https://talora.test/api/v1/users/${id}`, {
    method: 'PATCH',
    headers: { 'x-user-scope': 'scope-1', 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });

const postJson = (url: string, body: unknown, scopeHeader: string | null = 'scope-1') =>
  new NextRequest(url, {
    method: 'POST',
    headers: {
      ...(scopeHeader ? { 'x-user-scope': scopeHeader } : {}),
      'content-type': 'application/json',
    },
    body: JSON.stringify(body),
  });

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(loadCurrentScope).mockResolvedValue({ userId: 'user-1' } as never);
  vi.mocked(rateLimit).mockResolvedValue({ success: true, limit: 10, remaining: 9, reset: Date.now() + 60_000 });
  vi.mocked(sendEmail).mockResolvedValue({ success: true } as never);
  vi.mocked(db.$transaction).mockImplementation(async (arg: unknown) => {
    if (Array.isArray(arg)) return Promise.all(arg);
    if (typeof arg === 'function') return arg(db);
    return undefined;
  });
});

describe('PATCH /api/v1/users/[id] email protection', () => {
  it('does not let a platform administrator bypass email verification', async () => {
    vi.mocked(loadCurrentScope).mockResolvedValue({ userId: 'admin-1' } as never);
    vi.mocked(db.user.findUnique)
      .mockResolvedValueOnce({
        id: 'admin-1',
        institutionId: 'institution-1',
        roles: [{ role: 'PLATFORM_ADMIN' }],
      } as never)
      .mockResolvedValueOnce({
        id: 'user-1',
        institutionId: 'institution-1',
        email: 'old@synthetic.example.test',
        studentNumber: '220010001',
        registrationNumber: '22/U/1001/PS',
      } as never);

    const response = await PATCH(
      patchRequest({ email: 'new@synthetic.example.test' }),
      { params: Promise.resolve({ id: 'user-1' }) },
    );

    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ code: 'EMAIL_CHANGE_REQUIRES_VERIFICATION' });
    expect(db.user.update).not.toHaveBeenCalled();
  });

  it('blocks self-service email edits via PATCH and does not pass email to db.user.update on profile updates', async () => {
    vi.mocked(db.user.findUnique)
      .mockResolvedValueOnce({
        id: 'user-1',
        institutionId: 'institution-1',
        roles: [{ role: 'STUDENT' }],
      } as never)
      .mockResolvedValueOnce({
        id: 'user-1',
        institutionId: 'institution-1',
        email: 'old@synthetic.example.test',
        studentNumber: '220010001',
        registrationNumber: '22/U/1001/PS',
      } as never);

    const blocked = await PATCH(
      patchRequest({ email: 'attacker@synthetic.example.test', fullName: 'Changed Name' }),
      { params: Promise.resolve({ id: 'user-1' }) },
    );
    expect(blocked.status).toBe(409);
    expect(db.user.update).not.toHaveBeenCalled();

    vi.mocked(db.user.findUnique)
      .mockResolvedValueOnce({
        id: 'user-1',
        institutionId: 'institution-1',
        roles: [{ role: 'STUDENT' }],
      } as never)
      .mockResolvedValueOnce({
        id: 'user-1',
        institutionId: 'institution-1',
        email: 'old@synthetic.example.test',
        studentNumber: '220010001',
        registrationNumber: '22/U/1001/PS',
      } as never);
    vi.mocked(db.user.update).mockResolvedValueOnce({ id: 'user-1', fullName: 'Updated Student' } as never);

    const allowed = await PATCH(
      patchRequest({ email: ' OLD@SYNTHETIC.EXAMPLE.TEST ', fullName: 'Updated Student' }),
      { params: Promise.resolve({ id: 'user-1' }) },
    );
    expect(allowed.status).toBe(200);
    const updateCall = vi.mocked(db.user.update).mock.calls[0]?.[0];
    expect(updateCall?.data).not.toHaveProperty('email');
    expect(updateCall?.data).not.toHaveProperty('isEmailVerified');
  });
});

describe('POST /api/v1/auth/change-email', () => {
  it('requires authentication and valid email format', async () => {
    const unauth = await CHANGE_EMAIL(postJson('https://talora.test/api/v1/auth/change-email', { email: 'a@b.com' }, null));
    expect(unauth.status).toBe(401);

    const bad = await CHANGE_EMAIL(postJson('https://talora.test/api/v1/auth/change-email', { email: 'not-an-email' }));
    expect(bad.status).toBe(400);
  });

  it('returns alreadyCurrent when requesting the current email address', async () => {
    vi.mocked(db.user.findUnique).mockResolvedValueOnce({
      id: 'user-1',
      email: 'current@synthetic.example.test',
      fullName: 'Synthetic Student',
    } as never);

    const res = await CHANGE_EMAIL(postJson('https://talora.test/api/v1/auth/change-email', {
      email: ' CURRENT@SYNTHETIC.EXAMPLE.TEST ',
    }));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ success: true, alreadyCurrent: true });
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it('rejects emails already used or pending on another account with 409', async () => {
    vi.mocked(db.user.findUnique).mockResolvedValueOnce({
      id: 'user-1',
      email: 'current@synthetic.example.test',
      fullName: 'Synthetic Student',
    } as never);
    vi.mocked(db.user.findFirst).mockResolvedValueOnce({ id: 'user-2' } as never);

    const res = await CHANGE_EMAIL(postJson('https://talora.test/api/v1/auth/change-email', {
      email: 'taken@synthetic.example.test',
    }));
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: 'EMAIL_UNAVAILABLE' });
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it('stores pending email change without changing current User.email until verified', async () => {
    vi.mocked(db.user.findUnique).mockResolvedValueOnce({
      id: 'user-1',
      email: 'old@synthetic.example.test',
      fullName: 'Synthetic Student',
    } as never);
    vi.mocked(db.user.findFirst).mockResolvedValueOnce(null);
    vi.mocked(db.pendingEmailChange.upsert).mockResolvedValueOnce({} as never);
    vi.mocked(db.auditLog.create).mockResolvedValueOnce({} as never);

    const res = await CHANGE_EMAIL(postJson('https://talora.test/api/v1/auth/change-email', {
      email: 'new@synthetic.example.test',
    }));
    expect(res.status).toBe(200);
    expect(db.user.update).not.toHaveBeenCalled();
    expect(db.pendingEmailChange.upsert).toHaveBeenCalledWith(expect.objectContaining({
      where: { userId: 'user-1' },
      create: expect.objectContaining({ email: 'new@synthetic.example.test' }),
    }));
    expect(sendEmail).toHaveBeenCalledWith(expect.objectContaining({
      to: 'new@synthetic.example.test',
    }));
  });

  it('rolls back pending email change and returns 503 if email delivery fails', async () => {
    vi.mocked(db.user.findUnique).mockResolvedValueOnce({
      id: 'user-1',
      email: 'old@synthetic.example.test',
      fullName: 'Synthetic Student',
    } as never);
    vi.mocked(db.user.findFirst).mockResolvedValueOnce(null);
    vi.mocked(db.pendingEmailChange.upsert).mockResolvedValueOnce({} as never);
    vi.mocked(db.auditLog.create).mockResolvedValueOnce({} as never);
    vi.mocked(sendEmail).mockResolvedValueOnce({ success: false } as never);

    const res = await CHANGE_EMAIL(postJson('https://talora.test/api/v1/auth/change-email', {
      email: 'new@synthetic.example.test',
    }));
    expect(res.status).toBe(503);
    expect(db.pendingEmailChange.deleteMany).toHaveBeenCalledWith({
      where: { userId: 'user-1', email: 'new@synthetic.example.test' },
    });
  });

  it('enforces rate limits with 429', async () => {
    vi.mocked(rateLimit).mockResolvedValueOnce({ success: false, limit: 10, remaining: 0, reset: Date.now() + 60_000 });
    const res = await CHANGE_EMAIL(postJson('https://talora.test/api/v1/auth/change-email', {
      email: 'new@synthetic.example.test',
    }));
    expect(res.status).toBe(429);
  });
});

describe('POST /api/v1/auth/verify-email-change', () => {
  it('rejects malformed or invalid codes without updating email', async () => {
    const malformed = await VERIFY_EMAIL_CHANGE(postJson('https://talora.test/api/v1/auth/verify-email-change', { otp: 'abc' }));
    expect(malformed.status).toBe(400);

    vi.mocked(db.user.findUnique).mockResolvedValueOnce({
      id: 'user-1',
      email: 'old@synthetic.example.test',
      fullName: 'Synthetic Student',
    } as never);
    vi.mocked(db.pendingEmailChange.findUnique).mockResolvedValueOnce({
      userId: 'user-1',
      email: 'new@synthetic.example.test',
      verificationToken: hashOtp('654321'),
      expiresAt: new Date(Date.now() + 60_000),
    } as never);

    const wrong = await VERIFY_EMAIL_CHANGE(postJson('https://talora.test/api/v1/auth/verify-email-change', { otp: '111111' }));
    expect(wrong.status).toBe(400);
    expect(await wrong.json()).toMatchObject({ code: 'INVALID_OR_EXPIRED_CODE' });
    expect(db.user.update).not.toHaveBeenCalled();
  });

  it('updates email, revokes web and mobile sessions, and notifies previous address on valid OTP', async () => {
    const hashed = hashOtp('482910');
    vi.mocked(db.user.findUnique).mockResolvedValueOnce({
      id: 'user-1',
      email: 'old@synthetic.example.test',
      fullName: 'Synthetic Student',
    } as never);
    vi.mocked(db.pendingEmailChange.findUnique).mockResolvedValueOnce({
      userId: 'user-1',
      email: 'new@synthetic.example.test',
      verificationToken: hashed,
      expiresAt: new Date(Date.now() + 10 * 60_000),
    } as never);
    vi.mocked(db.pendingEmailChange.deleteMany).mockResolvedValueOnce({ count: 1 } as never);
    vi.mocked(db.user.update).mockResolvedValueOnce({ id: 'user-1' } as never);
    vi.mocked(db.mobileSession.updateMany).mockResolvedValueOnce({ count: 1 } as never);
    vi.mocked(db.auditLog.create).mockResolvedValueOnce({} as never);

    const res = await VERIFY_EMAIL_CHANGE(postJson('https://talora.test/api/v1/auth/verify-email-change', { otp: '482910' }));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ success: true, notificationSent: true });
    expect(db.user.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'user-1' },
      data: expect.objectContaining({
        email: 'new@synthetic.example.test',
        isEmailVerified: true,
        sessionVersion: { increment: 1 },
      }),
    }));
    expect(db.mobileSession.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { userId: 'user-1', revokedAt: null },
    }));
    expect(sendEmail).toHaveBeenCalledWith(expect.objectContaining({
      to: 'old@synthetic.example.test',
    }));
    expect(res.cookies.get('talora_token')?.value ?? '').toBe('');
  });
});
