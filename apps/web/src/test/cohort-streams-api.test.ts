import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const mockTx = {
  academicProgram: { findFirst: vi.fn() },
  academicYear: { findFirst: vi.fn() },
  cohort: { findFirst: vi.fn(), findUnique: vi.fn(), create: vi.fn(), update: vi.fn() },
  classCohort: { create: vi.fn(), update: vi.fn() },
  courseOffering: { createMany: vi.fn() },
  auditLog: { create: vi.fn() },
};

vi.mock('@talora/database', () => ({
  db: {
    $transaction: vi.fn(async (cb: (tx: typeof mockTx) => Promise<unknown>) => cb(mockTx)),
  },
}));

vi.mock('@/lib/academic-planning', () => ({
  getAcademicActor: vi.fn(),
  isInstitutionAdmin: vi.fn(),
  respondAcademicError: vi.fn(() => Response.json({ error: 'Unable to complete academic planning request.' }, { status: 500 })),
}));

import { getAcademicActor, isInstitutionAdmin } from '@/lib/academic-planning';
import { POST as createCohortStream } from '@/app/api/v1/admin/cohorts/route';
import { PATCH as renameCohortStream } from '@/app/api/v1/admin/cohorts/[id]/route';

describe('admin cohort stream endpoints', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getAcademicActor).mockResolvedValue({
      actor: { id: 'admin-1', institutionId: 'inst-1' },
      roles: [{ role: 'PLATFORM_ADMIN' }],
    } as never);
    vi.mocked(isInstitutionAdmin).mockReturnValue(true);
    mockTx.auditLog.create.mockResolvedValue({ id: 'audit-1' });
  });

  it('rejects non-admin users on POST and PATCH with 403', async () => {
    vi.mocked(isInstitutionAdmin).mockReturnValue(false);

    const postRes = await createCohortStream(
      new NextRequest('https://talora.test/api/v1/admin/cohorts', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ programId: 'prog-1', intakeYear: 2025, stream: 'Day A' }),
      }),
    );
    expect(postRes.status).toBe(403);

    const patchRes = await renameCohortStream(
      new NextRequest('https://talora.test/api/v1/admin/cohorts/cohort-1', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ stream: 'Day B' }),
      }),
      { params: Promise.resolve({ id: 'cohort-1' }) },
    );
    expect(patchRes.status).toBe(403);
  });

  it('enforces institution scope and prevents duplicate stream creation', async () => {
    mockTx.academicProgram.findFirst.mockResolvedValueOnce(null);
    const foreignRes = await createCohortStream(
      new NextRequest('https://talora.test/api/v1/admin/cohorts', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ programId: 'foreign-prog', intakeYear: 2025, stream: 'Evening' }),
      }),
    );
    expect(foreignRes.status).toBe(404);
    expect(mockTx.academicProgram.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'foreign-prog', institutionId: 'inst-1' } }),
    );

    mockTx.academicProgram.findFirst.mockResolvedValueOnce({
      id: 'prog-1',
      code: 'BSCS',
      durationYears: 3,
      plans: [],
    });
    mockTx.cohort.findUnique.mockResolvedValueOnce({ id: 'existing-cohort' });

    const conflictRes = await createCohortStream(
      new NextRequest('https://talora.test/api/v1/admin/cohorts', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ programId: 'prog-1', intakeYear: 2025, stream: 'Day' }),
      }),
    );
    expect(conflictRes.status).toBe(409);
  });

  it('creates an isolated stream cohort and syncs active-year ClassCohort + curriculum offerings', async () => {
    mockTx.academicProgram.findFirst.mockResolvedValueOnce({
      id: 'prog-1',
      code: 'BSCS',
      durationYears: 3,
      plans: [
        {
          versions: [
            {
              id: 'ver-1',
              version: 1,
              effectiveFromYear: 2025,
              entries: [
                {
                  id: 'entry-1',
                  courseUnitId: 'unit-1',
                  studyYear: 2,
                  semesterNumber: 2,
                  minGroupSize: 5,
                  maxGroupSize: 10,
                  enrollmentRequiresApproval: null,
                  courseUnit: { id: 'unit-1', institutionId: 'inst-1' },
                },
              ],
            },
          ],
        },
      ],
    });
    mockTx.cohort.findUnique.mockResolvedValueOnce(null);
    mockTx.cohort.create.mockResolvedValueOnce({
      id: 'cohort-day-a',
      programId: 'prog-1',
      name: 'BSCS 2025 intake · Day A',
      intakeYear: 2025,
      stream: 'Day A',
      durationYears: 3,
      isActive: true,
    });
    mockTx.academicYear.findFirst.mockResolvedValueOnce({
      id: 'ay-2026',
      startYear: 2026,
      terms: [{ id: 'term-2', semesterNumber: 2 }],
      generation: { id: 'gen-1' },
    });
    mockTx.classCohort.create.mockResolvedValueOnce({ id: 'class-day-a' });
    mockTx.courseOffering.createMany.mockResolvedValueOnce({ count: 1 });

    const res = await createCohortStream(
      new NextRequest('https://talora.test/api/v1/admin/cohorts', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ programId: 'prog-1', intakeYear: 2025, stream: '  Day   A ' }),
      }),
    );

    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.data).toMatchObject({
      cohort: { id: 'cohort-day-a', stream: 'Day A', name: 'BSCS 2025 intake · Day A' },
      classCohortId: 'class-day-a',
      createdOfferings: 1,
    });
    expect(mockTx.classCohort.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          name: 'BSCS Year 2 · Day A (2025 intake)',
          cohortId: 'cohort-day-a',
          studyYear: 2,
        }),
      }),
    );
    expect(mockTx.courseOffering.createMany).toHaveBeenCalledTimes(1);
  });

  it('labels an existing legacy cohort stream while preserving past-year class history', async () => {
    mockTx.cohort.findFirst.mockResolvedValueOnce({
      id: 'cohort-legacy',
      programId: 'prog-1',
      intakeYear: 2025,
      stream: '',
      program: { id: 'prog-1', code: 'BSCS', institutionId: 'inst-1' },
      classes: [
        { id: 'class-past', studyYear: 1, academicYear: { startYear: 2025 } },
        { id: 'class-current', studyYear: 2, academicYear: { startYear: 2026 } },
      ],
    });
    mockTx.cohort.findUnique.mockResolvedValueOnce(null);
    mockTx.cohort.update.mockResolvedValueOnce({
      id: 'cohort-legacy',
      programId: 'prog-1',
      name: 'BSCS 2025 intake · Day',
      intakeYear: 2025,
      stream: 'Day',
      durationYears: 3,
      isActive: true,
    });
    mockTx.academicYear.findFirst.mockResolvedValueOnce({ startYear: 2026 });
    mockTx.classCohort.update.mockResolvedValueOnce({ id: 'class-current' });

    const res = await renameCohortStream(
      new NextRequest('https://talora.test/api/v1/admin/cohorts/cohort-legacy', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ stream: 'Day' }),
      }),
      { params: Promise.resolve({ id: 'cohort-legacy' }) },
    );

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data).toMatchObject({
      cohort: { stream: 'Day', name: 'BSCS 2025 intake · Day' },
      updatedClassesCount: 1,
    });
    expect(mockTx.classCohort.update).toHaveBeenCalledTimes(1);
    expect(mockTx.classCohort.update).toHaveBeenCalledWith({
      where: { id: 'class-current' },
      data: { name: 'BSCS Year 2 · Day (2025 intake)' },
    });
  });
});
