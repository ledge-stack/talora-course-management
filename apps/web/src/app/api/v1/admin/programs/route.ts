import { db } from '@talora/database';
import { getAcademicActor, isInstitutionAdmin, respondAcademicError } from '@/lib/academic-planning';
import { normalizeStreamList } from '@talora/domain/academic-planning';
import { NextRequest, NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  try {
    const current = await getAcademicActor(request);
    if (!('actor' in current)) return NextResponse.json({ error: current.response.error }, { status: current.response.status });
    if (!isInstitutionAdmin(current.roles)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    const programs = await db.academicProgram.findMany({
      where: { institutionId: current.actor.institutionId },
      orderBy: { code: 'asc' },
      include: {
        cohorts: {
          select: {
            id: true,
            name: true,
            intakeYear: true,
            stream: true,
            durationYears: true,
            isActive: true,
            _count: { select: { classes: true } },
          },
          orderBy: [{ intakeYear: 'desc' }, { stream: 'asc' }],
        },
        _count: { select: { cohorts: true, plans: true } },
      },
    });
    return NextResponse.json({
      data: programs.map(({ cohorts, ...program }) => ({
        ...program,
        defaultStreams: program.defaultStreams ?? [],
        cohorts,
        curriculumDurationYears: Math.max(program.durationYears, ...cohorts.map(cohort => cohort.durationYears)),
      })),
    });
  } catch (error) { return respondAcademicError(error); }
}

export async function POST(request: NextRequest) {
  try {
    const current = await getAcademicActor(request);
    if (!('actor' in current)) return NextResponse.json({ error: current.response.error }, { status: current.response.status });
    if (!isInstitutionAdmin(current.roles)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    const body: unknown = await request.json();
    if (!body || typeof body !== 'object') return NextResponse.json({ error: 'Invalid program details.' }, { status: 400 });
    const input = body as Record<string, unknown>;
    const code = typeof input.code === 'string' ? input.code.trim().toUpperCase() : '';
    const name = typeof input.name === 'string' ? input.name.trim() : '';
    const durationYears = input.durationYears;
    const acceptsNewIntake = input.acceptsNewIntake !== false;
    const parsedStreams = normalizeStreamList(input.defaultStreams);
    if (!parsedStreams.ok) {
      return NextResponse.json({ error: parsedStreams.error }, { status: 400 });
    }
    if (!/^[A-Z0-9][A-Z0-9-]{1,19}$/.test(code) || name.length < 2 || name.length > 120 ||
      !Number.isInteger(durationYears) || Number(durationYears) < 1 || Number(durationYears) > 12) {
      return NextResponse.json({ error: 'Enter a unique 2–20 character program code, a name, and a duration from 1 to 12 years.' }, { status: 400 });
    }
    const program = await db.$transaction(async tx => {
      const created = await tx.academicProgram.create({
        data: {
          institutionId: current.actor.institutionId,
          code,
          name,
          durationYears: Number(durationYears),
          defaultStreams: parsedStreams.streams,
          acceptsNewIntake,
        },
      });
      await tx.auditLog.create({
        data: {
          userId: current.actor.id,
          action: 'ACADEMIC_PROGRAM_CREATED',
          details: JSON.stringify({
            programId: created.id,
            code,
            durationYears: Number(durationYears),
            defaultStreams: parsedStreams.streams,
          }),
        },
      });
      return created;
    });
    return NextResponse.json({ data: program }, { status: 201 });
  } catch (error) {
    if ((error as { code?: string })?.code === 'P2002') return NextResponse.json({ error: 'That program code already exists in this institution.' }, { status: 409 });
    return respondAcademicError(error);
  }
}
