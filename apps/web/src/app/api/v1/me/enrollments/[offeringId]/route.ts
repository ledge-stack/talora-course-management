import { loadCurrentScope, UnauthorizedError } from '@/lib/authorization';
import { removeGroupMember } from '@/lib/group-membership';
import { db } from '@talora/database';
import { NextRequest, NextResponse } from 'next/server';
import type { Prisma } from '@prisma/client';

export const dynamic = 'force-dynamic';

class EnrollmentStateConflictError extends Error {}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ offeringId: string }> }) {
  try {
    const scopeHeader = req.headers.get('x-user-scope');
    if (!scopeHeader) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const scope = await loadCurrentScope(scopeHeader);
    const { offeringId } = await params;
    const body = await req.json().catch(() => ({}));
    const reason = typeof body.reason === 'string' ? body.reason.trim().slice(0, 500) : null;
    const enrollment = await db.enrollment.findUnique({
      where: { studentId_offeringId: { studentId: scope.userId, offeringId } },
      select: { id: true, status: true },
    });
    if (!enrollment || !['ACTIVE', 'PENDING'].includes(enrollment.status))
      return NextResponse.json({ error: 'Active enrollment or pending request not found.' }, { status: 404 });

    const membership = enrollment.status === 'ACTIVE'
      ? await db.groupMembership.findUnique({
          where: { studentId_activeOfferingId: { studentId: scope.userId, activeOfferingId: offeringId } },
          select: { groupId: true },
        })
      : null;
    const withdraw = async (tx: Prisma.TransactionClient) => {
      await tx.groupChangeRequest.updateMany({
        where: { studentId: scope.userId, status: 'PENDING', group: { offeringId } },
        data: { status: 'REJECTED' },
      });
      const changed = await tx.enrollment.updateMany({
        where: { id: enrollment.id, status: enrollment.status },
        data: { status: 'WITHDRAWN', withdrawnAt: new Date(), decisionReason: reason },
      });
      if (changed.count !== 1) throw new EnrollmentStateConflictError();
      await tx.enrollmentEvent.create({
        data: { enrollmentId: enrollment.id, actorId: scope.userId, status: 'WITHDRAWN', action: 'ENROLLMENT_WITHDRAWN', reason },
      });
    };

    if (membership) {
      const result = await removeGroupMember(membership.groupId, scope.userId, scope.userId, {
        allowLocked: true,
        allowArchived: true,
        allowLeaderRemoval: true,
        onRemoved: withdraw,
      });
      if (result.kind !== 'removed') return NextResponse.json({ error: 'Enrollment changed; reload and retry.' }, { status: 409 });
    } else {
      await db.$transaction(withdraw, { isolationLevel: 'Serializable' });
    }
    return NextResponse.json({ success: true, status: 'WITHDRAWN' });
  } catch (error) {
    if (error instanceof UnauthorizedError) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    if (error instanceof EnrollmentStateConflictError || (error as { code?: string }).code === 'P2034')
      return NextResponse.json({ error: 'Enrollment changed while you were withdrawing. Reload and try again.' }, { status: 409 });
    return NextResponse.json({ error: 'Unable to withdraw from this offering.' }, { status: 500 });
  }
}
