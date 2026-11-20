export type VerificationStateValue = 'verified' | 'pending';
export type SchoolEmailStateValue = 'not_provided' | 'pending' | 'verified';

export type ServerVerificationFacts = {
  phone: VerificationStateValue;
  signInEmail: VerificationStateValue;
  schoolEmail: SchoolEmailStateValue;
};

export type ActivationNextStep =
  | 'VERIFY_SIGN_IN_EMAIL'
  | 'VERIFY_PHONE'
  | 'VERIFY_SCHOOL_EMAIL'
  | 'SETUP_SCHOOL_EMAIL'
  | 'COMPLETE';

export function deriveActivationStep(facts: ServerVerificationFacts): ActivationNextStep {
  if (facts.signInEmail !== 'verified') return 'VERIFY_SIGN_IN_EMAIL';
  if (facts.phone !== 'verified') return 'VERIFY_PHONE';
  if (facts.schoolEmail === 'pending') return 'VERIFY_SCHOOL_EMAIL';
  if (facts.schoolEmail === 'not_provided') return 'SETUP_SCHOOL_EMAIL';
  return 'COMPLETE';
}

export type EnrollmentParticipationStatus = 'PENDING' | 'ACTIVE' | 'DENIED' | 'WITHDRAWN' | 'REMOVED';

export type EnrollmentStateDescription = {
  label: string;
  badgeClass: string;
  detail: string;
  nextRule: string;
  withdrawConsequence: string;
};

export function describeEnrollmentState(
  status: EnrollmentParticipationStatus,
  decisionReason: string | null | undefined,
  reapplicationRequiresApproval: boolean,
  requiresEnrollmentApproval: boolean,
): EnrollmentStateDescription {
  const cleanReason = typeof decisionReason === 'string' && decisionReason.trim() ? decisionReason.trim() : null;
  const nextRule = reapplicationRequiresApproval
    ? 'Approval is required after a previous denial or removal, even when this offering normally accepts students automatically.'
    : requiresEnrollmentApproval
      ? 'Current rule: representative or administrator approval is required.'
      : 'Current rule: enrollment is accepted automatically.';

  switch (status) {
    case 'ACTIVE':
      return {
        label: 'Enrolled',
        badgeClass: 'badge-success',
        detail: 'Enrolled',
        nextRule: 'Your enrollment is active for this offering.',
        withdrawConsequence:
          'Leaving removes your course and active group access while retaining your enrollment and academic history.',
      };
    case 'PENDING':
      return {
        label: 'Pending approval',
        badgeClass: 'badge-warning',
        detail: 'Awaiting representative or administrator approval',
        nextRule: 'You will be enrolled as soon as a class representative or administrator approves your request.',
        withdrawConsequence: reapplicationRequiresApproval
          ? 'Cancelling withdraws this request and keeps the requirement for representative approval if you apply again.'
          : 'Cancelling withdraws this request. You can enroll again from this course list later.',
      };
    case 'DENIED':
      return {
        label: 'Denied',
        badgeClass: 'badge-danger',
        detail: cleanReason ? `Request denied: ${cleanReason}` : 'Request denied',
        nextRule,
        withdrawConsequence: '',
      };
    case 'REMOVED':
      return {
        label: 'Removed',
        badgeClass: 'badge-danger',
        detail: cleanReason
          ? `Removed by a representative or administrator: ${cleanReason}`
          : 'Removed by a representative or administrator',
        nextRule,
        withdrawConsequence: '',
      };
    case 'WITHDRAWN':
      return {
        label: 'Withdrawn',
        badgeClass: 'badge-subtle',
        detail: 'Withdrawn',
        nextRule,
        withdrawConsequence: '',
      };
  }
}

export type GroupDiscoverySummary = {
  id: string;
  status: string;
  membersCount: number;
  capacity: number;
  reservedPlaces?: number;
  isOpen: boolean;
  isLocked?: boolean;
};

export type GroupDiscoveryBadge = {
  label: string;
  badgeClass: string;
};

export function getGroupDiscoveryBadges(
  group: GroupDiscoverySummary,
  options: { isOwnGroup: boolean; isPending: boolean },
): GroupDiscoveryBadge[] {
  const badges: GroupDiscoveryBadge[] = [];
  const totalTaken = group.membersCount + (group.reservedPlaces ?? 0);
  const isArchived = group.status === 'ARCHIVED';
  const isLocked = Boolean(group.isLocked) || group.status === 'LOCKED';
  const isFull = totalTaken >= group.capacity;

  if (options.isOwnGroup) {
    badges.push({ label: 'Your group', badgeClass: 'badge-primary' });
  }
  if (options.isPending) {
    badges.push({ label: 'Request pending', badgeClass: 'badge-warning' });
  }

  if (isArchived) {
    badges.push({ label: 'Archived', badgeClass: 'badge-subtle' });
    return badges;
  }

  if (isLocked) {
    badges.push({ label: 'Locked', badgeClass: 'badge-subtle' });
  } else if (isFull) {
    badges.push({ label: 'Full', badgeClass: 'badge-warning' });
  }

  if (group.isOpen) {
    badges.push({ label: 'Open', badgeClass: 'badge-primary' });
  } else {
    badges.push({ label: 'Closed · Request only', badgeClass: 'badge-subtle' });
  }

  return badges;
}

export function canShowLeaderContactInJoinContext(
  group: Pick<GroupDiscoverySummary, 'status' | 'isLocked'>,
  options: { isOwnGroup: boolean; isUserInGroup: boolean; isPending: boolean },
): boolean {
  if (options.isOwnGroup || options.isUserInGroup) return false;
  if (group.status === 'ARCHIVED' || Boolean(group.isLocked) || group.status === 'LOCKED') return false;
  return true;
}
