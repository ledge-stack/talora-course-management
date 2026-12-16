import { db } from '@talora/database';
import { getAcademicActor, isInstitutionAdmin, respondAcademicError } from '@/lib/academic-planning';
import { normalizeStreamList } from '@talora/domain/academic-planning';
import { NextRequest, NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const current = await getAcademicActor(request);
    if (!('actor' in current)) return NextResponse.json({ error: current.response.error }, { status: current.response.status });
    if (!isInstitutionAdmin(current.roles)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    const raw: unknown = await request.json();
    if (!raw || typeof raw !== 'object') return NextResponse.json({ error: 'Invalid program update.' }, { status: 400 });
    const body = raw as Record<string, unknown>;
    const hasDuration = Object.prototype.hasOwnProperty.call(body, 'durationYears');
    const hasIntakeState = Object.prototype.hasOwnProperty.call(body, 'acceptsNewIntake');
    const hasDefaultStreams = Object.prototype.hasOwnProperty.call(body, 'defaultStreams');
    const parsedStreams = hasDefaultStreams ? normalizeStreamList(body.defaultStreams) : { ok: true as const, streams: [] };
    if (!parsedStreams.ok) {
      return NextResponse.json({ error: parsedStreams.error }, { status: 400 });
    }
    if ((!hasDuration && !hasIntakeState && !hasDefaultStreams) ||
      (hasDuration && (!Number.isInteger(body.durationYears) || Number(body.durationYears) < 1 || Number(body.durationYears) > 12)) ||
      (hasIntakeState && typeof body.acceptsNewIntake !== 'boolean')) {
      return NextResponse.json({ error: 'Provide a duration from 1 to 12 years, a new-intake setting, or valid default streams.' }, { status: 400 });
    }
    const { id } = await params;
    const program = await db.$transaction(async tx => {
      const result = await tx.academicProgram.updateMany({
        where: { id, institutionId: current.actor.institutionId },
        data: {
          ...(hasDuration ? { durationYears: Number(body.durationYears) } : {}),
          ...(hasIntakeState ? { acceptsNewIntake: body.acceptsNewIntake as boolean } : {}),
          ...(hasDefaultStreams ? { defaultStreams: parsedStreams.streams } : {}),
        },
      });
      if (result.count !== 1) return null;
      await tx.auditLog.create({
        data: {
          userId: current.actor.id,
          action: 'ACADEMIC_PROGRAM_UPDATED',
          details: JSON.stringify({
            programId: id,
            ...(hasDuration ? { durationYears: Number(body.durationYears) } : {}),
            ...(hasIntakeState ? { acceptsNewIntake: body.acceptsNewIntake as boolean } : {}),
            ...(hasDefaultStreams ? { defaultStreams: parsedStreams.streams } : {}),
          }),
        },
      });
      return tx.academicProgram.findFirst({
        where: { id, institutionId: current.actor.institutionId },
        include: { cohorts: { select: { durationYears: true } } },
      });
    });
    if (!program) return NextResponse.json({ error: 'Program not found.' }, { status: 404 });
    const { cohorts, ...data } = program;
    return NextResponse.json({ data: {
      ...data,
      curriculumDurationYears: Math.max(program.durationYears, ...cohorts.map(cohort => cohort.durationYears)),
    } });
  } catch (error) { return respondAcademicError(error); }
}
