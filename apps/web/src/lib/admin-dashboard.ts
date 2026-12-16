export const ADMIN_ACTION_LABELS: Readonly<Record<string, string>> = {
  USER_ROLES_UPDATED: 'Updated user roles',
  REP_INVITE_CREATED: 'Created class rep invite',
  REP_INVITE_CLAIMED: 'Claimed class rep invite',
  REP_INVITE_REVOKED: 'Revoked class rep invite',
  IDENTIFIER_CLAIM_APPROVED: 'Approved identifier claim',
  IDENTIFIER_CLAIM_REJECTED: 'Rejected identifier claim',
  CURRICULUM_SUGGESTION_APPROVED: 'Approved curriculum suggestion',
  CURRICULUM_SUGGESTION_REJECTED: 'Rejected curriculum suggestion',
  ENROLLMENT_POLICY_UPDATED: 'Updated enrollment policy',
  PROGRAM_CREATED: 'Created academic program',
  PROGRAM_UPDATED: 'Updated academic program',
  COURSE_UNIT_CREATED: 'Created course unit',
  CLASS_REP_ASSIGNED: 'Assigned class representative',
  CLASS_REP_REMOVED: 'Removed class representative',
  GROUP_CREATED: 'Created group',
  ASSIGNMENT_CREATED: 'Created assignment',
  ANNOUNCEMENT_CREATED: 'Published announcement',
  ISSUE_UPDATED: 'Updated class issue',
};

const ADMIN_TIMESTAMP_FORMATTER = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
  timeZone: 'UTC',
});

/** Maps persisted AuditLog.action codes to safe UI copy without reading raw details payloads. */
export function formatAuditAction(action: string): string {
  const mapped = ADMIN_ACTION_LABELS[action];
  if (mapped) return mapped;
  const words = action
    .trim()
    .toLowerCase()
    .split('_')
    .filter(Boolean);
  if (!words.length) return 'Institutional event';
  return words
    .map((word, index) => (index === 0 ? `${word[0].toUpperCase()}${word.slice(1)}` : word))
    .join(' ');
}

/** Deterministic UTC timestamp string to keep SSR and client renders identical. */
export function formatAdminTimestamp(date: Date): string {
  return `${ADMIN_TIMESTAMP_FORMATTER.format(date)} UTC`;
}

export type AccountHealthSummary = {
  totalActive: number;
  verified: number;
  pendingVerification: number;
  inactive: number;
  totalAccounts: number;
  verifiedPct: number;
  pendingPct: number;
  inactivePct: number;
};

/** Builds segmented verification ratios without turning failed reads into zero counts. */
export function buildAccountHealth({
  totalActive,
  verified,
  inactive,
}: {
  totalActive: number | null;
  verified: number | null;
  inactive: number | null;
}): AccountHealthSummary | null {
  if (totalActive === null || verified === null || inactive === null) {
    return null;
  }
  const safeActive = Math.max(0, totalActive);
  const safeVerified = Math.min(safeActive, Math.max(0, verified));
  const pendingVerification = Math.max(0, safeActive - safeVerified);
  const safeInactive = Math.max(0, inactive);
  const totalAccounts = safeActive + safeInactive;

  if (totalAccounts === 0) {
    return {
      totalActive: 0,
      verified: 0,
      pendingVerification: 0,
      inactive: 0,
      totalAccounts: 0,
      verifiedPct: 0,
      pendingPct: 0,
      inactivePct: 0,
    };
  }

  const pct = (value: number) => Math.min(100, Math.max(0, Math.round((value / totalAccounts) * 100)));
  return {
    totalActive: safeActive,
    verified: safeVerified,
    pendingVerification,
    inactive: safeInactive,
    totalAccounts,
    verifiedPct: pct(safeVerified),
    pendingPct: pct(pendingVerification),
    inactivePct: pct(safeInactive),
  };
}

export type ReadinessStep = {
  id: string;
  label: string;
  detail: string;
  done: boolean;
  href: string;
};

/** Computes institutional setup readiness so incomplete prerequisites surface clearly at the top. */
export function buildReadinessSteps({
  domainCount,
  academicYearCount,
  cohortsWithoutReps,
  totalCohorts,
  enrollmentRequiresApproval,
}: {
  domainCount: number;
  academicYearCount: number | null;
  cohortsWithoutReps: number | null;
  totalCohorts: number | null;
  enrollmentRequiresApproval: boolean;
}): { steps: ReadinessStep[]; completedCount: number; isComplete: boolean } {
  const hasDomain = domainCount > 0;
  const hasAcademicYear = academicYearCount !== null && academicYearCount > 0;
  const hasRepCoverage =
    totalCohorts !== null && cohortsWithoutReps !== null && totalCohorts > 0 && cohortsWithoutReps === 0;

  const steps: ReadinessStep[] = [
    {
      id: 'domain',
      label: 'Configure school webmail domain',
      detail: hasDomain
        ? `${domainCount} trusted domain${domainCount === 1 ? '' : 's'} configured`
        : 'Add at least one school webmail domain',
      done: hasDomain,
      href: '/admin/institutions',
    },
    {
      id: 'academic-year',
      label: 'Create an academic year & terms',
      detail:
        academicYearCount === null
          ? 'Academic year status unavailable'
          : hasAcademicYear
            ? `${academicYearCount} academic year${academicYearCount === 1 ? '' : 's'} active`
            : 'Set term dates, programs, and offerings',
      done: hasAcademicYear,
      href: '/admin/academic-planning',
    },
    {
      id: 'class-reps',
      label: 'Assign class representatives',
      detail:
        totalCohorts === null || cohortsWithoutReps === null
          ? 'Cohort coverage unavailable'
          : totalCohorts === 0
            ? 'No cohorts created yet'
            : cohortsWithoutReps === 0
              ? `All ${totalCohorts} cohort${totalCohorts === 1 ? '' : 's'} covered`
              : `${cohortsWithoutReps} of ${totalCohorts} cohort${totalCohorts === 1 ? '' : 's'} unassigned`,
      done: hasRepCoverage,
      href: '/admin/users',
    },
    {
      id: 'enrollment-policy',
      label: 'Confirm enrollment policy',
      detail: enrollmentRequiresApproval ? 'Approval required by default' : 'Automatic enrollment by default',
      done: true,
      href: '/admin/enrollment',
    },
  ];

  const completedCount = steps.filter(step => step.done).length;
  const isComplete = hasDomain && hasAcademicYear && hasRepCoverage;

  return { steps, completedCount, isComplete };
}

export function settledNumber(result: PromiseSettledResult<number>): number | null {
  return result.status === 'fulfilled' ? result.value : null;
}

export function countLabel(result: PromiseSettledResult<number>, noun: string): { text: string; urgent: boolean } {
  if (result.status !== 'fulfilled') {
    return { text: 'Count unavailable', urgent: false };
  }
  const value = result.value;
  return { text: `${value} ${noun}${value === 1 ? '' : 's'}`, urgent: false };
}

export function pendingLabel(result: PromiseSettledResult<number>): { text: string; urgent: boolean } {
  if (result.status !== 'fulfilled') {
    return { text: 'Count unavailable', urgent: false };
  }
  return { text: `${result.value} pending`, urgent: result.value > 0 };
}
