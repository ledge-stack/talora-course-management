import { canManageOffering } from '@/lib/authorization';
import { loadCurrentScope, UnauthorizedError } from '@/lib/authorization';
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@talora/database';

export const dynamic = 'force-dynamic';


export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const scopeHeader = req.headers.get('x-user-scope');
    if (!scopeHeader) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const scope = await loadCurrentScope(scopeHeader);
    const resource = await db.announcement.findUnique({ where: { id: (await params).id }, select: { offeringId: true } });
    if (!resource || !(await canManageOffering(scope, resource.offeringId))) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    const isRep = scope.roles.some((r: any) => r.role === 'CLASS_REPRESENTATIVE' || r.role === 'PLATFORM_ADMIN');
    if (!isRep) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

    const body = await req.json();
    const { title, content } = body;

    const announcement = await db.announcement.update({
      where: { id: (await params).id },
      data: { title, content }
    });

    return NextResponse.json({ data: announcement });
  } catch (err: any) {
    if (err instanceof UnauthorizedError) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const scopeHeader = req.headers.get('x-user-scope');
    if (!scopeHeader) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const scope = await loadCurrentScope(scopeHeader);
    const resource = await db.announcement.findUnique({ where: { id: (await params).id }, select: { offeringId: true } });
    if (!resource || !(await canManageOffering(scope, resource.offeringId))) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    const isRep = scope.roles.some((r: any) => r.role === 'CLASS_REPRESENTATIVE' || r.role === 'PLATFORM_ADMIN');
    if (!isRep) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

    await db.$transaction([
      db.notification.deleteMany({
        where: {
          referenceId: (await params).id,
          referenceType: 'ANNOUNCEMENT'
        }
      }),
      db.announcement.delete({
        where: { id: (await params).id }
      })
    ]);

    return NextResponse.json({ success: true });
  } catch (err: any) {
    if (err instanceof UnauthorizedError) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
