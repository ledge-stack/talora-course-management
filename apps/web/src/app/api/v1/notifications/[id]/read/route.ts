import { loadCurrentScope, UnauthorizedError } from '@/lib/authorization';
import { logError } from '@talora/observability';
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@talora/database';

export const dynamic = 'force-dynamic';

const NOTIFICATION_PUBLIC_SELECT = {
  id: true,
  title: true,
  message: true,
  referenceId: true,
  referenceType: true,
  isRead: true,
  readAt: true,
  deliveryChannel: true,
  deliveryStatus: true,
  deliveredAt: true,
  createdAt: true,
} as const;

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const scopeHeader = req.headers.get('x-user-scope');
    if (!scopeHeader) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const scope = await loadCurrentScope(scopeHeader);
    const { id } = await params;

    const rawText = await req.text().catch(() => '');
    let nextIsRead = true;
    if (rawText.trim() !== '') {
      let parsed: unknown;
      try {
        parsed = JSON.parse(rawText);
      } catch {
        return NextResponse.json({ code: 'BAD_REQUEST', error: 'Invalid read state payload' }, { status: 400 });
      }
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return NextResponse.json({ code: 'BAD_REQUEST', error: 'Invalid read state payload' }, { status: 400 });
      }
      if ('isRead' in parsed) {
        const requested = (parsed as { isRead?: unknown }).isRead;
        if (typeof requested !== 'boolean') {
          return NextResponse.json({ code: 'BAD_REQUEST', error: 'isRead must be a boolean' }, { status: 400 });
        }
        nextIsRead = requested;
      }
    }

    const notification = await db.notification.findUnique({
      where: { id },
      select: { id: true, userId: true },
    });
    if (!notification) {
      return NextResponse.json({ error: 'Not found' }, { status: 404 });
    }

    if (notification.userId !== scope.userId) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const updated = await db.notification.update({
      where: { id },
      data: {
        isRead: nextIsRead,
        readAt: nextIsRead ? new Date() : null,
      },
      select: NOTIFICATION_PUBLIC_SELECT,
    });

    return NextResponse.json({ data: updated });
  } catch (err: unknown) {
    if (err instanceof UnauthorizedError) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    logError('Error updating notification read state', err, { module: 'Notifications', action: 'SET_READ_STATE' });
    return NextResponse.json({ error: 'Internal error' }, { status: 500 });
  }
}
