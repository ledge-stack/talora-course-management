import { db } from '@talora/database';
import { selectCurriculumVersion, studyYearForCohort } from '@talora/domain/academic-planning';
import { generateAcademicYear, generationFailureMessage, getAcademicActor, isInstitutionAdmin, respondAcademicError } from '@/lib/academic-planning';
import { NextRequest, NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

async function preview(institutionId: string, startYear: number, semesters: number[]) {
  const programs = await db.academicProgram.findMany({
    where: { institutionId, isActive: true },
    include: { cohorts: { where: { isActive: true } }, plans: { where: { institutionId }, include: { versions: { include: { entries: true } } } } },
    orderBy: { code: 'asc' },
  });
  const warnings: string[] = [];
  const rows: Array<{ programCode: string; cohort: string; studyYear: number; courses: number }> = [];
  if (programs.length === 0) warnings.push('Add an active program with a curriculum plan before creating an academic year.');
  for (const program of programs) {
    const plan = program.plans[0];
    if (!plan) { warnings.push(`${program.code} has no curriculum plan.`); continue; }
    const version = selectCurriculumVersion(plan.versions, startYear);
    if (!version) { warnings.push(`${program.code} has no curriculum version effective for ${startYear}.`); continue; }
    const cohorts = [...program.cohorts];
    if (program.acceptsNewIntake && !cohorts.some(cohort => cohort.intakeYear === startYear)) {
      cohorts.push({ id: 'new-intake', name: `${program.code} ${startYear} intake`, intakeYear: startYear, durationYears: program.durationYears, programId: program.id, isActive: true, createdAt: new Date() });
    }
    for (const cohort of cohorts) {
      const studyYear = studyYearForCohort(cohort.intakeYear, startYear, cohort.durationYears);
      if (studyYear == null) continue;
      const entries = version.entries.filter(entry => entry.studyYear === studyYear);
      const missingSemesters = Array.from(new Set(entries.map(entry => entry.semesterNumber).filter(semester => !semesters.includes(semester))));
      if (missingSemesters.length) warnings.push(`${program.code}, ${cohort.name}: semester ${missingSemesters.join(', ')} is missing from the new academic year.`);
      if (entries.length === 0) warnings.push(`${program.code}, ${cohort.name}: no course units are planned for Year ${studyYear}.`);
      rows.push({ programCode: program.code, cohort: cohort.name, studyYear, courses: entries.length });
    }
  }
  return { rows, warnings, classes: rows.length, offerings: rows.reduce((sum, row) => sum + row.courses, 0) };
}

export async function GET(request: NextRequest) {
  try {
    const current = await getAcademicActor(request);
    if (!('actor' in current)) return NextResponse.json({ error: current.response.error }, { status: current.response.status });
    if (!isInstitutionAdmin(current.roles)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    const requestedYear = request.nextUrl.searchParams.get('previewYear');
    if (requestedYear) {
      const year = Number(requestedYear);
      const semesters = request.nextUrl.searchParams.getAll('semester').map(Number);
      if (!Number.isInteger(year) || year < 2000 || !semesters.length || semesters.some(value => !Number.isInteger(value) || value < 1 || value > 4)) {
        return NextResponse.json({ error: 'Provide a valid previewYear and one or more semester values.' }, { status: 400 });
      }
      return NextResponse.json({ data: await preview(current.actor.institutionId, year, Array.from(new Set(semesters))) });
    }
    const years = await db.academicYear.findMany({
      where: { institutionId: current.actor.institutionId },
      orderBy: { startYear: 'desc' },
      include: { terms: { orderBy: { semesterNumber: 'asc' } }, generation: true, _count: { select: { classes: true } } },
    });
    return NextResponse.json({ data: years });
  } catch (error) { return respondAcademicError(error); }
}

export async function POST(request: NextRequest) {
  try {
    const current = await getAcademicActor(request);
    if (!('actor' in current)) return NextResponse.json({ error: current.response.error }, { status: current.response.status });
    if (!isInstitutionAdmin(current.roles)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    const raw: unknown = await request.json();
    if (!raw || typeof raw !== 'object') return NextResponse.json({ error: 'Invalid academic year.' }, { status: 400 });
    const body = raw as Record<string, unknown>;
    const startYear = body.startYear;
    const endYear = body.endYear;
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    const startDate = typeof body.startDate === 'string' ? new Date(body.startDate) : new Date(NaN);
    const endDate = typeof body.endDate === 'string' ? new Date(body.endDate) : new Date(NaN);
    if (!Number.isInteger(startYear) || !Number.isInteger(endYear) || Number(startYear) < 2000 || Number(endYear) !== Number(startYear) + 1 ||
      name !== `${startYear}/${endYear}` || !Number.isFinite(startDate.getTime()) || !Number.isFinite(endDate.getTime()) || startDate >= endDate ||
      startDate.getUTCFullYear() !== Number(startYear) || endDate.getUTCFullYear() !== Number(endYear) || !Array.isArray(body.terms) || body.terms.length < 1 || body.terms.length > 4) {
      return NextResponse.json({ error: 'Enter a name, consecutive year range, dates, and one to four terms.' }, { status: 400 });
    }
    const terms = body.terms.map((value) => {
      if (!value || typeof value !== 'object') return null;
      const term = value as Record<string, unknown>;
      const semesterNumber = term.semesterNumber;
      const termName = typeof term.name === 'string' ? term.name.trim() : '';
      const beginsAt = typeof term.startDate === 'string' ? new Date(term.startDate) : new Date(NaN);
      const endsAt = typeof term.endDate === 'string' ? new Date(term.endDate) : new Date(NaN);
      if (!Number.isInteger(semesterNumber) || Number(semesterNumber) < 1 || Number(semesterNumber) > 4 || termName.length < 2 || termName.length > 80 ||
        !Number.isFinite(beginsAt.getTime()) || !Number.isFinite(endsAt.getTime()) || beginsAt >= endsAt || beginsAt < startDate || endsAt > endDate) return null;
      return { semesterNumber: Number(semesterNumber), name: termName, startDate: beginsAt, endDate: endsAt };
    });
    if (terms.some(term => term === null) || new Set(terms.map(term => term?.semesterNumber)).size !== terms.length) {
      return NextResponse.json({ error: 'Each term needs a unique semester number and valid dates inside the academic year.' }, { status: 400 });
    }
    const orderedTerms = (terms as NonNullable<(typeof terms)[number]>[]).slice().sort((a, b) => a.startDate.getTime() - b.startDate.getTime());
    if (orderedTerms.some((term, index) => index > 0 && orderedTerms[index - 1].endDate >= term.startDate)) {
      return NextResponse.json({ error: 'Academic terms cannot overlap. Adjust their dates before creating the year.' }, { status: 400 });
    }
    const semesterNumbers = terms.map(term => term!.semesterNumber);
    const planPreview = await preview(current.actor.institutionId, Number(startYear), semesterNumbers);
    if (planPreview.warnings.length) return NextResponse.json({ error: 'Resolve the curriculum issues before creating this year.', details: planPreview.warnings, preview: planPreview }, { status: 400 });

    const year = await db.$transaction(async tx => {
      const overlappingYear = await tx.academicYear.findFirst({
        where: { institutionId: current.actor.institutionId, startDate: { lte: endDate }, endDate: { gte: startDate } },
        select: { id: true },
      });
      if (overlappingYear) throw new Error('ACADEMIC_YEAR_DATE_OVERLAP');
      if (body.isCurrent === true) await tx.academicYear.updateMany({ where: { institutionId: current.actor.institutionId, isCurrent: true }, data: { isCurrent: false } });
      return tx.academicYear.create({
        data: {
          institutionId: current.actor.institutionId,
          name,
          startYear: Number(startYear),
          endYear: Number(endYear),
          startDate,
          endDate,
          isCurrent: body.isCurrent === true,
          terms: {
            create: (terms as NonNullable<(typeof terms)[number]>[]).map(term => ({
              ...term,
              institution: { connect: { id: current.actor.institutionId } },
            })),
          },
        },
        include: { terms: true },
      });
    }, { isolationLevel: 'Serializable' });

    try {
      const generation = await db.$transaction(tx => generateAcademicYear(tx, year.id, current.actor.id), { isolationLevel: 'Serializable' });
      return NextResponse.json({ data: year, generation }, { status: 201 });
    } catch (error) {
      if ((error as { code?: string })?.code === 'P2034') {
        return NextResponse.json({ data: year, generation: { status: 'RUNNING' }, error: 'The academic year was created and another generation attempt is in progress. Refresh the year record shortly.' }, { status: 201 });
      }
      const summary = generationFailureMessage(error);
      await db.academicYearGeneration.upsert({
        where: { academicYearId: year.id },
        update: { status: 'FAILED', actorId: current.actor.id, errorSummary: summary, completedAt: new Date() },
        create: { academicYearId: year.id, actorId: current.actor.id, status: 'FAILED', planVersions: {}, errorSummary: summary, completedAt: new Date() },
      });
      return NextResponse.json({ data: year, generation: { status: 'FAILED', error: summary }, error: `The academic year was created, but course offerings were not generated. ${summary}` }, { status: 201 });
    }
  } catch (error) {
    if (error instanceof Error && error.message === 'ACADEMIC_YEAR_DATE_OVERLAP') return NextResponse.json({ error: 'The selected dates overlap an existing academic year.' }, { status: 409 });
    if ((error as { code?: string })?.code === 'P2034') return NextResponse.json({ error: 'Academic setup changed while this year was being created. Refresh and try again.' }, { status: 409 });
    if ((error as { code?: string })?.code === 'P2002') return NextResponse.json({ error: 'That academic year already exists. Refresh and open its generation record.' }, { status: 409 });
    return respondAcademicError(error);
  }
}
