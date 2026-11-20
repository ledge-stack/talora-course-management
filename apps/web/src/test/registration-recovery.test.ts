import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@talora/database', () => ({ db: {
  user: { findUnique: vi.fn(), create: vi.fn() },
  userRole: { create: vi.fn() },
  institution: { findFirst: vi.fn() },
  auditLog: { create: vi.fn() },
} }));
vi.mock('@talora/auth', () => ({ hashPassword: vi.fn().mockResolvedValue('hashed-password') }));
vi.mock('@/lib/rateLimit', () => ({ rateLimit: vi.fn().mockResolvedValue({ success: true }) }));
vi.mock('@/lib/firebase-admin', () => ({ verifyFirebaseToken: vi.fn() }));
vi.mock('@/lib/email', () => ({
  sendEmail: vi.fn().mockResolvedValue({ success: false }),
  escapeHtml: (value: string) => value,
}));
vi.mock('@/lib/otp', () => ({ createOtp: vi.fn().mockReturnValue('123456'), hashOtp: vi.fn().mockReturnValue('hashed-code') }));

import { db } from '@talora/database';
import { verifyFirebaseToken } from '@/lib/firebase-admin';
import { POLICY_VERSION } from '@/lib/policy';
import { POST } from '../app/api/v1/auth/register/route';

describe('registration delivery recovery', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(db.user.findUnique).mockResolvedValue(null);
    vi.mocked(db.institution.findFirst).mockResolvedValue({ id: 'institution-1', schoolEmailDomains: ['students.mak.ac.ug'] } as never);
    vi.mocked(db.user.create).mockResolvedValue({ id: 'student-1' } as never);
    vi.mocked(verifyFirebaseToken).mockResolvedValue({ uid: 'firebase-1', phone_number: '+256700000001' });
  });

  it('preserves the pending account and reports failed email delivery honestly', async () => {
    const response = await POST(new Request('https://talora.test/api/v1/auth/register', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        fullName: 'Synthetic Student', email: 'student@example.test',
        studentNumber: '2400712345', registrationNumber: '24/U/12345',
        phoneNumber: '+256700000001', password: 'test-password-123',
        acceptedTerms: true, firebaseIdToken: 'synthetic-firebase-token',
      }),
    }) as never);
    const data = await response.json();
    expect(response.status).toBe(201);
    expect(data).toMatchObject({ requiresVerification: true, verificationEmailSent: false });
    expect(JSON.stringify(data)).not.toContain('123456');
    expect(db.user.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({
      phoneVerifiedAt: expect.any(Date), isEmailVerified: false, verificationToken: 'hashed-code',
    }) }));
    expect(db.auditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          userId: 'student-1',
          action: 'POLICY_CONSENT_RECORDED',
          details: expect.stringContaining(POLICY_VERSION),
        }),
      }),
    );
  });

  it('does not create an account if the Firebase token belongs to another number', async () => {
    vi.mocked(verifyFirebaseToken).mockResolvedValue({ uid: 'firebase-1', phone_number: '+256700000002' });
    const response = await POST(new Request('https://talora.test/api/v1/auth/register', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        fullName: 'Synthetic Student', email: 'student@example.test',
        studentNumber: '2400712345', registrationNumber: '24/U/12345',
        phoneNumber: '+256700000001', password: 'test-password-123',
        acceptedTerms: true, firebaseIdToken: 'synthetic-firebase-token',
      }),
    }) as never);
    expect(response.status).toBe(400);
    expect(db.user.create).not.toHaveBeenCalled();
  });
});
