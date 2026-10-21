import { db } from '@talora/database';
import type { AcademicTerm, ClassCohort, CourseOffering, CourseUnit } from '@talora/database';
import { cookies } from 'next/headers';
import type { UserScope } from '@talora/auth';
import { canViewOffering } from '@/lib/authorization';

type OfferingWithRelations = CourseOffering & {
  unit: CourseUnit;
  term: AcademicTerm;
  class: ClassCohort;
};

export function getActiveOfferingId(): string | null {
  const cookieStore = cookies();
  const offeringId = cookieStore.get('active_offering_id');
  return offeringId?.value || null;
}

/**
 * Resolves the "active" course offering for a given user, safely scoped to
 * only offerings the user is authorized to access.
 *
 * Resolution order:
 *  1. The `active_offering_id` cookie — validated against the user's access
 *  2. The user's first enrollment (for students)
 *  3. The first offering belonging to the user's assigned class (for reps)
 *  4. null — if none of the above match
 *
 * A Class Representative is only ever shown an offering for their specific
 * classId, preventing cross-class data leakage.
 */
export async function resolveAuthorizedOffering(scope: UserScope): Promise<OfferingWithRelations | null> {
  const includeRelations = { unit: true, term: true, class: true };

  const isRep = scope.roles.some(r => r.role === 'CLASS_REPRESENTATIVE' || r.role === 'PLATFORM_ADMIN');

  // Determine which classIds this user is authorized to access as a rep
  const repClassIds = scope.roles.flatMap(role =>
    role.role === 'CLASS_REPRESENTATIVE' && role.classId ? [role.classId] : []
  );
  const isPlatformAdmin = scope.roles.some(role => role.role === 'PLATFORM_ADMIN');

  // Step 1: Try the cookie value, but validate it
  const cookieOfferingId = getActiveOfferingId();
  if (cookieOfferingId) {
    const offering = await db.courseOffering.findUnique({
      where: { id: cookieOfferingId },
      include: includeRelations,
    });

    if (offering && await canViewOffering(scope, offering.id)) return offering;
    // Cookie pointed to an unauthorized or deleted offering — fall through
  }

  // Step 2: For students — try to find an offering where they have an active group membership first
  if (!isRep) {
    const latestMembership = await db.groupMembership.findFirst({
      where: { studentId: scope.userId },
      orderBy: { joinedAt: 'desc' },
      include: { group: { include: { offering: { include: includeRelations } } } }
    });

    if (latestMembership?.group?.offering && await canViewOffering(scope, latestMembership.group.offering.id)) {
      return latestMembership.group.offering;
    }

    // Fallback to the most recent enrollment if they have no groups
    const firstEnrollment = await db.enrollment.findFirst({
      where: { studentId: scope.userId },
      orderBy: { createdAt: 'desc' },
      include: { offering: { include: includeRelations } },
    });
    if (firstEnrollment && await canViewOffering(scope, firstEnrollment.offering.id)) return firstEnrollment.offering;
  }

  // Step 3: For reps — use first offering belonging to their class
  if (repClassIds.length > 0) {
    const repOfferings = await db.courseOffering.findMany({
      where: { classId: { in: repClassIds } },
      orderBy: { createdAt: 'desc' },
      include: includeRelations,
    });
    for (const offering of repOfferings) {
      if (await canViewOffering(scope, offering.id)) return offering;
    }
  }

  // Step 4: Platform admins fall back to the latest offering in their institution
  if (isPlatformAdmin) {
    const user = await db.user.findUnique({ where: { id: scope.userId }, select: { institutionId: true } });
    if (!user) return null;
    const offerings = await db.courseOffering.findMany({
      where: { term: { institutionId: user.institutionId } },
      orderBy: { createdAt: 'desc' },
      include: includeRelations,
    });
    for (const offering of offerings) {
      if (await canViewOffering(scope, offering.id)) return offering;
    }
  }

  return null;
}
