import type { EnrollmentStatus } from '@prisma/client';

export function enrollmentRequiresApproval(institutionDefault: boolean, offeringOverride: boolean | null): boolean {
  return offeringOverride ?? institutionDefault;
}

export function initialEnrollmentStatus(requiresApproval: boolean): EnrollmentStatus {
  return requiresApproval ? 'PENDING' : 'ACTIVE';
}
