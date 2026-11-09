import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@talora/database', () => ({ db: { user: { findUnique: vi.fn() } } }));
vi.mock('@/lib/authorization', () => ({
  loadCurrentScope: vi.fn(),
  UnauthorizedError: class UnauthorizedError extends Error {},
}));

import { db } from '@talora/database';
import { loadCurrentScope } from '@/lib/authorization';
import { GET } from '../app/api/v1/me/route';

describe('independent account verification status', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(loadCurrentScope).mockResolvedValue({ userId: 'student-1', roles: [{ role: 'STUDENT' }] } as never);
    vi.mocked(db.user.findUnique).mockResolvedValue({
      id: 'student-1', email: 'student@example.test', fullName: 'Synthetic Student',
      phoneNumber: '+256700000001', phoneVerifiedAt: new Date(),
      isEmailVerified: true, schoolEmail: 'student@students.mak.ac.ug',
      schoolEmailVerifiedAt: null, studentNumber: '2400712345', registrationNumber: '24/U/12345',
    } as never);
  });

  it('keeps phone, sign-in email, school mailbox, and student-provided IDs distinct', async () => {
    const response = await GET(new Request('https://talora.test/api/v1/me', {
      headers: { 'x-user-scope': 'synthetic-scope' },
    }));
    expect(response.status).toBe(200);
    const { user } = await response.json();
    expect(user.verification).toEqual({
      phone: 'verified', signInEmail: 'verified', schoolEmail: 'pending',
      identifiers: {
        studentNumberProvided: true, registrationNumberProvided: true,
        source: 'student_provided',
      },
    });
  });

  it('does not return any account status without a session scope', async () => {
    const response = await GET(new Request('https://talora.test/api/v1/me'));
    expect(response.status).toBe(401);
    expect(db.user.findUnique).not.toHaveBeenCalled();
  });
});
