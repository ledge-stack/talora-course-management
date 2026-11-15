import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@talora/database', () => ({ db: { user: {
  findUnique: vi.fn(), update: vi.fn(), updateMany: vi.fn(),
} } }));
vi.mock('@/lib/rateLimit', () => ({ rateLimit: vi.fn().mockResolvedValue({ success: true }) }));
vi.mock('@/lib/email', () => ({
  sendEmail: vi.fn().mockResolvedValue({ success: false }),
  escapeHtml: (value: string) => value,
}));
vi.mock('@/lib/otp', () => ({ createOtp: vi.fn().mockReturnValue('654321'), hashOtp: vi.fn().mockReturnValue('new-hash') }));

import { db } from '@talora/database';
import { rateLimit } from '@/lib/rateLimit';
import { sendEmail } from '@/lib/email';
import { POST } from '../app/api/v1/auth/resend-verification/route';

describe('email verification resend recovery', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(db.user.findUnique).mockResolvedValue({
      id: 'student-1', email: 'student@example.test', fullName: 'Synthetic Student',
      isEmailVerified: false, verificationToken: 'old-hash',
      verificationTokenExpires: new Date(Date.now() + 60_000),
    } as never);
  });

  it('restores a previous challenge if email delivery fails', async () => {
    const response = await POST(new Request('https://talora.test/api/v1/auth/resend-verification', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: ' STUDENT@example.test ' }),
    }) as never);
    expect(response.status).toBe(200);
    expect(db.user.findUnique).toHaveBeenCalledWith({ where: { email: 'student@example.test' } });
    expect(db.user.updateMany).toHaveBeenCalledWith({
      where: { id: 'student-1', verificationToken: 'new-hash', isEmailVerified: false },
      data: { verificationToken: 'old-hash', verificationTokenExpires: expect.any(Date) },
    });
  });

  it('returns the same response for unverified, unknown, verified, throttled and undeliverable requests', async () => {
    const request = () => new Request('https://talora.test/api/v1/auth/resend-verification', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'student@example.test' }),
    }) as never;
    vi.mocked(sendEmail).mockResolvedValueOnce({ success: true } as never);
    const sent = await POST(request());
    const expected = { status: sent.status, body: await sent.json() };
    expect(expected.status).toBe(200);

    vi.mocked(db.user.findUnique).mockResolvedValueOnce(null);
    const unknown = await POST(request());
    expect({ status: unknown.status, body: await unknown.json() }).toEqual(expected);

    vi.mocked(db.user.findUnique).mockResolvedValueOnce({ isEmailVerified: true } as never);
    const verified = await POST(request());
    expect({ status: verified.status, body: await verified.json() }).toEqual(expected);

    vi.mocked(rateLimit).mockResolvedValueOnce({ success: true } as never).mockResolvedValueOnce({ success: false } as never);
    const throttled = await POST(request());
    expect({ status: throttled.status, body: await throttled.json() }).toEqual(expected);

    const failed = await POST(request());
    expect({ status: failed.status, body: await failed.json() }).toEqual(expected);
  });
});
