import { db } from '@talora/database';
import { cookies } from 'next/headers';
import type { UserScope } from '@talora/auth';
import { canViewOffering } from './authorization';

export async function getActiveOfferingId(): Promise<string | null> {
  const cookieStore = await cookies();
  const offeringId = cookieStore.get('active_offering_id');
  return offeringId?.value || null;
}

/**
 * Resolves the "active" course offering for a given user, safely scoped to
 * only offerings the user is authorized to access.
 *
 * Resolution order:
 *  1. The `active_offering_id` cookie — validated against the user's access
 *  2. A current enrolled offering, then the student's most recent group or enrollment
 *  3. The first offering belonging to the user's assigned class (for reps)
 *  4. null — if none of the above match
 *
 * A Class Representative is only ever shown an offering for their specific
 * classId, preventing cross-class data leakage.
 */
export async function resolveAuthorizedOffering(scope: UserScope, requested?: string | string[], context?: 'student'): Promise<any | null> {
  const includeRelations = { unit: true, term: true, class: true };

  if (requested !== undefined && context !== 'student') {
    if (typeof requested !== 'string' || !requested || !(await canViewOffering(scope, requested))) return null;
    return db.courseOffering.findUnique({ where: { id: requested }, include: includeRelations });
  }

  if (context === 'student') {
    const viewer = await db.user.findUnique({
      where: { id: scope.userId },
      select: { institutionId: true, phoneVerifiedAt: true, schoolEmailVerifiedAt: true },
    });
    if (!viewer?.institutionId || !viewer.phoneVerifiedAt || !viewer.schoolEmailVerifiedAt) return null;

    const selection = {
      studentId: scope.userId,
      status: 'ACTIVE' as const,
      offering: { term: { institutionId: viewer.institutionId } },
    };
    const include = { offering: { include: includeRelations } };
    if (requested !== undefined) {
      if (typeof requested !== 'string' || !requested) return null;
      const enrollment = await db.enrollment.findFirst({ where: { ...selection, offeringId: requested }, include });
      return enrollment?.offering ?? null;
    }

    const cookieId = await getActiveOfferingId();
    if (cookieId) {
      const enrollment = await db.enrollment.findFirst({ where: { ...selection, offeringId: cookieId }, include });
      if (enrollment) return enrollment.offering;
    }
    const now = new Date();
    const current = await db.enrollment.findFirst({
      where: { ...selection, offering: { term: { ...selection.offering.term, startDate: { lte: now }, endDate: { gte: now } } } },
      orderBy: [{ offering: { term: { startDate: 'desc' } } }, { createdAt: 'desc' }],
      include,
    });
    const latest = current ?? await db.enrollment.findFirst({
      where: selection, orderBy: [{ offering: { term: { startDate: 'desc' } } }, { createdAt: 'desc' }], include,
    });
    return latest?.offering ?? null;
  }

  // Determine which classIds this user is authorized to access as a rep
  const repClassIds = scope.roles.flatMap(r => r.role === 'CLASS_REPRESENTATIVE' && r.classId ? [r.classId] : []);
  const isPlatformAdmin = scope.roles.some(r => r.role === 'PLATFORM_ADMIN');

  // Step 1: Try the cookie value, but validate it
  const cookieOfferingId = await getActiveOfferingId();
  if (cookieOfferingId) {
    const offering = await db.courseOffering.findUnique({
      where: { id: cookieOfferingId },
      include: includeRelations,
    });

    if (offering && await canViewOffering(scope, offering.id)) return offering;
    // Cookie pointed to an unauthorized or deleted offering — fall through
  }

  // Step 2: For students — try to find an offering where they have an active group membership first
  if (scope.roles.some(r => r.role === 'STUDENT')) {
    const viewer = await db.user.findUnique({
      where: { id: scope.userId },
      select: { institutionId: true, phoneVerifiedAt: true, schoolEmailVerifiedAt: true },
    });
    if (viewer?.institutionId && viewer.phoneVerifiedAt && viewer.schoolEmailVerifiedAt) {
      const now = new Date();
      const currentEnrollment = await db.enrollment.findFirst({
        where: {
          studentId: scope.userId,
          status: 'ACTIVE',
          offering: { term: { institutionId: viewer.institutionId, startDate: { lte: now }, endDate: { gte: now } } },
        },
        orderBy: [{ offering: { term: { startDate: 'desc' } } }, { createdAt: 'desc' }, { id: 'asc' }],
        include: { offering: { include: includeRelations } },
      });
      if (currentEnrollment && await canViewOffering(scope, currentEnrollment.offering.id)) return currentEnrollment.offering;
    }

    const latestMembership = await db.groupMembership.findFirst({
      where: { studentId: scope.userId, archivedAt: null, group: { status: { not: 'ARCHIVED' } } },
      orderBy: { joinedAt: 'desc' },
      include: { group: { include: { offering: { include: includeRelations } } } }
    });

    if (latestMembership?.group?.offering && await canViewOffering(scope, latestMembership.group.offering.id)) {
      return latestMembership.group.offering;
    }

    // Fallback to the most recent enrollment if they have no groups
    const firstEnrollment = await db.enrollment.findFirst({
      where: { studentId: scope.userId, status: 'ACTIVE' },
      orderBy: { createdAt: 'desc' },
      include: { offering: { include: includeRelations } },
    });
    if (firstEnrollment && await canViewOffering(scope, firstEnrollment.offering.id)) return firstEnrollment.offering;
  }

  // Step 3: For reps — use first offering belonging to their class
  if (repClassIds.length > 0) {
    const user = await db.user.findUnique({ where: { id: scope.userId }, select: { institutionId: true } });
    if (!user?.institutionId) return null;
    const repOffering = await db.courseOffering.findFirst({
      where: { classId: { in: repClassIds }, term: { institutionId: user?.institutionId } },
      orderBy: { createdAt: 'desc' },
      include: includeRelations,
    });
    if (repOffering) return repOffering;
  }

  // Step 4: Platform admins fall back to the globally most-recent offering
  if (isPlatformAdmin) {
    const user = await db.user.findUnique({ where: { id: scope.userId }, select: { institutionId: true } });
    if (!user?.institutionId) return null;
    return db.courseOffering.findFirst({
      where: { term: { institutionId: user?.institutionId } },
      orderBy: { createdAt: 'desc' },
      include: includeRelations,
    });
  }

  return null;
}
