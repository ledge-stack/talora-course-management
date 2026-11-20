import { canManageOffering, loadCurrentScope, UnauthorizedError } from '@/lib/authorization';
import { logApiError } from '@/lib/api-logging';
import { NextResponse } from 'next/server';
import { db } from '@talora/database';
import type { UserScope } from '@talora/auth';
import { removeGroupMember } from '@/lib/group-membership';

export const dynamic = 'force-dynamic';

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string; studentId: string }> },
) {
  try {
    const scopeHeader = request.headers.get('x-user-scope');
    if (!scopeHeader) return NextResponse.json({ code: 'UNAUTHORIZED' }, { status: 401 });
    const scope = await loadCurrentScope(scopeHeader) as UserScope;
    const { id: groupId, studentId } = await params;
    const group = await db.group.findUnique({
      where: { id: groupId },
      select: { id: true, offeringId: true, leaderId: true, isLocked: true, status: true },
    });
    if (!group || group.status === 'ARCHIVED') return NextResponse.json({ code: 'NOT_FOUND', message: 'Active group not found' }, { status: 404 });
    const isSelf = studentId === scope.userId;
    const isRepresentative = await canManageOffering(scope, group.offeringId);
    const isLeader = group.leaderId === scope.userId;
    if (!isSelf && !isRepresentative && !isLeader) {
      return NextResponse.json({ code: 'NOT_FOUND', message: 'Group not found' }, { status: 404 });
    }
    if (group.isLocked) return NextResponse.json({ code: 'FORBIDDEN', message: 'Group is locked' }, { status: 403 });

    const result = await removeGroupMember(groupId, studentId, scope.userId, {
      allowLeaderRemoval: isRepresentative && !isSelf,
    });

    if (result.kind === 'missing') return NextResponse.json({ code: 'NOT_FOUND', message: 'Member not found in this group' }, { status: 404 });
    if (result.kind === 'leader_transfer_required') {
      return NextResponse.json({ code: 'CONFLICT', message: 'Group leader must transfer leadership before leaving' }, { status: 409 });
    }
    if (result.kind === 'locked') return NextResponse.json({ code: 'FORBIDDEN', message: 'Group is locked' }, { status: 403 });
    return NextResponse.json({ message: 'Member removed', archived: result.archived, remainingCount: result.remainingCount });
  } catch (error) {
    if (error instanceof UnauthorizedError) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    if ((error as { code?: string }).code === 'P2034') {
      return NextResponse.json({ code: 'CONFLICT', message: 'Group changed concurrently; reload and retry' }, { status: 409 });
    }
    logApiError('Error removing member', error, { request, module: 'Groups', action: 'REMOVE_MEMBER' });
    return NextResponse.json({ code: 'INTERNAL_ERROR' }, { status: 500 });
  }
}
