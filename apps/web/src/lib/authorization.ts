import { db } from '@talora/database';
import { verifyJwt, type UserScope, type Role } from '@talora/auth';

export class UnauthorizedError extends Error {}

// Middleware authenticates the token and replaces this header before protected API routes run.
// Roles are deliberately loaded again so revocation and suspension take effect immediately.
export async function loadCurrentScope(scopeHeader: string): Promise<UserScope> {
  const claimed = JSON.parse(scopeHeader) as UserScope;
  if (!claimed.userId || typeof claimed.userId !== 'string') throw new UnauthorizedError('Invalid session');
  const user = await db.user.findUnique({ where: { id: claimed.userId }, include: { roles: true } });
  if (!user?.isActive || user.sessionVersion !== (claimed.sessionVersion ?? 0)) throw new UnauthorizedError('Inactive or expired session');
  if (claimed.mobileSessionId) {
    const mobileSession = await db.mobileSession.findUnique({
      where: { id: claimed.mobileSessionId },
      select: { userId: true, sessionVersion: true, expiresAt: true, revokedAt: true },
    });
    if (!mobileSession ||
        mobileSession.userId !== user.id ||
        mobileSession.sessionVersion !== user.sessionVersion ||
        mobileSession.revokedAt ||
        mobileSession.expiresAt <= new Date()) {
      throw new UnauthorizedError('Mobile session is revoked or expired');
    }
  }
  return {
    userId: user.id,
    sessionVersion: user.sessionVersion,
    ...(claimed.mobileSessionId ? { mobileSessionId: claimed.mobileSessionId } : {}),
    roles: user.roles.map(r => ({ role: r.role as Role, classId: r.classId ?? undefined })),
  };
}

export async function scopeFromToken(token: string): Promise<UserScope> {
  const verified = await verifyJwt(token);
  return loadCurrentScope(JSON.stringify({
    userId: verified.userId,
    sessionVersion: verified.sessionVersion,
    mobileSessionId: verified.mobileSessionId,
  }));
}

export async function canManageOffering(scope: UserScope, offeringId: string): Promise<boolean> {
  const offering = await db.courseOffering.findUnique({
    where: { id: offeringId }, select: { classId: true, term: { select: { institutionId: true } } },
  });
  if (!offering) return false;
  const user = await db.user.findUnique({ where: { id: scope.userId }, select: { institutionId: true } });
  if (!user || user.institutionId !== offering.term.institutionId) return false;
  return scope.roles.some(r => r.role === 'PLATFORM_ADMIN' ||
    (r.role === 'CLASS_REPRESENTATIVE' && r.classId === offering.classId));
}

export async function canViewOffering(scope: UserScope, offeringId: string): Promise<boolean> {
  if (await canManageOffering(scope, offeringId)) return true;
  const [user, offering] = await Promise.all([
    db.user.findUnique({ where: { id: scope.userId }, select: { institutionId: true, schoolEmailVerifiedAt: true, phoneVerifiedAt: true } }),
    db.courseOffering.findUnique({ where: { id: offeringId }, select: { term: { select: { institutionId: true } } } }),
  ]);
  if (!user || !offering || user.institutionId !== offering.term.institutionId || !user.schoolEmailVerifiedAt || !user.phoneVerifiedAt) return false;
  const enrollment = await db.enrollment.findUnique({
    where: { studentId_offeringId: { studentId: scope.userId, offeringId }, status: 'ACTIVE' },
    select: { id: true },
  });
  return !!enrollment;
}
