import { loadCurrentScope, UnauthorizedError } from '@/lib/authorization';
import { logApiError } from '@/lib/api-logging';
import { NextResponse } from 'next/server';
import { db } from '@talora/database';
import type { UserScope } from '@talora/auth';
import { requiresReapplicationReview } from '@talora/domain/enrollment-review';
import { enrollmentRequiresApproval } from '@/lib/enrollment-policy';
import { getAcademicActor, isInstitutionAdmin } from '@/lib/academic-planning';
import { NextRequest } from 'next/server';
import { offeringCreationKey } from '@talora/domain/academic-planning';

export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  try {
    const current = await getAcademicActor(request);
    if (!('actor' in current)) return NextResponse.json({ error: current.response.error }, { status: current.response.status });
    const admin = isInstitutionAdmin(current.roles);
    const classIds = current.roles.filter(role => role.role === 'CLASS_REPRESENTATIVE' && role.classId).map(role => role.classId!);
    if (!admin && !classIds.length) return NextResponse.json({ error: 'Only institution administrators and assigned representatives can create offerings.' }, { status: 403 });
    const raw: unknown = await request.json();
    if (!raw || typeof raw !== 'object') return NextResponse.json({ error: 'Invalid offering details.' }, { status: 400 });
    const body = raw as Record<string, unknown>;
    const unitId = typeof body.unitId === 'string' ? body.unitId : '';
    const termId = typeof body.termId === 'string' ? body.termId : '';
    const classId = typeof body.classId === 'string' ? body.classId : '';
    const minGroupSize = body.minGroupSize === undefined ? 5 : body.minGroupSize;
    const maxGroupSize = body.maxGroupSize === undefined ? 10 : body.maxGroupSize;
    const approval = body.enrollmentRequiresApproval;
    if (!unitId || !termId || !classId || !Number.isInteger(minGroupSize) || !Number.isInteger(maxGroupSize) || Number(minGroupSize) < 1 || Number(maxGroupSize) < Number(minGroupSize) || Number(maxGroupSize) > 200 || (approval !== undefined && approval !== null && typeof approval !== 'boolean')) {
      return NextResponse.json({ error: 'Choose a course unit, class, term, valid group size range, and optional approval override.' }, { status: 400 });
    }
    if (!admin && !classIds.includes(classId)) return NextResponse.json({ error: 'You are not assigned to the selected class.' }, { status: 403 });
    const [unit, term, classCohort] = await Promise.all([
      db.courseUnit.findFirst({ where: { id: unitId, institutionId: current.actor.institutionId }, select: { id: true } }),
      db.academicTerm.findFirst({ where: { id: termId, institutionId: current.actor.institutionId }, select: { id: true, academicYearId: true, isCurrent: true } }),
      db.classCohort.findFirst({ where: { id: classId, institutionId: current.actor.institutionId }, select: { id: true, academicYearId: true } }),
    ]);
    if (!unit || !term || !classCohort) return NextResponse.json({ error: 'Course, class, or term is not available in this institution.' }, { status: 404 });
    if ((classCohort.academicYearId && term.academicYearId !== classCohort.academicYearId) || (!admin && !classCohort.academicYearId && !term.isCurrent)) {
      return NextResponse.json({ error: 'The selected term does not belong to this class academic year.' }, { status: 400 });
    }
    const existing = await db.courseOffering.findFirst({ where: { unitId, termId, classId }, select: { id: true, enrollmentRequiresApproval: true } });
    const institution = await db.institution.findUnique({ where: { id: current.actor.institutionId }, select: { enrollmentRequiresApproval: true } });
    if (!institution) return NextResponse.json({ error: 'Institution not found.' }, { status: 404 });
    const requiresEnrollmentApproval = enrollmentRequiresApproval(institution.enrollmentRequiresApproval, approval === undefined ? null : approval as boolean | null);
    if (existing) return NextResponse.json({ data: { id: existing.id }, created: false, requiresEnrollmentApproval: enrollmentRequiresApproval(institution.enrollmentRequiresApproval, existing.enrollmentRequiresApproval) });
    const creationKey = offeringCreationKey(unitId, termId, classId);
    try {
      const offering = await db.$transaction(async tx => {
        const created = await tx.courseOffering.create({
          data: {
            unitId,
            termId,
            classId,
            minGroupSize: Number(minGroupSize),
            maxGroupSize: Number(maxGroupSize),
            enrollmentRequiresApproval: approval === null ? null : approval as boolean | undefined,
            creationKey,
          },
          select: { id: true },
        });
        await tx.auditLog.create({ data: { userId: current.actor.id, action: 'COURSE_OFFERING_CREATED', details: JSON.stringify({ offeringId: created.id, classId, termId }) } });
        return created;
      });
      return NextResponse.json({ data: offering, created: true, requiresEnrollmentApproval });
    } catch (error) {
      if ((error as { code?: string })?.code === 'P2002') {
        const duplicate = await db.courseOffering.findFirst({ where: { unitId, termId, classId }, select: { id: true, enrollmentRequiresApproval: true } });
        if (duplicate) return NextResponse.json({ data: { id: duplicate.id }, created: false, requiresEnrollmentApproval: enrollmentRequiresApproval(institution.enrollmentRequiresApproval, duplicate.enrollmentRequiresApproval) });
        return NextResponse.json({ error: 'This course offering already exists.' }, { status: 409 });
      }
      throw error;
    }
  } catch (error) {
    if (error instanceof UnauthorizedError) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    logApiError('Offering creation failed', error, { request, module: 'Offerings', action: 'CREATE' });
    return NextResponse.json({ error: 'Could not create the course offering.' }, { status: 500 });
  }
}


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

    if (url.searchParams.get('view') === 'participation') {
      const requestedClassId = url.searchParams.get('classId')?.trim() || '';
      let filteredClass: { id: string; name: string; year: number } | null = null;

      if (requestedClassId) {
        const canFilterRequestedClass =
          isPlatformAdmin || !isRepresentative || representativeClassIds.includes(requestedClassId);
        filteredClass = canFilterRequestedClass
          ? await db.classCohort.findFirst({
              where: {
                id: requestedClassId,
                OR: [
                  { institutionId: user.institutionId },
                  { offerings: { some: { term: { institutionId: user.institutionId } } } },
                ],
              },
              select: { id: true, name: true, year: true },
            })
          : null;

        if (!filteredClass) {
          return NextResponse.json({ data: [], filteredClass: null });
        }
      }

      const discovered = await db.courseOffering.findMany({
        where: filteredClass ? { ...offeringScope, classId: filteredClass.id } : offeringScope,
        select: {
          id: true,
          enrollmentRequiresApproval: true,
          unit: { select: { code: true, title: true, lecturerName: true } },
          class: { select: { name: true } },
          term: { select: { name: true } },
          enrollments: {
            where: { studentId: user.id },
            select: { id: true, status: true, decisionReason: true, requiresReapplicationApproval: true },
          },
        },
        orderBy: [{ unit: { code: 'asc' } }, { term: { startDate: 'desc' } }],
      });
      const serialized = discovered.map(offering => {
        const ownEnrollment = offering.enrollments[0];
        return {
          id: offering.id,
          unit: offering.unit,
          class: offering.class,
          term: offering.term,
          requiresEnrollmentApproval: enrollmentRequiresApproval(institution.enrollmentRequiresApproval, offering.enrollmentRequiresApproval) || requiresReapplicationReview(ownEnrollment),
          reapplicationRequiresApproval: requiresReapplicationReview(ownEnrollment),
          enrollment: ownEnrollment ? {
            id: ownEnrollment.id,
            status: ownEnrollment.status,
            decisionReason: ownEnrollment.status === 'DENIED' ? ownEnrollment.decisionReason : null,
          } : null,
        };
      });
      return NextResponse.json(
        requestedClassId ? { data: serialized, filteredClass } : { data: serialized },
      );
    }

    if (available) {
      // Find all offerings the user is NOT enrolled in
      const enrolledIds = (await db.enrollment.findMany({
        where: { studentId: scope.userId, status: { in: ['ACTIVE', 'PENDING'] } },
        select: { offeringId: true }
      })).map(e => e.offeringId);

      const offerings = await db.courseOffering.findMany({
        where: {
          ...offeringScope,
          id: { notIn: enrolledIds },
        },
        include: { unit: true, class: true, term: true },
        orderBy: [{ unit: { code: 'asc' } }, { term: { startDate: 'desc' } }],
      });
      return NextResponse.json({ data: offerings.map(offering => ({
        ...offering,
        requiresEnrollmentApproval: enrollmentRequiresApproval(institution.enrollmentRequiresApproval, offering.enrollmentRequiresApproval),
      })) });
    }

    const canSeeEnrolledOfferings = isPlatformAdmin || isRepresentative || (!!user.schoolEmailVerifiedAt && !!user.phoneVerifiedAt);
    if (!canSeeEnrolledOfferings) return NextResponse.json({ data: [] });
    const enrollments = await db.enrollment.findMany({
      where: { studentId: user.id, status: 'ACTIVE', offering: offeringScope },
      include: { offering: { include: { unit: true, class: true, term: true } } }
    });
    return NextResponse.json({ data: enrollments.map(({ offering }) => ({
      ...offering,
      requiresEnrollmentApproval: enrollmentRequiresApproval(institution.enrollmentRequiresApproval, offering.enrollmentRequiresApproval),
    })) });
  } catch (error) {
    if (error instanceof UnauthorizedError) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    logApiError('Error fetching offerings', error, { request, module: 'Offerings', action: 'LIST' });
    return NextResponse.json({ code: 'INTERNAL_ERROR' }, { status: 500 });
  }
}
