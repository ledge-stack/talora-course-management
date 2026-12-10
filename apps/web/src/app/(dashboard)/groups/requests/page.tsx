import { canManageOffering, loadCurrentScope } from '@/lib/authorization';
import { logError } from '@talora/observability';
import React from 'react';
import { db } from '@talora/database';
import { headers } from 'next/headers';
import { notFound, redirect } from 'next/navigation';
import { classWorkspaceHref, withOffering } from '@/lib/workspace-links';
import RequestActionButtons from './RequestActionButtons';
import { resolveAuthorizedOffering } from '@/lib/getActiveOffering';

type PageProps = {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
};

export default async function GroupRequestsPage(): Promise<React.JSX.Element>;
export default async function GroupRequestsPage(props: PageProps): Promise<React.JSX.Element>;
export default async function GroupRequestsPage(props: PageProps = {}): Promise<React.JSX.Element> {
  const scopeHeader = (await headers()).get('x-user-scope');
  if (!scopeHeader) redirect('/login');

  const scope = await loadCurrentScope(scopeHeader);
  if (!scope.roles.some(role => role.role === 'CLASS_REPRESENTATIVE' || role.role === 'PLATFORM_ADMIN')) redirect('/');
  const sp = props.searchParams ? await props.searchParams : {};
  const offering = await resolveAuthorizedOffering(scope, sp.offering);
  if (sp.offering !== undefined && (!offering || !(await canManageOffering(scope, offering.id)))) notFound();
  if (offering && sp.offering === undefined && !(await canManageOffering(scope, offering.id))) redirect('/');
  const fromQueue = sp.from === 'queue';
  const focusRequest = typeof sp.focusRequest === 'string' ? sp.focusRequest : '';

  let requests: Array<{
    id: string;
    studentName: string;
    studentNumber: string;
    fromGroupName: string;
    kind: 'join' | 'leave' | 'transfer';
    targetGroupName: string;
    reason: string;
    status: string;
    createdAt: Date;
  }> = [];
  let offeringName = 'No Offering Selected';
  let loadError = false;

  if (offering) {
    offeringName = `${offering.term.name} · ${offering.unit.title} · ${offering.class.name}`;
    try {
      const dbReqs = await db.groupChangeRequest.findMany({
        where: { group: { offeringId: offering.id } },
        include: { group: { select: { id: true, name: true } } },
        orderBy: { createdAt: 'desc' },
      });

      const targetGroupIds = dbReqs.map(r => r.targetGroupId).filter(Boolean) as string[];
      const targetGroups = await db.group.findMany({
        where: { id: { in: targetGroupIds }, offeringId: offering.id },
        select: { id: true, name: true },
      });
      const targetGroupMap = new Map(targetGroups.map(g => [g.id, g.name]));

      const studentIds = dbReqs.map(r => r.studentId);
      const [students, memberships] = await Promise.all([
        db.user.findMany({
          where: { id: { in: studentIds } },
          select: { id: true, fullName: true, studentNumber: true },
        }),
        db.groupMembership.findMany({
          where: { offeringId: offering.id, archivedAt: null, studentId: { in: studentIds } },
          select: { studentId: true, groupId: true },
        }),
      ]);
      const studentMap = new Map(students.map(s => [s.id, s]));
      const membershipByStudent = new Map(memberships.map(membership => [membership.studentId, membership.groupId]));

      requests = dbReqs.map(r => {
        const isLeaveRequest = !r.targetGroupId && membershipByStudent.get(r.studentId) === r.groupId;
        return {
          id: r.id,
          studentName: studentMap.get(r.studentId)?.fullName || 'Unknown',
          studentNumber: studentMap.get(r.studentId)?.studentNumber || '',
          fromGroupName: r.targetGroupId || isLeaveRequest ? r.group.name : 'No group',
          kind: r.targetGroupId ? 'transfer' : isLeaveRequest ? 'leave' : 'join',
          targetGroupName: r.targetGroupId
            ? targetGroupMap.get(r.targetGroupId) || 'Unknown group'
            : isLeaveRequest
              ? 'Leave group'
              : r.group.name,
          reason: r.reason,
          status: r.status,
          createdAt: r.createdAt,
        };
      });
    } catch (error) {
      loadError = true;
      logError('Failed to load group change requests', error, { module: 'GroupRequests', action: 'SSR_LOAD' });
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem', minHeight: '100%' }}>
      <header className="page-header" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '0.75rem' }}>
        <div>
          <h1>Group change requests</h1>
          <p>{offeringName} — pending and history</p>
        </div>
        {fromQueue && (
          <a
            href={offering ? classWorkspaceHref(offering.id) : '/class-rep'}
            className="btn-secondary"
            style={{ minHeight: '44px', display: 'inline-flex', alignItems: 'center', textDecoration: 'none' }}
          >
            Back to work queue
          </a>
        )}
      </header>

      {loadError ? (
        <div role="alert" className="ledger-panel" style={{ padding: '1.5rem' }}>
          <h2 style={{ margin: '0 0 0.5rem', fontSize: '1.125rem' }}>Group requests unavailable</h2>
          <p style={{ margin: '0 0 1rem', color: 'var(--color-text-secondary)' }}>
            We could not load group change requests right now. Refresh the page or return to the work queue and try again.
          </p>
          <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
            <a href={offering ? withOffering('/groups/requests', offering.id) : '/groups/requests'} className="btn-secondary" style={{ minHeight: '44px', display: 'inline-flex', alignItems: 'center', textDecoration: 'none' }}>
              Try again
            </a>
            {fromQueue && (
              <a href={offering ? classWorkspaceHref(offering.id) : '/class-rep'} className="btn-secondary" style={{ minHeight: '44px', display: 'inline-flex', alignItems: 'center', textDecoration: 'none' }}>
                Back to work queue
              </a>
            )}
          </div>
        </div>
      ) : (
        <div className="ledger-panel" style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
          <div className="table-responsive-wrapper">
            <table className="data-table">
              <thead>
                <tr>
                  <th style={{ width: '20%' }}>Student</th>
                  <th style={{ width: '15%' }}>Current group</th>
                  <th style={{ width: '15%' }}>Requested target</th>
                  <th style={{ width: '25%' }}>Reason</th>
                  <th style={{ width: '10%' }}>Status</th>
                  <th style={{ width: '15%', textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {requests.length === 0 ? (
                  <tr>
                    <td colSpan={6} style={{ textAlign: 'center', padding: '3rem', color: 'var(--color-text-muted)' }}>
                      No group change requests found.
                    </td>
                  </tr>
                ) : (
                  requests.map(req => {
                    const isFocused = Boolean(focusRequest && focusRequest === req.id);
                    return (
                      <tr
                        key={req.id}
                        id={`request-${req.id}`}
                        style={
                          isFocused
                            ? {
                                background: 'var(--color-primary-transparent)',
                                outline: '1px solid var(--color-primary)',
                              }
                            : undefined
                        }
                      >
                        <td data-label="Student" style={{ color: 'var(--color-text-primary)' }}>
                          <div style={{ fontWeight: 500, fontFamily: 'var(--font-display)', fontStyle: 'italic' }}>
                            {req.studentName}
                          </div>
                          {req.studentNumber && <div className="reg-number">{req.studentNumber}</div>}
                          {isFocused && <span className="badge badge-primary" style={{ marginTop: '0.25rem' }}>Selected from queue</span>}
                        </td>
                        <td data-label="Current group" style={{ color: 'var(--color-text-secondary)' }}>{req.fromGroupName}</td>
                        <td data-label="Requested target" style={{ color: 'var(--color-text-primary)' }}>{req.targetGroupName}</td>
                        <td data-label="Reason" style={{ color: 'var(--color-text-secondary)', fontSize: '0.875rem' }}>{req.reason}</td>
                        <td data-label="Status">
                          <span className={`badge ${req.status === 'PENDING' ? 'badge-warning' : req.status === 'APPROVED' ? 'badge-success' : 'badge-danger'}`}>
                            {req.status.charAt(0) + req.status.slice(1).toLowerCase()}
                          </span>
                        </td>
                        <td data-label="Actions" style={{ textAlign: 'right' }}>
                          {req.status === 'PENDING' ? (
                            <RequestActionButtons
                              requestId={req.id}
                              studentName={req.studentName}
                              fromGroup={req.fromGroupName}
                              targetGroup={req.targetGroupName}
                              kind={req.kind}
                            />
                          ) : (
                            <span style={{ fontSize: '0.8125rem', color: 'var(--color-text-muted)' }}>Processed</span>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
