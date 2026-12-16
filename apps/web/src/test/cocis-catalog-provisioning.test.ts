import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  MAK_2026_2027_CALENDAR,
  MAK_COCIS_PROGRAMS,
  buildCocisActiveCohorts,
  collectSemester2OfferingSpecs,
  collectUniqueCocisCourseUnits,
} from '@talora/domain/cocis-catalog';
import { offeringCreationKey, offeringGenerationKey } from '@talora/domain/academic-planning';

const mockTx = {
  academicProgram: { findMany: vi.fn(), createMany: vi.fn(), updateMany: vi.fn() },
  courseUnit: { findMany: vi.fn(), createMany: vi.fn() },
  curriculumPlan: { createMany: vi.fn(), findMany: vi.fn() },
  curriculumPlanVersion: { create: vi.fn() },
  curriculumPlanEntry: { createMany: vi.fn() },
  academicYear: { updateMany: vi.fn(), upsert: vi.fn() },
  academicTerm: { updateMany: vi.fn(), upsert: vi.fn() },
  cohort: { findMany: vi.fn(), createMany: vi.fn() },
  classCohort: { findMany: vi.fn(), createMany: vi.fn() },
  courseOffering: { findMany: vi.fn(), createMany: vi.fn() },
  auditLog: { create: vi.fn() },
};

vi.mock('@talora/database', () => ({
  db: {
    $transaction: vi.fn(async (cb: (tx: typeof mockTx) => Promise<unknown>) => cb(mockTx)),
  },
}));

import { db } from '@talora/database';
import { applyCocisCatalogProvisioning } from '@/lib/cocis-catalog-provisioning';

const uniqueUnits = collectUniqueCocisCourseUnits();
const activeCohorts = buildCocisActiveCohorts(MAK_2026_2027_CALENDAR.startYear);
const sem2Specs = collectSemester2OfferingSpecs(MAK_2026_2027_CALENDAR.startYear);

