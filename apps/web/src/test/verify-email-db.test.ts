import { randomUUID } from 'node:crypto';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { db } from '@talora/database';

vi.mock('@/lib/rateLimit', () => ({ rateLimit: vi.fn().mockResolvedValue({ success: true }) }));
vi.mock('@/lib/otp', () => ({ matchesOtp: (stored: string | null, otp: string) => stored === 'synthetic-code-hash' && otp === '123456' }));
vi.mock('@talora/auth', () => ({ signJwt: vi.fn().mockResolvedValue('synthetic-session') }));
vi.mock('@/lib/email', () => ({ sendEmail: vi.fn().mockResolvedValue({ success: true }), escapeHtml: (text: string) => text }));

import { POST } from '../app/api/v1/auth/verify/route';

const enabled = process.env.TALORA_IMPORT_DB_TEST === '1';
if (enabled) {
  const url = new URL(process.env.DATABASE_URL || '');
  if (!['localhost', '127.0.0.1'].includes(url.hostname) || url.pathname !== '/talora_import_test') {
    throw new Error('Database tests require the dedicated local talora_import_test database.');
  }
}

describe.skipIf(!enabled)('email verification against disposable PostgreSQL', () => {
  const id = randomUUID();
  const email = `verify-${id}@example.test`;
  let institutionId = '';
  afterAll(async () => {
    vi.restoreAllMocks();
    await db.user.deleteMany({ where: { email } });
    if (institutionId) await db.institution.deleteMany({ where: { id: institutionId } });
    await db.$disconnect();
  });

  it('issues only one session when two requests read the same challenge', async () => {
    const institution = await db.institution.create({ data: { name: 'Synthetic institution', code: `verify-${id}` } });
    institutionId = institution.id;
    await db.user.create({ data: { institutionId, email, fullName: 'Synthetic User', passwordHash: 'synthetic-hash', verificationToken: 'synthetic-code-hash', verificationTokenExpires: new Date(Date.now() + 60_000) } });
    let release!: () => void;
    const bothArrived = new Promise<void>(resolve => { release = resolve; });
    let arrivals = 0;
    const update = db.user.updateMany.bind(db.user);
    vi.spyOn(db.user, 'updateMany').mockImplementation((async (args: Parameters<typeof update>[0]) => {
      if (++arrivals === 2) release();
      await bothArrived;
      return update(args);
    }) as never);
    const request = () => new Request('https://talora.test/api/v1/auth/verify', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email, otp: '123456' }),
    }) as never;
    const responses = await Promise.all([POST(request()), POST(request())]);
    expect(responses.map(response => response.status).sort()).toEqual([200, 400]);
    expect(responses.filter(response => response.headers.get('set-cookie')?.includes('talora_token='))).toHaveLength(1);
    const user = await db.user.findUniqueOrThrow({ where: { email } });
    expect(user.isEmailVerified).toBe(true);
    expect(user.verificationToken).toBeNull();
  }, 30_000);
});
