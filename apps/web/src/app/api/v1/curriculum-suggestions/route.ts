import { db } from '@talora/database';
import { selectCurriculumVersion } from '@talora/domain/academic-planning';
import { getAcademicActor, isInstitutionAdmin, respondAcademicError } from '@/lib/academic-planning';
import { NextRequest, NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  try {
    const current = await getAcademicActor(request);
    if (!('actor' in current)) return NextResponse.json({ error: current.response.error }, { status: current.response.status });
    const admin = isInstitutionAdmin(current.roles);
    const classIds = current.roles.filter(value => value.role === 'CLASS_REPRESENTATIVE' && value.classId).map(value => value.classId!);
    if (!admin && !classIds.length) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    const [suggestions, classes, courseUnits] = await Promise.all([
      db.curriculumSuggestion.findMany({
      where: { institutionId: current.actor.institutionId, ...(!admin ? { classId: { in: classIds } } : {}) },
      orderBy: { createdAt: 'desc' },
      take: 100,
      include: { program: { select: { code: true, name: true } }, class: { select: { name: true } }, courseUnit: { select: { code: true, title: true } }, suggestedBy: { select: { fullName: true } } },
      }),
      admin ? Promise.resolve([]) : db.classCohort.findMany({
        where: { id: { in: classIds }, institutionId: current.actor.institutionId, cohortId: { not: null } },
        select: {
          id: true,
          name: true,
          studyYear: true,
          academicYear: { select: { startYear: true } },
          cohort: {
            select: {
              durationYears: true,
              program: {
                select: {
                  code: true,
                  durationYears: true,
                  plans: {
                    where: { institutionId: current.actor.institutionId },
                    include: {
                      versions: {
                        include: { entries: { include: { courseUnit: { select: { id: true, code: true, title: true } } } } },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      }),
      admin ? Promise.resolve([]) : db.courseUnit.findMany({ where: { institutionId: current.actor.institutionId }, orderBy: { code: 'asc' }, select: { id: true, code: true, title: true } }),
    ]);
    const classOptions = classes.map(item => {
      const plan = item.cohort?.program.plans[0];
      const currentVersion = selectCurriculumVersion(plan?.versions ?? [], item.academicYear?.startYear ?? new Date().getUTCFullYear());
      return {
        id: item.id,
        name: item.name,
        studyYear: item.studyYear,
        programCode: item.cohort?.program.code ?? '',
        durationYears: item.cohort?.durationYears ?? item.cohort?.program.durationYears ?? 1,
        placements: currentVersion?.entries.map(entry => ({
          courseUnitId: entry.courseUnitId,
          studyYear: entry.studyYear,
          semesterNumber: entry.semesterNumber,
          courseUnit: entry.courseUnit,
        })) ?? [],
      };
    });
    return NextResponse.json({ data: suggestions, classes: classOptions, courseUnits, isAdmin: admin });
  } catch (error) { return respondAcademicError(error); }
}

export async function POST(request: NextRequest) {
  try {
    const current = await getAcademicActor(request);
    if (!('actor' in current)) return NextResponse.json({ error: current.response.error }, { status: current.response.status });
    const role = current.roles.find(value => value.role === 'CLASS_REPRESENTATIVE');
    if (!role?.classId) return NextResponse.json({ error: 'Only assigned class representatives can suggest curriculum changes.' }, { status: 403 });
    const raw: unknown = await request.json();
    if (!raw || typeof raw !== 'object') return NextResponse.json({ error: 'Invalid suggestion.' }, { status: 400 });
    const body = raw as Record<string, unknown>;
    const classId = typeof body.classId === 'string' ? body.classId : role.classId;
    const action = typeof body.action === 'string' ? body.action.toUpperCase() : '';
    const courseUnitId = typeof body.courseUnitId === 'string' ? body.courseUnitId : null;
    const studyYear = body.studyYear;
    const semesterNumber = body.semesterNumber;
    const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
    if (!['ADD', 'REMOVE', 'MOVE'].includes(action) || !Number.isInteger(studyYear) || Number(studyYear) < 1 || !Number.isInteger(semesterNumber) || Number(semesterNumber) < 1 || Number(semesterNumber) > 4 ||
      reason.length < 10 || reason.length > 1000 || !courseUnitId) {
      return NextResponse.json({ error: 'Choose an action and semester, include a course for add or move, and explain the suggestion in 10–1000 characters.' }, { status: 400 });
    }
    const assigned = current.roles.some(value => value.role === 'CLASS_REPRESENTATIVE' && value.classId === classId);
    if (!assigned) return NextResponse.json({ error: 'You are not assigned to this class.' }, { status: 403 });
    const classRecord = await db.classCohort.findFirst({
      where: { id: classId, institutionId: current.actor.institutionId, cohortId: { not: null } },
      include: {
        academicYear: { select: { startYear: true } },
        cohort: {
          include: {
            program: {
              include: {
                plans: {
                  where: { institutionId: current.actor.institutionId },
                  include: { versions: { include: { entries: true } } },
                },
              },
            },
          },
        },
      },
    });
    const program = classRecord?.cohort?.program;
    const plan = program?.plans[0];
    if (!classRecord || !program || !plan) return NextResponse.json({ error: 'This class does not have a curriculum plan to suggest changes to.' }, { status: 404 });
    const currentVersion = selectCurriculumVersion(plan.versions, classRecord.academicYear?.startYear ?? new Date().getUTCFullYear());
    if (!currentVersion) return NextResponse.json({ error: 'No curriculum version applies to this class year.' }, { status: 409 });
    if (Number(studyYear) > classRecord.cohort!.durationYears || classRecord.studyYear !== Number(studyYear)) return NextResponse.json({ error: 'Suggestions must apply to the study year of your assigned class.' }, { status: 400 });
    const latestEntries = currentVersion.entries;
    const matchingEntries = latestEntries.filter(entry => entry.studyYear === Number(studyYear) && entry.courseUnitId === courseUnitId);
    if ((action === 'REMOVE' && !matchingEntries.some(entry => entry.semesterNumber === Number(semesterNumber))) ||
      (action === 'MOVE' && (matchingEntries.length !== 1 || matchingEntries[0]?.semesterNumber === Number(semesterNumber))) ||
      (action === 'ADD' && latestEntries.some(entry => entry.studyYear === Number(studyYear) && entry.courseUnitId === courseUnitId && entry.semesterNumber === Number(semesterNumber)))) {
      return NextResponse.json({ error: 'That change does not match the current curriculum placement for your class.' }, { status: 409 });
    }
    if (courseUnitId) {
      const unit = await db.courseUnit.findFirst({ where: { id: courseUnitId, institutionId: current.actor.institutionId }, select: { id: true } });
      if (!unit) return NextResponse.json({ error: 'Course unit not found in this institution.' }, { status: 404 });
    }
    const suggestion = await db.curriculumSuggestion.create({
      data: { institutionId: current.actor.institutionId, programId: program.id, planId: plan.id, classId, suggestedById: current.actor.id, sourcePlanVersionId: currentVersion.id, courseUnitId, studyYear: Number(studyYear), semesterNumber: Number(semesterNumber), action, reason },
    });
    return NextResponse.json({ data: suggestion }, { status: 201 });
  } catch (error) { return respondAcademicError(error); }
}
