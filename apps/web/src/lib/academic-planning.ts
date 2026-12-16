import { db } from '@talora/database';
import type { Prisma } from '@prisma/client';
import { UnauthorizedError, loadCurrentScope } from '@/lib/authorization';
import type { NextRequest } from 'next/server';
import {
  formatClassCohortName,
  formatCohortName,
  offeringCreationKey,
  offeringGenerationKey,
  selectCurriculumVersion,
  studyYearForCohort,
} from '@talora/domain/academic-planning';
import type { UserScope } from '@talora/auth';
import { logApiError } from '@/lib/api-logging';

type AcademicActorResult =
  | { actor: { id: string; institutionId: string }; roles: UserScope['roles'] }
  | { response: { status: 401; error: string } };

export type ProposedOfferingStatus = 'CREATE' | 'ALREADY_EXISTS' | 'CONFLICT';

export type ProposedOfferingPreview = {
  courseUnitId: string;
  courseCode: string;
  courseTitle: string;
  semesterNumber: number;
  termName: string;
  minGroupSize: number;
  maxGroupSize: number;
  enrollmentRequiresApproval: boolean | null;
  status: ProposedOfferingStatus;
  conflictReason?: string;
};

export type AcademicPreviewRow = {
  programId: string;
  programCode: string;
  programName: string;
  planName: string;
  planVersionId: string;
  planVersion: number;
  effectiveFromYear: number;
  cohort: string;
  cohortId: string | null;
  intakeYear: number;
  stream: string;
  isNewIntake: boolean;
  durationYears: number;
  studyYear: number;
  courses: number;
  proposedOfferings: ProposedOfferingPreview[];
};

export type AcademicYearPreview = {
  academicYear: {
    name: string;
    startYear: number;
    endYear: number;
  };
  existingAcademicYear: {
    id: string;
    name: string;
    generationStatus: string | null;
  } | null;
  rows: AcademicPreviewRow[];
  warnings: string[];
  conflicts: string[];
  classes: number;
  offerings: number;
  summary: {
    classes: number;
    offerings: number;
    toCreate: number;
    alreadyExisting: number;
    conflicts: number;
  };
};

export async function getAcademicActor(request: NextRequest): Promise<AcademicActorResult> {
  const header = request.headers.get('x-user-scope');
  if (!header) return { response: { status: 401 as const, error: 'Unauthorized' } };
  const scope = await loadCurrentScope(header);
  const actor = await db.user.findUnique({
    where: { id: scope.userId },
    select: { id: true, institutionId: true, roles: { select: { role: true, classId: true } } },
  });
  if (!actor) return { response: { status: 401 as const, error: 'Unauthorized' } };
  return { actor, roles: scope.roles };
}

export function isInstitutionAdmin(roles: { role: string }[]) {
  return roles.some(role => role.role === 'PLATFORM_ADMIN');
}

export function respondAcademicError(
  error: unknown,
  request?: Pick<Request, 'headers'>,
  action = 'ACADEMIC_PLANNING',
) {
  if (error instanceof UnauthorizedError) return Response.json({ error: 'Unauthorized' }, { status: 401 });
  logApiError('Academic planning request failed', error, { request, module: 'AcademicPlanning', action });
  return Response.json({ error: 'Unable to complete academic planning request.' }, { status: 500 });
}

export function generationFailureMessage(error: unknown): string {
  const code = error instanceof Error ? error.message : '';
  switch (code) {
    case 'ACADEMIC_YEAR_TERMS_REQUIRED':
      return 'Add at least one numbered semester to the academic year before generating offerings.';
    case 'CURRICULUM_UNIT_INSTITUTION_MISMATCH':
      return 'A curriculum entry references a course unit outside this institution. Correct the curriculum plan before retrying.';
    case 'CURRICULUM_SEMESTER_NOT_CONFIGURED':
      return 'A curriculum placement uses a semester missing from this academic year. Add that semester and retry.';
    case 'DUPLICATE_COURSE_OFFERINGS_REQUIRE_REVIEW':
      return 'Several existing offerings match the same course, class, and term. An administrator must resolve the duplicates before retrying.';
    default:
      return 'Generation did not complete. Review the curriculum and term setup before retrying.';
  }
}

