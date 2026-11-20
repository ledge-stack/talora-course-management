import React from 'react';
import { NextRequest } from 'next/server';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mockRateLimit = vi.hoisted(() => vi.fn());
const mockLoadCurrentScope = vi.hoisted(() => vi.fn());
const mockCanManageOffering = vi.hoisted(() => vi.fn());
const mockSendEmail = vi.hoisted(() => vi.fn());
const mockGeminiCtor = vi.hoisted(() => vi.fn());

const txMock = vi.hoisted(() => ({
  assignment: { create: vi.fn() },
  enrollment: { findMany: vi.fn() },
  notification: { createMany: vi.fn() },
  auditLog: { create: vi.fn() },
}));

const mockDb = vi.hoisted(() => ({
  user: { findUnique: vi.fn(), update: vi.fn(), findFirst: vi.fn() },
  courseOffering: { findUnique: vi.fn() },
  institution: { findUnique: vi.fn() },
  enrollment: { findUnique: vi.fn() },
  auditLog: { create: vi.fn() },
  $transaction: vi.fn(async (fn: (tx: typeof txMock) => unknown) => fn(txMock)),
}));

vi.mock('next/link', () => ({
  default: ({
    href,
    children,
    ...props
  }: React.AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

vi.mock('next/headers', () => ({
  cookies: vi.fn(async () => ({ delete: vi.fn() })),
}));

vi.mock('@talora/database', () => ({ db: mockDb }));
vi.mock('@/lib/rateLimit', () => ({ rateLimit: mockRateLimit }));
vi.mock('@/lib/authorization', () => ({
  loadCurrentScope: mockLoadCurrentScope,
  canManageOffering: mockCanManageOffering,
  UnauthorizedError: class UnauthorizedError extends Error {},
}));
vi.mock('@/lib/email', () => ({
  sendEmail: mockSendEmail,
  escapeHtml: (value: string) =>
    value.replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char] || char),
}));
vi.mock('@/lib/firebase-admin', () => ({
  verifyFirebaseToken: vi.fn(),
}));
vi.mock('@/lib/group-membership', () => ({
  createOrJoinImportedGroup: vi.fn(),
  addGroupMember: vi.fn(),
  transferGroupMember: vi.fn(),
  ImportedGroupConflict: class extends Error {},
}));
vi.mock('@/lib/roster-import-enrollment', () => ({
  commitImportEnrollment: vi.fn(),
  ImportEnrollmentConflict: class extends Error {},
}));
vi.mock('@google/generative-ai', () => ({
  GoogleGenerativeAI: mockGeminiCtor,
}));

import PrivacyNoticePage from '../app/(auth)/privacy/page';
import TermsPage from '../app/(auth)/terms/page';
import { middleware } from '../middleware';
import { POST as executeImport } from '../app/api/v1/roster-import/execute/route';
import { POST as createAssignment } from '../app/api/v1/assignments/route';
import { PATCH as patchUser } from '../app/api/v1/users/[id]/route';
import { POLICY_VERSION } from '../lib/policy';

const originalAppUrl = process.env.NEXT_PUBLIC_APP_URL;

beforeEach(() => {
  vi.resetAllMocks();
  delete process.env.NEXT_PUBLIC_APP_URL;
  mockRateLimit.mockResolvedValue({
    success: true,
    limit: 10,
    remaining: 9,
    reset: Date.now() + 3_600_000,
  });
  mockLoadCurrentScope.mockResolvedValue({
    userId: 'rep-1',
    institutionId: 'inst-1',
    roles: [{ role: 'CLASS_REPRESENTATIVE', classId: 'class-1' }],
  });
  mockCanManageOffering.mockResolvedValue(true);
  mockSendEmail.mockResolvedValue({ success: true });
  mockDb.$transaction.mockImplementation(async (fn: (tx: typeof txMock) => unknown) => fn(txMock));
});

afterEach(() => {
  if (originalAppUrl === undefined) {
    delete process.env.NEXT_PUBLIC_APP_URL;
  } else {
    process.env.NEXT_PUBLIC_APP_URL = originalAppUrl;
  }
});

describe('privacy notice, terms accuracy, AI bounds, and consent logging (#63)', () => {
  it('renders plain-language /privacy notice with semantic tables, processor inventory, rights SLA, and policy version', () => {
    const html = renderToStaticMarkup(<PrivacyNoticePage />);
    expect(html).toContain('<main');
    expect(html).toContain('Privacy Notice');
    expect(html).toContain(POLICY_VERSION);
    expect(html).toContain('group leader’s verified phone number');
    expect(html).toContain('Cloudflare R2');
    expect(html).toContain('Google Gemini API');
    expect(html).toContain('5 business days');
    expect(html).toContain('30 calendar days');
    expect(html).toContain('<caption');
    expect(html).toContain('scope="col"');
    expect(html).toContain('scope="row"');
  });

  it('renders corrected /terms aligned with PRODUCT.md contact privacy and academic continuity rules', () => {
    const html = renderToStaticMarkup(<TermsPage />);
    expect(html).toContain('Terms and Conditions');
    expect(html).toContain(POLICY_VERSION);
    expect(html).toContain('only a group leader’s verified phone number');
    expect(html).toContain('non-reused');
    expect(html).toContain('href="/privacy"');
    expect(html).not.toContain('shared with your designated Group Leader');
    expect(html).not.toContain('permanently delete course data');
  });

  it('allows unauthenticated access to /privacy and /terms in middleware', async () => {
    for (const pathname of ['/privacy', '/terms']) {
      const response = await middleware(new NextRequest(`http://localhost${pathname}`));
      expect(response.headers.get('location')).toBeNull();
      expect(response.status).toBe(200);
    }
  });

  it('requires explicit opt-in and enforces MAX_AI_IMPORT_ROWS on section-based roster imports', async () => {
    mockDb.courseOffering.findUnique.mockResolvedValue({
      id: 'off-1',
      classId: 'class-1',
      class: { year: 2026 },
      term: { institutionId: 'inst-1' },
      enrollmentRequiresApproval: false,
      maxGroupSize: 5,
    } as never);
    mockDb.institution.findUnique.mockResolvedValue({ enrollmentRequiresApproval: false } as never);

    const optOutForm = new FormData();
    optOutForm.append('file', new File(['Group 1\nStudent A,2500700011,s@example.test\n'], 'section.csv', { type: 'text/csv' }));
    optOutForm.append('offeringId', 'off-1');
    optOutForm.append('importType', 'COURSE_ENROLLMENT');
    optOutForm.append('structureType', 'SECTION_BASED');
    optOutForm.append('dryRun', 'true');

    const optOutRes = await executeImport(
      new Request('http://localhost/api/v1/roster-import/execute', {
        method: 'POST',
        headers: { 'x-user-scope': 'trusted' },
        body: optOutForm,
      }),
    );
    expect(optOutRes.status).toBe(400);
    expect(mockGeminiCtor).not.toHaveBeenCalled();

    const oversizedRows = ['Group 1'];
    for (let i = 1; i <= 251; i += 1) {
      oversizedRows.push(`Student ${i},25007${String(i).padStart(5, '0')},s${i}@synthetic.example.test`);
    }
    const oversizedForm = new FormData();
    oversizedForm.append('file', new File([oversizedRows.join('\n')], 'large-section.csv', { type: 'text/csv' }));
    oversizedForm.append('offeringId', 'off-1');
    oversizedForm.append('importType', 'COURSE_ENROLLMENT');
    oversizedForm.append('structureType', 'SECTION_BASED');
    oversizedForm.append('allowExternalAI', 'true');
    oversizedForm.append('dryRun', 'true');

    const oversizedRes = await executeImport(
      new Request('http://localhost/api/v1/roster-import/execute', {
        method: 'POST',
        headers: { 'x-user-scope': 'trusted' },
        body: oversizedForm,
      }),
    );
    expect(oversizedRes.status).toBe(413);
    const oversizedBody = await oversizedRes.json();
    expect(oversizedBody.error).toContain('250 rows');
    expect(mockGeminiCtor).not.toHaveBeenCalled();
  });

  it('omits any hardcoded Vercel host fallback from assignment notification emails when NEXT_PUBLIC_APP_URL is unset', async () => {
    txMock.assignment.create.mockResolvedValue({
      id: 'assign-1',
      offeringId: 'off-1',
      title: 'Lab 1',
    });
    txMock.enrollment.findMany.mockResolvedValue([
      { studentId: 's-1', student: { email: 'student1@synthetic.example.test' } },
    ]);

    const res = await createAssignment(
      new Request('http://localhost/api/v1/assignments', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-user-scope': 'trusted' },
        body: JSON.stringify({
          offeringId: 'off-1',
          title: 'Lab 1',
          description: 'Read brief',
          type: 'HOMEWORK',
          dueDate: '2027-01-15T23:59:00.000Z',
        }),
      }),
    );
    expect(res.status).toBe(201);
    expect(mockSendEmail).toHaveBeenCalledTimes(1);
    const html = mockSendEmail.mock.calls[0][0].html as string;
    expect(html).not.toContain('.vercel.app');
    expect(html).toContain('Sign in to Talora to view the full assignment details.');
  });

  it('logs POLICY_CONSENT_RECORDED with POLICY_VERSION when onboarding accepts terms', async () => {
    mockLoadCurrentScope.mockResolvedValue({
      userId: 'student-1',
      institutionId: 'inst-1',
      roles: [{ role: 'STUDENT' }],
    });
    mockDb.user.findUnique
      .mockResolvedValueOnce({ id: 'student-1', institutionId: 'inst-1', roles: [{ role: 'STUDENT' }] } as never)
      .mockResolvedValueOnce({
        id: 'student-1',
        institutionId: 'inst-1',
        fullName: 'Synthetic Student',
        studentNumber: '2500700011',
        registrationNumber: '25/U/00011',
        phoneNumber: '+256700000011',
        phoneVerifiedAt: new Date(),
        acceptedTerms: false,
      } as never);
    mockDb.user.update.mockResolvedValue({
      id: 'student-1',
      acceptedTerms: true,
    } as never);

    const res = await patchUser(
      new NextRequest('http://localhost/api/v1/users/student-1', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json', 'x-user-scope': 'trusted' },
        body: JSON.stringify({ acceptedTerms: true }),
      }),
      { params: Promise.resolve({ id: 'student-1' }) },
    );

    expect(res.status).toBe(200);
    expect(mockDb.auditLog.create).toHaveBeenCalledWith({
      data: {
        userId: 'student-1',
        action: 'POLICY_CONSENT_RECORDED',
        details: JSON.stringify({
          policyVersion: POLICY_VERSION,
          channel: 'profile-onboarding',
        }),
      },
    });
  });
});
