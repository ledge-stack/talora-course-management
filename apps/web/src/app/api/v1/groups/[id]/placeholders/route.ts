import { canManageOffering, loadCurrentScope, UnauthorizedError } from '@/lib/authorization';
import { logApiError } from '@/lib/api-logging';
import { NextResponse } from 'next/server';
import { db } from '@talora/database';

export const dynamic = 'force-dynamic';

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const scopeHeader = request.headers.get('x-user-scope');
    if (!scopeHeader) return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
    const payload = await loadCurrentScope(scopeHeader);
    const groupId = (await params).id;
    
    // Verify user is leader or admin
    const group = await db.group.findUnique({
      where: { id: groupId },
      include: {
        offering: true,
        _count: { select: { memberships: true, placeholders: true } }
      }
    });
    
    if (!group) return NextResponse.json({ message: 'Group not found' }, { status: 404 });
    
    const isAdminOrRep = await canManageOffering(payload, group.offeringId);
    if (group.leaderId !== payload.userId && !isAdminOrRep) {
      return NextResponse.json({ message: 'Forbidden: Only leaders can reserve spots' }, { status: 403 });
    }
    
    // Check capacity
    const totalMembers = group._count.memberships + group._count.placeholders;
    if (totalMembers >= group.offering.maxGroupSize) {
      return NextResponse.json({ message: 'Group is at maximum capacity' }, { status: 400 });
    }
    
    const body = await request.json();
    const { studentNumber } = body;
    
    if (!studentNumber || studentNumber.trim().length === 0) {
      return NextResponse.json({ message: 'Student Number is required' }, { status: 400 });
    }
    
    const placeholder = await db.groupPlaceholder.create({
      data: {
        groupId,
        studentNumber: studentNumber.trim(),
      }
    });
    
    return NextResponse.json({ message: 'Placeholder added', data: placeholder });
  } catch (err: unknown) {
    if (err instanceof UnauthorizedError) return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
    logApiError('Failed to add group placeholder', err, { request, module: 'Groups', action: 'ADD_PLACEHOLDER' });
    return NextResponse.json({ message: 'Unable to update reserved seat' }, { status: 500 });
  }
}

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const scopeHeader = request.headers.get('x-user-scope');
    if (!scopeHeader) return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
    const payload = await loadCurrentScope(scopeHeader);
    const groupId = (await params).id;
    
    const url = new URL(request.url);
    const placeholderId = url.searchParams.get('placeholderId');
    if (!placeholderId) return NextResponse.json({ message: 'placeholderId required' }, { status: 400 });
    
    const group = await db.group.findUnique({ where: { id: groupId } });
    if (!group) return NextResponse.json({ message: 'Group not found' }, { status: 404 });
    
    const isAdminOrRep = await canManageOffering(payload, group.offeringId);
    if (group.leaderId !== payload.userId && !isAdminOrRep) {
      return NextResponse.json({ message: 'Forbidden: Only leaders can modify placeholders' }, { status: 403 });
    }
    
    await db.groupPlaceholder.deleteMany({ where: { id: placeholderId, groupId } });
    
    return NextResponse.json({ message: 'Placeholder removed' });
  } catch (err: unknown) {
    if (err instanceof UnauthorizedError) return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
    logApiError('Failed to delete group placeholder', err, { request, module: 'Groups', action: 'DELETE_PLACEHOLDER' });
    return NextResponse.json({ message: 'Unable to update reserved seat' }, { status: 500 });
  }
}
