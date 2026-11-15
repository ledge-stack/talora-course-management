import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@talora/database', () => ({ db: { user: { findUnique: vi.fn(), update: vi.fn() } } }));
vi.mock('@/lib/rateLimit', () => ({ rateLimit: vi.fn() }));
vi.mock('@/lib/email', () => ({ sendEmail: vi.fn(), escapeHtml: (value: string) => value }));
vi.mock('@/lib/otp', () => ({ createOtp: () => '123456', hashOtp: () => 'synthetic-hash' }));

import { db } from '@talora/database';
import { rateLimit } from '@/lib/rateLimit';
import { sendEmail } from '@/lib/email';
import { POST } from '../app/api/v1/auth/forgot-password/route';

const request = () => new Request('https://talora.test/api/v1/auth/forgot-password', {
  method: 'POST', headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ identifier: ' STUDENT@example.test ' }),
});

describe('password-reset request privacy', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(rateLimit).mockResolvedValue({ success: true } as never);
    vi.mocked(sendEmail).mockResolvedValue({ success: true } as never);
    vi.mocked(db.user.findUnique).mockResolvedValue({ id: 'synthetic-user', email: 'student@example.test', fullName: 'Student' } as never);
  });

  it('returns the same public response for known, unknown, throttled, and failed-delivery requests', async () => {
    const known = await POST(request());
    expect(db.user.findUnique).toHaveBeenCalledWith({ where: { email: 'student@example.test' } });
    const expected = { status: known.status, body: await known.json() };
    expect(expected.status).toBe(200);

    vi.mocked(db.user.findUnique).mockResolvedValueOnce(null);
    const unknown = await POST(request());
    expect({ status: unknown.status, body: await unknown.json() }).toEqual(expected);

    vi.mocked(rateLimit).mockResolvedValueOnce({ success: true } as never).mockResolvedValueOnce({ success: false } as never);
    const throttled = await POST(request());
    expect({ status: throttled.status, body: await throttled.json() }).toEqual(expected);

    vi.mocked(sendEmail).mockResolvedValueOnce({ success: false } as never);
    const failed = await POST(request());
    expect({ status: failed.status, body: await failed.json() }).toEqual(expected);
  });
});
