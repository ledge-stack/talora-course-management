import { loadCurrentScope, UnauthorizedError } from '@/lib/authorization';
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@talora/database';

export const dynamic = 'force-dynamic';



export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const scopeHeader = req.headers.get('x-user-scope');
    if (!scopeHeader) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const scope = await loadCurrentScope(scopeHeader);

    // Verify the notification belongs to the user
    const notification = await db.notification.findUnique({ where: { id: (await params).id } });
    if (!notification) {
      return NextResponse.json({ error: 'Not found' }, { status: 404 });
    }

    if (notification.userId !== scope.userId) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const updated = await db.notification.update({
      where: { id: (await params).id },
      data: { isRead: true }
    });

    return NextResponse.json({ data: updated });
  } catch (err: any) {
    if (err instanceof UnauthorizedError) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    console.error('Error marking notification read:', err);
    return NextResponse.json({ error: 'Internal error' }, { status: 500 });
  }
}
