import { canManageOffering, loadCurrentScope, UnauthorizedError } from '@/lib/authorization';
import { validateUpdateAnnouncement } from '@/lib/communication-validation';
import { logApiError } from '@/lib/api-logging';
import { db } from '@talora/database';
import { NextRequest, NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const scopeHeader = req.headers.get('x-user-scope');
    if (!scopeHeader) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const scope = await loadCurrentScope(scopeHeader);
    const { id } = await params;

    const resource = await db.announcement.findUnique({ where: { id }, select: { offeringId: true } });
    if (!resource || !(await canManageOffering(scope, resource.offeringId))) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }
    const isRep = scope.roles.some(r => r.role === 'CLASS_REPRESENTATIVE' || r.role === 'PLATFORM_ADMIN');
    if (!isRep) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ code: 'BAD_REQUEST', error: 'Invalid request body' }, { status: 400 });
    }

    const validation = validateUpdateAnnouncement(body);
    if (!validation.ok) {
      return NextResponse.json({ code: 'BAD_REQUEST', error: validation.message }, { status: 400 });
    }

    const announcement = await db.announcement.update({
      where: { id },
      data: validation.data,
    });

    return NextResponse.json({ data: announcement });
  } catch (err: unknown) {
    if (err instanceof UnauthorizedError) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    logApiError('Error updating announcement', err, { request: req, module: 'Announcements', action: 'UPDATE' });
    return NextResponse.json({ code: 'INTERNAL_ERROR', error: 'Unable to process announcement request' }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const scopeHeader = req.headers.get('x-user-scope');
    if (!scopeHeader) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const scope = await loadCurrentScope(scopeHeader);
    const { id } = await params;

    const resource = await db.announcement.findUnique({ where: { id }, select: { offeringId: true } });
    if (!resource || !(await canManageOffering(scope, resource.offeringId))) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }
    const isRep = scope.roles.some(r => r.role === 'CLASS_REPRESENTATIVE' || r.role === 'PLATFORM_ADMIN');
    if (!isRep) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

    await db.$transaction([
      db.notification.deleteMany({
        where: {
          referenceId: id,
          referenceType: 'ANNOUNCEMENT',
        },
      }),
      db.announcement.delete({
        where: { id },
      }),
    ]);

    return NextResponse.json({ success: true });
  } catch (err: unknown) {
    if (err instanceof UnauthorizedError) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    logApiError('Error deleting announcement', err, { request: req, module: 'Announcements', action: 'DELETE' });
    return NextResponse.json({ code: 'INTERNAL_ERROR', error: 'Unable to process announcement request' }, { status: 500 });
  }
}
