import { loadCurrentScope, UnauthorizedError } from '@/lib/authorization';
import { logError } from '@talora/observability';
import { NextResponse } from 'next/server';
import { db } from '@talora/database';
import type { UserScope } from '@talora/auth';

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

export async function GET(request: Request) {
  try {
    const scopeHeader = request.headers.get('x-user-scope');
    if (!scopeHeader) return NextResponse.json({ code: 'UNAUTHORIZED' }, { status: 401 });

    const scope = (await loadCurrentScope(scopeHeader)) as UserScope;

    const verification = await db.user.findUnique({
      where: { id: scope.userId },
      select: { phoneVerifiedAt: true, schoolEmailVerifiedAt: true },
    });
    if (!verification?.phoneVerifiedAt || !verification.schoolEmailVerifiedAt) {
      return NextResponse.json(
        {
          code: 'SCHOOL_EMAIL_VERIFICATION_REQUIRED',
          message: 'Verify your phone and school email to view private course updates.',
        },
        { status: 403 },
      );
    }

    const url = new URL(request.url);
    const unreadOnly = url.searchParams.get('unread') === 'true';
    const rawPage = Number.parseInt(url.searchParams.get('page') ?? '1', 10);
    const rawLimit = Number.parseInt(url.searchParams.get('limit') ?? '20', 10);
    const page = Number.isFinite(rawPage) && rawPage > 0 ? rawPage : 1;
    const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(50, rawLimit) : 20;
    const skip = (page - 1) * limit;

    const whereClause = {
      userId: scope.userId,
      deliveryStatus: 'DELIVERED' as const,
      ...(unreadOnly ? { isRead: false } : {}),
    };

    const [notifications, total] = await Promise.all([
      db.notification.findMany({
        where: whereClause,
        select: NOTIFICATION_PUBLIC_SELECT,
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
      }),
      db.notification.count({ where: whereClause }),
    ]);

    return NextResponse.json({
      data: notifications,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
        hasMore: skip + limit < total,
      },
    });
  } catch (error) {
    if (error instanceof UnauthorizedError) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    logError('Error fetching notifications', error, { module: 'Notifications', action: 'LIST' });
    return NextResponse.json({ code: 'INTERNAL_ERROR' }, { status: 500 });
  }
}
