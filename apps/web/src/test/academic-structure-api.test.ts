import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const state = vi.hoisted(() => ({
  tx: {
    academicProgram: { create: vi.fn() },
    courseUnit: { create: vi.fn(), update: vi.fn() },
    courseOffering: { create: vi.fn(), update: vi.fn() },
    auditLog: { create: vi.fn() },
  },
}));

vi.mock('@talora/database', () => ({
  db: {
    user: { findUnique: vi.fn() },
    courseUnit: { findUnique: vi.fn(), findFirst: vi.fn(), findMany: vi.fn(), create: vi.fn() },
    academicProgram: { findMany: vi.fn(), findFirst: vi.fn(), create: vi.fn(), updateMany: vi.fn() },
    academicTerm: { findFirst: vi.fn() },
    classCohort: { findFirst: vi.fn() },
    institution: { findUnique: vi.fn() },
    courseOffering: { findFirst: vi.fn(), findMany: vi.fn() },
    $transaction: vi.fn(async (cb: (tx: typeof state.tx) => Promise<unknown>) => cb(state.tx)),
  },
}));

vi.mock('@/lib/authorization', () => ({
  loadCurrentScope: vi.fn(),
  canManageOffering: vi.fn(),
  UnauthorizedError: class UnauthorizedError extends Error {},
}));

import { POST as createProgram } from '../app/api/v1/admin/programs/route';
import { POST as createCourseUnit } from '../app/api/v1/admin/course-units/route';
import { PATCH as updateCourseUnit } from '../app/api/v1/course-units/[id]/route';
import { POST as createOffering } from '../app/api/v1/offerings/route';
import { PATCH as updateOffering } from '../app/api/v1/offerings/[id]/route';
import { db } from '@talora/database';
import { canManageOffering, loadCurrentScope } from '@/lib/authorization';

