import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { db } from '@talora/database';
import { loadCurrentScope, UnauthorizedError } from '@/lib/authorization';
import { deriveActivationStep } from '@/lib/activation-state';
import SchoolEmailVerification from '../app/(dashboard)/profile/SchoolEmailVerification';
import PhoneOnboardingModal from '../app/(dashboard)/PhoneOnboardingModal';
import { GET as getMe } from '../app/api/v1/me/route';

vi.mock('react-phone-number-input/style.css', () => ({}));
vi.mock('react-phone-number-input/flags', () => ({ default: {} }));
vi.mock('react-phone-number-input', () => ({
  default: function MockPhoneInput(props: { id?: string; value?: string; placeholder?: string }) {
    return (
      <input
        id={props.id}
        type="tel"
        aria-label="Phone number"
        defaultValue={props.value ?? ''}
        placeholder={props.placeholder}
      />
    );
  },
}));
vi.mock('@/lib/firebase', () => ({
  auth: {
    authStateReady: vi.fn().mockResolvedValue(undefined),
    currentUser: null,
  },
}));
vi.mock('firebase/auth', () => ({
  RecaptchaVerifier: vi.fn(),
  signInWithPhoneNumber: vi.fn(),
}));
vi.mock('@/lib/authorization', () => ({
  loadCurrentScope: vi.fn(),
  UnauthorizedError: class UnauthorizedError extends Error {
    statusCode = 401;
  },
}));
vi.mock('@/lib/api-logging', () => ({
  logApiError: vi.fn(),
}));
vi.mock('@talora/database', () => ({
  db: {
    user: {
      findUnique: vi.fn(),
    },
  },
}));

beforeEach(() => {
  vi.clearAllMocks();
});

describe('activation resumability and independent verification facts', () => {
  it('derives the exact remaining activation step from server verification facts', () => {
    expect(
      deriveActivationStep({
        signInEmail: 'pending',
        phone: 'pending',
        schoolEmail: 'not_provided',
      }),
    ).toBe('VERIFY_SIGN_IN_EMAIL');

    expect(
      deriveActivationStep({
        signInEmail: 'verified',
        phone: 'pending',
        schoolEmail: 'not_provided',
      }),
    ).toBe('VERIFY_PHONE');

    expect(
      deriveActivationStep({
        signInEmail: 'verified',
        phone: 'verified',
        schoolEmail: 'pending',
      }),
    ).toBe('VERIFY_SCHOOL_EMAIL');

    expect(
      deriveActivationStep({
        signInEmail: 'verified',
        phone: 'verified',
        schoolEmail: 'not_provided',
      }),
    ).toBe('SETUP_SCHOOL_EMAIL');

    expect(
      deriveActivationStep({
        signInEmail: 'verified',
        phone: 'verified',
        schoolEmail: 'verified',
      }),
    ).toBe('COMPLETE');
  });

  it('renders a reload-safe 6-digit OTP entry state when school webmail is saved but unverified', () => {
    const markup = renderToStaticMarkup(
      <SchoolEmailVerification schoolEmail="synthetic.student@students.mak.ac.ug" verified={false} />,
    );

    expect(markup).toContain('synthetic.student@students.mak.ac.ug');
    expect(markup).toContain('Resend code');
    expect(markup).toContain('Verify mailbox');
    expect(markup).toContain('inputMode="numeric"');
    expect(markup).toContain('autoComplete="one-time-code"');
    expect(markup).toContain('does not verify your student or registration numbers');
  });

  it('renders address entry before a school email is saved and confirmed status once verified', () => {
    const emptyMarkup = renderToStaticMarkup(<SchoolEmailVerification schoolEmail={null} verified={false} />);
    expect(emptyMarkup).toContain('for="profile-school-email">School webmail address');
    expect(emptyMarkup).toContain('Send code');

    const verifiedMarkup = renderToStaticMarkup(
      <SchoolEmailVerification schoolEmail="synthetic.student@students.mak.ac.ug" verified={true} />,
    );
    expect(verifiedMarkup).toContain('Verified: synthetic.student@students.mak.ac.ug');
    expect(verifiedMarkup).not.toContain('Send code');
  });

  it('renders labeled phone onboarding controls with consent check before OTP request', () => {
    const markup = renderToStaticMarkup(
      <PhoneOnboardingModal
        userId="synthetic-user-1"
        initialPhoneNumber="+256700000001"
        termsAlreadyAccepted={false}
      />,
    );

    expect(markup).toContain('<form');
    expect(markup).toContain('type="checkbox"');
    expect(markup).toContain('aria-label="Phone number"');
    expect(markup).toContain('+256700000001');
  });

  it('returns independent phone, signInEmail, schoolEmail, and student-provided identifier facts from GET /api/v1/me', async () => {
    vi.mocked(loadCurrentScope).mockResolvedValue({
      userId: 'synthetic-user-1',
      roles: [{ role: 'STUDENT', institutionId: 'inst-1', classId: 'class-1' }],
    } as never);
    vi.mocked(db.user.findUnique).mockResolvedValue({
      id: 'synthetic-user-1',
      email: 'synthetic.personal@example.test',
      fullName: 'Synthetic Student',
      studentNumber: '260000001',
      registrationNumber: '26/SYN/001',
      phoneNumber: '+256700000001',
      phoneVerifiedAt: new Date('2026-10-01T10:00:00.000Z'),
      isEmailVerified: true,
      schoolEmail: 'synthetic.student@students.mak.ac.ug',
      schoolEmailVerifiedAt: null,
      roles: [{ id: 'role-1', role: 'STUDENT', institutionId: 'inst-1', classId: 'class-1' }],
    } as never);

    const response = await getMe(
      new Request('https://talora.test/api/v1/me', {
        headers: { 'x-user-scope': 'synthetic-scope' },
      }),
    );
    expect(response.status).toBe(200);
    const body = await response.json();

    expect(body.user.phoneVerified).toBe(true);
    expect(body.user.schoolEmailVerified).toBe(false);
    expect(body.user.verification).toEqual({
      phone: 'verified',
      signInEmail: 'verified',
      schoolEmail: 'pending',
      identifiers: {
        studentNumberProvided: true,
        registrationNumberProvided: true,
        source: 'student_provided',
      },
    });
  });

  it('returns 401 from GET /api/v1/me when unauthenticated', async () => {
    vi.mocked(loadCurrentScope).mockRejectedValue(new UnauthorizedError('Unauthorized'));

    const response = await getMe(new Request('https://talora.test/api/v1/me'));
    expect(response.status).toBe(401);
  });
});
