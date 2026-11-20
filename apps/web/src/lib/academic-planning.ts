import { db } from '@talora/database';
import type { Prisma } from '@prisma/client';
import { UnauthorizedError, loadCurrentScope } from '@/lib/authorization';
import type { NextRequest } from 'next/server';
import { offeringCreationKey, offeringGenerationKey, selectCurriculumVersion, studyYearForCohort } from '@talora/domain/academic-planning';
import type { UserScope } from '@talora/auth';
import { logApiError } from '@/lib/api-logging';

type AcademicActorResult =
  | { actor: { id: string; institutionId: string }; roles: UserScope['roles'] }
  | { response: { status: 401; error: string } };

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
    case 'ACADEMIC_YEAR_TERMS_REQUIRED': return 'Add at least one numbered semester to the academic year before generating offerings.';
    case 'CURRICULUM_UNIT_INSTITUTION_MISMATCH': return 'A curriculum entry references a course unit outside this institution. Correct the curriculum plan before retrying.';
    case 'CURRICULUM_SEMESTER_NOT_CONFIGURED': return 'A curriculum placement uses a semester missing from this academic year. Add that semester and retry.';
    case 'DUPLICATE_COURSE_OFFERINGS_REQUIRE_REVIEW': return 'Several existing offerings match the same course, class, and term. An administrator must resolve the duplicates before retrying.';
    default: return 'Generation did not complete. Review the curriculum and term setup before retrying.';
  }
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
  if (!academicYear.terms.length || academicYear.terms.some(term => term.semesterNumber == null)) throw new Error('ACADEMIC_YEAR_TERMS_REQUIRED');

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
  const targetClasses: Array<{ programId: string; cohortId: string; cohortName: string; intakeYear: number; studyYear: number; previousClassId?: string }> = [];

  for (const program of programs) {
    if (!program.plans.length) continue;
    const selected = selectCurriculumVersion(program.plans[0].versions, academicYear.startYear);
    if (!selected) continue;
    if (selected.entries.some(entry => entry.courseUnit.institutionId !== academicYear.institutionId)) throw new Error('CURRICULUM_UNIT_INSTITUTION_MISMATCH');
    planVersionIds[program.id] = selected.id;
    const cohorts = [...program.cohorts];
    if (program.acceptsNewIntake) {
      const cohort = await tx.cohort.upsert({
        where: { programId_intakeYear: { programId: program.id, intakeYear: academicYear.startYear } },
        update: {},
        create: { programId: program.id, name: `${program.code} ${academicYear.startYear} intake`, intakeYear: academicYear.startYear, durationYears: program.durationYears },
      });
      if (!cohorts.some(existing => existing.id === cohort.id)) cohorts.push(cohort);
    }
    for (const cohort of cohorts) {
      const studyYear = studyYearForCohort(cohort.intakeYear, academicYear.startYear, cohort.durationYears);
      if (studyYear == null) continue;
      const previous = await tx.classCohort.findFirst({
        where: { cohortId: cohort.id, academicYear: { startYear: academicYear.startYear - 1 } },
        select: { id: true },
      });
      targetClasses.push({ programId: program.id, cohortId: cohort.id, cohortName: cohort.name, intakeYear: cohort.intakeYear, studyYear, previousClassId: previous?.id });
    }
  }

  const created: Array<{ programId: string; cohortId: string; studyYear: number; offerings: number }> = [];
  const generation = await tx.academicYearGeneration.upsert({
    where: { academicYearId },
    update: { status: 'RUNNING', actorId, planVersions: planVersionIds, errorSummary: null, completedAt: null },
    create: { academicYearId, actorId, planVersions: planVersionIds },
  });

  for (const target of targetClasses) {
    const program = programs.find(item => item.id === target.programId);
    const versionId = planVersionIds[target.programId];
    if (!program || !versionId) continue;
    const classCohort = await tx.classCohort.upsert({
      where: { cohortId_academicYearId: { cohortId: target.cohortId, academicYearId } },
      update: { studyYear: target.studyYear, institutionId: academicYear.institutionId },
      create: {
        name: `${program.code} Year ${target.studyYear} (${target.intakeYear} intake)`,
        year: target.intakeYear,
        institutionId: academicYear.institutionId,
        cohortId: target.cohortId,
        academicYearId,
        studyYear: target.studyYear,
      },
    });
    if (target.previousClassId) {
      const priorRoles = await tx.userRole.findMany({ where: { classId: target.previousClassId, role: { in: ['STUDENT', 'CLASS_REPRESENTATIVE'] } }, select: { userId: true, role: true } });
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
    if (entries.some(entry => entry.courseUnit.institutionId !== academicYear.institutionId)) throw new Error('CURRICULUM_UNIT_INSTITUTION_MISMATCH');
    let offeringCount = 0;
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
      if (existingOffers[0] && existingOffers[0].creationKey !== creationKey) {
        await tx.courseOffering.update({ where: { id: existingOffers[0].id }, data: { creationKey } });
      }
      await tx.courseOffering.upsert({
        where: { creationKey },
        update: {
          minGroupSize: entry.minGroupSize,
          maxGroupSize: entry.maxGroupSize,
          enrollmentRequiresApproval: entry.enrollmentRequiresApproval,
          sourcePlanVersionId: versionId,
          sourcePlanEntryId: entry.id,
          generationId: generation.id,
          studyYear: target.studyYear,
          generationKey,
        },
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
      offeringCount++;
    }
    created.push({ programId: target.programId, cohortId: target.cohortId, studyYear: target.studyYear, offerings: offeringCount });
  }

  await tx.academicYearGeneration.update({
    where: { id: generation.id },
    data: { status: 'COMPLETED', result: created, completedAt: new Date(), errorSummary: null },
  });
  return { generationId: generation.id, classes: created.length, offerings: created.reduce((sum, item) => sum + item.offerings, 0), cohorts: created };
}
