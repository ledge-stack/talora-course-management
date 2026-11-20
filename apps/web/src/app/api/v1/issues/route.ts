import { canManageOffering, canViewOffering, loadCurrentScope, UnauthorizedError } from '@/lib/authorization';
import { ISSUE_STATUSES, type IssueStatus, parsePositiveInt, validateCreateIssueInput } from '@/lib/academic-work-validation';
import { logApiError } from '@/lib/api-logging';
import { NextResponse } from 'next/server';
import { db, Prisma } from '@talora/database';
import type { UserScope } from '@talora/auth';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  try {
    const scopeHeader = request.headers.get('x-user-scope');
    if (!scopeHeader) return NextResponse.json({ code: 'UNAUTHORIZED' }, { status: 401 });

    const scope = await loadCurrentScope(scopeHeader) as UserScope;
    const url = new URL(request.url);
    const offeringId = url.searchParams.get('offeringId')?.trim() ?? '';
    const rawStatus = url.searchParams.get('status');
    const page = parsePositiveInt(url.searchParams.get('page'), 1, 10000);
    const limit = parsePositiveInt(url.searchParams.get('limit'), 25, 50);
    const skip = (page - 1) * limit;

    if (!offeringId) {
      return NextResponse.json({ code: 'BAD_REQUEST', message: 'offeringId is required' }, { status: 400 });
    }

    let statusFilter: IssueStatus | undefined;
    if (rawStatus !== null && rawStatus.trim() !== '') {
      const normalizedStatus = rawStatus.trim().toUpperCase();
      if (!ISSUE_STATUSES.includes(normalizedStatus as IssueStatus)) {
        return NextResponse.json({ code: 'BAD_REQUEST', message: 'Invalid status filter' }, { status: 400 });
      }
      statusFilter = normalizedStatus as IssueStatus;
    }

    if (!(await canViewOffering(scope, offeringId))) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }
    const isManager = await canManageOffering(scope, offeringId);

    const whereClause: Prisma.IssueWhereInput = {
      offeringId,
      ...(!isManager ? { studentId: scope.userId } : {}),
      ...(statusFilter ? { status: statusFilter } : {}),
    };

    const [issues, total] = await Promise.all([
      db.issue.findMany({
        where: whereClause,
        orderBy: { createdAt: 'desc' },
        include: {
          student: { select: { id: true, fullName: true, studentNumber: true } },
        },
        skip,
        take: limit,
      }),
      db.issue.count({ where: whereClause }),
    ]);

    return NextResponse.json({
      data: issues,
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit), hasMore: skip + limit < total },
    });
  } catch (error) {
    if (error instanceof UnauthorizedError) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    logApiError('Error fetching issues', error, { request, module: 'Issues', action: 'LIST' });
    return NextResponse.json({ code: 'INTERNAL_ERROR' }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const scopeHeader = request.headers.get('x-user-scope');
    if (!scopeHeader) return NextResponse.json({ code: 'UNAUTHORIZED' }, { status: 401 });

    const scope = await loadCurrentScope(scopeHeader) as UserScope;

    let rawBody: unknown;
    try {
      rawBody = await request.json();
    } catch {
      return NextResponse.json({ code: 'BAD_REQUEST', message: 'Invalid JSON request body.' }, { status: 400 });
    }

    const parsed = validateCreateIssueInput(rawBody);
    if (!parsed.ok) {
      return NextResponse.json({ code: 'BAD_REQUEST', message: parsed.error }, { status: 400 });
    }

    if (!(await canViewOffering(scope, parsed.data.offeringId))) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const issue = await db.issue.create({
      data: {
        offeringId: parsed.data.offeringId,
        title: parsed.data.title,
        description: parsed.data.description,
        category: parsed.data.category,
        studentId: scope.userId,
        status: 'OPEN',
      },
    });

    return NextResponse.json({ data: issue }, { status: 201 });
  } catch (error) {
    if (error instanceof UnauthorizedError) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    logApiError('Error creating issue', error, { request, module: 'Issues', action: 'CREATE' });
    return NextResponse.json({ code: 'INTERNAL_ERROR' }, { status: 500 });
  }
}