export async function previewAcademicYear(
  institutionId: string,
  startYear: number,
  semesters: number[],
  termLabels: Record<number, string> = {},
): Promise<AcademicYearPreview> {
  const [programs, existingYear] = await Promise.all([
    db.academicProgram.findMany({
      where: { institutionId, isActive: true },
      include: {
        cohorts: { where: { isActive: true } },
        plans: {
          where: { institutionId },
          include: {
            versions: {
              include: {
                entries: {
                  include: {
                    courseUnit: {
                      select: { id: true, code: true, title: true, institutionId: true },
                    },
                  },
                },
              },
            },
          },
        },
      },
      orderBy: { code: 'asc' },
    }),
    db.academicYear?.findFirst
      ? db.academicYear.findFirst({
          where: { institutionId, startYear },
          select: {
            id: true,
            name: true,
            generation: { select: { status: true } },
            terms: { select: { id: true, semesterNumber: true, name: true } },
          },
        })
      : Promise.resolve(null),
  ]);

  const warnings: string[] = [];
  const conflicts: string[] = [];
  const rows: AcademicPreviewRow[] = [];

  if (existingYear) {
    conflicts.push(
      `Academic year ${startYear}/${startYear + 1} already exists. Use Generation history below to idempotently retry or verify publishing without rewriting existing offerings.`,
    );
  }

  const existingClassByCohortId = new Map<string, string>();
  const existingOfferingCounts = new Map<string, number>();
  const existingTermBySemester = new Map<number, { id: string; name: string }>();

  if (existingYear) {
    for (const term of existingYear.terms ?? []) {
      if (term.semesterNumber != null) {
        existingTermBySemester.set(term.semesterNumber, { id: term.id, name: term.name });
      }
    }

    const [existingClasses, existingOfferings] = await Promise.all([
      db.classCohort?.findMany
        ? db.classCohort.findMany({
            where: { academicYearId: existingYear.id },
            select: { id: true, cohortId: true },
          })
        : Promise.resolve([]),
      db.courseOffering?.findMany
        ? db.courseOffering.findMany({
            where: { term: { academicYearId: existingYear.id } },
            select: { id: true, unitId: true, termId: true, classId: true },
          })
        : Promise.resolve([]),
    ]);

    for (const cls of existingClasses) {
      if (cls.cohortId) existingClassByCohortId.set(cls.cohortId, cls.id);
    }
    for (const off of existingOfferings) {
      const key = `${off.unitId}:${off.termId}:${off.classId}`;
      existingOfferingCounts.set(key, (existingOfferingCounts.get(key) ?? 0) + 1);
    }
  }

  if (programs.length === 0) {
    warnings.push('Add an active program with a curriculum plan before creating an academic year.');
  }

  let toCreate = 0;
  let alreadyExisting = 0;

  for (const program of programs) {
    const plan = program.plans[0];
    if (!plan) {
      warnings.push(`${program.code} has no curriculum plan.`);
      continue;
    }

    const version = selectCurriculumVersion(plan.versions, startYear);
    if (!version) {
      warnings.push(`${program.code} has no curriculum version effective for ${startYear}.`);
      continue;
    }

    const cohorts: Array<{
      id: string | null;
      name: string;
      intakeYear: number;
      stream: string;
      durationYears: number;
      isNewIntake: boolean;
    }> = program.cohorts.map(cohort => ({
      id: cohort.id,
      name: cohort.name,
      intakeYear: cohort.intakeYear,
      stream: cohort.stream ?? '',
      durationYears: cohort.durationYears,
      isNewIntake: false,
    }));

    if (program.acceptsNewIntake) {
      const targetStreams = program.defaultStreams?.length ? program.defaultStreams : [''];
      for (const stream of targetStreams) {
        if (!cohorts.some(cohort => cohort.intakeYear === startYear && cohort.stream === stream)) {
          cohorts.push({
            id: null,
            name: formatCohortName(program.code, startYear, stream),
            intakeYear: startYear,
            stream,
            durationYears: program.durationYears,
            isNewIntake: true,
          });
        }
      }
    }

    for (const cohort of cohorts) {
      const studyYear = studyYearForCohort(cohort.intakeYear, startYear, cohort.durationYears);
      if (studyYear == null) continue;

      const entries = version.entries
        .filter(entry => entry.studyYear === studyYear)
        .slice()
        .sort(
          (a, b) =>
            a.semesterNumber - b.semesterNumber ||
            (a.courseUnit?.code ?? '').localeCompare(b.courseUnit?.code ?? ''),
        );

      const missingSemesters = Array.from(
        new Set(entries.map(entry => entry.semesterNumber).filter(semester => !semesters.includes(semester))),
      );
      if (missingSemesters.length) {
        warnings.push(`${program.code}, ${cohort.name}: semester ${missingSemesters.join(', ')} is missing from the new academic year.`);
      }
      if (entries.length === 0) {
        warnings.push(`${program.code}, ${cohort.name}: no course units are planned for Year ${studyYear}.`);
      }

      const existingClassId = cohort.id ? existingClassByCohortId.get(cohort.id) : undefined;
      const proposedOfferings: ProposedOfferingPreview[] = entries.map(entry => {
        const unitInstitutionId = entry.courseUnit?.institutionId ?? institutionId;
        const unitCode = entry.courseUnit?.code ?? entry.courseUnitId;
        const unitTitle = entry.courseUnit?.title ?? 'Course unit';
        const termName =
          termLabels[entry.semesterNumber] ||
          existingTermBySemester.get(entry.semesterNumber)?.name ||
          `Semester ${entry.semesterNumber}`;

        if (unitInstitutionId !== institutionId) {
          const reason = `${program.code} references a course unit outside this institution (${unitCode}). Correct the curriculum plan before publishing.`;
          if (!conflicts.includes(reason)) conflicts.push(reason);
          return {
            courseUnitId: entry.courseUnitId,
            courseCode: unitCode,
            courseTitle: unitTitle,
            semesterNumber: entry.semesterNumber,
            termName,
            minGroupSize: entry.minGroupSize,
            maxGroupSize: entry.maxGroupSize,
            enrollmentRequiresApproval: entry.enrollmentRequiresApproval ?? null,
            status: 'CONFLICT',
            conflictReason: 'Outside this institution',
          };
        }

        const existingTerm = existingTermBySemester.get(entry.semesterNumber);
        if (existingYear && existingClassId && existingTerm) {
          const matchCount = existingOfferingCounts.get(`${entry.courseUnitId}:${existingTerm.id}:${existingClassId}`) ?? 0;
          if (matchCount > 1) {
            const reason = `Multiple existing offerings found for ${unitCode} in ${cohort.name} (${termName}). Resolve duplicates before publishing.`;
            if (!conflicts.includes(reason)) conflicts.push(reason);
            return {
              courseUnitId: entry.courseUnitId,
              courseCode: unitCode,
              courseTitle: unitTitle,
              semesterNumber: entry.semesterNumber,
              termName,
              minGroupSize: entry.minGroupSize,
              maxGroupSize: entry.maxGroupSize,
              enrollmentRequiresApproval: entry.enrollmentRequiresApproval ?? null,
              status: 'CONFLICT',
              conflictReason: 'Duplicate offerings require review',
            };
          }
          if (matchCount === 1) {
            alreadyExisting += 1;
            return {
              courseUnitId: entry.courseUnitId,
              courseCode: unitCode,
              courseTitle: unitTitle,
              semesterNumber: entry.semesterNumber,
              termName,
              minGroupSize: entry.minGroupSize,
              maxGroupSize: entry.maxGroupSize,
              enrollmentRequiresApproval: entry.enrollmentRequiresApproval ?? null,
              status: 'ALREADY_EXISTS',
            };
          }
        }

        toCreate += 1;
        return {
          courseUnitId: entry.courseUnitId,
          courseCode: unitCode,
          courseTitle: unitTitle,
          semesterNumber: entry.semesterNumber,
          termName,
          minGroupSize: entry.minGroupSize,
          maxGroupSize: entry.maxGroupSize,
          enrollmentRequiresApproval: entry.enrollmentRequiresApproval ?? null,
          status: 'CREATE',
        };
      });

      rows.push({
        programId: program.id,
        programCode: program.code,
        programName: program.name,
        planName: plan.name,
        planVersionId: version.id,
        planVersion: version.version,
        effectiveFromYear: version.effectiveFromYear,
        cohort: cohort.name,
        cohortId: cohort.id,
        intakeYear: cohort.intakeYear,
        stream: cohort.stream,
        isNewIntake: cohort.isNewIntake,
        durationYears: cohort.durationYears,
        studyYear,
        courses: entries.length,
        proposedOfferings,
      });
    }
  }

  const totalOfferings = rows.reduce((sum, row) => sum + row.courses, 0);

  return {
    academicYear: {
      name: `${startYear}/${startYear + 1}`,
      startYear,
      endYear: startYear + 1,
    },
    existingAcademicYear: existingYear
      ? {
          id: existingYear.id,
          name: existingYear.name,
          generationStatus: existingYear.generation?.status ?? null,
        }
      : null,
    rows,
    warnings,
    conflicts,
    classes: rows.length,
    offerings: totalOfferings,
    summary: {
      classes: rows.length,
      offerings: totalOfferings,
      toCreate,
      alreadyExisting,
      conflicts: conflicts.length,
    },
  };
}

