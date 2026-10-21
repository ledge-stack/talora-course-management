import { canViewOffering } from '@/lib/authorization';
import { db } from '@talora/database';
import type { UserScope } from '@talora/auth';

// Notes belong to their class/term. Past papers remain available to later terms
// of the same course unit within the same institution.
export async function canReadPublishedMaterial(scope: UserScope, material: { offeringId: string; category: string }) {
  if (await canViewOffering(scope, material.offeringId)) return true;
  if (material.category !== 'PAST_PAPER') return false;
  const [source, user] = await Promise.all([
    db.courseOffering.findUnique({ where: { id: material.offeringId }, select: { unitId: true, term: { select: { institutionId: true } } } }),
    db.user.findUnique({ where: { id: scope.userId }, select: { institutionId: true } }),
  ]);
  if (!source || user?.institutionId !== source.term.institutionId) return false;
  if (scope.roles.some(r => r.role === 'PLATFORM_ADMIN')) return true;
  const repClassIds = scope.roles.filter(r => r.role === 'CLASS_REPRESENTATIVE' && r.classId).map(r => r.classId);
  const currentOffering = await db.courseOffering.findFirst({ where: {
    unitId: source.unitId, term: { institutionId: user.institutionId },
    OR: [{ enrollments: { some: { studentId: scope.userId, status: 'ACTIVE' } } }, { classId: { in: repClassIds as string[] } }],
  }, select: { id: true } });
  return !!currentOffering && await canViewOffering(scope, currentOffering.id);
}
