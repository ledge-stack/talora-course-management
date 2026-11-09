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
    expect(response.status).toBe(500);
    expect(db.user.findUnique).toHaveBeenCalledWith({ where: { email: 'student@example.test' } });
    expect(db.user.updateMany).toHaveBeenCalledWith({
      where: { id: 'student-1', verificationToken: 'new-hash', isEmailVerified: false },
      data: { verificationToken: 'old-hash', verificationTokenExpires: expect.any(Date) },
    });
  });
});
