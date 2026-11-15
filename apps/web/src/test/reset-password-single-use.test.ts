import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@talora/database', () => ({ db: { user: { findUnique: vi.fn(), updateMany: vi.fn() } } }));
vi.mock('@/lib/rateLimit', () => ({ rateLimit: vi.fn().mockResolvedValue({ success: true }) }));
vi.mock('@talora/auth', () => ({ hashPassword: vi.fn().mockResolvedValue('new-password-hash') }));
vi.mock('@/lib/otp', () => ({ matchesOtp: (stored: string | null, token: string) => stored === 'old-hash' && token === '123456' }));

import { db } from '@talora/database';
import { hashPassword } from '@talora/auth';
import { POST } from '../app/api/v1/auth/reset-password/route';

const expiry = new Date('2030-01-01T00:15:00Z');
const request = () => new Request('https://talora.test/api/v1/auth/reset-password', {
  method: 'POST', headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ email: ' STUDENT@example.test ', token: '123456', newPassword: 'new-password' }),
}) as never;

describe('single-use password reset', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2030-01-01T00:00:00Z'));
    vi.clearAllMocks();
    vi.mocked(db.user.findUnique).mockResolvedValue({ id: 'synthetic-user', resetToken: 'old-hash', resetTokenExpires: expiry } as never);
    vi.mocked(db.user.updateMany).mockResolvedValue({ count: 1 });
    vi.mocked(hashPassword).mockResolvedValue('new-password-hash');
  });
  afterEach(() => vi.useRealTimers());

  it('normalizes the email and consumes only the same unexpired challenge with session revocation', async () => {
    expect((await POST(request())).status).toBe(200);
    expect(db.user.findUnique).toHaveBeenCalledWith({ where: { email: 'student@example.test' } });
    expect(db.user.updateMany).toHaveBeenCalledWith({
      where: { id: 'synthetic-user', resetToken: 'old-hash', resetTokenExpires: { equals: expiry, gt: expect.any(Date) } },
      data: { passwordHash: 'new-password-hash', sessionVersion: { increment: 1 }, isActive: true, isEmailVerified: true, resetToken: null, resetTokenExpires: null },
    });
  });

  it('rejects a concurrent reuse or replaced challenge when the conditional write loses', async () => {
    vi.mocked(db.user.updateMany).mockResolvedValueOnce({ count: 1 }).mockResolvedValueOnce({ count: 0 });
    const responses = await Promise.all([POST(request()), POST(request())]);
    expect(responses.map(response => response.status).sort()).toEqual([200, 400]);
  });

  it('requires the challenge to still be unexpired at the write', async () => {
    vi.mocked(hashPassword).mockImplementationOnce(async () => {
      vi.setSystemTime(new Date('2030-01-01T00:16:00Z'));
      return 'new-password-hash';
    });
    vi.mocked(db.user.updateMany).mockResolvedValueOnce({ count: 0 });
    expect((await POST(request())).status).toBe(400);
    expect(vi.mocked(db.user.updateMany).mock.calls[0][0]?.where?.resetTokenExpires).toEqual({ equals: expiry, gt: new Date('2030-01-01T00:16:00Z') });
  });
});
