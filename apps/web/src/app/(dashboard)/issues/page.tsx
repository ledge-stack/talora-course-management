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

export default async function IssuesPage() {
  const scopeHeader = (await headers()).get('x-user-scope');
  let issues: any[] = [];
  let offeringName = 'No Offering Selected';
  let offeringId = '';
  let isRep = false;

  if (scopeHeader) {
    try {
      const payload = await loadCurrentScope(scopeHeader);
      const offering = await resolveAuthorizedOffering(payload);

      if (offering) {
        isRep = await canManageOffering(payload, offering.id);
        offeringId = offering.id;
        offeringName = `${offering.term.name} · ${offering.unit.title} · ${offering.class.name}`;
        
        const whereClause: any = { offeringId: offering.id };
        if (!isRep) {
          whereClause.studentId = payload.userId;
        }

        const dbIssues = await db.issue.findMany({
          where: whereClause,
          orderBy: { createdAt: 'desc' },
          include: {
            student: { select: { fullName: true } }
          }
        });

        issues = dbIssues.map(i => ({
          id: i.id,
          title: i.title,
          description: i.description,
          resolutionNotes: i.resolutionNotes,
          category: i.category,
          status: i.status,
          author: i.student.fullName,
          date: new Date(i.createdAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
        }));
      }
    } catch (e) {
      logError('Failed to load issues page', e, { module: 'Issues', action: 'SSR_LOAD' });
    }
  }

  const getStatusBadgeVariant = (status: string) => {
    switch (status) {
      case 'OPEN': return 'danger';
      case 'TRIAGED': return 'warning';
      case 'RESOLVED': return 'success';
      default: return 'default';
    }
  };

  return (
    <div className="flex flex-col gap-6 h-full">
      {/* Header */}
      <header className="page-header">
        <div>
          <div className="eyebrow" style={{ marginBottom: '0.375rem' }}>{isRep ? 'All issues' : 'My issues'}</div>
          <h1>{offeringName}</h1>
        </div>
        <div className="flex items-center gap-3">
          {offeringId && (
            <CreateIssueButton offeringId={offeringId} />
          )}
        </div>
      </header>

      {/* Desktop Table */}
      <div className="hidden lg:block ledger-panel overflow-x-auto flex-1">
        <table className="w-full text-left border-collapse min-w-[800px]">
          <thead>
            <tr style={{ borderBottom: '1px solid var(--border-rule)' }} className="bg-bg-surface-hover/30">
              <th className="py-4 px-6 eyebrow w-[15%]">Date</th>
              <th className="py-4 px-6 eyebrow w-1/4">Title</th>
              <th className="py-4 px-6 eyebrow w-1/4">Author</th>
              <th className="py-4 px-6 eyebrow w-[15%]">Category</th>
              <th className="py-4 px-6 eyebrow w-[10%]">Status</th>
              <th className="py-4 px-6 eyebrow text-right w-[10%]">Actions</th>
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
              issues.map((issue) => (
                <tr key={issue.id} style={{ borderBottom: '1px solid var(--border-rule)' }} className="hover:bg-bg-surface-hover/50 transition-colors">
                  <td className="py-4 px-6 reg-number">{issue.date}</td>
                  <td className="py-4 px-6">
                    <div className="text-text-primary font-medium mb-1" style={{ fontFamily: 'var(--font-display)', fontStyle: 'italic' }}>{issue.title}</div>
                    <div className="text-text-muted text-xs line-clamp-1">
                      {issue.description}
                    </div>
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
                    <Badge variant={getStatusBadgeVariant(issue.status) as any}>{issue.status.charAt(0) + issue.status.slice(1).toLowerCase()}</Badge>
                  </td>
                  <td className="py-4 px-6 text-right">
                    {isRep ? (
                      <IssueActionButtons issueId={issue.id} currentStatus={issue.status} />
                    ) : (
                      <span className="text-xs text-text-muted">
                        {issue.status === 'RESOLVED' ? 'Resolved' : 'Pending review'}
                      </span>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Mobile Cards */}
      <div className="lg:hidden flex flex-col gap-4">
        {issues.length === 0 ? (
          <div className="text-center p-8 text-text-muted ledger-panel">
            No issues found.
          </div>
        ) : (
          issues.map((issue) => (
            <Card key={issue.id} className="p-4 flex flex-col gap-3">
              <div className="flex justify-between items-start gap-4">
                <div>
                  <div className="text-base font-semibold text-text-primary mb-1" style={{ fontFamily: 'var(--font-display)', fontStyle: 'italic' }}>{issue.title}</div>
                  <div className="text-xs text-text-muted line-clamp-2">{issue.description}</div>
                  {issue.resolutionNotes && (
                    <div className="text-xs text-text-secondary mt-1">Resolution note: {issue.resolutionNotes}</div>
                  )}
                </div>
                <Badge variant={getStatusBadgeVariant(issue.status) as any}>{issue.status.charAt(0) + issue.status.slice(1).toLowerCase()}</Badge>
              </div>
              
              <div className="flex items-center gap-3 text-xs text-text-secondary mt-1">
                <span className="reg-number">{issue.date}</span>
                <span>•</span>
                <span>{issue.author}</span>
                <span>•</span>
                <Badge variant="default">{issue.category}</Badge>
              </div>

              <div className="mt-2 flex justify-end">
                {isRep ? (
                  <IssueActionButtons issueId={issue.id} currentStatus={issue.status} />
                ) : (
                  <span className="text-xs text-text-muted">
                    {issue.status === 'RESOLVED' ? 'Resolved' : 'Pending review'}
                  </span>
                )}
              </div>
            </Card>
          ))
        )}
      </div>
    </div>
  );
}
