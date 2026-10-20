import { loadCurrentScope, UnauthorizedError } from '@/lib/authorization';
import { NextResponse } from 'next/server';
import { db } from '@talora/database';
import type { UserScope } from '@talora/auth';
import { enrollmentRequiresApproval } from '@/lib/enrollment-policy';

export const dynamic = 'force-dynamic';


export async function GET(request: Request) {
  try {
    const scopeHeader = request.headers.get('x-user-scope');
    if (!scopeHeader) return NextResponse.json({ code: 'UNAUTHORIZED' }, { status: 401 });

    const scope = await loadCurrentScope(scopeHeader) as UserScope;

    const url = new URL(request.url);
    const available = url.searchParams.get('available') === 'true';
    const user = await db.user.findUnique({ where: { id: scope.userId }, select: { id: true, institutionId: true, schoolEmailVerifiedAt: true, phoneVerifiedAt: true } });
    if (!user) return NextResponse.json({ code: 'UNAUTHORIZED' }, { status: 401 });
    const isPlatformAdmin = scope.roles.some(role => role.role === 'PLATFORM_ADMIN');
    const isRepresentative = scope.roles.some(role => role.role === 'CLASS_REPRESENTATIVE');
    const institution = await db.institution.findUnique({ where: { id: user.institutionId }, select: { enrollmentRequiresApproval: true } });
    if (!institution) return NextResponse.json({ error: 'Institution not found' }, { status: 404 });
    const representativeClassIds = scope.roles.flatMap(role =>
      role.role === 'CLASS_REPRESENTATIVE' && role.classId ? [role.classId] : [],
    );
    const offeringScope = {
      term: { institutionId: user.institutionId },
      ...(!isPlatformAdmin && isRepresentative ? { classId: { in: representativeClassIds } } : {}),
    };

    let offerings: any[] = [];
    if (available) {
      // Find all offerings the user is NOT enrolled in
      const enrolledIds = (await db.enrollment.findMany({
        where: { studentId: scope.userId, status: { in: ['ACTIVE', 'PENDING'] } },
        select: { offeringId: true }
      })).map(e => e.offeringId);

      offerings = await db.courseOffering.findMany({
        where: {
          ...offeringScope,
          id: { notIn: enrolledIds },
        },
        include: { unit: true, class: true, term: true },
        orderBy: [{ unit: { code: 'asc' } }, { term: { startDate: 'desc' } }],
      });
    } else {
      const canSeeEnrolledOfferings = isPlatformAdmin || isRepresentative || (!!user.schoolEmailVerifiedAt && !!user.phoneVerifiedAt);
      if (!canSeeEnrolledOfferings) return NextResponse.json({ data: [] });
      const enrollments = await db.enrollment.findMany({
        where: { studentId: user.id, status: 'ACTIVE', offering: offeringScope },
        include: { offering: { include: { unit: true, class: true, term: true } } }
      });
      offerings = enrollments.map(e => e.offering);
    }

    offerings = offerings.map(offering => ({
      ...offering,
      requiresEnrollmentApproval: enrollmentRequiresApproval(institution.enrollmentRequiresApproval, offering.enrollmentRequiresApproval),
    }));

    return NextResponse.json({ data: offerings });
  } catch (error) {
    if (error instanceof UnauthorizedError) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    console.error('Error fetching offerings:', error);
    return NextResponse.json({ code: 'INTERNAL_ERROR' }, { status: 500 });
  }
}
