import { canManageOffering, loadCurrentScope, UnauthorizedError } from '@/lib/authorization';
import { logApiError } from '@/lib/api-logging';
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@talora/database';

export const dynamic = 'force-dynamic';



export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const scopeHeader = req.headers.get('x-user-scope');
    if (!scopeHeader) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const scope = await loadCurrentScope(scopeHeader);
    const { id } = await params;
    const administrator = scope.roles.some(role => role.role === 'PLATFORM_ADMIN');
    const representativeClassIds = scope.roles.flatMap(role => role.role === 'CLASS_REPRESENTATIVE' && role.classId ? [role.classId] : []);
    if (!administrator && !representativeClassIds.length) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    if (!(await canManageOffering(scope, id))) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

    const existing = await db.courseOffering.findFirst({
      where: { id },
      select: { id: true, classId: true, minGroupSize: true, maxGroupSize: true, enrollmentRequiresApproval: true,
        term: { select: { id: true, isCurrent: true, academicYearId: true, academicYear: { select: { isCurrent: true } } } },
        class: { select: { academicYearId: true } },
      },
    });
    if (!existing) return NextResponse.json({ error: 'Course offering not found.' }, { status: 404 });
    if (!administrator && !representativeClassIds.includes(existing.classId)) return NextResponse.json({ error: 'You are not assigned to this class.' }, { status: 403 });
    if (administrator && !(existing.term.isCurrent || existing.term.academicYear?.isCurrent)) {
      return NextResponse.json({ error: 'Administrators can edit only current course offerings.' }, { status: 409 });
    }
    if (existing.class.academicYearId ? existing.term.academicYearId !== existing.class.academicYearId : !administrator && !existing.term.isCurrent) {
      return NextResponse.json({ error: 'The offering term is outside this class year.' }, { status: 409 });
    }

    const raw: unknown = await req.json();
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return NextResponse.json({ error: 'Invalid offering changes.' }, { status: 400 });
    const body = raw as Record<string, unknown>;
    const allowed = new Set(['minGroupSize', 'maxGroupSize', 'enrollmentRequiresApproval']);
    if (!Object.keys(body).length || Object.keys(body).some(key => !allowed.has(key))) return NextResponse.json({ error: 'Provide only group size or enrollment approval changes.' }, { status: 400 });
    const minGroupSize = body.minGroupSize === undefined ? existing.minGroupSize : body.minGroupSize;
    const maxGroupSize = body.maxGroupSize === undefined ? existing.maxGroupSize : body.maxGroupSize;
    const approval = body.enrollmentRequiresApproval === undefined ? existing.enrollmentRequiresApproval : body.enrollmentRequiresApproval;
    if (!Number.isInteger(minGroupSize) || !Number.isInteger(maxGroupSize) || Number(minGroupSize) < 1 || Number(maxGroupSize) < Number(minGroupSize) || Number(maxGroupSize) > 200 || (approval !== null && typeof approval !== 'boolean')) {
      return NextResponse.json({ error: 'Use a valid group size from 1 to 200 and an optional approval override.' }, { status: 400 });
    }

    const updatedOffering = await db.$transaction(async tx => {
      const updated = await tx.courseOffering.update({
        where: { id },
        data: { minGroupSize: Number(minGroupSize), maxGroupSize: Number(maxGroupSize), enrollmentRequiresApproval: approval },
        select: { id: true, minGroupSize: true, maxGroupSize: true, enrollmentRequiresApproval: true },
      });
      await tx.auditLog.create({ data: { userId: scope.userId, action: 'COURSE_OFFERING_UPDATED', details: JSON.stringify({ offeringId: id, changes: body }) } });
      return updated;
    });
    return NextResponse.json({ data: updatedOffering });
  } catch (err) {
    if (err instanceof UnauthorizedError) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    logApiError('Course offering update failed', err, { request: req, module: 'Offerings', action: 'UPDATE' });
    return NextResponse.json({ error: 'Could not update this course offering.' }, { status: 500 });
  }
}
