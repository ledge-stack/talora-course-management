import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { db } from '@talora/database';
import {
  generateAcademicYear,
  previewAcademicYear,
} from '../lib/academic-planning';
import { loadCurrentScope } from '../lib/authorization';
import { POST as retryGenerateRoute } from '../app/api/v1/admin/academic-years/[id]/generate/route';

vi.mock('@talora/database', () => ({
  db: {
    academicProgram: { findMany: vi.fn() },
    academicYear: { findFirst: vi.fn() },
    classCohort: { findMany: vi.fn() },
    courseOffering: { findMany: vi.fn() },
    user: { findUnique: vi.fn() },
    academicYearGeneration: { upsert: vi.fn() },
    $transaction: vi.fn(),
  },
}));

vi.mock('../lib/authorization', () => ({
  loadCurrentScope: vi.fn(),
  UnauthorizedError: class UnauthorizedError extends Error {},
}));

vi.mock('../lib/api-logging', () => ({
  logApiError: vi.fn(),
}));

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
    academicYear: { findUnique: vi.fn().mockResolvedValue({ id: 'year-2026', name: '2026/2027', institutionId: 'institution-1', startYear: 2026, terms: [{ id: 'term-1', semesterNumber: 1 }], institution: { id: 'institution-1' } }) },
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
    auditLog: {
      create: vi.fn().mockResolvedValue({}),
    },
  };
}

