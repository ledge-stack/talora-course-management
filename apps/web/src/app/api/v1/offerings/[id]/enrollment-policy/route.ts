import { canManageOffering, loadCurrentScope, UnauthorizedError } from '@/lib/authorization';
import { db } from '@talora/database';
import { NextRequest, NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const scopeHeader = req.headers.get('x-user-scope');
    if (!scopeHeader) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const scope = await loadCurrentScope(scopeHeader);
    const { id } = await params;
    if (!(await canManageOffering(scope, id))) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    const body: unknown = await req.json().catch(() => null);
    if (!body || typeof body !== 'object' || Array.isArray(body) || !('requiresApproval' in body))
      return NextResponse.json({ error: 'Provide a valid enrollment policy.' }, { status: 400 });
    const requiresApproval = 'requiresApproval' in body ? body.requiresApproval : undefined;
    if (requiresApproval !== null && typeof requiresApproval !== 'boolean')
      return NextResponse.json({ error: 'requiresApproval must be true, false, or null to inherit the institution default.' }, { status: 400 });

    const offering = await db.$transaction(async tx => {
      const updated = await tx.courseOffering.update({
        where: { id },
        data: { enrollmentRequiresApproval: requiresApproval },
        select: { id: true, enrollmentRequiresApproval: true },
      });
      await tx.auditLog.create({
        data: {
          userId: scope.userId,
          action: 'OFFERING_ENROLLMENT_POLICY_UPDATED',
          details: JSON.stringify({ offeringId: id, requiresApproval: updated.enrollmentRequiresApproval }),
        },
      });
      return updated;
    });
    return NextResponse.json({ success: true, requiresApproval: offering.enrollmentRequiresApproval });
  } catch (error) {
    if (error instanceof UnauthorizedError) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    return NextResponse.json({ error: 'Unable to save offering enrollment policy' }, { status: 500 });
  }
}
