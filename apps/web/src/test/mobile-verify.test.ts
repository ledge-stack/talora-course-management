import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@talora/database', () => ({
  db: {
    user: { findUnique: vi.fn(), updateMany: vi.fn() },
    mobileSession: { create: vi.fn() },
  },
}));
vi.mock('@talora/auth', () => ({ signJwt: vi.fn() }));
vi.mock('@/lib/rateLimit', () => ({ rateLimit: vi.fn().mockResolvedValue({ success: true }) }));
vi.mock('@/lib/email', () => ({ sendEmail: vi.fn().mockResolvedValue({ success: true }), escapeHtml: (value: string) => value }));
vi.mock('@/lib/otp', () => ({ matchesOtp: vi.fn().mockReturnValue(true) }));
vi.mock('@/lib/school-email', () => ({ isSchoolEmailAddress: vi.fn().mockReturnValue(false) }));

import { db } from '@talora/database';
import { signJwt } from '@talora/auth';
import { isSchoolEmailAddress } from '@/lib/school-email';
import { POST } from '../app/api/v1/auth/verify/route';

describe('mobile email verification session', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(signJwt).mockResolvedValue('verified.mobile.token');
    vi.mocked(db.user.findUnique).mockResolvedValue({
      id: 'student-1', email: 'student@example.edu', fullName: 'Student',
      isEmailVerified: false, verificationToken: 'hashed',
      verificationTokenExpires: new Date(Date.now() + 60_000),
      schoolEmail: 'student@students.mak.ac.ug', sessionVersion: 3,
      roles: [{ role: 'STUDENT', classId: null }],
      institution: { schoolEmailDomains: ['students.mak.ac.ug'] },
    } as never);
    vi.mocked(db.mobileSession.create).mockResolvedValue({ id: 'session-1' } as never);
    vi.mocked(db.user.updateMany).mockResolvedValue({ count: 1 });
  });

  it('returns a revocable bearer token to mobile without a browser cookie', async () => {
    const response = await POST(new Request('https://talora.test/api/v1/auth/verify', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-talora-client': 'mobile' },
      body: JSON.stringify({ email: 'student@example.edu', otp: '123456' }),
    }) as never);
    const payload = await response.json();
    expect(response.status).toBe(200);
    expect(payload.token).toBe('verified.mobile.token');
    expect(response.headers.get('set-cookie')).toBeNull();
    expect(db.mobileSession.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ userId: 'student-1', sessionVersion: 3 }),
    }));
    expect(signJwt).toHaveBeenCalledWith(expect.objectContaining({ mobileSessionId: 'session-1' }), '12h');
  });

  it('preserves the browser cookie contract for web verification', async () => {
    const response = await POST(new Request('https://talora.test/api/v1/auth/verify', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'student@example.edu', otp: '123456' }),
    }) as never);
    const payload = await response.json();
    expect(response.status).toBe(200);
    expect(payload.token).toBeUndefined();
    expect(response.headers.get('set-cookie')).toContain('talora_token=verified.mobile.token');
    expect(db.mobileSession.create).not.toHaveBeenCalled();
  });

  it('rejects an expired challenge without creating a session', async () => {
    vi.mocked(db.user.findUnique).mockResolvedValue({
      id: 'student-1', email: 'student@example.edu', isEmailVerified: false,
      verificationToken: 'hashed', verificationTokenExpires: new Date(Date.now() - 1_000),
      roles: [], institution: { schoolEmailDomains: [] },
    } as never);
    const response = await POST(new Request('https://talora.test/api/v1/auth/verify', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'student@example.edu', otp: '123456' }),
    }) as never);
    expect(response.status).toBe(400);
    expect(db.user.updateMany).not.toHaveBeenCalled();
    expect(signJwt).not.toHaveBeenCalled();
  });

  it('does not issue a session when the challenge was already consumed or replaced', async () => {
    vi.mocked(db.user.updateMany).mockResolvedValueOnce({ count: 0 });
    const response = await POST(new Request('https://talora.test/api/v1/auth/verify', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'student@example.edu', otp: '123456' }),
    }) as never);
    expect(response.status).toBe(400);
    expect(signJwt).not.toHaveBeenCalled();
    expect(db.mobileSession.create).not.toHaveBeenCalled();
  });

  it('does not distinguish unknown, verified, invalid and expired challenges', async () => {
    const request = () => new Request('https://talora.test/api/v1/auth/verify', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'student@example.edu', otp: '123456' }),
    }) as never;
    vi.mocked(db.user.findUnique).mockResolvedValueOnce(null);
    const unknown = await POST(request());
    const expected = { status: unknown.status, body: await unknown.json() };
    vi.mocked(db.user.findUnique).mockResolvedValueOnce({ isEmailVerified: true } as never);
    const verified = await POST(request());
    expect({ status: verified.status, body: await verified.json() }).toEqual(expected);
    vi.mocked(db.user.findUnique).mockResolvedValueOnce({ isEmailVerified: false, verificationToken: null, verificationTokenExpires: null } as never);
    const invalid = await POST(request());
    expect({ status: invalid.status, body: await invalid.json() }).toEqual(expected);
    vi.mocked(db.user.findUnique).mockResolvedValueOnce({ isEmailVerified: false, verificationToken: 'hashed', verificationTokenExpires: new Date(Date.now() - 1_000) } as never);
    const expired = await POST(request());
    expect({ status: expired.status, body: await expired.json() }).toEqual(expected);
    expect(db.user.updateMany).not.toHaveBeenCalled();
    expect(signJwt).not.toHaveBeenCalled();
  });

  it('preserves school mailbox verification when the trusted address matches', async () => {
    vi.mocked(isSchoolEmailAddress).mockReturnValue(true);
    vi.mocked(db.user.findUnique).mockResolvedValueOnce({
      id: 'student-1', email: 'student@example.edu', fullName: 'Student',
      isEmailVerified: false, verificationToken: 'hashed', verificationTokenExpires: new Date(Date.now() + 60_000),
      schoolEmail: 'student@example.edu', sessionVersion: 3, roles: [], institution: { schoolEmailDomains: ['example.edu'] },
    } as never);
    const response = await POST(new Request('https://talora.test/api/v1/auth/verify', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'student@example.edu', otp: '123456' }),
    }) as never);
    expect(response.status).toBe(200);
    expect(db.user.updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({
      schoolEmailVerifiedAt: expect.any(Date), schoolEmailVerificationToken: null, schoolEmailVerificationExpires: null,
    }) }));
  });
});
