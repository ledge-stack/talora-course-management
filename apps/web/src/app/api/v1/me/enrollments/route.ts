import { loadCurrentScope, UnauthorizedError } from '@/lib/authorization';
import { enrollmentRequiresApproval, initialEnrollmentStatus } from '@/lib/enrollment-policy';
import { NextRequest, NextResponse } from 'next/server';
import { requiresReapplicationReview } from '@talora/domain/enrollment-review';
import { db } from '@talora/database';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const scopeHeader = req.headers.get('x-user-scope');
    if (!scopeHeader) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const scope = await loadCurrentScope(scopeHeader);
    const data = await db.enrollment.findMany({
      where: { studentId: scope.userId },
      include: { offering: { include: { unit: true, class: true, term: true } } },
      orderBy: { requestedAt: 'desc' },
    });
    return NextResponse.json({ data: data.map(enrollment => ({
      id: enrollment.id,
      offeringId: enrollment.offeringId,
      status: enrollment.status,
      requestedAt: enrollment.requestedAt,
      decidedAt: enrollment.decidedAt,
      decisionReason: enrollment.status === 'DENIED' ? enrollment.decisionReason : null,
      offering: enrollment.offering,
    })) });
  } catch (error) {
    if (error instanceof UnauthorizedError) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    return NextResponse.json({ error: 'Unable to load enrollment requests' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const scopeHeader = req.headers.get('x-user-scope');
    if (!scopeHeader) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const scope = await loadCurrentScope(scopeHeader);
    const body: unknown = await req.json().catch(() => null);
    if (!body || typeof body !== 'object' || Array.isArray(body))
      return NextResponse.json({ error: 'Provide a valid enrollment request.' }, { status: 400 });
    const offeringId = 'offeringId' in body && typeof body.offeringId === 'string' ? body.offeringId.trim() : '';
    if (!offeringId || offeringId.length > 100) return NextResponse.json({ error: 'Course offering ID is required.' }, { status: 400 });

    const offering = await db.courseOffering.findUnique({
      where: { id: offeringId },
      select: { id: true, enrollmentRequiresApproval: true, term: { select: { institutionId: true } } },
    });
    if (!offering) return NextResponse.json({ error: 'Course offering not found.' }, { status: 404 });
    const user = await db.user.findUnique({
      where: { id: scope.userId },
      select: { institutionId: true, phoneVerifiedAt: true },
    });
    if (!user || user.institutionId !== offering.term.institutionId)
      return NextResponse.json({ error: 'Offering is outside your institution' }, { status: 403 });
    if (!user.phoneVerifiedAt)
      return NextResponse.json({ code: 'PHONE_VERIFICATION_REQUIRED', error: 'Verify a phone number before enrolling.' }, { status: 403 });

    const institution = await db.institution.findUnique({
      where: { id: user.institutionId }, select: { enrollmentRequiresApproval: true },
    });
    if (!institution) return NextResponse.json({ error: 'Institution not found.' }, { status: 404 });
    const requiresApproval = enrollmentRequiresApproval(institution.enrollmentRequiresApproval, offering.enrollmentRequiresApproval);

    const result = await db.$transaction(async tx => {
      const current = await tx.enrollment.findUnique({
        where: { studentId_offeringId: { studentId: scope.userId, offeringId } },
        select: { id: true, status: true, requiresReapplicationApproval: true },
      });
      if (current?.status === 'ACTIVE' || current?.status === 'PENDING') return { enrollment: { id: current.id, status: current.status }, created: false, requiresApproval: requiresApproval || requiresReapplicationReview(current) };
      const reviewRequired = requiresReapplicationReview(current);
      const effectiveRequiresApproval = requiresApproval || reviewRequired;
      const nextStatus = initialEnrollmentStatus(effectiveRequiresApproval);

      const enrollment = current
        ? await tx.enrollment.update({
            where: { id: current.id },
            data: {
              status: nextStatus,
              requiresReapplicationApproval: reviewRequired,
              requestedAt: new Date(),
              decidedAt: null,
              decidedById: null,
              decisionReason: null,
              withdrawnAt: null,
              removedAt: null,
            },
            select: { id: true, status: true },
          })
        : await tx.enrollment.create({
            data: { studentId: scope.userId, offeringId, status: nextStatus },
            select: { id: true, status: true },
          });
      await tx.enrollmentEvent.create({
        data: {
          enrollmentId: enrollment.id,
          actorId: scope.userId,
          status: nextStatus,
          action: current ? 'ENROLLMENT_REACTIVATED' : nextStatus === 'PENDING' ? 'ENROLLMENT_REQUESTED' : 'ENROLLMENT_ACCEPTED',
        },
      });
      return { enrollment, created: true, requiresApproval: effectiveRequiresApproval };
    }, { isolationLevel: 'Serializable' });

    return NextResponse.json({
      success: true,
      data: result.enrollment,
      requiresApproval: result.requiresApproval,
      message: result.enrollment.status === 'PENDING' ? 'Enrollment request sent for approval.' : 'Enrollment accepted.',
    }, { status: result.created ? (result.enrollment.status === 'PENDING' ? 202 : 201) : 200 });
  } catch (error) {
    if (error instanceof UnauthorizedError) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    if ((error as { code?: string }).code === 'P2034') return NextResponse.json({ error: 'Enrollment changed; reload and retry.' }, { status: 409 });
    return NextResponse.json({ error: 'Unable to enroll in this offering.' }, { status: 500 });
  }
}
