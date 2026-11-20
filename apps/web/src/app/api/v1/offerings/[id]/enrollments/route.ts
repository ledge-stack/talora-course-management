import { NextResponse } from 'next/server';
import { logApiError } from '@/lib/api-logging';
import { db } from '@talora/database';
import { loadCurrentScope, canManageOffering, UnauthorizedError } from '@/lib/authorization';
import type { Prisma } from '@prisma/client';

export const dynamic = 'force-dynamic';



export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const scopeHeader = request.headers.get('x-user-scope');
    if (!scopeHeader) return NextResponse.json({ code: 'UNAUTHORIZED' }, { status: 401 });
    const scope = await loadCurrentScope(scopeHeader);
    if (!(await canManageOffering(scope, (await params).id))) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

    const url = new URL(request.url);
    const search = url.searchParams.get('search')?.trim() ?? '';
    const page = Math.max(1, parseInt(url.searchParams.get('page') ?? '1', 10));
    const limit = Math.min(100, Math.max(1, parseInt(url.searchParams.get('limit') ?? '50', 10)));
    const skip = (page - 1) * limit;

    const requestedStatus = url.searchParams.get('status') || 'ACTIVE';
    if (!['ACTIVE', 'PENDING'].includes(requestedStatus)) return NextResponse.json({ error: 'Unsupported enrollment status.' }, { status: 400 });
    const whereClause: Prisma.EnrollmentWhereInput = { offeringId: (await params).id, status: requestedStatus as 'ACTIVE' | 'PENDING' };
    if (search) {
      whereClause.student = {
        OR: [
          { fullName: { contains: search, mode: 'insensitive' } },
          { email: { contains: search, mode: 'insensitive' } },
          { studentNumber: { contains: search, mode: 'insensitive' } },
          { registrationNumber: { contains: search, mode: 'insensitive' } },
        ],
      };
    }

    const [enrollments, total] = await Promise.all([
      db.enrollment.findMany({
        where: whereClause,
        include: {
          student: {
            select: {
              id: true,
              fullName: true,
              email: true,
              studentNumber: true,
              registrationNumber: true,
              memberships: {
                where: { offeringId: (await params).id },
                include: { group: true },
              }
            }
          }
        },
        skip,
        take: limit,
        orderBy: { student: { fullName: 'asc' } },
      }),
      db.enrollment.count({ where: whereClause }),
    ]);

    // Map to a cleaner response format for the frontend
    const mapped = enrollments.map(e => ({
      id: e.student.id,
      studentId: e.student.studentNumber || e.student.id,
      studentNumber: e.student.studentNumber,
      registrationNumber: e.student.registrationNumber,
      name: e.student.fullName,
      email: e.student.email,
      group: e.student.memberships[0]?.group?.name || 'Unassigned',
      status: e.status,
      requestedAt: e.requestedAt,
    }));

    return NextResponse.json({
      data: mapped,
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit), hasMore: skip + limit < total },
    });
  } catch (error) {
    if (error instanceof UnauthorizedError) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    logApiError('Failed to fetch offering enrollments', error, {
      route: '/api/v1/offerings/[id]/enrollments',
      action: 'LIST',
    });
    return NextResponse.json({ code: 'INTERNAL_ERROR' }, { status: 500 });
  }
}
