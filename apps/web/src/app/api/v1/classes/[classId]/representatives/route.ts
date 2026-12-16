import { NextResponse } from 'next/server';
import { db } from '@talora/database';
import { loadCurrentScope, UnauthorizedError } from '@/lib/authorization';
import { logApiError } from '@/lib/api-logging';
import { resolveClassRepManagementAccess } from '@/lib/class-representatives';
import { rateLimit } from '@/lib/rateLimit';

export const dynamic = 'force-dynamic';

class AlreadyClassRepError extends Error {}

function isRetryConflictError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === 'P2034'
  );
}

export async function GET(
  request: Request,
  { params }: { params: Promise<{ classId: string }> },
) {
  try {
    const scopeHeader = request.headers.get('x-user-scope');
    if (!scopeHeader) {
      return NextResponse.json({ code: 'UNAUTHORIZED', message: 'Unauthorized' }, { status: 401 });
    }

    const scope = await loadCurrentScope(scopeHeader);
    const { classId } = await params;
    const access = await resolveClassRepManagementAccess(scope, classId);

    if (!access.ok) {
      return NextResponse.json({ code: access.code, message: access.message }, { status: access.status });
    }

    const { institutionId, classCohort } = access;

    const [representatives, eligibleStudents] = await Promise.all([
      db.user.findMany({
        where: {
          institutionId,
          isActive: true,
          roles: {
            some: {
              role: 'CLASS_REPRESENTATIVE',
              classId: classCohort.id,
            },
          },
        },
        select: {
          id: true,
          fullName: true,
          studentNumber: true,
          registrationNumber: true,
        },
        orderBy: [{ fullName: 'asc' }, { id: 'asc' }],
      }),
      db.user.findMany({
        where: {
          institutionId,
          isActive: true,
          phoneVerifiedAt: { not: null },
          schoolEmailVerifiedAt: { not: null },
          enrollments: {
            some: {
              status: 'ACTIVE',
              offering: {
                classId: classCohort.id,
                term: { institutionId },
              },
            },
          },
          NOT: {
            roles: {
              some: {
                role: 'CLASS_REPRESENTATIVE',
                classId: classCohort.id,
              },
            },
          },
        },
        select: {
          id: true,
          fullName: true,
          studentNumber: true,
          registrationNumber: true,
        },
        orderBy: [{ fullName: 'asc' }, { id: 'asc' }],
        take: 200,
      }),
    ]);

    return NextResponse.json(
      {
        class: classCohort,
        representatives: representatives.map((rep) => ({
          id: rep.id,
          fullName: rep.fullName,
          studentNumber: rep.studentNumber,
          registrationNumber: rep.registrationNumber,
          isCurrentUser: rep.id === scope.userId,
        })),
        eligibleStudents: eligibleStudents.map((student) => ({
          id: student.id,
          fullName: student.fullName,
          studentNumber: student.studentNumber,
          registrationNumber: student.registrationNumber,
        })),
      },
      { status: 200 },
    );
  } catch (error) {
    if (error instanceof UnauthorizedError) {
      return NextResponse.json({ code: 'UNAUTHORIZED', message: 'Unauthorized' }, { status: 401 });
    }
    logApiError('Failed to list class representatives', error, {
      request,
      module: 'ClassRepresentatives',
      action: 'LIST',
    });
    return NextResponse.json(
      { code: 'INTERNAL_ERROR', message: 'Failed to load class representatives' },
      { status: 500 },
    );
  }
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ classId: string }> },
) {
  try {
    const scopeHeader = request.headers.get('x-user-scope');
    if (!scopeHeader) {
      return NextResponse.json({ code: 'UNAUTHORIZED', message: 'Unauthorized' }, { status: 401 });
    }

    const scope = await loadCurrentScope(scopeHeader);
    const { classId } = await params;
    const access = await resolveClassRepManagementAccess(scope, classId);

    if (!access.ok) {
      return NextResponse.json({ code: access.code, message: access.message }, { status: access.status });
    }

    const limitResult = await rateLimit(`class-rep-delegate:${scope.userId}`, 20, 15 * 60 * 1000);
    if (!limitResult.success) {
      return NextResponse.json(
        { code: 'TOO_MANY_REQUESTS', message: 'Too many delegation attempts. Please wait before trying again.' },
        { status: 429 },
      );
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ code: 'BAD_REQUEST', message: 'Invalid JSON request body.' }, { status: 400 });
    }

    const userId =
      body && typeof body === 'object' && typeof (body as Record<string, unknown>).userId === 'string'
        ? ((body as Record<string, unknown>).userId as string).trim()
        : '';

    if (!userId) {
      return NextResponse.json({ code: 'BAD_REQUEST', message: 'A student userId is required.' }, { status: 400 });
    }

    const { isPlatformAdmin, institutionId, classCohort } = access;

    const target = await db.user.findFirst({
      where: { id: userId, institutionId, isActive: true },
      select: {
        id: true,
        fullName: true,
        studentNumber: true,
        registrationNumber: true,
        phoneVerifiedAt: true,
        schoolEmailVerifiedAt: true,
      },
    });

    if (!target) {
      return NextResponse.json(
        { code: 'NOT_FOUND', message: 'Selected student was not found in this institution.' },
        { status: 404 },
      );
    }

    if (!target.phoneVerifiedAt || !target.schoolEmailVerifiedAt) {
      return NextResponse.json(
        {
          code: 'VERIFICATION_REQUIRED',
          message: 'The selected student must verify both phone number and school webmail before becoming a Class Representative.',
        },
        { status: 403 },
      );
    }

    if (!isPlatformAdmin) {
      const classEnrollment = await db.enrollment.findFirst({
        where: {
          studentId: target.id,
          status: 'ACTIVE',
          offering: {
            classId: classCohort.id,
            term: { institutionId },
          },
        },
        select: { id: true },
      });

      if (!classEnrollment) {
        return NextResponse.json(
          {
            code: 'STUDENT_NOT_IN_CLASS',
            message: 'Only verified students actively enrolled in this class can be appointed as co-representatives.',
          },
          { status: 403 },
        );
      }
    }

    await db.$transaction(
      async (tx) => {
        const existingRoles = await tx.userRole.findMany({
          where: { userId: target.id },
          select: { role: true, classId: true },
        });

        if (existingRoles.some((r) => r.role === 'CLASS_REPRESENTATIVE' && r.classId === classCohort.id)) {
          throw new AlreadyClassRepError();
        }

        if (!existingRoles.some((r) => r.role === 'STUDENT')) {
          await tx.userRole.create({
            data: {
              userId: target.id,
              role: 'STUDENT',
              classId: null,
            },
          });
        }

        await tx.userRole.create({
          data: {
            userId: target.id,
            role: 'CLASS_REPRESENTATIVE',
            classId: classCohort.id,
          },
        });

        await tx.auditLog.create({
          data: {
            userId: scope.userId,
            action: 'CLASS_REP_DELEGATED',
            details: JSON.stringify({
              targetUserId: target.id,
              classId: classCohort.id,
            }),
          },
        });
      },
      { isolationLevel: 'Serializable' },
    );

    return NextResponse.json(
      {
        success: true,
        representative: {
          id: target.id,
          fullName: target.fullName,
          studentNumber: target.studentNumber,
          registrationNumber: target.registrationNumber,
          isCurrentUser: target.id === scope.userId,
        },
      },
      { status: 201 },
    );
  } catch (error) {
    if (error instanceof UnauthorizedError) {
      return NextResponse.json({ code: 'UNAUTHORIZED', message: 'Unauthorized' }, { status: 401 });
    }
    if (error instanceof AlreadyClassRepError) {
      return NextResponse.json(
        { code: 'ALREADY_CLASS_REP', message: 'This student is already a Class Representative for this class.' },
        { status: 409 },
      );
    }
    if (isRetryConflictError(error)) {
      return NextResponse.json(
        { code: 'CONFLICT', message: 'Representative roles changed concurrently. Refresh and try again.' },
        { status: 409 },
      );
    }
    logApiError('Failed to appoint co-representative', error, {
      request,
      module: 'ClassRepresentatives',
      action: 'DELEGATE',
    });
    return NextResponse.json(
      { code: 'INTERNAL_ERROR', message: 'Failed to appoint co-representative' },
      { status: 500 },
    );
  }
}