describe('applyCocisCatalogProvisioning (batched bulk transactions)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockTx.academicYear.updateMany.mockResolvedValue({ count: 0 });
    mockTx.academicTerm.updateMany.mockResolvedValue({ count: 0 });
    mockTx.academicYear.upsert.mockResolvedValue({ id: 'ay-2026', name: '2026/2027' });
    mockTx.academicTerm.upsert
      .mockResolvedValueOnce({ id: 'term-1' })
      .mockResolvedValueOnce({ id: 'term-2', name: 'Semester 2 2026/2027' });
    mockTx.academicProgram.updateMany.mockResolvedValue({ count: 0 });
    mockTx.curriculumPlan.createMany.mockResolvedValue({ count: 5 });
    mockTx.curriculumPlanEntry.createMany.mockResolvedValue({ count: 1 });
    mockTx.auditLog.create.mockResolvedValue({ id: 'audit-1' });
  });

  it('provisions a fresh institution using single batched createMany calls per entity', async () => {
    const allPrograms = MAK_COCIS_PROGRAMS.map((p, i) => ({
      id: `prog-${i}`,
      code: p.code,
      defaultStreams: [...p.defaultStreams],
    }));
    const allUnits = uniqueUnits.map((u, i) => ({ id: `unit-${i}`, code: u.code }));
    const programIdByCode = new Map(allPrograms.map((p) => [p.code, p.id]));
    const allCohorts = activeCohorts.map((c, i) => ({
      id: `cohort-${i}`,
      programId: programIdByCode.get(c.programCode)!,
      intakeYear: c.intakeYear,
      stream: c.stream,
    }));
    const allClasses = allCohorts.map((c, i) => ({ id: `class-${i}`, cohortId: c.id }));

    mockTx.academicProgram.findMany
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce(allPrograms);
    mockTx.academicProgram.createMany.mockResolvedValue({ count: allPrograms.length });

    mockTx.courseUnit.findMany
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce(allUnits);
    mockTx.courseUnit.createMany.mockResolvedValue({ count: allUnits.length });

    mockTx.curriculumPlan.findMany.mockResolvedValue(
      allPrograms.map((p, i) => ({ id: `plan-${i}`, programId: p.id, versions: [] })),
    );
    mockTx.curriculumPlanVersion.create
      .mockResolvedValueOnce({ id: 'ver-1' })
      .mockResolvedValueOnce({ id: 'ver-2' })
      .mockResolvedValueOnce({ id: 'ver-3' });

    mockTx.cohort.findMany
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce(allCohorts);
    mockTx.cohort.createMany.mockResolvedValue({ count: allCohorts.length });

    mockTx.classCohort.findMany
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce(allClasses);
    mockTx.classCohort.createMany.mockResolvedValue({ count: allClasses.length });

    mockTx.courseOffering.findMany.mockResolvedValueOnce([]);
    mockTx.courseOffering.createMany.mockResolvedValue({ count: sem2Specs.length });

    const result = await applyCocisCatalogProvisioning('inst-1', 'admin-1', {
      markSemester2Current: true,
    });

    expect(db.$transaction).toHaveBeenCalledWith(expect.any(Function), {
      maxWait: 10_000,
      timeout: 45_000,
    });
    expect(mockTx.courseUnit.createMany).toHaveBeenCalledTimes(1);
    expect(mockTx.courseUnit.createMany.mock.calls[0][0].data).toHaveLength(uniqueUnits.length);
    expect(mockTx.curriculumPlanEntry.createMany).toHaveBeenCalledTimes(1);
    expect(mockTx.cohort.createMany).toHaveBeenCalledTimes(1);
    expect(mockTx.classCohort.createMany).toHaveBeenCalledTimes(1);
    expect(mockTx.courseOffering.createMany).toHaveBeenCalledTimes(1);
    expect(mockTx.courseOffering.createMany.mock.calls[0][0].data).toHaveLength(sem2Specs.length);

    expect(result.created).toEqual({
      programs: MAK_COCIS_PROGRAMS.length,
      courseUnits: uniqueUnits.length,
      curriculumVersions: 3,
      cohorts: activeCohorts.length,
      classCohorts: activeCohorts.length,
      semester2Offerings: sem2Specs.length,
    });
    expect(result.alreadyExisting).toEqual({
      programs: 0,
      courseUnits: 0,
      cohorts: 0,
      classCohorts: 0,
      semester2Offerings: 0,
    });
  });

  it('creates only missing units when some course units already exist', async () => {
    const allPrograms = MAK_COCIS_PROGRAMS.map((p, i) => ({
      id: `prog-${i}`,
      code: p.code,
      defaultStreams: [...p.defaultStreams],
    }));
    const existingFiveUnits = uniqueUnits.slice(0, 5).map((u, i) => ({ id: `unit-${i}`, code: u.code }));
    const missingUnits = uniqueUnits.slice(5).map((u, i) => ({ id: `unit-${i + 5}`, code: u.code }));
    const programIdByCode = new Map(allPrograms.map((p) => [p.code, p.id]));
    const allCohorts = activeCohorts.map((c, i) => ({
      id: `cohort-${i}`,
      programId: programIdByCode.get(c.programCode)!,
      intakeYear: c.intakeYear,
      stream: c.stream,
    }));
    const allClasses = allCohorts.map((c, i) => ({ id: `class-${i}`, cohortId: c.id }));

    mockTx.academicProgram.findMany
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce(allPrograms);
    mockTx.academicProgram.createMany.mockResolvedValue({ count: allPrograms.length });

    mockTx.courseUnit.findMany
      .mockResolvedValueOnce(existingFiveUnits)
      .mockResolvedValueOnce(missingUnits);
    mockTx.courseUnit.createMany.mockResolvedValue({ count: missingUnits.length });

    mockTx.curriculumPlan.findMany.mockResolvedValue(
      allPrograms.map((p, i) => ({ id: `plan-${i}`, programId: p.id, versions: [] })),
    );
    mockTx.curriculumPlanVersion.create
      .mockResolvedValueOnce({ id: 'ver-1' })
      .mockResolvedValueOnce({ id: 'ver-2' })
      .mockResolvedValueOnce({ id: 'ver-3' });

    mockTx.cohort.findMany
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce(allCohorts);
    mockTx.cohort.createMany.mockResolvedValue({ count: allCohorts.length });

    mockTx.classCohort.findMany
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce(allClasses);
    mockTx.classCohort.createMany.mockResolvedValue({ count: allClasses.length });

    mockTx.courseOffering.findMany.mockResolvedValueOnce([]);
    mockTx.courseOffering.createMany.mockResolvedValue({ count: sem2Specs.length });

    const result = await applyCocisCatalogProvisioning('inst-1', 'admin-1');

    expect(mockTx.courseUnit.createMany).toHaveBeenCalledTimes(1);
    expect(mockTx.courseUnit.createMany.mock.calls[0][0].data).toHaveLength(uniqueUnits.length - 5);
    expect(result.created.courseUnits).toBe(uniqueUnits.length - 5);
    expect(result.alreadyExisting.courseUnits).toBe(5);
  });

  it('is cleanly idempotent when all programs, units, cohorts, classes, and offerings exist', async () => {
    const allPrograms = MAK_COCIS_PROGRAMS.map((p, i) => ({
      id: `prog-${i}`,
      code: p.code,
      defaultStreams: [...p.defaultStreams],
    }));
    const allUnits = uniqueUnits.map((u, i) => ({ id: `unit-${i}`, code: u.code }));
    const programIdByCode = new Map(allPrograms.map((p) => [p.code, p.id]));
    const unitIdByCode = new Map(allUnits.map((u) => [u.code, u.id]));
    const allCohorts = activeCohorts.map((c, i) => ({
      id: `cohort-${i}`,
      programId: programIdByCode.get(c.programCode)!,
      intakeYear: c.intakeYear,
      stream: c.stream,
    }));
    const cohortBySpecKey = new Map(
      activeCohorts.map((c, i) => [`${c.programCode}:${c.intakeYear}:${c.stream}`, allCohorts[i]]),
    );
    const allClasses = allCohorts.map((c, i) => ({ id: `class-${i}`, cohortId: c.id }));
    const classByCohortId = new Map(allClasses.map((cl) => [cl.cohortId, cl]));

    mockTx.academicProgram.findMany.mockResolvedValueOnce(allPrograms);
    mockTx.courseUnit.findMany.mockResolvedValueOnce(allUnits);
    mockTx.curriculumPlan.findMany.mockResolvedValue(
      allPrograms.map((p, i) => ({ id: `plan-${i}`, programId: p.id, versions: [{ id: `ver-${i}` }] })),
    );
    mockTx.cohort.findMany.mockResolvedValueOnce(allCohorts);
    mockTx.classCohort.findMany.mockResolvedValueOnce(allClasses);
    mockTx.courseOffering.findMany.mockResolvedValueOnce(
      sem2Specs.map((spec) => {
        const cohort = cohortBySpecKey.get(`${spec.programCode}:${spec.intakeYear}:${spec.stream}`)!;
        const classCohort = classByCohortId.get(cohort.id)!;
        const unitId = unitIdByCode.get(spec.unitCode)!;
        return {
          unitId,
          classId: classCohort.id,
          creationKey: offeringCreationKey(unitId, 'term-2', classCohort.id),
          generationKey: offeringGenerationKey('ay-2026', cohort.id, unitId, 'term-2'),
        };
      }),
    );

    const result = await applyCocisCatalogProvisioning('inst-1', null);

    expect(mockTx.academicProgram.createMany).not.toHaveBeenCalled();
    expect(mockTx.courseUnit.createMany).not.toHaveBeenCalled();
    expect(mockTx.curriculumPlanVersion.create).not.toHaveBeenCalled();
    expect(mockTx.curriculumPlanEntry.createMany).not.toHaveBeenCalled();
    expect(mockTx.cohort.createMany).not.toHaveBeenCalled();
    expect(mockTx.classCohort.createMany).not.toHaveBeenCalled();
    expect(mockTx.courseOffering.createMany).not.toHaveBeenCalled();
    expect(mockTx.auditLog.create).not.toHaveBeenCalled();

    expect(result.created).toEqual({
      programs: 0,
      courseUnits: 0,
      curriculumVersions: 0,
      cohorts: 0,
      classCohorts: 0,
      semester2Offerings: 0,
    });
    expect(result.alreadyExisting).toEqual({
      programs: MAK_COCIS_PROGRAMS.length,
      courseUnits: uniqueUnits.length,
      cohorts: activeCohorts.length,
      classCohorts: activeCohorts.length,
      semester2Offerings: sem2Specs.length,
    });
  });
});
