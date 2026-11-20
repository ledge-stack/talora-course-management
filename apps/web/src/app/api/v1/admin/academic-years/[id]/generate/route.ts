import { db } from '@talora/database';
import { generateAcademicYear, generationFailureMessage, getAcademicActor, isInstitutionAdmin, respondAcademicError } from '@/lib/academic-planning';
import { logApiError } from '@/lib/api-logging';
import { NextRequest, NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const current = await getAcademicActor(request);
    if (!('actor' in current)) return NextResponse.json({ error: current.response.error }, { status: current.response.status });
    if (!isInstitutionAdmin(current.roles)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    const { id } = await params;
    const year = await db.academicYear.findFirst({ where: { id, institutionId: current.actor.institutionId }, select: { id: true } });
    if (!year) return NextResponse.json({ error: 'Academic year not found.' }, { status: 404 });
    try {
      const generation = await db.$transaction(tx => generateAcademicYear(tx, year.id, current.actor.id), { isolationLevel: 'Serializable' });
      return NextResponse.json({ data: generation });
    } catch (error) {
      if ((error as { code?: string })?.code === 'P2034') return NextResponse.json({ error: 'Another generation is in progress. Refresh the year record before retrying.' }, { status: 409 });
      const summary = generationFailureMessage(error);
      await db.academicYearGeneration.upsert({
        where: { academicYearId: year.id },
        update: { status: 'FAILED', actorId: current.actor.id, errorSummary: 'Generation did not complete; retry after reviewing the curriculum plan.', completedAt: new Date() },
        create: { academicYearId: year.id, actorId: current.actor.id, status: 'FAILED', planVersions: {}, errorSummary: 'Generation did not complete; retry after reviewing the curriculum plan.', completedAt: new Date() },
      });
      logApiError('Academic year generation failed', error, { request, userId: current.actor.id, module: 'AcademicPlanning', action: 'GENERATE_YEAR', yearId: year.id, summary });
      return NextResponse.json({ error: 'Generation failed and can be retried after reviewing the curriculum plan.' }, { status: 500 });
    }
  } catch (error) {
    return respondAcademicError(error);
  }
}
