/** Administrative denials/removals survive student withdrawal and policy changes. */
export function requiresReapplicationReview(enrollment?: {
  status: string;
  requiresReapplicationApproval?: boolean;
} | null): boolean {
  return !!enrollment && (enrollment.requiresReapplicationApproval === true ||
    enrollment.status === 'DENIED' || enrollment.status === 'REMOVED');
}
