import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { PATCH } from '../app/api/v1/users/[id]/route';
import { db } from '@talora/database';
import { loadCurrentScope } from '@/lib/authorization';
import { verifyFirebaseToken } from '@/lib/firebase-admin';

vi.mock('@talora/database', () => ({
  db: { user: { findUnique: vi.fn(), update: vi.fn() } },
}));

vi.mock('@/lib/authorization', () => ({
  loadCurrentScope: vi.fn(),
  UnauthorizedError: class UnauthorizedError extends Error {},
}));

vi.mock('@/lib/firebase-admin', () => ({ verifyFirebaseToken: vi.fn() }));

const phoneNumber = '+256700000000';
const request = (body: unknown) => new NextRequest('https://talora.test/api/v1/users/user-1', {
  method: 'PATCH',
  headers: { 'x-user-scope': 'scope-1', 'content-type': 'application/json' },
  body: JSON.stringify(body),
});

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(loadCurrentScope).mockResolvedValue({ userId: 'user-1' } as never);
  vi.mocked(db.user.findUnique)
    .mockResolvedValueOnce({ id: 'user-1', institutionId: 'institution-1', roles: [] } as never)
    .mockResolvedValueOnce({
      id: 'user-1', institutionId: 'institution-1', email: 'student@example.edu',
      phoneNumber, phoneVerifiedAt: null, studentNumber: null, registrationNumber: null,
    } as never);
  vi.mocked(db.user.update).mockResolvedValue({ id: 'user-1' } as never);
});

describe('phone onboarding', () => {
  it('marks an existing unverified number verified after a matching Firebase token', async () => {
    vi.mocked(verifyFirebaseToken).mockResolvedValue({ uid: 'firebase-user', phone_number: phoneNumber } as never);

    const response = await PATCH(request({ phoneNumber, acceptedTerms: true, firebaseIdToken: 'verified-token' }),
      { params: Promise.resolve({ id: 'user-1' }) });

    expect(response.status).toBe(200);
    expect(db.user.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ phoneNumber, phoneVerifiedAt: expect.any(Date), acceptedTerms: true }),
    }));
  });

  it('requires a Firebase token for an existing unverified number', async () => {
    const response = await PATCH(request({ phoneNumber, acceptedTerms: true }),
      { params: Promise.resolve({ id: 'user-1' }) });

    expect(response.status).toBe(400);
    expect(db.user.update).not.toHaveBeenCalled();
  });

  it('rejects a token for a different phone number', async () => {
    vi.mocked(verifyFirebaseToken).mockResolvedValue({ uid: 'firebase-user', phone_number: '+256700000001' } as never);

    const response = await PATCH(request({ phoneNumber, acceptedTerms: true, firebaseIdToken: 'wrong-number-token' }),
      { params: Promise.resolve({ id: 'user-1' }) });

    expect(response.status).toBe(400);
    expect(db.user.update).not.toHaveBeenCalled();
  });

  it('keeps an already verified saved number verified without requesting another token', async () => {
    const verifiedAt = new Date('2026-01-01T00:00:00.000Z');
    vi.mocked(db.user.findUnique).mockReset()
      .mockResolvedValueOnce({ id: 'user-1', institutionId: 'institution-1', roles: [] } as never)
      .mockResolvedValueOnce({
        id: 'user-1', institutionId: 'institution-1', email: 'student@example.edu',
        phoneNumber, phoneVerifiedAt: verifiedAt, studentNumber: null, registrationNumber: null,
      } as never);

    const response = await PATCH(request({ phoneNumber, acceptedTerms: true }),
      { params: Promise.resolve({ id: 'user-1' }) });

    expect(response.status).toBe(200);
    expect(verifyFirebaseToken).not.toHaveBeenCalled();
    expect(db.user.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.not.objectContaining({ phoneVerifiedAt: expect.any(Date) }),
    }));
  });
});
