import { canViewOffering, loadCurrentScope, UnauthorizedError } from '@/lib/authorization';
import { logApiError } from '@/lib/api-logging';
import { NextResponse } from 'next/server';
import { db } from '@talora/database';
import { cookies } from 'next/headers';
import type { UserScope } from '@talora/auth';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  try {
    const scopeHeader = request.headers.get('x-user-scope');
    if (!scopeHeader) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const scope = await loadCurrentScope(scopeHeader) as UserScope;
    const { offeringId } = await request.json();

    if (!offeringId) {
      return NextResponse.json({ error: 'offeringId is required' }, { status: 400 });
    }

    // Verify the offering exists
    const offering = await db.courseOffering.findUnique({ where: { id: offeringId } });
    if (!offering) {
      return NextResponse.json({ error: 'Offering not found' }, { status: 404 });
    }

    if (!(await canViewOffering(scope, offeringId)))
      return NextResponse.json({ error: 'You cannot access this course' }, { status: 403 });

    (await cookies()).set('active_offering_id', offeringId, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      maxAge: 60 * 60 * 24 * 30, // 30 days
      path: '/',
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    if (error instanceof UnauthorizedError) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    logApiError('Error setting active offering', error, { request, module: 'Offerings', action: 'SET_ACTIVE' });
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