export async function generateAcademicYear(tx: Prisma.TransactionClient, academicYearId: string, actorId: string) {
  const academicYear = await tx.academicYear.findUnique({
    where: { id: academicYearId },
    include: {
      terms: { orderBy: { semesterNumber: 'asc' } },
      institution: { select: { id: true } },
    },
  });
  if (!academicYear) throw new Error('ACADEMIC_YEAR_NOT_FOUND');
  if (!academicYear.terms.length || academicYear.terms.some(term => term.semesterNumber == null)) {
    throw new Error('ACADEMIC_YEAR_TERMS_REQUIRED');
  }

  const programs = await tx.academicProgram.findMany({
    where: { institutionId: academicYear.institutionId, isActive: true },
    include: {
      cohorts: { where: { isActive: true } },
      plans: {
        where: { institutionId: academicYear.institutionId },
        include: {
          versions: {
            include: {
              entries: { include: { courseUnit: { select: { institutionId: true } } } },
            },
          },
        },
      },
    },
    orderBy: { code: 'asc' },
  });

  const planVersionIds: Record<string, string> = {};
  const targetClasses: Array<{
    programId: string;
    cohortId: string;
    cohortName: string;
    intakeYear: number;
    stream: string;
    studyYear: number;
    previousClassId?: string;
  }> = [];

  for (const program of programs) {
    if (!program.plans.length) continue;
    const selected = selectCurriculumVersion(program.plans[0].versions, academicYear.startYear);
    if (!selected) continue;
    if (selected.entries.some(entry => entry.courseUnit.institutionId !== academicYear.institutionId)) {
      throw new Error('CURRICULUM_UNIT_INSTITUTION_MISMATCH');
    }
    planVersionIds[program.id] = selected.id;
    const cohorts = [...program.cohorts];
    if (program.acceptsNewIntake) {
      const targetStreams = program.defaultStreams?.length ? program.defaultStreams : [''];
      for (const stream of targetStreams) {
        const cohort = await tx.cohort.upsert({
          where: {
            programId_intakeYear_stream: {
              programId: program.id,
              intakeYear: academicYear.startYear,
              stream,
            },
          },
          update: {},
          create: {
            programId: program.id,
            name: formatCohortName(program.code, academicYear.startYear, stream),
            intakeYear: academicYear.startYear,
            stream,
            durationYears: program.durationYears,
          },
        });
        if (!cohorts.some(existing => existing.id === cohort.id)) cohorts.push(cohort);
      }
    }
    for (const cohort of cohorts) {
      const studyYear = studyYearForCohort(cohort.intakeYear, academicYear.startYear, cohort.durationYears);
      if (studyYear == null) continue;
      const previous = await tx.classCohort.findFirst({
        where: { cohortId: cohort.id, academicYear: { startYear: academicYear.startYear - 1 } },
        select: { id: true },
      });
      targetClasses.push({
        programId: program.id,
        cohortId: cohort.id,
        cohortName: cohort.name,
        intakeYear: cohort.intakeYear,
        stream: cohort.stream ?? '',
        studyYear,
        previousClassId: previous?.id,
      });
    }
  }

  const created: Array<{
    programId: string;
    cohortId: string;
    studyYear: number;
    offerings: number;
    created: number;
    alreadyExisting: number;
  }> = [];

  const generation = await tx.academicYearGeneration.upsert({
    where: { academicYearId },
    update: { status: 'RUNNING', actorId, planVersions: planVersionIds, errorSummary: null, completedAt: null },
    create: { academicYearId, actorId, planVersions: planVersionIds },
  });

  let totalCreated = 0;
  let totalAlreadyExisting = 0;

  for (const target of targetClasses) {
    const program = programs.find(item => item.id === target.programId);
    const versionId = planVersionIds[target.programId];
    if (!program || !versionId) continue;

    const classCohort = await tx.classCohort.upsert({
      where: { cohortId_academicYearId: { cohortId: target.cohortId, academicYearId } },
      update: {},
      create: {
        name: formatClassCohortName(program.code, target.studyYear, target.intakeYear, target.stream),
        year: target.intakeYear,
        institutionId: academicYear.institutionId,
        cohortId: target.cohortId,
        academicYearId,
        studyYear: target.studyYear,
      },
    });

    if (target.previousClassId) {
      const priorRoles = await tx.userRole.findMany({
        where: { classId: target.previousClassId, role: { in: ['STUDENT', 'CLASS_REPRESENTATIVE'] } },
        select: { userId: true, role: true },
      });
      for (const role of priorRoles) {
        await tx.userRole.upsert({
          where: { id: `${classCohort.id}:${role.userId}:${role.role}` },
          update: {},
          create: { id: `${classCohort.id}:${role.userId}:${role.role}`, classId: classCohort.id, userId: role.userId, role: role.role },
        });
      }
    }

    const entries = await tx.curriculumPlanEntry.findMany({
      where: { planVersionId: versionId, studyYear: target.studyYear },
      include: { courseUnit: { select: { id: true, institutionId: true } } },
    });
    if (entries.some(entry => entry.courseUnit.institutionId !== academicYear.institutionId)) {
      throw new Error('CURRICULUM_UNIT_INSTITUTION_MISMATCH');
    }

    let cohortCreated = 0;
    let cohortAlreadyExisting = 0;

    for (const entry of entries) {
      const term = academicYear.terms.find(item => item.semesterNumber === entry.semesterNumber);
      if (!term) throw new Error('CURRICULUM_SEMESTER_NOT_CONFIGURED');

      const generationKey = offeringGenerationKey(academicYear.id, target.cohortId, entry.courseUnitId, term.id);
      const creationKey = offeringCreationKey(entry.courseUnitId, term.id, classCohort.id);
      const existingOffers = await tx.courseOffering.findMany({
        where: { unitId: entry.courseUnitId, termId: term.id, classId: classCohort.id },
        select: { id: true, creationKey: true },
        take: 2,
      });

      if (existingOffers.length > 1) throw new Error('DUPLICATE_COURSE_OFFERINGS_REQUIRE_REVIEW');

      if (existingOffers.length === 1) {
        // History protection: never overwrite group bounds, approval policy, or source version on existing offerings.
        if (existingOffers[0].creationKey == null) {
          await tx.courseOffering.update({
            where: { id: existingOffers[0].id },
            data: { creationKey },
          });
        }
        cohortAlreadyExisting += 1;
        totalAlreadyExisting += 1;
      } else {
        await tx.courseOffering.upsert({
          where: { creationKey },
          update: {},
          create: {
            unitId: entry.courseUnitId,
            termId: term.id,
            classId: classCohort.id,
            minGroupSize: entry.minGroupSize,
            maxGroupSize: entry.maxGroupSize,
            enrollmentRequiresApproval: entry.enrollmentRequiresApproval,
            sourcePlanVersionId: versionId,
            sourcePlanEntryId: entry.id,
            generationId: generation.id,
            studyYear: target.studyYear,
            generationKey,
            creationKey,
          },
        });
        cohortCreated += 1;
        totalCreated += 1;
      }
    }

    created.push({
      programId: target.programId,
      cohortId: target.cohortId,
      studyYear: target.studyYear,
      offerings: cohortCreated + cohortAlreadyExisting,
      created: cohortCreated,
      alreadyExisting: cohortAlreadyExisting,
    });
  }

  const academicYearName = (academicYear as { name?: string }).name ?? `${academicYear.startYear}/${academicYear.startYear + 1}`;
  const structuredResult = {
    summary: {
      classes: created.length,
      offerings: totalCreated + totalAlreadyExisting,
      created: totalCreated,
      alreadyExisting: totalAlreadyExisting,
      conflicts: 0,
    },
    cohorts: created,
  };

  await tx.academicYearGeneration.update({
    where: { id: generation.id },
    data: { status: 'COMPLETED', result: structuredResult, completedAt: new Date(), errorSummary: null },
  });

  if (tx.auditLog?.create) {
    await tx.auditLog.create({
      data: {
        userId: actorId,
        action: 'ACADEMIC_YEAR_PUBLISHED',
        details: JSON.stringify({
          academicYearId,
          academicYearName,
          classes: created.length,
          created: totalCreated,
          alreadyExisting: totalAlreadyExisting,
          conflicts: 0,
        }),
      },
    });
  }

  return {
    generationId: generation.id,
    academicYearId: academicYear.id,
    academicYearName,
    classes: created.length,
    offerings: totalCreated + totalAlreadyExisting,
    created: totalCreated,
    alreadyExisting: totalAlreadyExisting,
    conflicts: 0,
    planVersions: planVersionIds,
    cohorts: created,
  };
}
