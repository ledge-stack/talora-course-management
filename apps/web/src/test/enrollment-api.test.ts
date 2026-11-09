import { beforeEach, describe, expect, it, vi } from 'vitest';
import { POST } from '../app/api/v1/me/enrollments/route';
import { db } from '@talora/database';
import { loadCurrentScope } from '../lib/authorization';
import { NextRequest } from 'next/server';

vi.mock('../lib/authorization', () => ({
  loadCurrentScope: vi.fn(),
  UnauthorizedError: class UnauthorizedError extends Error {},
}));

vi.mock('@talora/database', () => ({
  db: {
    courseOffering: { findUnique: vi.fn() },
    user: { findUnique: vi.fn() },
    institution: { findUnique: vi.fn() },
    $transaction: vi.fn(),
  },
}));

const scope = { userId: 'student-1', roles: [{ role: 'STUDENT' }] } as never;
const tx = {
  enrollment: { findUnique: vi.fn(), create: vi.fn(), update: vi.fn() },
  enrollmentEvent: { create: vi.fn() },
};

function request() {
  return new NextRequest('http://localhost/api/v1/me/enrollments', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-user-scope': 'trusted-scope' },
    body: JSON.stringify({ offeringId: 'offering-1' }),
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(loadCurrentScope).mockResolvedValue(scope);
  vi.mocked(db.courseOffering.findUnique).mockResolvedValue({
    id: 'offering-1', enrollmentRequiresApproval: null, term: { institutionId: 'institution-1' },
  } as never);
  vi.mocked(db.user.findUnique).mockResolvedValue({
    institutionId: 'institution-1', phoneVerifiedAt: new Date(),
  } as never);
  vi.mocked(db.institution.findUnique).mockResolvedValue({ enrollmentRequiresApproval: false } as never);
  vi.mocked(db.$transaction).mockImplementation(async callback =>
    (callback as unknown as (client: typeof tx) => Promise<unknown>)(tx) as never);
  tx.enrollment.findUnique.mockResolvedValue(null);
  tx.enrollment.create.mockResolvedValue({ id: 'enrollment-1', status: 'ACTIVE' });
});

describe('student enrollment endpoint', () => {
  it('activates enrollment when institution policy is automatic', async () => {
    const response = await POST(request());
    expect(response.status).toBe(201);
    expect(await response.json()).toMatchObject({ data: { status: 'ACTIVE' }, requiresApproval: false });
    expect(tx.enrollmentEvent.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ status: 'ACTIVE', action: 'ENROLLMENT_ACCEPTED' }),
    }));
  });

  it('creates a pending request when the offering overrides the default', async () => {
    vi.mocked(db.courseOffering.findUnique).mockResolvedValue({
      id: 'offering-1', enrollmentRequiresApproval: true, term: { institutionId: 'institution-1' },
    } as never);
    tx.enrollment.create.mockResolvedValue({ id: 'enrollment-1', status: 'PENDING' });

    const response = await POST(request());
    expect(response.status).toBe(202);
    expect(await response.json()).toMatchObject({ data: { status: 'PENDING' }, requiresApproval: true });
    expect(tx.enrollmentEvent.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ status: 'PENDING', action: 'ENROLLMENT_REQUESTED' }),
    }));
  });

  it('rejects enrollment until phone verification is complete', async () => {
    vi.mocked(db.user.findUnique).mockResolvedValue({
      institutionId: 'institution-1', phoneVerifiedAt: null,
    } as never);

    const response = await POST(request());
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ code: 'PHONE_VERIFICATION_REQUIRED' });
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  it('returns the existing state without creating a duplicate active enrollment', async () => {
    tx.enrollment.findUnique.mockResolvedValue({ id: 'enrollment-1', status: 'ACTIVE' });

    const response = await POST(request());
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ data: { status: 'ACTIVE' } });
    expect(tx.enrollment.create).not.toHaveBeenCalled();
    expect(tx.enrollmentEvent.create).not.toHaveBeenCalled();
  });

  it('returns a repeated pending request without creating another event', async () => {
    tx.enrollment.findUnique.mockResolvedValue({ id: 'enrollment-1', status: 'PENDING' });

    const response = await POST(request());
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ data: { status: 'PENDING' } });
    expect(tx.enrollment.create).not.toHaveBeenCalled();
    expect(tx.enrollment.update).not.toHaveBeenCalled();
    expect(tx.enrollmentEvent.create).not.toHaveBeenCalled();
  });

  it('rejects an offering outside the student’s institution before writing', async () => {
    vi.mocked(db.courseOffering.findUnique).mockResolvedValue({
      id: 'offering-1', enrollmentRequiresApproval: false, term: { institutionId: 'institution-2' },
    } as never);

    const response = await POST(request());
    expect(response.status).toBe(403);
    expect(db.$transaction).not.toHaveBeenCalled();
  });
});
