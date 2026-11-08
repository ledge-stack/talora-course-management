import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

vi.mock('@talora/database', () => ({
  db: { user: { findUnique: vi.fn(), update: vi.fn(), findFirst: vi.fn() } },
}));
vi.mock('@/lib/authorization', () => ({
  loadCurrentScope: vi.fn(),
  UnauthorizedError: class UnauthorizedError extends Error {},
}));
vi.mock('@/lib/firebase-admin', () => ({ verifyFirebaseToken: vi.fn() }));
vi.mock('@/lib/email', () => ({ sendEmail: vi.fn() }));

import { db } from '@talora/database';
import { loadCurrentScope } from '@/lib/authorization';
import { verifyFirebaseToken } from '@/lib/firebase-admin';
import { PATCH } from '../app/api/v1/users/[id]/route';

const phoneNumber = '+256700000001';
const params = { params: Promise.resolve({ id: 'student-1' }) };
const request = (token?: string, number = phoneNumber) => new NextRequest('https://talora.test/api/v1/users/student-1', {
  method: 'PATCH',
  headers: { 'content-type': 'application/json', 'x-user-scope': 'student-scope' },
  body: JSON.stringify({ phoneNumber: number, ...(token ? { firebaseIdToken: token } : {}) }),
});

describe('profile phone verification', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(loadCurrentScope).mockResolvedValue({ userId: 'student-1', roles: [{ role: 'STUDENT' }] } as never);
    vi.mocked(db.user.findUnique)
      .mockResolvedValueOnce({ id: 'student-1', institutionId: 'institution-1', roles: [{ role: 'STUDENT' }] } as never)
      .mockResolvedValueOnce({ id: 'student-1', institutionId: 'institution-1', email: 'student@example.edu', phoneNumber, phoneVerifiedAt: null } as never);
    vi.mocked(db.user.update).mockResolvedValue({ id: 'student-1', phoneNumber } as never);
    vi.mocked(verifyFirebaseToken).mockResolvedValue({ uid: 'firebase-user', phone_number: phoneNumber });
  });

  it('requires a Firebase token when a saved number has not been verified', async () => {
    const response = await PATCH(request(), params);

    expect(response.status).toBe(400);
    expect(db.user.update).not.toHaveBeenCalled();
  });

  it('marks a saved number verified only after a matching Firebase token', async () => {
    const response = await PATCH(request('valid-token'), params);

    expect(response.status).toBe(200);
    expect(verifyFirebaseToken).toHaveBeenCalledWith('valid-token');
    expect(db.user.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ phoneNumber, phoneVerifiedAt: expect.any(Date) }),
    }));
  });

  it('rejects a token for another phone number', async () => {
    vi.mocked(verifyFirebaseToken).mockResolvedValue({ uid: 'firebase-user', phone_number: '+256700000002' });

    const response = await PATCH(request('wrong-number-token'), params);

    expect(response.status).toBe(400);
    expect(db.user.update).not.toHaveBeenCalled();
  });

  it('rejects an invalid or expired Firebase token', async () => {
    vi.mocked(verifyFirebaseToken).mockRejectedValue(new Error('Invalid token'));

    const response = await PATCH(request('expired-token'), params);

    expect(response.status).toBe(401);
    expect(db.user.update).not.toHaveBeenCalled();
  });
});
