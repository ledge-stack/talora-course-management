import type { EnrollmentStatus } from '@prisma/client';

export function enrollmentRequiresApproval(institutionDefault: boolean, offeringOverride: boolean | null): boolean {
  return offeringOverride ?? institutionDefault;
}

export function initialEnrollmentStatus(requiresApproval: boolean): EnrollmentStatus {
  return requiresApproval ? 'PENDING' : 'ACTIVE';
}

export function getImportEnrollmentBlockReason(
  current: { status: string; requiresReapplicationApproval?: boolean } | null,
  approvalRequired: boolean,
): string | null {
  if (current) {
    if (current.status === 'ACTIVE') return null;
    if (current.status === 'PENDING') {
      return 'Enrollment is pending approval. Review the request before assigning a group.';
    }
    if (
      current.status === 'DENIED' ||
      current.status === 'REMOVED' ||
      current.requiresReapplicationApproval
    ) {
      return 'Enrollment is not active. Reapplication approval is required before this student can be re-enrolled or assigned a group.';
    }
    return 'Enrollment is not active. Review the request before assigning a group.';
  }
  if (approvalRequired) {
    return 'This offering requires enrollment approval. Review this student before assigning a group.';
  }
  return null;
}