describe('scoped academic structure APIs (#6)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(loadCurrentScope).mockResolvedValue({
      userId: 'admin-1',
      roles: [{ role: 'PLATFORM_ADMIN' }],
    } as never);
    vi.mocked(db.user.findUnique).mockResolvedValue({
      id: 'admin-1',
      institutionId: 'inst-1',
      roles: [{ role: 'PLATFORM_ADMIN', classId: null }],
    } as never);
    vi.mocked(canManageOffering).mockResolvedValue(true);
  });

  it('records audit trail on program and course-unit creation and handles duplicate codes cleanly', async () => {
    state.tx.academicProgram.create.mockResolvedValueOnce({ id: 'prog-1', code: 'BSSE' });
    const progRes = await createProgram(new NextRequest('https://talora.test/api/v1/admin/programs', {
      method: 'POST',
      headers: { 'x-user-scope': 'scope', 'content-type': 'application/json' },
      body: JSON.stringify({ code: 'bsse', name: 'Software Engineering', durationYears: 4 }),
    }));
    expect(progRes.status).toBe(201);
    expect(state.tx.auditLog.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ action: 'ACADEMIC_PROGRAM_CREATED' }),
    }));

    state.tx.courseUnit.create.mockRejectedValueOnce(Object.assign(new Error('dup'), { code: 'P2002' }));
    const dupUnit = await createCourseUnit(new NextRequest('https://talora.test/api/v1/admin/course-units', {
      method: 'POST',
      headers: { 'x-user-scope': 'scope', 'content-type': 'application/json' },
      body: JSON.stringify({ code: 'CSC1101', title: 'Structured Programming' }),
    }));
    expect(dupUnit.status).toBe(409);

    state.tx.courseUnit.create.mockResolvedValueOnce({ id: 'unit-1', code: 'CSC1102' });
    const okUnit = await createCourseUnit(new NextRequest('https://talora.test/api/v1/admin/course-units', {
      method: 'POST',
      headers: { 'x-user-scope': 'scope', 'content-type': 'application/json' },
      body: JSON.stringify({ code: 'CSC1102', title: 'Data Structures' }),
    }));
    expect(okUnit.status).toBe(201);
    expect(state.tx.auditLog.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ action: 'COURSE_UNIT_CREATED' }),
    }));
  });

  it('enforces institution & representative class boundaries, validates input, and audits course unit edits', async () => {
    vi.mocked(db.courseUnit.findUnique).mockResolvedValueOnce({ id: 'unit-1', institutionId: 'inst-2' } as never);
    vi.mocked(db.courseOffering.findMany).mockResolvedValueOnce([]);
    const wrongInst = await updateCourseUnit(
      new NextRequest('https://talora.test/api/v1/course-units/unit-1', {
        method: 'PATCH',
        headers: { 'x-user-scope': 'scope', 'content-type': 'application/json' },
        body: JSON.stringify({ title: 'Cross-Tenant Edit' }),
      }),
      { params: Promise.resolve({ id: 'unit-1' }) },
    );
    expect(wrongInst.status).toBe(403);

    vi.mocked(db.courseUnit.findUnique).mockResolvedValueOnce({ id: 'unit-1', institutionId: 'inst-1' } as never);
    vi.mocked(db.courseOffering.findMany).mockResolvedValueOnce([]);
    const invalidEmail = await updateCourseUnit(
      new NextRequest('https://talora.test/api/v1/course-units/unit-1', {
        method: 'PATCH',
        headers: { 'x-user-scope': 'scope', 'content-type': 'application/json' },
        body: JSON.stringify({ lecturerEmail: 'invalid-email' }),
      }),
      { params: Promise.resolve({ id: 'unit-1' }) },
    );
    expect(invalidEmail.status).toBe(400);

    vi.mocked(loadCurrentScope).mockResolvedValueOnce({
      userId: 'rep-1',
      roles: [{ role: 'CLASS_REPRESENTATIVE', classId: 'class-1' }],
    } as never);
    vi.mocked(db.courseUnit.findUnique).mockResolvedValueOnce({ id: 'unit-1', institutionId: 'inst-1' } as never);
    vi.mocked(db.courseOffering.findMany).mockResolvedValueOnce([
      { classId: 'class-2', term: { institutionId: 'inst-1' } },
    ] as never);
    const wrongClassRep = await updateCourseUnit(
      new NextRequest('https://talora.test/api/v1/course-units/unit-1', {
        method: 'PATCH',
        headers: { 'x-user-scope': 'scope', 'content-type': 'application/json' },
        body: JSON.stringify({ title: 'Unauthorized Class Update' }),
      }),
      { params: Promise.resolve({ id: 'unit-1' }) },
    );
    expect(wrongClassRep.status).toBe(403);

    vi.mocked(db.courseUnit.findUnique).mockResolvedValueOnce({ id: 'unit-1', institutionId: 'inst-1' } as never);
    vi.mocked(db.courseOffering.findMany).mockResolvedValueOnce([]);
    state.tx.courseUnit.update.mockResolvedValueOnce({ id: 'unit-1', title: 'Algorithms & Complexity' });
    const updated = await updateCourseUnit(
      new NextRequest('https://talora.test/api/v1/course-units/unit-1', {
        method: 'PATCH',
        headers: { 'x-user-scope': 'scope', 'content-type': 'application/json' },
        body: JSON.stringify({ title: '  Algorithms & Complexity ', lecturerEmail: 'lect@synthetic.test' }),
      }),
      { params: Promise.resolve({ id: 'unit-1' }) },
    );
    expect(updated.status).toBe(200);
    expect(state.tx.auditLog.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ action: 'COURSE_UNIT_UPDATED' }),
    }));
  });

  it('supports idempotent offering creation retries and rejects admin edits on historical offerings', async () => {
    vi.mocked(db.courseUnit.findFirst).mockResolvedValue({ id: 'unit-1' } as never);
    vi.mocked(db.academicTerm.findFirst).mockResolvedValue({ id: 'term-1', academicYearId: 'ay-1', isCurrent: true } as never);
    vi.mocked(db.classCohort.findFirst).mockResolvedValue({ id: 'class-1', academicYearId: 'ay-1' } as never);
    vi.mocked(db.courseOffering.findFirst)
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: 'off-1', enrollmentRequiresApproval: null } as never);
    vi.mocked(db.institution.findUnique).mockResolvedValue({ enrollmentRequiresApproval: false } as never);
    state.tx.courseOffering.create.mockRejectedValueOnce(Object.assign(new Error('dup'), { code: 'P2002' }));

    const retryRes = await createOffering(new NextRequest('https://talora.test/api/v1/offerings', {
      method: 'POST',
      headers: { 'x-user-scope': 'scope', 'content-type': 'application/json' },
      body: JSON.stringify({ unitId: 'unit-1', termId: 'term-1', classId: 'class-1' }),
    }));
    expect(retryRes.status).toBe(200);
    expect(await retryRes.json()).toMatchObject({ data: { id: 'off-1' }, created: false });

    vi.mocked(db.courseOffering.findFirst).mockResolvedValueOnce({
      id: 'off-old',
      classId: 'class-1',
      minGroupSize: 4,
      maxGroupSize: 8,
      enrollmentRequiresApproval: null,
      term: { id: 'term-old', isCurrent: false, academicYearId: 'ay-old', academicYear: { isCurrent: false } },
      class: { academicYearId: 'ay-old' },
    } as never);

    const historicalEdit = await updateOffering(
      new NextRequest('https://talora.test/api/v1/offerings/off-old', {
        method: 'PATCH',
        headers: { 'x-user-scope': 'scope', 'content-type': 'application/json' },
        body: JSON.stringify({ maxGroupSize: 10 }),
      }),
      { params: Promise.resolve({ id: 'off-old' }) },
    );
    expect(historicalEdit.status).toBe(409);
  });
});
