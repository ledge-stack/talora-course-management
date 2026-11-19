import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@talora/database', () => ({
  db: {
    user: { findUnique: vi.fn() },
    mobileSession: { create: vi.fn() },
    auditLog: { create: vi.fn() },
  },
}));
vi.mock('@talora/auth', () => ({
  signJwt: vi.fn(),
  verifyPassword: vi.fn(),
}));
vi.mock('@/lib/rateLimit', () => ({
  rateLimit: vi.fn().mockResolvedValue({ success: true }),
}));

import { db } from '@talora/database';
import { signJwt, verifyPassword } from '@talora/auth';
import { POST } from '../app/api/v1/auth/login/route';

describe('mobile login session contract', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(verifyPassword).mockResolvedValue(true);
    vi.mocked(signJwt).mockResolvedValue('test.jwt.token');
    vi.mocked(db.user.findUnique).mockResolvedValue({
      id: 'student-1',
      email: 'student@example.edu',
      fullName: 'Sample Student',
      passwordHash: 'hash',
      isActive: true,
      sessionVersion: 2,
      roles: [{ role: 'STUDENT', classId: null }],
    } as never);
    vi.mocked(db.mobileSession.create).mockResolvedValue({
      id: 'mobile-session-1',
      expiresAt: new Date(Date.now() + 12 * 60 * 60 * 1000),
    } as never);
  });

  it('creates a short-lived revocable bearer session without setting a browser cookie', async () => {
    const request = new Request('https://talora.example/api/v1/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Talora-Client': 'mobile' },
      body: JSON.stringify({ email: 'student@example.edu', password: 'secret' }),
    });

    const response = await POST(request);
    const result = await response.json();

    expect(response.status).toBe(200);
    expect(response.headers.get('set-cookie')).toBeNull();
    expect(result.token).toBe('test.jwt.token');
    expect(db.mobileSession.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ userId: 'student-1', sessionVersion: 2 }),
    }));
    expect(signJwt).toHaveBeenCalledWith(
      expect.objectContaining({ mobileSessionId: 'mobile-session-1' }),
      '12h',
    );
    expect(db.auditLog.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ userId: 'student-1', action: 'USER_LOGIN' }),
    }));
  });

  it('keeps the existing web cookie login behavior when no mobile marker is present', async () => {
    const request = new Request('https://talora.example/api/v1/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'student@example.edu', password: 'secret' }),
    });

    const response = await POST(request);

    expect(response.status).toBe(200);
    expect(response.headers.get('set-cookie')).toContain('talora_token=test.jwt.token');
    expect(db.mobileSession.create).not.toHaveBeenCalled();
  });

  it('resumes a pending registration without issuing a session', async () => {
    vi.mocked(db.user.findUnique).mockResolvedValue({
      id: 'student-1', passwordHash: 'hash', isActive: true,
      isEmailVerified: false, verificationToken: 'hashed-code',
    } as never);
    const response = await POST(new Request('https://talora.example/api/v1/auth/login', {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Talora-Client': 'mobile' },
      body: JSON.stringify({ email: 'student@example.edu', password: 'secret' }),
    }));
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ code: 'EMAIL_VERIFICATION_REQUIRED', requiresVerification: true });
    expect(response.headers.get('set-cookie')).toBeNull();
    expect(db.mobileSession.create).not.toHaveBeenCalled();
    expect(signJwt).not.toHaveBeenCalled();
  });

  it('does not disclose a pending registration for an incorrect password', async () => {
    vi.mocked(verifyPassword).mockResolvedValue(false);
    vi.mocked(db.user.findUnique).mockResolvedValue({
      id: 'student-1', passwordHash: 'hash', isActive: true,
      isEmailVerified: false, verificationToken: 'hashed-code',
    } as never);
    const response = await POST(new Request('https://talora.example/api/v1/auth/login', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'student@example.edu', password: 'wrong' }),
    }));
    expect(response.status).toBe(401);
    expect(await response.json()).not.toHaveProperty('requiresVerification');
  });
});
