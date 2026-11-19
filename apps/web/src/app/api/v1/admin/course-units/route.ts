import { db } from '@talora/database';
import { getAcademicActor, isInstitutionAdmin, respondAcademicError } from '@/lib/academic-planning';
import { NextRequest, NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  try {
    const current = await getAcademicActor(request);
    if (!('actor' in current)) return NextResponse.json({ error: current.response.error }, { status: current.response.status });
    if (!isInstitutionAdmin(current.roles)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    const units = await db.courseUnit.findMany({ where: { institutionId: current.actor.institutionId }, orderBy: { code: 'asc' } });
    return NextResponse.json({ data: units });
  } catch (error) { return respondAcademicError(error); }
}

export async function POST(request: NextRequest) {
  try {
    const current = await getAcademicActor(request);
    if (!('actor' in current)) return NextResponse.json({ error: current.response.error }, { status: current.response.status });
    if (!isInstitutionAdmin(current.roles)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    const input: unknown = await request.json();
    if (!input || typeof input !== 'object') return NextResponse.json({ error: 'Invalid course unit.' }, { status: 400 });
    const body = input as Record<string, unknown>;
    const code = typeof body.code === 'string' ? body.code.trim().toUpperCase() : '';
    const title = typeof body.title === 'string' ? body.title.trim() : '';
    if (!/^[A-Z0-9][A-Z0-9-]{1,19}$/.test(code) || title.length < 2 || title.length > 160) {
      return NextResponse.json({ error: 'Enter a valid course code and title.' }, { status: 400 });
    }
    const unit = await db.$transaction(async tx => {
      const created = await tx.courseUnit.create({ data: { institutionId: current.actor.institutionId, code, title } });
      await tx.auditLog.create({
        data: {
          userId: current.actor.id,
          action: 'COURSE_UNIT_CREATED',
          details: JSON.stringify({ courseUnitId: created.id, code }),
        },
      });
      return created;
    });
    return NextResponse.json({ data: unit }, { status: 201 });
  } catch (error) {
    if ((error as { code?: string })?.code === 'P2002') return NextResponse.json({ error: 'That course code already exists in this institution.' }, { status: 409 });
    return respondAcademicError(error);
  }
}
