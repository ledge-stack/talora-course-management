import { db } from '@talora/database';
import { getAcademicActor, isInstitutionAdmin, respondAcademicError } from '@/lib/academic-planning';
import {
  formatClassCohortName,
  formatCohortName,
  isValidStreamLabel,
  normalizeStreamLabel,
  offeringCreationKey,
  offeringGenerationKey,
  selectCurriculumVersion,
  studyYearForCohort,
} from '@talora/domain/academic-planning';
import { NextRequest, NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  try {
    const current = await getAcademicActor(request);
    if (!('actor' in current)) {
      return NextResponse.json({ error: current.response.error }, { status: current.response.status });
    }
    if (!isInstitutionAdmin(current.roles)) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const raw: unknown = await request.json().catch(() => null);
    if (!raw || typeof raw !== 'object') {
      return NextResponse.json({ error: 'Invalid cohort details.' }, { status: 400 });
    }
    const body = raw as Record<string, unknown>;
    const programId = typeof body.programId === 'string' ? body.programId.trim() : '';
    const intakeYear = body.intakeYear;
    const rawStream = typeof body.stream === 'string' ? body.stream : '';
    const normalizedStream = normalizeStreamLabel(rawStream);
    const syncCurrentAcademicYear = body.syncCurrentAcademicYear !== false;

    if (!programId) {
      return NextResponse.json({ error: 'Select a program for the cohort stream.' }, { status: 400 });
    }
    if (!Number.isInteger(intakeYear) || Number(intakeYear) < 2000 || Number(intakeYear) > 2100) {
      return NextResponse.json({ error: 'Enter a valid intake year between 2000 and 2100.' }, { status: 400 });
    }
    if (!normalizedStream || !isValidStreamLabel(normalizedStream)) {
      return NextResponse.json(
        { error: 'Enter a valid stream name (1–32 characters, e.g. Day, Evening, Day A, Day B).' },
        { status: 400 },
      );
    }

    const result = await db.$transaction(async (tx) => {
      const program = await tx.academicProgram.findFirst({
        where: { id: programId, institutionId: current.actor.institutionId },
        include: {
          plans: {
            where: { institutionId: current.actor.institutionId },
            include: {
              versions: {
                include: {
                  entries: {
                    include: { courseUnit: { select: { id: true, institutionId: true } } },
                  },
                },
              },
            },
          },
        },
      });
      if (!program) {
        return { kind: 'not_found' as const };
      }

      const duplicate = await tx.cohort.findUnique({
        where: {
          programId_intakeYear_stream: {
            programId: program.id,
            intakeYear: Number(intakeYear),
            stream: normalizedStream,
          },
        },
        select: { id: true },
      });
      if (duplicate) {
        return {
          kind: 'conflict' as const,
          message: `A ${normalizedStream} cohort already exists for ${program.code} ${intakeYear}.`,
        };
      }

      const cohort = await tx.cohort.create({
        data: {
          programId: program.id,
          name: formatCohortName(program.code, Number(intakeYear), normalizedStream),
          intakeYear: Number(intakeYear),
          stream: normalizedStream,
          durationYears: program.durationYears,
          isActive: true,
        },
        select: {
          id: true,
          programId: true,
          name: true,
          intakeYear: true,
          stream: true,
          durationYears: true,
          isActive: true,
        },
      });

      let classCohortId: string | null = null;
      let createdOfferings = 0;

      if (syncCurrentAcademicYear) {
        const targetYear = await tx.academicYear.findFirst({
          where: { institutionId: current.actor.institutionId },
          orderBy: [{ isCurrent: 'desc' }, { startYear: 'desc' }],
          include: {
            terms: true,
            generation: { select: { id: true } },
          },
        });
        if (targetYear) {
          const studyYear = studyYearForCohort(cohort.intakeYear, targetYear.startYear, cohort.durationYears);
          if (studyYear !== null) {
            const classCohort = await tx.classCohort.create({
              data: {
                name: formatClassCohortName(program.code, studyYear, cohort.intakeYear, cohort.stream),
                year: cohort.intakeYear,
                institutionId: current.actor.institutionId,
                cohortId: cohort.id,
                academicYearId: targetYear.id,
                studyYear,
              },
              select: { id: true },
            });
            classCohortId = classCohort.id;

            const activeVersion = selectCurriculumVersion(
              program.plans[0]?.versions ?? [],
              targetYear.startYear,
            );
            if (activeVersion) {
              const offeringSeeds = activeVersion.entries.flatMap((entry) => {
                if (
                  entry.studyYear !== studyYear ||
                  entry.courseUnit.institutionId !== current.actor.institutionId
                ) {
                  return [];
                }
                const term = targetYear.terms.find((t) => t.semesterNumber === entry.semesterNumber);
                if (!term) return [];
                return [
                  {
                    unitId: entry.courseUnitId,
                    termId: term.id,
                    classId: classCohort.id,
                    minGroupSize: entry.minGroupSize,
                    maxGroupSize: entry.maxGroupSize,
                    enrollmentRequiresApproval: entry.enrollmentRequiresApproval,
                    sourcePlanVersionId: activeVersion.id,
                    sourcePlanEntryId: entry.id,
                    generationId: targetYear.generation?.id ?? null,
                    studyYear,
                    creationKey: offeringCreationKey(entry.courseUnitId, term.id, classCohort.id),
                    generationKey: offeringGenerationKey(
                      targetYear.id,
                      cohort.id,
                      entry.courseUnitId,
                      term.id,
                    ),
                  },
                ];
              });

              if (offeringSeeds.length > 0) {
                const inserted = await tx.courseOffering.createMany({
                  data: offeringSeeds,
                  skipDuplicates: true,
                });
                createdOfferings = inserted.count;
              }
            }
          }
        }
      }

      if (tx.auditLog?.create) {
        await tx.auditLog.create({
          data: {
            userId: current.actor.id,
            action: 'COHORT_STREAM_CREATED',
            details: JSON.stringify({
              programId: program.id,
              cohortId: cohort.id,
              intakeYear: cohort.intakeYear,
              stream: cohort.stream,
              classCohortId,
              createdOfferings,
            }),
          },
        });
      }

      return {
        kind: 'created' as const,
        data: { cohort, classCohortId, createdOfferings },
      };
    });

    if (result.kind === 'not_found') {
      return NextResponse.json({ error: 'Program not found.' }, { status: 404 });
    }
    if (result.kind === 'conflict') {
      return NextResponse.json({ error: result.message }, { status: 409 });
    }
    return NextResponse.json({ data: result.data }, { status: 201 });
  } catch (error) {
    if ((error as { code?: string })?.code === 'P2002') {
      return NextResponse.json({ error: 'A cohort with that stream already exists for that intake.' }, { status: 409 });
    }
    return respondAcademicError(error, request, 'COHORT_STREAM_CREATE');
  }
}
