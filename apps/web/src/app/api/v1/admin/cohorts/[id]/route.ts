import { db } from '@talora/database';
import { getAcademicActor, isInstitutionAdmin, respondAcademicError } from '@/lib/academic-planning';
import {
  formatClassCohortName,
  formatCohortName,
  isValidStreamLabel,
  normalizeStreamLabel,
} from '@talora/domain/academic-planning';
import { NextRequest, NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const current = await getAcademicActor(request);
    if (!('actor' in current)) {
      return NextResponse.json({ error: current.response.error }, { status: current.response.status });
    }
    if (!isInstitutionAdmin(current.roles)) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const raw: unknown = await request.json().catch(() => null);
    if (!raw || typeof raw !== 'object' || typeof (raw as { stream?: unknown }).stream !== 'string') {
      return NextResponse.json({ error: 'Provide a valid stream label.' }, { status: 400 });
    }
    const body = raw as { stream: string; syncClassNames?: unknown };
    const normalizedStream = normalizeStreamLabel(body.stream);
    if (!isValidStreamLabel(normalizedStream)) {
      return NextResponse.json(
        { error: 'Stream labels may be 1–32 characters using letters, numbers, spaces, /, &, (), or -.' },
        { status: 400 },
      );
    }
    const syncClassNames = body.syncClassNames !== false;
    const { id } = await params;

    const result = await db.$transaction(async (tx) => {
      const cohort = await tx.cohort.findFirst({
        where: { id, program: { institutionId: current.actor.institutionId } },
        include: {
          program: { select: { id: true, code: true, institutionId: true } },
          classes: {
            select: {
              id: true,
              studyYear: true,
              academicYear: { select: { startYear: true } },
            },
          },
        },
      });
      if (!cohort) {
        return { kind: 'not_found' as const };
      }

      if (normalizedStream !== cohort.stream) {
        const duplicate = await tx.cohort.findUnique({
          where: {
            programId_intakeYear_stream: {
              programId: cohort.programId,
              intakeYear: cohort.intakeYear,
              stream: normalizedStream,
            },
          },
          select: { id: true },
        });
        if (duplicate && duplicate.id !== cohort.id) {
          return {
            kind: 'conflict' as const,
            message: normalizedStream
              ? `A ${normalizedStream} cohort already exists for ${cohort.program.code} ${cohort.intakeYear}.`
              : `An unlabeled cohort already exists for ${cohort.program.code} ${cohort.intakeYear}.`,
          };
        }
      }

      const updatedCohort = await tx.cohort.update({
        where: { id: cohort.id },
        data: {
          stream: normalizedStream,
          name: formatCohortName(cohort.program.code, cohort.intakeYear, normalizedStream),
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

      let updatedClassesCount = 0;
      if (syncClassNames && cohort.classes.length > 0) {
        const currentAcademicYear = tx.academicYear?.findFirst
          ? await tx.academicYear.findFirst({
              where: { institutionId: current.actor.institutionId, isCurrent: true },
              select: { startYear: true },
            })
          : null;

        for (const cls of cohort.classes) {
          if (cls.studyYear == null) continue;
          if (
            currentAcademicYear &&
            cls.academicYear?.startYear != null &&
            cls.academicYear.startYear < currentAcademicYear.startYear
          ) {
            continue;
          }
          await tx.classCohort.update({
            where: { id: cls.id },
            data: {
              name: formatClassCohortName(
                cohort.program.code,
                cls.studyYear,
                cohort.intakeYear,
                normalizedStream,
              ),
            },
          });
          updatedClassesCount += 1;
        }
      }

      if (tx.auditLog?.create) {
        await tx.auditLog.create({
          data: {
            userId: current.actor.id,
            action: 'COHORT_STREAM_UPDATED',
            details: JSON.stringify({
              cohortId: cohort.id,
              stream: normalizedStream,
              updatedClassesCount,
            }),
          },
        });
      }

      return {
        kind: 'updated' as const,
        data: { cohort: updatedCohort, updatedClassesCount },
      };
    });

    if (result.kind === 'not_found') {
      return NextResponse.json({ error: 'Cohort not found.' }, { status: 404 });
    }
    if (result.kind === 'conflict') {
      return NextResponse.json({ error: result.message }, { status: 409 });
    }
    return NextResponse.json({ data: result.data }, { status: 200 });
  } catch (error) {
    if ((error as { code?: string })?.code === 'P2002') {
      return NextResponse.json({ error: 'Another cohort with that stream already exists.' }, { status: 409 });
    }
    return respondAcademicError(error, request, 'COHORT_STREAM_UPDATE');
  }
}
