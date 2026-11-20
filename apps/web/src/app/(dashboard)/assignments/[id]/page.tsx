import { canViewOffering, loadCurrentScope } from '@/lib/authorization';
import { logError } from '@talora/observability';
import React from 'react';
// eslint-disable-next-line @typescript-eslint/no-unused-vars
import { cookies } from 'next/headers';
import { db } from '@talora/database';
import { headers } from 'next/headers';
import SubmissionClient from './SubmissionClient';
import Link from 'next/link';

export default async function AssignmentDetailsPage({ params }: { params: Promise<{ id: string }> }) {
  const scopeHeader = (await headers()).get('x-user-scope');
  let assignment: any = null;
  let submission: any = null;
  let archivedSubmissions: Array<{ id: string; groupName: string; fileUrl: string; submittedBy: string; submittedAt: string }> = [];
  let hasGroup = true;

  if (scopeHeader) {
    try {
      const payload = await loadCurrentScope(scopeHeader);
      
      const dbAssignment = await db.assignment.findUnique({
        where: { id: (await params).id },
        include: { offering: { include: { unit: true, class: true } } }
      });

      if (dbAssignment && (await canViewOffering(payload, dbAssignment.offeringId))) {
        assignment = {
          id: dbAssignment.id,
          title: dbAssignment.title,
          description: dbAssignment.description,
          type: dbAssignment.type,
          dueDate: new Date(dbAssignment.dueDate).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }),
          isPast: new Date(dbAssignment.dueDate) < new Date(),
          offeringName: `${dbAssignment.offering.unit.title} · ${dbAssignment.offering.class.name}`
        };

        const dbMembership = await db.groupMembership.findUnique({
          where: { studentId_activeOfferingId: { studentId: payload.userId, activeOfferingId: dbAssignment.offeringId } },
          select: { groupId: true, group: { select: { status: true } } },
        });

        const activeMembership = dbMembership && dbMembership.group?.status !== 'ARCHIVED' ? dbMembership : null;
        hasGroup = !!activeMembership;

        const archivedMemberships = await db.groupMembership.findMany({
          where: { studentId: payload.userId, offeringId: dbAssignment.offeringId, archivedAt: { not: null } },
          select: { groupId: true },
        });
        const archivedGroupIds = Array.from(new Set(
          archivedMemberships
            .map(m => m.groupId)
            .filter(groupId => groupId !== activeMembership?.groupId),
        ));

        const [dbSubmission, dbArchivedSubmissions] = await Promise.all([
          activeMembership
            ? db.submission.findUnique({
                where: { assignmentId_groupId: { assignmentId: dbAssignment.id, groupId: activeMembership.groupId } },
                include: { student: { select: { fullName: true } } }
              })
            : Promise.resolve(null),
          archivedGroupIds.length > 0
            ? db.submission.findMany({
                where: { assignmentId: dbAssignment.id, groupId: { in: archivedGroupIds } },
                include: {
                  student: { select: { fullName: true } },
                  group: { select: { name: true } },
                },
                orderBy: { submittedAt: 'desc' },
              })
            : Promise.resolve([]),
        ]);

        if (dbSubmission) {
          submission = {
            id: dbSubmission.id,
            fileUrl: dbSubmission.fileUrl,
            submittedBy: dbSubmission.student.fullName,
            submittedAt: new Date(dbSubmission.submittedAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
          };
        }
        archivedSubmissions = dbArchivedSubmissions.map(item => ({
          id: item.id,
          groupName: item.group.name,
          fileUrl: item.fileUrl,
          submittedBy: item.student.fullName,
          submittedAt: new Date(item.submittedAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }),
        }));
      }
    } catch (e) {
      logError('Failed to load assignment details', e, { module: 'Assignments', action: 'SSR_DETAIL_LOAD' });
    }
  }

  if (!assignment) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem', minHeight: '100%' }}>
        <header className="page-header">
          <div>
            <h1>Assignment not found</h1>
            <p>This assignment doesn't exist, or you don't have permission to view it.</p>
          </div>
        </header>
        <Link href="/assignments" className="btn-secondary" style={{ width: 'fit-content', textDecoration: 'none' }}>Back to assignments</Link>
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem', minHeight: '100%', maxWidth: '800px', margin: '0 auto', width: '100%' }}>
      <header className="page-header">
        <div>
          <Link href="/assignments" style={{ color: 'var(--color-primary)', textDecoration: 'none', fontSize: '0.875rem', display: 'inline-flex', alignItems: 'center', gap: '0.25rem', marginBottom: '0.5rem' }}>
            &larr; Back to assignments
          </Link>
          <div className="eyebrow" style={{ marginBottom: '0.375rem' }}>{assignment.type}</div>
          <h1 style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
            {assignment.title}
          </h1>
          <p>{assignment.offeringName}</p>
        </div>
      </header>

      <div className="ledger-panel" style={{ padding: '1.5rem', display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
        <div>
          <div className="eyebrow" style={{ marginBottom: '0.5rem' }}>Description</div>
          <div style={{ color: 'var(--color-text-primary)', whiteSpace: 'pre-wrap', lineHeight: 1.5 }}>
            {assignment.description}
          </div>
        </div>
        
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', padding: '1rem', background: assignment.isPast ? 'var(--color-danger-bg)' : 'var(--color-bg-surface-hover)', borderRadius: '8px', color: assignment.isPast ? 'var(--color-danger)' : 'var(--color-text-primary)' }}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
          <strong>Due:</strong> <span className="reg-number" style={{ color: 'inherit' }}>{assignment.dueDate}</span>
          {assignment.isPast && <span className="badge badge-danger" style={{ marginLeft: 'auto' }}>Overdue</span>}
        </div>
      </div>

      <SubmissionClient assignmentId={assignment.id} initialSubmission={submission} hasGroup={hasGroup} isPast={assignment.isPast} />

      {archivedSubmissions.length > 0 && (
        <section className="ledger-panel" style={{ padding: '1.5rem', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          <div className="eyebrow">Archived group submissions (read-only)</div>
          <p style={{ margin: 0, fontSize: '0.875rem', color: 'var(--color-text-secondary)' }}>
            Preserved history from prior archived groups in this offering. New submissions apply only to your current active group.
          </p>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
            {archivedSubmissions.map(item => (
              <div key={item.id} style={{ padding: '0.875rem 1rem', border: '1px solid var(--border-subtle)', borderRadius: '8px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '1rem', flexWrap: 'wrap' }}>
                <div>
                  <div style={{ fontWeight: 600, color: 'var(--color-text-primary)' }}>{item.groupName}</div>
                  <div style={{ fontSize: '0.8125rem', color: 'var(--color-text-secondary)' }}>
                    Submitted by {item.submittedBy} · {item.submittedAt}
                  </div>
                </div>
                <a href={item.fileUrl} target="_blank" rel="noopener noreferrer" className="btn-secondary" style={{ textDecoration: 'none' }}>
                  View submission
                </a>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