describe('academic year curriculum generation and preview', () => {
  beforeEach(() => vi.clearAllMocks());

  it('creates offerings for continuing cohorts at their next year and the new intake', async () => {
    const tx = transactionClient();
    const result = await generateAcademicYear(tx as never, 'year-2026', 'admin-1');

    expect(result).toMatchObject({ classes: 3, offerings: 3, created: 3, alreadyExisting: 0, conflicts: 0 });
    expect(tx.classCohort.upsert).toHaveBeenCalledTimes(3);
    expect(tx.courseOffering.upsert).toHaveBeenCalledTimes(3);
    expect(tx.courseOffering.upsert).toHaveBeenCalledWith(expect.objectContaining({
      where: { creationKey: 'v1:["unit-y3","term-1","class-cohort-2024"]' },
      update: {},
      create: expect.objectContaining({ generationKey: 'year-2026:cohort-2024:unit-y3:term-1' }),
    }));
    expect(tx.academicYearGeneration.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: 'COMPLETED' }) }));
    expect(tx.auditLog.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ action: 'ACADEMIC_YEAR_PUBLISHED' }),
    }));
  });

  it('keeps repeat publish idempotent, preserves historical/existing offerings, and reports accurate created/existing counts', async () => {
    const tx = transactionClient();
    tx.courseOffering.findMany.mockImplementation(async ({ where }: { where: { unitId: string } }) => {
      if (where.unitId === 'unit-y3') {
        // Legacy null creationKey existing row -> only backfills creationKey, never overwrites bounds/version
        return [{ id: 'existing-legacy', creationKey: null }] as never;
      }
      return [{ id: `existing-${where.unitId}`, creationKey: `v1:["${where.unitId}","term-1","class"]` }] as never;
    });

    const repeatResult = await generateAcademicYear(tx as never, 'year-2026', 'admin-1');

    expect(repeatResult).toMatchObject({
      classes: 3,
      offerings: 3,
      created: 0,
      alreadyExisting: 3,
      conflicts: 0,
    });
    expect(tx.courseOffering.upsert).not.toHaveBeenCalled();
    expect(tx.courseOffering.update).toHaveBeenCalledTimes(1);
    expect(tx.courseOffering.update).toHaveBeenCalledWith({
      where: { id: 'existing-legacy' },
      data: { creationKey: 'v1:["unit-y3","term-1","class-cohort-2024"]' },
    });
  });

  it('recovers partial failures by creating only missing offerings and keeping already-existing ones untouched', async () => {
    const tx = transactionClient();
    tx.courseOffering.findMany
      .mockResolvedValueOnce([{ id: 'existing-y3', creationKey: 'v1:["unit-y3","term-1","class-cohort-2024"]' }] as never)
      .mockResolvedValueOnce([{ id: 'existing-y2', creationKey: 'v1:["unit-y2","term-1","class-cohort-2025"]' }] as never)
      .mockResolvedValueOnce([] as never);

    const retryResult = await generateAcademicYear(tx as never, 'year-2026', 'admin-1');

    expect(retryResult).toMatchObject({
      classes: 3,
      offerings: 3,
      created: 1,
      alreadyExisting: 2,
      conflicts: 0,
    });
    expect(tx.courseOffering.upsert).toHaveBeenCalledTimes(1);
    expect(tx.courseOffering.update).not.toHaveBeenCalled();
  });

  it('keeps each cohort duration fixed when the program duration changes and honors plan-version changes per year', async () => {
    const tx = transactionClient();
    const programs = await tx.academicProgram.findMany();
    programs[0].durationYears = 3;
    programs[0].plans[0].versions.push({
      id: 'version-2',
      version: 2,
      effectiveFromYear: 2027,
      entries: programs[0].plans[0].versions[0].entries,
    });
    const academicYear = await tx.academicYear.findUnique();
    academicYear.startYear = 2027;
    const result = await generateAcademicYear(tx as never, 'year-2026', 'admin-1');

    expect(result).toMatchObject({ classes: 3, planVersions: { 'program-1': 'version-2' } });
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

  it('builds a rich preview listing plan version, cohorts, study years, proposed offerings, warnings, and conflicts', async () => {
    vi.mocked(db.academicYear.findFirst).mockResolvedValueOnce({
      id: 'year-2026',
      name: '2026/2027',
      generation: { status: 'FAILED' },
      terms: [{ id: 'term-1', semesterNumber: 1, name: 'Semester 1' }],
    } as never);
    vi.mocked(db.classCohort.findMany).mockResolvedValueOnce([
      { id: 'class-2025', cohortId: 'cohort-2025' },
    ] as never);
    vi.mocked(db.courseOffering.findMany).mockResolvedValueOnce([
      { id: 'off-1', unitId: 'unit-y2', termId: 'term-1', classId: 'class-2025' },
    ] as never);
    vi.mocked(db.academicProgram.findMany).mockResolvedValueOnce([
      {
        id: 'program-1',
        code: 'CS',
        name: 'Computer Science',
        durationYears: 4,
        acceptsNewIntake: true,
        cohorts: [
          { id: 'cohort-2025', name: 'CS 2025 intake', intakeYear: 2025, durationYears: 4, isActive: true },
        ],
        plans: [
          {
            name: 'BSc CS Core Plan',
            versions: [
              {
                id: 'ver-2',
                version: 2,
                effectiveFromYear: 2026,
                entries: [
                  {
                    courseUnitId: 'unit-y1',
                    studyYear: 1,
                    semesterNumber: 1,
                    minGroupSize: 4,
                    maxGroupSize: 8,
                    enrollmentRequiresApproval: null,
                    courseUnit: { id: 'unit-y1', code: 'CSC1101', title: 'Intro Programming', institutionId: 'inst-1' },
                  },
                  {
                    courseUnitId: 'unit-y2',
                    studyYear: 2,
                    semesterNumber: 1,
                    minGroupSize: 4,
                    maxGroupSize: 8,
                    enrollmentRequiresApproval: null,
                    courseUnit: { id: 'unit-y2', code: 'CSC2101', title: 'Data Structures', institutionId: 'inst-1' },
                  },
                ],
              },
            ],
          },
        ],
      },
    ] as never);

    const preview = await previewAcademicYear('inst-1', 2026, [1], { 1: 'Michaelmas' });

    expect(preview.academicYear).toEqual({ name: '2026/2027', startYear: 2026, endYear: 2027 });
    expect(preview.existingAcademicYear).toEqual({ id: 'year-2026', name: '2026/2027', generationStatus: 'FAILED' });
    expect(preview.conflicts[0]).toContain('already exists');
    expect(preview.summary).toEqual({
      classes: 2,
      offerings: 2,
      toCreate: 1,
      alreadyExisting: 1,
      conflicts: 1,
    });
    expect(preview.rows[0].proposedOfferings[0].status).toBe('ALREADY_EXISTS');
    expect(preview.rows[1].proposedOfferings[0].status).toBe('CREATE');
    expect(preview.rows[1].planVersion).toBe(2);
  });

  it('enforces admin-only publishing and handles concurrent P2034 retry conflicts cleanly on generate route', async () => {
    vi.mocked(loadCurrentScope).mockResolvedValueOnce({
      userId: 'rep-1',
      roles: [{ role: 'CLASS_REPRESENTATIVE', classId: 'class-1' }],
    } as never);
    vi.mocked(db.user.findUnique).mockResolvedValueOnce({
      id: 'rep-1',
      institutionId: 'inst-1',
      roles: [{ role: 'CLASS_REPRESENTATIVE', classId: 'class-1' }],
    } as never);

    const repRes = await retryGenerateRoute(
      new NextRequest('https://talora.test/api/v1/admin/academic-years/year-1/generate', {
        method: 'POST',
        headers: { 'x-user-scope': 'scope' },
      }),
      { params: Promise.resolve({ id: 'year-1' }) },
    );
    expect(repRes.status).toBe(403);

    vi.mocked(loadCurrentScope).mockResolvedValueOnce({
      userId: 'admin-1',
      roles: [{ role: 'PLATFORM_ADMIN' }],
    } as never);
    vi.mocked(db.user.findUnique).mockResolvedValueOnce({
      id: 'admin-1',
      institutionId: 'inst-1',
      roles: [{ role: 'PLATFORM_ADMIN', classId: null }],
    } as never);
    vi.mocked(db.academicYear.findFirst).mockResolvedValueOnce({ id: 'year-1' } as never);
    vi.mocked(db.$transaction).mockRejectedValueOnce(Object.assign(new Error('concurrent serialization'), { code: 'P2034' }));

    const concurrentRes = await retryGenerateRoute(
      new NextRequest('https://talora.test/api/v1/admin/academic-years/year-1/generate', {
        method: 'POST',
        headers: { 'x-user-scope': 'scope' },
      }),
      { params: Promise.resolve({ id: 'year-1' }) },
    );
    expect(concurrentRes.status).toBe(409);
  });

  it('previews and generates separate cohorts & classes per stream when defaultStreams are configured', async () => {
    vi.mocked(db.academicProgram.findMany).mockResolvedValueOnce([
      {
        id: 'program-1',
        code: 'BSCS',
        name: 'Computer Science',
        durationYears: 3,
        defaultStreams: ['Day', 'Evening'],
        acceptsNewIntake: true,
        cohorts: [
          { id: 'c-day-2025', name: 'BSCS 2025 intake · Day', intakeYear: 2025, stream: 'Day', durationYears: 3, isActive: true },
          { id: 'c-eve-2025', name: 'BSCS 2025 intake · Evening', intakeYear: 2025, stream: 'Evening', durationYears: 3, isActive: true },
        ],
        plans: [
          {
            id: 'plan-1',
            name: 'BSCS Plan',
            versions: [
              {
                id: 'ver-1',
                version: 1,
                effectiveFromYear: 2025,
                entries: [
                  { courseUnitId: 'unit-1', studyYear: 1, semesterNumber: 1, minGroupSize: 5, maxGroupSize: 10, courseUnit: { id: 'unit-1', code: 'CSC 1100', title: 'Foundations', institutionId: 'inst-1' } },
                  { courseUnitId: 'unit-2', studyYear: 2, semesterNumber: 1, minGroupSize: 5, maxGroupSize: 10, courseUnit: { id: 'unit-2', code: 'CSC 2100', title: 'Systems', institutionId: 'inst-1' } },
                ],
              },
            ],
          },
        ],
      },
    ] as never);
    vi.mocked(db.academicYear.findFirst).mockResolvedValueOnce(null);

    const preview = await previewAcademicYear('inst-1', 2026, [1, 2]);
    expect(preview.rows.map(row => `${row.cohort}:${row.stream}:${row.isNewIntake}`)).toEqual([
      'BSCS 2025 intake · Day:Day:false',
      'BSCS 2025 intake · Evening:Evening:false',
      'BSCS 2026 intake · Day:Day:true',
      'BSCS 2026 intake · Evening:Evening:true',
    ]);

    const tx = transactionClient();
    const programs = await tx.academicProgram.findMany();
    programs[0].defaultStreams = ['Day A', 'Day B'];
    await generateAcademicYear(tx as never, 'year-2026', 'admin-1');
    expect(tx.cohort.upsert).toHaveBeenCalledWith(expect.objectContaining({
      where: { programId_intakeYear_stream: { programId: 'program-1', intakeYear: 2026, stream: 'Day A' } },
      create: expect.objectContaining({ stream: 'Day A', name: 'CS 2026 intake · Day A' }),
    }));
    expect(tx.cohort.upsert).toHaveBeenCalledWith(expect.objectContaining({
      where: { programId_intakeYear_stream: { programId: 'program-1', intakeYear: 2026, stream: 'Day B' } },
      create: expect.objectContaining({ stream: 'Day B', name: 'CS 2026 intake · Day B' }),
    }));
  });
});
