import { beforeEach, describe, expect, it, vi } from 'vitest';
import { generateAcademicYear } from '../lib/academic-planning';

vi.mock('@talora/database', () => ({ db: {} }));

function transactionClient() {
  const cohorts = [
    { id: 'cohort-2024', name: 'CS 2024 intake', intakeYear: 2024, durationYears: 4, isActive: true, programId: 'program-1', createdAt: new Date() },
    { id: 'cohort-2025', name: 'CS 2025 intake', intakeYear: 2025, durationYears: 4, isActive: true, programId: 'program-1', createdAt: new Date() },
  ];
  const entries = [
    { id: 'entry-y1', courseUnitId: 'unit-y1', studyYear: 1, semesterNumber: 1, minGroupSize: 5, maxGroupSize: 10, enrollmentRequiresApproval: null, courseUnit: { id: 'unit-y1', institutionId: 'institution-1' } },
    { id: 'entry-y2', courseUnitId: 'unit-y2', studyYear: 2, semesterNumber: 1, minGroupSize: 5, maxGroupSize: 10, enrollmentRequiresApproval: null, courseUnit: { id: 'unit-y2', institutionId: 'institution-1' } },
    { id: 'entry-y3', courseUnitId: 'unit-y3', studyYear: 3, semesterNumber: 1, minGroupSize: 5, maxGroupSize: 10, enrollmentRequiresApproval: null, courseUnit: { id: 'unit-y3', institutionId: 'institution-1' } },
    { id: 'entry-y4', courseUnitId: 'unit-y4', studyYear: 4, semesterNumber: 1, minGroupSize: 5, maxGroupSize: 10, enrollmentRequiresApproval: null, courseUnit: { id: 'unit-y4', institutionId: 'institution-1' } },
  ];
  return {
    academicYear: { findUnique: vi.fn().mockResolvedValue({ id: 'year-2026', institutionId: 'institution-1', startYear: 2026, terms: [{ id: 'term-1', semesterNumber: 1 }], institution: { id: 'institution-1' } }) },
    academicProgram: { findMany: vi.fn().mockResolvedValue([{ id: 'program-1', code: 'CS', durationYears: 4, acceptsNewIntake: true, cohorts, plans: [{ versions: [{ id: 'version-1', version: 1, effectiveFromYear: 2025, entries }] }] }]) },
    cohort: { upsert: vi.fn(async ({ create }: { create: { durationYears: number; name: string; intakeYear: number } }) => ({ id: 'cohort-new', ...create })) },
    classCohort: {
      findFirst: vi.fn(async ({ where }: { where: { cohortId: string } }) => ({ id: `class-previous-${where.cohortId}` })),
      upsert: vi.fn(async ({ create }: { create: { cohortId: string } }) => ({ id: `class-${create.cohortId}` })),
    },
    userRole: { findMany: vi.fn().mockResolvedValue([{ userId: 'student-1', role: 'STUDENT' }, { userId: 'rep-1', role: 'CLASS_REPRESENTATIVE' }]), upsert: vi.fn().mockResolvedValue({}) },
    curriculumPlanEntry: { findMany: vi.fn(async ({ where }: { where: { studyYear: number } }) => entries.filter(entry => entry.studyYear === where.studyYear)) },
    academicYearGeneration: { upsert: vi.fn().mockResolvedValue({ id: 'generation-1' }), update: vi.fn().mockResolvedValue({}) },
    courseOffering: {
      findMany: vi.fn().mockResolvedValue([]),
      update: vi.fn().mockResolvedValue({}),
      upsert: vi.fn().mockResolvedValue({ id: 'offering-1' }),
    },
  };
}

describe('academic year curriculum generation', () => {
  beforeEach(() => vi.clearAllMocks());

  it('creates offerings for continuing cohorts at their next year and the new intake', async () => {
    const tx = transactionClient();
    const result = await generateAcademicYear(tx as never, 'year-2026', 'admin-1');

    expect(result).toMatchObject({ classes: 3, offerings: 3 });
    expect(tx.classCohort.upsert).toHaveBeenCalledTimes(3);
    expect(tx.courseOffering.upsert).toHaveBeenCalledTimes(3);
    expect(tx.courseOffering.upsert).toHaveBeenCalledWith(expect.objectContaining({
      where: { creationKey: 'v1:["unit-y3","term-1","class-cohort-2024"]' },
      create: expect.objectContaining({ generationKey: 'year-2026:cohort-2024:unit-y3:term-1' }),
    }));
    expect(tx.academicYearGeneration.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: 'COMPLETED' }) }));
  });

  it('keeps each cohort duration fixed when the program duration changes for new intakes', async () => {
    const tx = transactionClient();
    const programs = await tx.academicProgram.findMany();
    programs[0].durationYears = 3;
    const academicYear = await tx.academicYear.findUnique();
    academicYear.startYear = 2027;
    const result = await generateAcademicYear(tx as never, 'year-2026', 'admin-1');

    expect(result).toMatchObject({ classes: 3 });
    expect(tx.cohort.upsert).toHaveBeenCalledWith(expect.objectContaining({
      create: expect.objectContaining({ durationYears: 3, intakeYear: 2027 }),
    }));
    expect(tx.classCohort.upsert).toHaveBeenCalledWith(expect.objectContaining({
      create: expect.objectContaining({ cohortId: 'cohort-2024', name: expect.stringContaining('Year 4') }),
    }));
  });

  it('rejects a generated course unit from another institution', async () => {
    const tx = transactionClient();
    const program = await tx.academicProgram.findMany();
    program[0].plans[0].versions[0].entries[0].courseUnit.institutionId = 'other-institution';
    await expect(generateAcademicYear(tx as never, 'year-2026', 'admin-1')).rejects.toThrow('CURRICULUM_UNIT_INSTITUTION_MISMATCH');
    expect(tx.courseOffering.upsert).not.toHaveBeenCalled();
  });

  it('stops generation for ambiguous legacy duplicate offerings instead of adding another copy', async () => {
    const tx = transactionClient();
    tx.courseOffering.findMany.mockResolvedValue([{ id: 'legacy-1', creationKey: null }, { id: 'legacy-2', creationKey: null }] as never);
    await expect(generateAcademicYear(tx as never, 'year-2026', 'admin-1')).rejects.toThrow('DUPLICATE_COURSE_OFFERINGS_REQUIRE_REVIEW');
    expect(tx.courseOffering.upsert).not.toHaveBeenCalled();
  });
});
