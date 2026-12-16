import { db } from '@talora/database';
import type { UserScope } from '@talora/auth';

export interface ClassRepAccessGranted {
  ok: true;
  isPlatformAdmin: boolean;
  institutionId: string;
  classCohort: {
    id: string;
    name: string;
    year: number;
  };
}

export interface ClassRepAccessDenied {
  ok: false;
  status: 400 | 403 | 404;
  code: 'BAD_REQUEST' | 'FORBIDDEN' | 'NOT_FOUND' | 'CLASS_NOT_FOUND';
  message: string;
}

export type ClassRepAccessResult = ClassRepAccessGranted | ClassRepAccessDenied;

export async function resolveClassRepManagementAccess(
  scope: UserScope,
  rawClassId: string,
): Promise<ClassRepAccessResult> {
  const classId = rawClassId.trim();
  if (!classId) {
    return {
      ok: false,
      status: 400,
      code: 'BAD_REQUEST',
      message: 'Class ID is required.',
    };
  }

  const isPlatformAdmin = scope.roles.some((r) => r.role === 'PLATFORM_ADMIN');
  const isAssignedRep =
    scope.roles.some((r) => r.role === 'STUDENT') &&
    scope.roles.some((r) => r.role === 'CLASS_REPRESENTATIVE' && r.classId === classId);

  if (!isPlatformAdmin && !isAssignedRep) {
    return {
      ok: false,
      status: 403,
      code: 'FORBIDDEN',
      message: 'Assigned class representative or platform administrator role required.',
    };
  }

  const caller = await db.user.findUnique({
    where: { id: scope.userId },
    select: { institutionId: true },
  });

  if (!caller) {
    return {
      ok: false,
      status: 404,
      code: 'NOT_FOUND',
      message: 'User not found.',
    };
  }

  const classCohort = await db.classCohort.findFirst({
    where: {
      id: classId,
      OR: [
        { institutionId: caller.institutionId },
        { offerings: { some: { term: { institutionId: caller.institutionId } } } },
      ],
    },
    select: { id: true, name: true, year: true },
  });

  if (!classCohort) {
    return {
      ok: false,
      status: 404,
      code: 'CLASS_NOT_FOUND',
      message: 'Class cohort not found.',
    };
  }

  return {
    ok: true,
    isPlatformAdmin,
    institutionId: caller.institutionId,
    classCohort,
  };
}
