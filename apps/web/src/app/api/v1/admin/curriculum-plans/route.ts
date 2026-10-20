import { db } from '@talora/database';
import { validateCurriculumEntries, type CurriculumEntryInput } from '@talora/domain/academic-planning';
import { getAcademicActor, isInstitutionAdmin, respondAcademicError } from '@/lib/academic-planning';
import { NextRequest, NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  try {
    const current = await getAcademicActor(request);
    if (!('actor' in current)) return NextResponse.json({ error: current.response.error }, { status: current.response.status });
    if (!isInstitutionAdmin(current.roles)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    const plans = await db.curriculumPlan.findMany({
      where: { institutionId: current.actor.institutionId },
      orderBy: { program: { code: 'asc' } },
      include: {
        program: { select: { id: true, code: true, name: true, durationYears: true, cohorts: { select: { durationYears: true } } } },
        versions: { orderBy: { version: 'desc' }, take: 5, include: { entries: { include: { courseUnit: { select: { id: true, code: true, title: true } } } } } },
      },
    });
    return NextResponse.json({ data: plans.map(plan => ({
      ...plan,
      program: {
        id: plan.program.id,
        code: plan.program.code,
        name: plan.program.name,
        durationYears: plan.program.durationYears,
        curriculumDurationYears: Math.max(plan.program.durationYears, ...plan.program.cohorts.map(cohort => cohort.durationYears)),
      },
    })) });
  } catch (error) { return respondAcademicError(error); }
}

export async function POST(request: NextRequest) {
  try {
    const current = await getAcademicActor(request);
    if (!('actor' in current)) return NextResponse.json({ error: current.response.error }, { status: current.response.status });
    if (!isInstitutionAdmin(current.roles)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    const raw: unknown = await request.json();
    if (!raw || typeof raw !== 'object') return NextResponse.json({ error: 'Invalid curriculum plan.' }, { status: 400 });
    const body = raw as Record<string, unknown>;
    const programId = typeof body.programId === 'string' ? body.programId : '';
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    if (!programId || name.length < 2 || name.length > 120 || !Array.isArray(body.entries) || body.entries.length > 500) {
      return NextResponse.json({ error: 'Choose a program, plan name, and up to 500 course entries.' }, { status: 400 });
    }
    const program = await db.academicProgram.findFirst({ where: { id: programId, institutionId: current.actor.institutionId }, select: { id: true, durationYears: true, cohorts: { select: { durationYears: true } } } });
    if (!program) return NextResponse.json({ error: 'Program not found in this institution.' }, { status: 404 });
    const curriculumDurationYears = Math.max(program.durationYears, ...program.cohorts.map(cohort => cohort.durationYears));
    const entries = body.entries.map((value): CurriculumEntryInput | null => {
      if (!value || typeof value !== 'object') return null;
      const row = value as Record<string, unknown>;
      if (typeof row.courseUnitId !== 'string' || typeof row.studyYear !== 'number' || typeof row.semesterNumber !== 'number') return null;
      return {
        courseUnitId: row.courseUnitId,
        studyYear: row.studyYear,
        semesterNumber: row.semesterNumber,
        ...(typeof row.minGroupSize === 'number' ? { minGroupSize: row.minGroupSize } : {}),
        ...(typeof row.maxGroupSize === 'number' ? { maxGroupSize: row.maxGroupSize } : {}),
      };
    });
    if (entries.some(entry => entry === null)) return NextResponse.json({ error: 'Every row must include a course, study year, and semester.' }, { status: 400 });
    const validEntries = entries as CurriculumEntryInput[];
    const errors = validateCurriculumEntries(validEntries, curriculumDurationYears, [1, 2, 3, 4]);
    if (errors.length) return NextResponse.json({ error: 'Fix the curriculum plan before saving.', details: errors }, { status: 400 });
    const unitIds = Array.from(new Set(validEntries.map(entry => entry.courseUnitId)));
    const units = await db.courseUnit.findMany({ where: { id: { in: unitIds }, institutionId: current.actor.institutionId }, select: { id: true } });
    if (units.length !== unitIds.length) return NextResponse.json({ error: 'One or more course units are outside this institution.' }, { status: 400 });

    const latestYear = await db.academicYear.findFirst({ where: { institutionId: current.actor.institutionId }, orderBy: { startYear: 'desc' }, select: { startYear: true } });
    const effectiveFromYear = latestYear ? latestYear.startYear + 1 : new Date().getUTCFullYear();
    const plan = await db.$transaction(async tx => {
      const existing = await tx.curriculumPlan.findFirst({ where: { programId, institutionId: current.actor.institutionId }, include: { versions: { orderBy: { version: 'desc' }, take: 1 } } });
      const planRecord = existing
        ? await tx.curriculumPlan.update({ where: { id: existing.id }, data: { name } })
        : await tx.curriculumPlan.create({ data: { institutionId: current.actor.institutionId, programId, name } });
      const version = await tx.curriculumPlanVersion.create({
        data: {
          planId: planRecord.id,
          version: (existing?.versions[0]?.version ?? 0) + 1,
          effectiveFromYear,
          createdById: current.actor.id,
          entries: { create: validEntries.map(entry => ({ ...entry })) },
        },
        include: { entries: { include: { courseUnit: { select: { code: true, title: true } } } } },
      });
      return { ...planRecord, latestVersion: version };
    });
    return NextResponse.json({ data: plan }, { status: 201 });
  } catch (error) {
    if ((error as { code?: string })?.code === 'P2002') return NextResponse.json({ error: 'A plan update was saved concurrently. Reload and try again.' }, { status: 409 });
    return respondAcademicError(error);
  }
}
