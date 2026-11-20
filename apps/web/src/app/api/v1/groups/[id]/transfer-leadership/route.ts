import { NextResponse } from 'next/server';
import { canManageOffering, loadCurrentScope, UnauthorizedError } from '@/lib/authorization';
import { logApiError } from '@/lib/api-logging';
import { transferGroupLeadership } from '@/lib/group-membership';
import { db } from '@talora/database';

export const dynamic = 'force-dynamic';

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const scopeHeader = request.headers.get('x-user-scope');
    if (!scopeHeader) return NextResponse.json({ code: 'UNAUTHORIZED' }, { status: 401 });
    const scope = await loadCurrentScope(scopeHeader);
    const { id } = await params;
    const group = await db.group.findUnique({ where: { id }, select: { id: true, leaderId: true, offeringId: true } });
    if (!group) return NextResponse.json({ code: 'NOT_FOUND', message: 'Group not found' }, { status: 404 });

    const isRepresentative = await canManageOffering(scope, group.offeringId);
    if (scope.userId !== group.leaderId && !isRepresentative) {
      return NextResponse.json({ code: 'NOT_FOUND', message: 'Group not found' }, { status: 404 });
    }

    const body = await request.json();
    if (typeof body.newLeaderId !== 'string' || !body.newLeaderId) {
      return NextResponse.json({ code: 'BAD_REQUEST', message: 'newLeaderId is required' }, { status: 400 });
    }
    const result = await transferGroupLeadership(id, scope.userId, body.newLeaderId);
    if (result.kind === 'missing') return NextResponse.json({ code: 'NOT_FOUND', message: 'Group not found' }, { status: 404 });
    if (result.kind === 'invalid_member') return NextResponse.json({ code: 'INVALID_MEMBER', message: 'The new leader must be an active member of this group' }, { status: 422 });
    if (result.kind === 'conflict') return NextResponse.json({ code: 'CONFLICT', message: 'Leadership changed before this request completed' }, { status: 409 });
    return NextResponse.json({ success: true, data: result });
  } catch (error) {
    if (error instanceof UnauthorizedError) return NextResponse.json({ code: 'UNAUTHORIZED' }, { status: 401 });
    logApiError('Error transferring group leadership', error, { request, module: 'Groups', action: 'TRANSFER_LEADERSHIP' });
    return NextResponse.json({ code: 'INTERNAL_ERROR' }, { status: 500 });
  }
}
