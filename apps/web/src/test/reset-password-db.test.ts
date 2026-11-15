import { randomUUID } from 'node:crypto';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { db } from '@talora/database';

const gate = vi.hoisted(() => {
  let arrivals = 0;
  let release!: () => void;
  const bothArrived = new Promise<void>(resolve => { release = resolve; });
  return { wait: () => { if (++arrivals === 2) release(); return bothArrived; } };
});
vi.mock('@/lib/rateLimit', () => ({ rateLimit: vi.fn().mockResolvedValue({ success: true }) }));
vi.mock('@talora/auth', () => ({ hashPassword: vi.fn(async () => {
  await gate.wait();
  return 'synthetic-password-hash';
}) }));
vi.mock('@/lib/otp', () => ({ matchesOtp: (stored: string | null, token: string) => stored === 'synthetic-code-hash' && token === '123456' }));

import { POST } from '../app/api/v1/auth/reset-password/route';

const enabled = process.env.TALORA_IMPORT_DB_TEST === '1';
if (enabled) {
  const url = new URL(process.env.DATABASE_URL || '');
  if (!['localhost', '127.0.0.1'].includes(url.hostname) || url.pathname !== '/talora_import_test') {
    throw new Error('Database tests require the dedicated local talora_import_test database.');
  }
}

describe.skipIf(!enabled)('password reset against disposable PostgreSQL', () => {
  const id = randomUUID();
  const email = `reset-${id}@example.test`;
  let institutionId = '';
  afterAll(async () => {
    await db.user.deleteMany({ where: { email } });
    if (institutionId) await db.institution.deleteMany({ where: { id: institutionId } });
    await db.$disconnect();
  });

  it('allows only one concurrent use of the same code', async () => {
    const institution = await db.institution.create({ data: { name: 'Synthetic institution', code: `reset-${id}` } });
    institutionId = institution.id;
    await db.user.create({ data: { institutionId, email, fullName: 'Synthetic User', passwordHash: 'old-hash', resetToken: 'synthetic-code-hash', resetTokenExpires: new Date(Date.now() + 60_000) } });
    const request = () => new Request('https://talora.test/api/v1/auth/reset-password', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email, token: '123456', newPassword: 'synthetic-password' }),
    }) as never;
    const responses = await Promise.all([POST(request()), POST(request())]);
    expect(responses.map(response => response.status).sort()).toEqual([200, 400]);
    const user = await db.user.findUniqueOrThrow({ where: { email } });
    expect(user.resetToken).toBeNull();
    expect(user.sessionVersion).toBe(1);
  }, 30_000);
});
