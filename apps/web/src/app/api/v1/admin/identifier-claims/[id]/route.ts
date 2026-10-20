import { db } from '@talora/database';
import { UnauthorizedError, loadCurrentScope } from '@/lib/authorization';
import { NextRequest, NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const scopeHeader = req.headers.get('x-user-scope');
    if (!scopeHeader) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const scope = await loadCurrentScope(scopeHeader);
    const admin = await db.user.findUnique({
      where: { id: scope.userId },
      select: { id: true, institutionId: true, roles: { select: { role: true } } },
    });
    if (!admin?.roles.some(role => role.role === 'PLATFORM_ADMIN')) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

    const claimId = (await params).id;
    const body = await req.json();
    const action = body.action;
    const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
    if (!['APPROVE', 'REJECT'].includes(action) || reason.length < 3 || reason.length > 500) {
      return NextResponse.json({ error: 'Choose approve or reject and provide a decision reason (3–500 characters).' }, { status: 400 });
    }

    const claim = await db.identifierClaim.findFirst({
      where: { id: claimId, institutionId: admin.institutionId, status: 'PENDING' },
      select: { id: true, claimantId: true, institutionId: true, studentNumber: true, registrationNumber: true },
    });
    if (!claim) return NextResponse.json({ error: 'Pending identifier claim not found.' }, { status: 404 });

    if (action === 'REJECT') {
      const result = await db.$transaction(async tx => {
        const updated = await tx.identifierClaim.updateMany({
          where: { id: claim.id, institutionId: admin.institutionId, status: 'PENDING' },
          data: { status: 'REJECTED', decisionReason: reason, decidedAt: new Date(), decidedById: admin.id },
        });
        if (updated.count !== 1) return false;
        await tx.auditLog.create({
          data: { userId: admin.id, action: 'IDENTIFIER_CLAIM_REJECTED', details: JSON.stringify({ claimId: claim.id }) },
        });
        return true;
      });
      if (!result) return NextResponse.json({ error: 'This claim has already been reviewed.' }, { status: 409 });
      return NextResponse.json({ success: true, status: 'REJECTED' });
    }

    const studentNumber = typeof body.studentNumber === 'string' ? body.studentNumber.trim() : claim.studentNumber;
    const registrationNumber = typeof body.registrationNumber === 'string'
      ? body.registrationNumber.trim().toUpperCase()
      : claim.registrationNumber;
    if (!studentNumber || !registrationNumber) {
      return NextResponse.json({ error: 'Both required identifiers must be present before approval.' }, { status: 400 });
    }

    const duplicate = await db.user.findFirst({
      where: {
        institutionId: admin.institutionId,
        id: { not: claim.claimantId },
        OR: [{ studentNumber }, { registrationNumber }],
      },
      select: { id: true },
    });
    if (duplicate) return NextResponse.json({ code: 'IDENTIFIER_CONFLICT', error: 'Resolve the institution identifier conflict before approving this claim.' }, { status: 409 });

    try {
      const applied = await db.$transaction(async tx => {
        const pending = await tx.identifierClaim.updateMany({
          where: { id: claim.id, institutionId: admin.institutionId, status: 'PENDING' },
          data: { status: 'APPROVED', decisionReason: reason, decidedAt: new Date(), decidedById: admin.id },
        });
        if (pending.count !== 1) return false;
        await tx.user.update({
          where: { id: claim.claimantId },
          data: { studentNumber, registrationNumber },
        });
        await tx.auditLog.create({
          data: { userId: admin.id, action: 'IDENTIFIER_CLAIM_APPROVED', details: JSON.stringify({ claimId: claim.id }) },
        });
        return true;
      });
      if (!applied) return NextResponse.json({ error: 'This claim has already been reviewed.' }, { status: 409 });
      return NextResponse.json({ success: true, status: 'APPROVED' });
    } catch (error) {
      if ((error as { code?: string }).code === 'P2002') {
        return NextResponse.json({ code: 'IDENTIFIER_CONFLICT', error: 'Resolve the institution identifier conflict before approving this claim.' }, { status: 409 });
      }
      throw error;
    }
  } catch (error) {
    if (error instanceof UnauthorizedError) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    return NextResponse.json({ error: 'Unable to review identifier claim' }, { status: 500 });
  }
}
