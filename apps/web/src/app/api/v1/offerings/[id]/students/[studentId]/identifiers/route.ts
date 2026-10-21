import { canManageOffering, loadCurrentScope, UnauthorizedError } from '@/lib/authorization';
import { NextResponse } from 'next/server';
import { db } from '@talora/database';

export const dynamic = 'force-dynamic';

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string; studentId: string }> },
) {
  try {
    const scopeHeader = request.headers.get('x-user-scope');
    if (!scopeHeader) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const scope = await loadCurrentScope(scopeHeader);
    const { id: offeringId, studentId } = await params;
    if (!(await canManageOffering(scope, offeringId))) {
      return NextResponse.json({ error: 'Offering not found' }, { status: 404 });
    }
    const offering = await db.courseOffering.findUnique({
      where: { id: offeringId },
      select: { term: { select: { institutionId: true } } },
    });
    if (!offering) return NextResponse.json({ error: 'Offering not found' }, { status: 404 });

    const body: unknown = await request.json().catch(() => null);
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return NextResponse.json({ error: 'Provide both student identifiers and a reason.' }, { status: 400 });
    }
    const { studentNumber, registrationNumber, reason } = body as Record<string, unknown>;
    const normalizedStudentNumber = typeof studentNumber === 'string' ? studentNumber.trim() : '';
    const normalizedRegistrationNumber = typeof registrationNumber === 'string' ? registrationNumber.trim().toUpperCase() : '';
    const normalizedReason = typeof reason === 'string' ? reason.trim() : '';
    if (!normalizedStudentNumber || !normalizedRegistrationNumber || normalizedReason.length < 3 || normalizedReason.length > 500) {
      return NextResponse.json({ error: 'Both identifiers are required. Provide a reason (3–500 characters).' }, { status: 400 });
    }

    const student = await db.user.findFirst({
      where: {
        id: studentId,
        institutionId: offering.term.institutionId,
        enrollments: { some: { offeringId, status: 'ACTIVE' } },
      },
      select: { id: true, institutionId: true, studentNumber: true, registrationNumber: true },
    });
    if (!student) return NextResponse.json({ error: 'Active student enrollment not found.' }, { status: 404 });

    const changedStudentNumber = normalizedStudentNumber !== student.studentNumber;
    const changedRegistrationNumber = normalizedRegistrationNumber !== student.registrationNumber;
    if (!changedStudentNumber && !changedRegistrationNumber) {
      return NextResponse.json({ success: true, unchanged: true });
    }

    const duplicate = await db.user.findFirst({
      where: {
        institutionId: offering.term.institutionId,
        id: { not: student.id },
        OR: [
          { studentNumber: normalizedStudentNumber },
          { registrationNumber: normalizedRegistrationNumber },
        ],
      },
      select: { id: true },
    });
    if (duplicate) {
      return NextResponse.json({
        code: 'IDENTIFIER_CONFLICT',
        error: 'An identifier is already assigned in this institution. Ask an institution administrator to review the correction.',
      }, { status: 409 });
    }

    await db.$transaction(async tx => {
      await tx.user.update({
        where: { id: student.id },
        data: { studentNumber: normalizedStudentNumber, registrationNumber: normalizedRegistrationNumber },
      });
      await tx.auditLog.create({
        data: {
          userId: scope.userId,
          action: 'STUDENT_IDENTIFIERS_CORRECTED',
          details: JSON.stringify({
            offeringId,
            studentId: student.id,
            reason: normalizedReason,
            changedStudentNumber,
            changedRegistrationNumber,
          }),
        },
      });
    }, { isolationLevel: 'Serializable' });

    return NextResponse.json({ success: true });
  } catch (error) {
    if (error instanceof UnauthorizedError) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const code = (error as { code?: string }).code;
    if (code === 'P2002') {
      return NextResponse.json({ code: 'IDENTIFIER_CONFLICT', error: 'An identifier is already assigned in this institution.' }, { status: 409 });
    }
    if (code === 'P2034') {
      return NextResponse.json({ error: 'Another roster update happened at the same time. Reload and try again.' }, { status: 409 });
    }
    console.error('Unable to correct student identifiers:', error);
    return NextResponse.json({ error: 'Unable to correct student identifiers.' }, { status: 500 });
  }
}
