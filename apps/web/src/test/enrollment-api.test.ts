import { beforeEach, describe, expect, it, vi } from 'vitest';
import { POST } from '../app/api/v1/me/enrollments/route';
import { DELETE as withdraw } from '../app/api/v1/me/enrollments/[offeringId]/route';
import { PATCH as decide, DELETE as remove } from '../app/api/v1/offerings/[id]/enrollments/[studentId]/route';
import { db } from '@talora/database';
import { loadCurrentScope } from '../lib/authorization';
import { NextRequest } from 'next/server';

vi.mock('../lib/authorization', () => ({
  loadCurrentScope: vi.fn(),
  canManageOffering: vi.fn(async () => true),
  UnauthorizedError: class UnauthorizedError extends Error {},
}));

vi.mock('@talora/database', () => ({
  db: {
    courseOffering: { findUnique: vi.fn() },
    user: { findUnique: vi.fn() },
    institution: { findUnique: vi.fn() },
    enrollment: { findUnique: vi.fn() },
    groupMembership: { findUnique: vi.fn() },
    $transaction: vi.fn(),
  },
}));

const scope = { userId: 'student-1', roles: [{ role: 'STUDENT' }] } as never;
const tx = {
  enrollment: { findUnique: vi.fn(), create: vi.fn(), update: vi.fn(), updateMany: vi.fn() },
  enrollmentEvent: { create: vi.fn() },
  groupChangeRequest: { updateMany: vi.fn() },
  auditLog: { create: vi.fn() }, notification: { create: vi.fn() },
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
  it('persists the review requirement when a representative denies an application', async () => {
    tx.enrollment.updateMany.mockResolvedValue({ count: 1 });
    tx.enrollment.findUnique.mockResolvedValue({ id: 'enrollment-1' });
    const response = await decide(new Request('http://localhost', { method: 'PATCH', headers: { 'x-user-scope': 'trusted', 'content-type': 'application/json' }, body: JSON.stringify({ action: 'DENY', reason: 'Review needed' }) }), { params: Promise.resolve({ id: 'offering-1', studentId: 'student-2' }) });
    expect(response.status).toBe(200);
    expect(tx.enrollment.updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: 'DENIED', requiresReapplicationApproval: true }) }));
  });

  it('persists the review requirement when a representative removes an enrollment', async () => {
    vi.mocked(db.enrollment.findUnique).mockResolvedValue({ id: 'enrollment-1', status: 'ACTIVE' } as never);
    vi.mocked(db.groupMembership.findUnique).mockResolvedValue(null);
    tx.enrollment.updateMany.mockResolvedValue({ count: 1 });
    const response = await remove(new Request('http://localhost', { method: 'DELETE', headers: { 'x-user-scope': 'trusted', 'content-type': 'application/json' }, body: JSON.stringify({ reason: 'Incorrect offering' }) }), { params: Promise.resolve({ id: 'offering-1', studentId: 'student-2' }) });
    expect(response.status).toBe(200);
    expect(tx.enrollment.updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: 'REMOVED', requiresReapplicationApproval: true }) }));
  });
  it.each(['DENIED', 'REMOVED'])('requires review after %s despite an automatic offering override', async status => {
    vi.mocked(db.courseOffering.findUnique).mockResolvedValue({ id: 'offering-1', enrollmentRequiresApproval: false, term: { institutionId: 'institution-1' } } as never);
    tx.enrollment.findUnique.mockResolvedValue({ id: 'enrollment-1', status, requiresReapplicationApproval: false });
    tx.enrollment.update.mockResolvedValue({ id: 'enrollment-1', status: 'PENDING' });
    const response = await POST(request());
    expect(response.status).toBe(202);
    expect(await response.json()).toMatchObject({ requiresApproval: true, data: { status: 'PENDING' } });
    expect(tx.enrollment.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ requiresReapplicationApproval: true }) }));
  });

  it('retains review through withdrawal and clears it only after authorized approval', async () => {
    const state = { id: 'enrollment-1', status: 'DENIED', requiresReapplicationApproval: true };
    tx.enrollment.findUnique.mockImplementation(async () => ({ ...state }));
    vi.mocked(db.enrollment.findUnique).mockImplementation((async () => ({ ...state })) as never);
    tx.enrollment.update.mockImplementation(async ({ data }) => { Object.assign(state, data); return { ...state }; });
    tx.enrollment.updateMany.mockImplementation(async ({ data }) => { Object.assign(state, data); return { count: 1 }; });
    vi.mocked(db.groupMembership.findUnique).mockResolvedValue(null);
    const leave = () => withdraw(new NextRequest('http://localhost/api/v1/me/enrollments/offering-1', { method: 'DELETE', headers: { 'x-user-scope': 'trusted' } }), { params: Promise.resolve({ offeringId: 'offering-1' }) });
    expect((await POST(request())).status).toBe(202);
    expect((await leave()).status).toBe(200);
    expect(state.requiresReapplicationApproval).toBe(true);
    expect((await POST(request())).status).toBe(202);
    const approved = await decide(new Request('http://localhost', { method: 'PATCH', headers: { 'x-user-scope': 'trusted', 'content-type': 'application/json' }, body: JSON.stringify({ action: 'APPROVE' }) }), { params: Promise.resolve({ id: 'offering-1', studentId: 'student-1' }) });
    expect(approved.status).toBe(200);
    expect(state.requiresReapplicationApproval).toBe(false);
    expect((await leave()).status).toBe(200);
    expect((await POST(request())).status).toBe(201);
  });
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
