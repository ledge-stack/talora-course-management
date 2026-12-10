import { notFound } from 'next/navigation';
import { classWorkspaceHref, withOffering } from '@/lib/workspace-links';
import { canManageOffering, loadCurrentScope } from '@/lib/authorization';
import React from 'react';
import { resolveAuthorizedOffering } from '@/lib/getActiveOffering';
import { logError } from '@talora/observability';
import { Card } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { db } from '@talora/database';
import { headers } from 'next/headers';
import CreateIssueButton from './CreateIssueButton';
import IssueActionButtons from './IssueActionButtons';

type PageProps = {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
};

export default async function IssuesPage(): Promise<React.JSX.Element>;
export default async function IssuesPage(props: PageProps): Promise<React.JSX.Element>;
export default async function IssuesPage(props: PageProps = {}): Promise<React.JSX.Element> {
  const scopeHeader = (await headers()).get('x-user-scope');
  const sp = props.searchParams ? await props.searchParams : {};
  const fromQueue = sp.from === 'queue';
  const focusIssue = typeof sp.focusIssue === 'string' ? sp.focusIssue : '';

  let issues: Array<{
    id: string;
    title: string;
    description: string;
    resolutionNotes: string | null;
    category: string;
    status: string;
    author: string;
    date: string;
    updatedAt: string;
  }> = [];
  let offeringName = 'No Offering Selected';
  let offeringId = '';
  let isRep = false;
  let loadError = false;

  if (scopeHeader) {
    try {
      const payload = await loadCurrentScope(scopeHeader);
      const offering = await resolveAuthorizedOffering(payload, sp.offering);

      if (offering) {
        isRep = await canManageOffering(payload, offering.id);
        offeringId = offering.id;
        offeringName = `${offering.term.name} · ${offering.unit.title} · ${offering.class.name}`;

        const whereClause: { offeringId: string; studentId?: string } = { offeringId: offering.id };
        if (!isRep) {
          whereClause.studentId = payload.userId;
        }

        const dbIssues = await db.issue.findMany({
          where: whereClause,
          orderBy: { createdAt: 'desc' },
          include: {
            student: { select: { fullName: true } },
          },
        });

        issues = dbIssues.map(i => ({
          id: i.id,
          title: i.title,
          description: i.description,
          resolutionNotes: i.resolutionNotes ?? null,
          category: i.category,
          status: i.status,
          author: i.student.fullName,
          date: new Date(i.createdAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }),
          updatedAt: new Date(i.updatedAt).toISOString(),
        }));
      }
    } catch (e) {
      if (sp.offering !== undefined) throw e;
      loadError = true;
      logError('Failed to load issues page', e, { module: 'Issues', action: 'SSR_LOAD' });
    }
  }

  const getStatusBadgeVariant = (status: string): 'danger' | 'warning' | 'success' | 'default' => {
    switch (status) {
      case 'OPEN':
        return 'danger';
      case 'TRIAGED':
      case 'IN_PROGRESS':
        return 'warning';
      case 'RESOLVED':
        return 'success';
      default:
        return 'default';
    }
  };

  const formatStatusLabel = (status: string) =>
    status === 'IN_PROGRESS' ? 'In progress' : status.charAt(0) + status.slice(1).toLowerCase();

  if (sp.offering !== undefined && !offeringId && !loadError) notFound();

  return (
    <div className="flex flex-col gap-6 h-full">
      <header className="page-header flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1>{isRep ? 'Class issues' : 'My issues'}</h1>
          <p style={{ margin: '0.25rem 0 0', color: 'var(--color-text-secondary)' }}>{offeringName}</p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {fromQueue && (
            <a
              href={offeringId ? classWorkspaceHref(offeringId) : '/class-rep'}
              className="btn-secondary"
              style={{ minHeight: '44px', display: 'inline-flex', alignItems: 'center', textDecoration: 'none' }}
            >
              Back to work queue
            </a>
          )}
          {offeringId && <CreateIssueButton offeringId={offeringId} />}
        </div>
      </header>

      {loadError ? (
        <div role="alert" className="ledger-panel p-6">
          <h2 style={{ margin: '0 0 0.5rem', fontSize: '1.125rem' }}>Issues unavailable</h2>
          <p style={{ margin: '0 0 1rem', color: 'var(--color-text-secondary)' }}>
            We could not load class issues right now. Try refreshing this page or return to the work queue.
          </p>
          <div className="flex flex-wrap gap-3">
            <a
              href={offeringId ? withOffering('/issues', offeringId) : '/issues'}
              className="btn-secondary"
              style={{ minHeight: '44px', display: 'inline-flex', alignItems: 'center', textDecoration: 'none' }}
            >
              Try again
            </a>
            {fromQueue && (
              <a
                href={offeringId ? classWorkspaceHref(offeringId) : '/class-rep'}
                className="btn-secondary"
                style={{ minHeight: '44px', display: 'inline-flex', alignItems: 'center', textDecoration: 'none' }}
              >
                Back to work queue
              </a>
            )}
          </div>
        </div>
      ) : (
        <>
          <div className="hidden lg:block ledger-panel overflow-x-auto flex-1">
            <table className="w-full text-left border-collapse min-w-[800px]">
              <thead>
                <tr style={{ borderBottom: '1px solid var(--border-rule)' }} className="bg-bg-surface-hover/30">
                  <th className="py-4 px-6 text-xs font-semibold uppercase tracking-wider text-text-muted w-[12%]">Date</th>
                  <th className="py-4 px-6 text-xs font-semibold uppercase tracking-wider text-text-muted w-1/4">Title</th>
                  <th className="py-4 px-6 text-xs font-semibold uppercase tracking-wider text-text-muted w-[18%]">Author</th>
                  <th className="py-4 px-6 text-xs font-semibold uppercase tracking-wider text-text-muted w-[12%]">Category</th>
                  <th className="py-4 px-6 text-xs font-semibold uppercase tracking-wider text-text-muted w-[10%]">Status</th>
                  <th className="py-4 px-6 text-xs font-semibold uppercase tracking-wider text-text-muted text-right w-[23%]">Actions</th>
                </tr>
              </thead>
              <tbody>
                {issues.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="text-center py-12 text-text-muted">
                      No issues found.
                    </td>
                  </tr>
                ) : (
                  issues.map(issue => {
                    const isFocused = Boolean(focusIssue && focusIssue === issue.id);
                    return (
                      <tr
                        key={issue.id}
                        id={`issue-${issue.id}`}
                        style={{
                          borderBottom: '1px solid var(--border-rule)',
                          ...(isFocused
                            ? {
                                background: 'var(--color-primary-transparent)',
                                outline: '1px solid var(--color-primary)',
                              }
                            : {}),
                        }}
                        className="hover:bg-bg-surface-hover/50 transition-colors"
                      >
                        <td className="py-4 px-6 reg-number">{issue.date}</td>
                        <td className="py-4 px-6">
                          <div className="text-text-primary font-medium mb-1" style={{ fontFamily: 'var(--font-display)', fontStyle: 'italic' }}>
                            {issue.title}
                          </div>
                          {isFocused && <span className="badge badge-primary mb-1">Selected from queue</span>}
                          <div className="text-text-muted text-xs line-clamp-2">{issue.description}</div>
                          {issue.resolutionNotes && (
                            <div className="text-xs text-text-secondary mt-1">
                              Resolution note: {issue.resolutionNotes}
                            </div>
                          )}
                        </td>
                        <td className="py-4 px-6 text-text-secondary text-sm">{issue.author}</td>
                        <td className="py-4 px-6">
                          <Badge variant="default">{issue.category}</Badge>
                        </td>
                        <td className="py-4 px-6">
                          <Badge variant={getStatusBadgeVariant(issue.status)}>
                            {formatStatusLabel(issue.status)}
                          </Badge>
                        </td>
                        <td className="py-4 px-6 text-right">
                          {isRep ? (
                            <IssueActionButtons
                              issueId={issue.id}
                              issueTitle={issue.title}
                              currentStatus={issue.status}
                              initialNotes={issue.resolutionNotes}
                              updatedAt={issue.updatedAt}
                            />
                          ) : (
                            <span className="text-xs text-text-muted">
                              {issue.status === 'RESOLVED' ? 'Resolved' : issue.status === 'REJECTED' ? 'Rejected' : 'Pending review'}
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          <div className="lg:hidden flex flex-col gap-4">
            {issues.length === 0 ? (
              <div className="text-center p-8 text-text-muted ledger-panel">
                No issues found.
              </div>
            ) : (
              issues.map(issue => {
                const isFocused = Boolean(focusIssue && focusIssue === issue.id);
                return (
                  <div
                    key={issue.id}
                    style={
                      isFocused
                        ? {
                            borderRadius: '12px',
                            outline: '1px solid var(--color-primary)',
                            background: 'var(--color-primary-transparent)',
                          }
                        : undefined
                    }
                  >
                    <Card className="p-4 flex flex-col gap-3">
                      <div className="flex justify-between items-start gap-4">
                        <div className="min-w-0 flex-1">
                          <div className="text-base font-semibold text-text-primary mb-1" style={{ fontFamily: 'var(--font-display)', fontStyle: 'italic' }}>
                            {issue.title}
                          </div>
                          {isFocused && <span className="badge badge-primary mb-1">Selected from queue</span>}
                          <div className="text-xs text-text-muted line-clamp-2">{issue.description}</div>
                          {issue.resolutionNotes && (
                            <div className="text-xs text-text-secondary mt-1">Resolution note: {issue.resolutionNotes}</div>
                          )}
                        </div>
                        <Badge variant={getStatusBadgeVariant(issue.status)}>
                          {formatStatusLabel(issue.status)}
                        </Badge>
                      </div>

                      <div className="flex items-center gap-2 flex-wrap text-xs text-text-secondary mt-1">
                        <span className="reg-number">{issue.date}</span>
                        <span>·</span>
                        <span>{issue.author}</span>
                        <span>·</span>
                        <Badge variant="default">{issue.category}</Badge>
                      </div>

                      <div className="mt-2">
                        {isRep ? (
                          <IssueActionButtons
                            issueId={issue.id}
                            issueTitle={issue.title}
                            currentStatus={issue.status}
                            initialNotes={issue.resolutionNotes}
                            updatedAt={issue.updatedAt}
                          />
                        ) : (
                          <span className="text-xs text-text-muted">
                            {issue.status === 'RESOLVED' ? 'Resolved' : issue.status === 'REJECTED' ? 'Rejected' : 'Pending review'}
                          </span>
                        )}
                      </div>
                    </Card>
                  </div>
                );
              })
            )}
          </div>
        </>
      )}
    </div>
  );
}
