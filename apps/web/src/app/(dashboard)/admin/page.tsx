import {
  AlertCircle,
  CheckCircle2,
  ChevronRight,
  Circle,
  Compass,
  Plus,
  ShieldCheck,
  UserPlus,
  Users,
} from 'lucide-react';
import { db } from '@talora/database';
import { headers } from 'next/headers';
import { notFound, redirect } from 'next/navigation';
import Link from 'next/link';
import { loadCurrentScope } from '@/lib/authorization';
import { NavIcon } from '@/components/NavIcon';
import {
  buildAccountHealth,
  buildReadinessSteps,
  countLabel,
  formatAdminTimestamp,
  formatAuditAction,
  pendingLabel,
  settledNumber,
} from '@/lib/admin-dashboard';
import type { NavIconKey } from '@/lib/navigation';
import './admin.css';

const ADMIN_DIRECTORY: ReadonlyArray<{
  href: string;
  title: string;
  description: string;
  iconKey: NavIconKey;
  statusKey: 'domains' | 'years' | 'people' | 'claims' | 'policy' | 'suggestions';
}> = [
  {
    href: '/admin/institutions',
    title: 'Institution setup',
    description: 'School webmail domains & profile',
    iconKey: 'institution',
    statusKey: 'domains',
  },
  {
    href: '/admin/academic-planning',
    title: 'Academic planning',
    description: 'Years, programs & curricula',
    iconKey: 'planning',
    statusKey: 'years',
  },
  {
    href: '/admin/users',
    title: 'People and roles',
    description: 'Accounts, rep invites & roles',
    iconKey: 'users',
    statusKey: 'people',
  },
  {
    href: '/admin/identifier-claims',
    title: 'Identifier review',
    description: 'Duplicate student/reg claims',
    iconKey: 'claims',
    statusKey: 'claims',
  },
  {
    href: '/admin/enrollment',
    title: 'Enrollment policy',
    description: 'Default approval behavior',
    iconKey: 'policy',
    statusKey: 'policy',
  },
  {
    href: '/curriculum-suggestions',
    title: 'Curriculum suggestions',
    description: 'Unit proposals from reps',
    iconKey: 'suggestions',
    statusKey: 'suggestions',
  },
];

type CohortSummary = {
  id: string;
  name: string;
  year: number;
  repNames: string[];
  offeringsCount: number;
  activeStudentsCount: number;
  openIssuesCount: number;
};

