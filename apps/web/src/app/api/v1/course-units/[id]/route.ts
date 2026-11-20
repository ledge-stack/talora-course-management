import { loadCurrentScope, UnauthorizedError } from '@/lib/authorization';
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

    const [caller, existingUnit, offerings] = await Promise.all([
      db.user.findUnique({ where: { id: scope.userId }, select: { institutionId: true } }),
      db.courseUnit.findUnique({ where: { id }, select: { id: true, institutionId: true } }),
      db.courseOffering.findMany({ where: { unitId: id }, select: { classId: true, term: { select: { institutionId: true } } } }),
    ]);

    if (!existingUnit) return NextResponse.json({ error: 'Course unit not found' }, { status: 404 });
    if (!caller) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

    const isAdmin = scope.roles.some(r => r.role === 'PLATFORM_ADMIN');
    const unitInstitutionMatch = existingUnit.institutionId
      ? existingUnit.institutionId === caller.institutionId
      : offerings.length > 0 && offerings.every(o => o.term.institutionId === caller.institutionId);
    const repHasAllOfferings =
      offerings.length > 0 &&
      offerings.every(
        o =>
          o.term.institutionId === caller.institutionId &&
          scope.roles.some(r => r.role === 'CLASS_REPRESENTATIVE' && r.classId === o.classId),
      );

    if (!unitInstitutionMatch || (!isAdmin && !repHasAllOfferings)) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const raw: unknown = await req.json().catch(() => null);
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      return NextResponse.json({ error: 'Invalid course unit payload.' }, { status: 400 });
    }
    const body = raw as Record<string, unknown>;
    const updateData: {
      title?: string;
      lecturerName?: string | null;
      lecturerEmail?: string | null;
      lecturerPhone?: string | null;
    } = {};

    if (body.title !== undefined) {
      if (typeof body.title !== 'string' || body.title.trim().length < 2 || body.title.trim().length > 160) {
        return NextResponse.json({ error: 'Course title must be 2–160 characters.' }, { status: 400 });
      }
      updateData.title = body.title.trim();
    }
    if (body.lecturerName !== undefined) {
      if (body.lecturerName !== null && (typeof body.lecturerName !== 'string' || body.lecturerName.trim().length > 120)) {
        return NextResponse.json({ error: 'Lecturer name must be 120 characters or fewer.' }, { status: 400 });
      }
      updateData.lecturerName = body.lecturerName ? body.lecturerName.trim() || null : null;
    }
    if (body.lecturerEmail !== undefined) {
      if (body.lecturerEmail !== null && typeof body.lecturerEmail !== 'string') {
        return NextResponse.json({ error: 'Enter a valid lecturer email address.' }, { status: 400 });
      }
      const trimmedEmail = typeof body.lecturerEmail === 'string' ? body.lecturerEmail.trim().toLowerCase() : '';
      if (trimmedEmail && (trimmedEmail.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail))) {
        return NextResponse.json({ error: 'Enter a valid lecturer email address.' }, { status: 400 });
      }
      updateData.lecturerEmail = trimmedEmail || null;
    }
    if (body.lecturerPhone !== undefined) {
      if (body.lecturerPhone !== null && (typeof body.lecturerPhone !== 'string' || body.lecturerPhone.trim().length > 32)) {
        return NextResponse.json({ error: 'Lecturer phone must be 32 characters or fewer.' }, { status: 400 });
      }
      updateData.lecturerPhone = body.lecturerPhone ? body.lecturerPhone.trim() || null : null;
    }

    if (Object.keys(updateData).length === 0) {
      return NextResponse.json({ error: 'Provide at least one course unit field to update.' }, { status: 400 });
    }

    const updatedUnit = await db.$transaction(async tx => {
      const updated = await tx.courseUnit.update({
        where: { id },
        data: updateData,
      });
      await tx.auditLog.create({
        data: {
          userId: scope.userId,
          action: 'COURSE_UNIT_UPDATED',
          details: JSON.stringify({ courseUnitId: id }),
        },
      });
      return updated;
    });

    return NextResponse.json({ data: updatedUnit });
  } catch (err: unknown) {
    if (err instanceof UnauthorizedError) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    logApiError('Course unit update failed', err, { request: req, module: 'CourseUnits', action: 'UPDATE' });
    return NextResponse.json({ error: 'Could not update course unit.' }, { status: 500 });
  }
}
