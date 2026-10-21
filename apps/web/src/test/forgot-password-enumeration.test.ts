import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { POST } from '../app/api/v1/auth/forgot-password/route';
import { rateLimit } from '@/lib/rateLimit';

vi.mock('next/server', async importOriginal => {
  const actual = await importOriginal<typeof import('next/server')>();
  return { ...actual, after: vi.fn() };
});

vi.mock('@talora/database', () => ({ db: { user: { findUnique: vi.fn(), update: vi.fn() } } }));
vi.mock('@/lib/rateLimit', () => ({ rateLimit: vi.fn() }));

const request = (identifier: string) => new NextRequest('https://talora.test/api/v1/auth/forgot-password', {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ identifier }),
});

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(rateLimit).mockResolvedValue({ success: true } as never);
});

describe('password recovery enumeration protection', () => {
  it('returns the same response for known and unknown email addresses', async () => {
    const unknown = await POST(request('missing@example.edu'));
    const known = await POST(request('member@example.edu'));
    const unknownBody = await unknown.json();
    const knownBody = await known.json();

    expect(unknown.status).toBe(200);
    expect(known.status).toBe(200);
    expect(unknownBody).toEqual(knownBody);
    expect(unknownBody).toEqual({ message: 'If an account matches, a reset email has been sent.' });
  });
});
