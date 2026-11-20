import { NextResponse } from 'next/server';
import { logApiError } from '@/lib/api-logging';
import { db } from '@talora/database';

export const dynamic = 'force-dynamic';


export async function GET() {
  try {
    // LIMIT 0 checks schema and connection without reading student data.
    await db.$queryRawUnsafe('SELECT u."sessionVersion", b."key", e."requiresReapplicationApproval" FROM "User" u CROSS JOIN "RateLimitBucket" b CROSS JOIN "Enrollment" e LIMIT 0');
    return NextResponse.json({ status: 'ok', service: 'Talora Next.js API / BFF', apiVersion: 'v1' });
  } catch (error) {
    logApiError('Database readiness check failed', error, { module: 'Health', action: 'CHECK' });
    return NextResponse.json({ status: 'degraded', service: 'Talora Next.js API / BFF', apiVersion: 'v1' }, { status: 503 });
  }
}
