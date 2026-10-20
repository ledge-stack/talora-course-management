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
    const classIds = current.roles.filter(role => role.role === 'CLASS_REPRESENTATIVE' && role.classId).map(role => role.classId!);
    if (!admin && !classIds.length) return NextResponse.json({ error: 'Only institution administrators and assigned representatives can create offerings.' }, { status: 403 });
    const [classes, courseUnits, terms, institution] = await Promise.all([
      db.classCohort.findMany({
        where: { institutionId: current.actor.institutionId, ...(admin ? {} : { id: { in: classIds } }) },
        orderBy: [{ year: 'desc' }, { name: 'asc' }],
        select: {
          id: true, name: true, year: true, studyYear: true, academicYearId: true,
          academicYear: { select: { startYear: true } },
          cohort: { select: { program: { select: { plans: { where: { institutionId: current.actor.institutionId }, include: { versions: { include: { entries: true } } } } } } } },
        },
      }),
      db.courseUnit.findMany({ where: { institutionId: current.actor.institutionId }, orderBy: { code: 'asc' }, select: { id: true, code: true, title: true } }),
      db.academicTerm.findMany({
        where: {
          institutionId: current.actor.institutionId,
          ...(admin ? {} : { OR: [
            { academicYearId: { in: await classAcademicYearIds(current.actor.institutionId, classIds) } },
            { academicYearId: null, isCurrent: true },
          ] }),
        },
        orderBy: [{ startDate: 'desc' }],
        select: { id: true, name: true, startDate: true, endDate: true, academicYearId: true, semesterNumber: true, isCurrent: true },
      }),
      db.institution.findUnique({ where: { id: current.actor.institutionId }, select: { enrollmentRequiresApproval: true } }),
    ]);
    const plannedDefaults = classes.flatMap(item => {
      const version = selectCurriculumVersion(item.cohort?.program.plans[0]?.versions ?? [], item.academicYear?.startYear ?? new Date().getUTCFullYear());
      return (version?.entries ?? []).filter(entry => entry.studyYear === item.studyYear).map(entry => ({
        classId: item.id,
        courseUnitId: entry.courseUnitId,
        semesterNumber: entry.semesterNumber,
        minGroupSize: entry.minGroupSize,
        maxGroupSize: entry.maxGroupSize,
      }));
    });
    return NextResponse.json({ data: { classes, courseUnits, terms, isAdmin: admin, plannedDefaults, institutionDefaultRequiresApproval: institution?.enrollmentRequiresApproval ?? false } });
  } catch (error) { return respondAcademicError(error); }
}

async function classAcademicYearIds(institutionId: string, classIds: string[]) {
  if (!classIds.length) return [];
  const classes = await db.classCohort.findMany({ where: { id: { in: classIds }, institutionId }, select: { academicYearId: true } });
  return classes.flatMap(item => item.academicYearId ? [item.academicYearId] : []);
}