export default async function AdminWorkspace() {
  const header = (await headers()).get('x-user-scope');
  if (!header) redirect('/login');
  const scope = await loadCurrentScope(header);
  if (!scope.roles.some(role => role.role === 'PLATFORM_ADMIN')) notFound();

  const account = await db.user.findUnique({
    where: { id: scope.userId },
    select: {
      institution: {
        select: { id: true, name: true, schoolEmailDomains: true, enrollmentRequiresApproval: true },
      },
    },
  });
  if (!account?.institution) notFound();

  const institution = account.institution;
  const now = new Date();
  const pendingWhere = { institutionId: institution.id, status: 'PENDING' } as const;

  const [
    yearsResult,
    termResult,
    activeUsersResult,
    verifiedUsersResult,
    inactiveUsersResult,
    claimsResult,
    suggestionsResult,
    pendingEnrollmentsResult,
    openIssuesResult,
    activeRepInvitesResult,
    cohortsResult,
    recentAuditResult,
  ] = await Promise.allSettled([
    db.academicYear.count({ where: { institutionId: institution.id } }),
    db.academicTerm.findFirst({
      where: { institutionId: institution.id },
      orderBy: [{ isCurrent: 'desc' }, { startDate: 'desc' }],
      select: { name: true, isCurrent: true },
    }),
    db.user.count({ where: { institutionId: institution.id, isActive: true } }),
    db.user.count({
      where: {
        institutionId: institution.id,
        isActive: true,
        schoolEmailVerifiedAt: { not: null },
        phoneVerifiedAt: { not: null },
      },
    }),
    db.user.count({ where: { institutionId: institution.id, isActive: false } }),
    db.identifierClaim.count({ where: pendingWhere }),
    db.curriculumSuggestion.count({ where: pendingWhere }),
    db.enrollment.count({
      where: { status: 'PENDING', offering: { term: { institutionId: institution.id } } },
    }),
    db.issue.count({
      where: {
        status: { in: ['OPEN', 'IN_PROGRESS'] },
        offering: { term: { institutionId: institution.id } },
      },
    }),
    db.classRepInvite.count({
      where: {
        institutionId: institution.id,
        claimedAt: null,
        revokedAt: null,
        expiresAt: { gt: now },
      },
    }),
    db.classCohort.findMany({
      where: {
        OR: [
          { institutionId: institution.id },
          { offerings: { some: { term: { institutionId: institution.id } } } },
        ],
      },
      select: {
        id: true,
        name: true,
        year: true,
        roles: {
          where: { role: 'CLASS_REPRESENTATIVE' },
          select: { userId: true, user: { select: { fullName: true } } },
        },
        offerings: {
          where: { term: { institutionId: institution.id } },
          select: {
            id: true,
            _count: {
              select: {
                enrollments: { where: { status: 'ACTIVE' } },
                issues: { where: { status: { in: ['OPEN', 'IN_PROGRESS'] } } },
              },
            },
          },
        },
      },
      orderBy: [{ year: 'desc' }, { name: 'asc' }],
      take: 25,
    }),
    db.auditLog.findMany({
      where: {
        user: { institutionId: institution.id },
        action: { notIn: ['USER_LOGIN', 'USER_LOGOUT', 'LOGIN_FAILED'] },
      },
      select: {
        id: true,
        action: true,
        createdAt: true,
        user: { select: { fullName: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 8,
    }),
  ]);

  const yearsCount = settledNumber(yearsResult);
  const activeUsersCount = settledNumber(activeUsersResult);
  const verifiedUsersCount = settledNumber(verifiedUsersResult);
  const inactiveUsersCount = settledNumber(inactiveUsersResult);
  const claimsCount = settledNumber(claimsResult);
  const suggestionsCount = settledNumber(suggestionsResult);
  const pendingEnrollmentsCount = settledNumber(pendingEnrollmentsResult);
  const openIssuesCount = settledNumber(openIssuesResult);
  const activeInvitesCount = settledNumber(activeRepInvitesResult);

  const cohortsUnavailable = cohortsResult.status !== 'fulfilled';
  const rawCohorts = cohortsResult.status === 'fulfilled' && Array.isArray(cohortsResult.value)
    ? cohortsResult.value
    : [];

  const repIds = new Set<string>();
  const cohortRows: CohortSummary[] = rawCohorts.map(cohort => {
    const uniqueReps = Array.from(
      new Map(cohort.roles.map(entry => [entry.userId, entry.user.fullName])).entries(),
    );
    uniqueReps.forEach(([id]) => repIds.add(id));
    return {
      id: cohort.id,
      name: cohort.name,
      year: cohort.year,
      repNames: uniqueReps.map(([, fullName]) => fullName),
      offeringsCount: cohort.offerings.length,
      activeStudentsCount: cohort.offerings.reduce((sum, item) => sum + item._count.enrollments, 0),
      openIssuesCount: cohort.offerings.reduce((sum, item) => sum + item._count.issues, 0),
    };
  });

  const cohortsWithoutReps = cohortsUnavailable
    ? null
    : cohortRows.filter(cohort => cohort.repNames.length === 0).length;
  const totalCohorts = cohortsUnavailable ? null : cohortRows.length;
  const totalOfferings = cohortsUnavailable
    ? null
    : cohortRows.reduce((sum, cohort) => sum + cohort.offeringsCount, 0);

  const actionQueueKnown =
    claimsCount !== null &&
    suggestionsCount !== null &&
    pendingEnrollmentsCount !== null &&
    openIssuesCount !== null;
  const actionQueueTotal = actionQueueKnown
    ? claimsCount + suggestionsCount + pendingEnrollmentsCount + openIssuesCount
    : null;

  const accountHealth = buildAccountHealth({
    totalActive: activeUsersCount,
    verified: verifiedUsersCount,
    inactive: inactiveUsersCount,
  });

  const readiness = buildReadinessSteps({
    domainCount: institution.schoolEmailDomains.length,
    academicYearCount: yearsCount,
    cohortsWithoutReps,
    totalCohorts,
    enrollmentRequiresApproval: institution.enrollmentRequiresApproval,
  });

  const badges = {
    domains: {
      text: `${institution.schoolEmailDomains.length} webmail domain${institution.schoolEmailDomains.length === 1 ? '' : 's'}`,
      urgent: institution.schoolEmailDomains.length === 0,
    },
    years: countLabel(yearsResult, 'academic year'),
    people: countLabel(activeUsersResult, 'active account'),
    claims: pendingLabel(claimsResult),
    policy: {
      text: institution.enrollmentRequiresApproval ? 'Approval required' : 'Automatic by default',
      urgent: false,
    },
    suggestions: pendingLabel(suggestionsResult),
  };

  const termMeta =
    termResult.status === 'fulfilled' && termResult.value
      ? `${termResult.value.name}${termResult.value.isCurrent ? ' · Current' : ''}`
      : yearsCount === 0
        ? 'No academic year yet'
        : 'Term unscheduled';

  const accountVerificationSub =
    activeUsersCount === null || verifiedUsersCount === null
      ? 'Verification status unavailable'
      : `${verifiedUsersCount} verified · ${Math.max(0, activeUsersCount - verifiedUsersCount)} pending verification`;

  const coverageSub =
    totalCohorts === null || cohortsWithoutReps === null
      ? 'Cohort breakdown unavailable'
      : totalCohorts === 0
        ? 'No cohorts configured yet'
        : cohortsWithoutReps > 0
          ? `${totalCohorts} cohort${totalCohorts === 1 ? '' : 's'} · ${cohortsWithoutReps} without a rep`
          : `${totalCohorts} cohort${totalCohorts === 1 ? '' : 's'} · all covered`;

  const queueSub =
    actionQueueTotal === null
      ? 'Queue breakdown unavailable'
      : actionQueueTotal === 0
        ? 'All review queues clear'
        : 'Claims, suggestions, enrollments & issues';

  const repCoverageSub =
    activeInvitesCount === null
      ? 'Pending invite count unavailable'
      : `${activeInvitesCount} pending invite link${activeInvitesCount === 1 ? '' : 's'}`;

  const actionQueueItems = [
    {
      href: '/admin/identifier-claims',
      label: 'Identifier review',
      detail: 'Duplicate student/reg claims',
      status: badges.claims,
      iconKey: 'claims' as const,
    },
    {
      href: '/curriculum-suggestions',
      label: 'Curriculum suggestions',
      detail: 'Unit proposals from reps',
      status: badges.suggestions,
      iconKey: 'suggestions' as const,
    },
    {
      href: '/roster',
      label: 'Pending enrollments',
      detail: 'Awaiting offering approval',
      status: pendingLabel(pendingEnrollmentsResult),
      iconKey: 'roster' as const,
    },
    {
      href: '/issues',
      label: 'Open class issues',
      detail: 'Unresolved student issues',
      status:
        openIssuesResult.status === 'fulfilled'
          ? { text: `${openIssuesResult.value} open`, urgent: openIssuesResult.value > 0 }
          : { text: 'Count unavailable', urgent: false },
      iconKey: 'issues' as const,
    },
  ];

  const auditItems =
    recentAuditResult.status === 'fulfilled' && Array.isArray(recentAuditResult.value)
      ? recentAuditResult.value
      : null;

  return (
    <div className="admin-dashboard">
      <header className="admin-header">
        <div className="admin-header-identity">
          <h1>{institution.name}</h1>
          <div className="admin-header-meta" aria-label="Institution configuration summary">
            <span className="admin-meta-pill admin-meta-pill--accent">{termMeta}</span>
            <span className="admin-meta-pill">{badges.domains.text}</span>
            <span className="admin-meta-pill">{badges.policy.text}</span>
          </div>
        </div>
        <div className="admin-header-actions">
          <Link href="/admin/users" className="btn-primary">
            <UserPlus size={16} aria-hidden="true" />
            Invite class rep
          </Link>
          <Link href="/offerings/new" className="btn-secondary">
            <Plus size={16} aria-hidden="true" />
            Create offering
          </Link>
        </div>
      </header>

      <section aria-label="Institution health metrics" className="admin-kpi-grid">
        <Link href="/admin/users" className="admin-kpi-card">
          <div className="admin-kpi-top">
            <span>Active accounts</span>
            <Users size={16} aria-hidden="true" />
          </div>
          <p className="admin-kpi-value">{activeUsersCount ?? 'Unavailable'}</p>
          <span className="admin-kpi-sub">{accountVerificationSub}</span>
        </Link>

        <Link href="/admin/academic-planning" className="admin-kpi-card">
          <div className="admin-kpi-top">
            <span>Offerings &amp; cohorts</span>
            <Compass size={16} aria-hidden="true" />
          </div>
          <p className="admin-kpi-value">{totalOfferings ?? 'Unavailable'}</p>
          <span
            className={
              cohortsWithoutReps !== null && cohortsWithoutReps > 0
                ? 'admin-kpi-sub admin-kpi-sub--warning'
                : 'admin-kpi-sub'
            }
          >
            {coverageSub}
          </span>
        </Link>

        <Link href="/admin/identifier-claims" className="admin-kpi-card">
          <div className="admin-kpi-top">
            <span>Action queue</span>
            <AlertCircle size={16} aria-hidden="true" />
          </div>
          <p className="admin-kpi-value">{actionQueueTotal ?? 'Unavailable'}</p>
          <span
            className={
              actionQueueTotal !== null && actionQueueTotal > 0
                ? 'admin-kpi-sub admin-kpi-sub--warning'
                : 'admin-kpi-sub'
            }
          >
            {queueSub}
          </span>
        </Link>

        <Link href="/admin/users" className="admin-kpi-card">
          <div className="admin-kpi-top">
            <span>Assigned reps</span>
            <ShieldCheck size={16} aria-hidden="true" />
          </div>
          <p className="admin-kpi-value">{cohortsUnavailable ? 'Unavailable' : repIds.size}</p>
          <span className="admin-kpi-sub">{repCoverageSub}</span>
        </Link>
      </section>

      {!readiness.isComplete && (
        <section className="admin-readiness" aria-labelledby="admin-readiness-title">
          <div className="admin-readiness-header">
            <h2 id="admin-readiness-title" className="admin-readiness-title">
              <AlertCircle size={17} aria-hidden="true" />
              Institution readiness checklist
            </h2>
            <span className="badge badge-warning">
              {readiness.completedCount} of {readiness.steps.length} complete
            </span>
          </div>
          <ul className="admin-readiness-steps">
            {readiness.steps.map(step => (
              <li key={step.id}>
                <Link
                  href={step.href}
                  className={
                    step.done
                      ? 'admin-readiness-step admin-readiness-step--done'
                      : 'admin-readiness-step'
                  }
                >
                  {step.done ? (
                    <CheckCircle2 size={16} className="admin-readiness-icon" aria-hidden="true" />
                  ) : (
                    <Circle size={16} className="admin-readiness-icon" aria-hidden="true" />
                  )}
                  <span className="admin-readiness-copy">
                    <strong>{step.label}</strong>
                    <span>{step.detail}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="admin-main-grid">
        <div className="admin-primary-column">
          <section className="admin-panel" aria-labelledby="admin-health-title">
            <div className="admin-panel-header">
              <h2 id="admin-health-title">Account verification &amp; status</h2>
              <Link href="/admin/users" className="admin-panel-action">
                Manage directory
                <ChevronRight size={15} aria-hidden="true" />
              </Link>
            </div>
            {accountHealth ? (
              <>
                <div
                  className="admin-health-bar"
                  role="img"
                  aria-label={`Account status breakdown: ${accountHealth.verified} verified (${accountHealth.verifiedPct}%), ${accountHealth.pendingVerification} pending verification (${accountHealth.pendingPct}%), ${accountHealth.inactive} inactive (${accountHealth.inactivePct}%)`}
                >
                  {accountHealth.verified > 0 && (
                    <div
                      className="admin-health-seg admin-health-seg--verified"
                      style={{ width: `${accountHealth.verifiedPct}%` }}
                    />
                  )}
                  {accountHealth.pendingVerification > 0 && (
                    <div
                      className="admin-health-seg admin-health-seg--pending"
                      style={{ width: `${accountHealth.pendingPct}%` }}
                    />
                  )}
                  {accountHealth.inactive > 0 && (
                    <div
                      className="admin-health-seg admin-health-seg--inactive"
                      style={{ width: `${accountHealth.inactivePct}%` }}
                    />
                  )}
                </div>
                <dl className="admin-health-legend">
                  <div className="admin-health-metric">
                    <dt>
                      <span className="admin-health-dot admin-health-dot--verified" aria-hidden="true" />
                      Fully verified
                    </dt>
                    <dd>
                      {accountHealth.verified} ({accountHealth.verifiedPct}%)
                    </dd>
                  </div>
                  <div className="admin-health-metric">
                    <dt>
                      <span className="admin-health-dot admin-health-dot--pending" aria-hidden="true" />
                      Pending verification
                    </dt>
                    <dd>
                      {accountHealth.pendingVerification} ({accountHealth.pendingPct}%)
                    </dd>
                  </div>
                  <div className="admin-health-metric">
                    <dt>
                      <span className="admin-health-dot admin-health-dot--inactive" aria-hidden="true" />
                      Inactive accounts
                    </dt>
                    <dd>
                      {accountHealth.inactive} ({accountHealth.inactivePct}%)
                    </dd>
                  </div>
                </dl>
              </>
            ) : (
              <p className="admin-empty-copy">Account verification breakdown unavailable.</p>
            )}
          </section>

          <section className="admin-panel admin-cohorts-panel" aria-labelledby="admin-cohorts-title">
            <div className="admin-panel-header">
              <h2 id="admin-cohorts-title">Cohorts &amp; class coverage</h2>
              <Link href="/admin/academic-planning" className="admin-panel-action">
                Academic planning
                <ChevronRight size={15} aria-hidden="true" />
              </Link>
            </div>
            {cohortsUnavailable ? (
              <p className="admin-empty-copy">Cohort coverage unavailable.</p>
            ) : cohortRows.length === 0 ? (
              <p className="admin-empty-copy">
                No class cohorts yet. Create an academic year or program cohort in{' '}
                <Link href="/admin/academic-planning" className="admin-table-link">
                  Academic planning
                </Link>
                .
              </p>
            ) : (
              <div
                tabIndex={0}
                role="region"
                aria-labelledby="admin-cohorts-title"
                className="admin-table-wrapper"
              >
                <table className="admin-cohorts-table">
                  <thead>
                    <tr>
                      <th scope="col">Cohort</th>
                      <th scope="col">Class reps</th>
                      <th scope="col">Offerings</th>
                      <th scope="col">Active students</th>
                      <th scope="col">Open issues</th>
                      <th scope="col">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {cohortRows.map(cohort => (
                      <tr key={cohort.id}>
                        <th scope="row">
                          <div className="admin-cohort-name">
                            <span>{cohort.name}</span>
                            <span className="admin-cohort-year">Intake {cohort.year}</span>
                          </div>
                        </th>
                        <td>
                          {cohort.repNames.length > 0 ? (
                            <span>{cohort.repNames.join(', ')}</span>
                          ) : (
                            <span className="badge badge-warning">Unassigned</span>
                          )}
                        </td>
                        <td className="admin-num-cell">{cohort.offeringsCount}</td>
                        <td className="admin-num-cell">{cohort.activeStudentsCount}</td>
                        <td className="admin-num-cell">
                          {cohort.openIssuesCount > 0 ? (
                            <span className="badge badge-warning">{cohort.openIssuesCount}</span>
                          ) : (
                            <span>0</span>
                          )}
                        </td>
                        <td>
                          <Link href="/admin/users" className="admin-table-link">
                            {cohort.repNames.length > 0 ? 'Manage' : 'Assign rep'}
                          </Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="admin-panel" aria-labelledby="admin-activity-title">
            <div className="admin-panel-header">
              <h2 id="admin-activity-title">Recent institutional activity</h2>
            </div>
            {auditItems === null ? (
              <p className="admin-empty-copy">Recent activity unavailable.</p>
            ) : auditItems.length === 0 ? (
              <p className="admin-empty-copy">No administrative changes recorded yet.</p>
            ) : (
              <ul className="admin-activity-list">
                {auditItems.map(event => (
                  <li key={event.id} className="admin-activity-item">
                    <div className="admin-activity-main">
                      <strong>{formatAuditAction(event.action)}</strong>
                      <span>{event.user?.fullName || 'System'}</span>
                    </div>
                    <time
                      dateTime={event.createdAt.toISOString()}
                      className="admin-activity-time"
                    >
                      {formatAdminTimestamp(event.createdAt)}
                    </time>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        <aside className="admin-rail-column" aria-label="Triage and administration tools">
          <section className="admin-panel" aria-labelledby="pending-review-title">
            <div className="admin-panel-header">
              <h2 id="pending-review-title">Unified action queue</h2>
            </div>
            {actionQueueTotal === 0 ? (
              <div className="admin-queue-clear">
                <CheckCircle2 size={16} aria-hidden="true" />
                <span>All queues clear</span>
              </div>
            ) : null}
            <ul className="admin-row-list">
              {actionQueueItems.map(item => (
                <li key={item.href}>
                  <Link href={item.href} className="admin-row-link">
                    <NavIcon iconKey={item.iconKey} size={16} className="admin-row-icon" />
                    <span className="admin-row-copy">
                      <strong>{item.label}</strong>
                      <small>{item.detail}</small>
                    </span>
                    <span className={item.status.urgent ? 'badge badge-warning' : 'badge badge-subtle'}>
                      {item.status.text}
                    </span>
                    <ChevronRight size={15} className="admin-row-chevron" aria-hidden="true" />
                  </Link>
                </li>
              ))}
            </ul>
          </section>

          <section className="admin-panel" aria-labelledby="admin-directory-title">
            <div className="admin-panel-header">
              <h2 id="admin-directory-title">Admin tools</h2>
            </div>
            <nav aria-label="Institution management">
              <ul className="admin-row-list">
                {ADMIN_DIRECTORY.map(tool => {
                  const status = badges[tool.statusKey];
                  return (
                    <li key={tool.href}>
                      <Link href={tool.href} className="admin-row-link">
                        <NavIcon iconKey={tool.iconKey} size={16} className="admin-row-icon" />
                        <span className="admin-row-copy">
                          <strong>{tool.title}</strong>
                          <small>{tool.description}</small>
                        </span>
                        <span className={status.urgent ? 'badge badge-warning' : 'badge badge-subtle'}>
                          {status.text}
                        </span>
                        <ChevronRight size={15} className="admin-row-chevron" aria-hidden="true" />
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </nav>
          </section>
        </aside>
      </div>
    </div>
  );
}
