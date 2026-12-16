import { classWorkspaceHref } from '@/lib/workspace-links';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { canManageOffering, loadCurrentScope } from '@/lib/authorization';
import React from 'react';
import { resolveAuthorizedOffering } from '@/lib/getActiveOffering';
import { db } from '@talora/database';
import { headers } from 'next/headers';
import CreateAssignmentButton from './CreateAssignmentButton';
import AssignmentsListClient from './AssignmentsListClient';

export default async function AssignmentsPage({ searchParams }: { searchParams?: Promise<{ offering?: string | string[]; from?: string }> }) {
  const params = await searchParams;
  const requested = params?.offering;
  const scopeHeader = (await headers()).get('x-user-scope');
  let assignments: any[] = [];
  let offeringName = 'No Offering Selected';
  let offeringId = '';
  let canCreate = false;

  if (scopeHeader) {
    try {
      const payload = await loadCurrentScope(scopeHeader);

      const offering = await resolveAuthorizedOffering(payload, requested);

      if (offering) {
        canCreate = await canManageOffering(payload, offering.id);
        offeringId = offering.id;
        offeringName = `${offering.term.name} · ${offering.unit.title} · ${offering.class.name}`;
        
        const dbAssignments = await db.assignment.findMany({
          where: { offeringId: offering.id },
          orderBy: { dueDate: 'asc' },
          include: {
            _count: { select: { submissions: true } }
          }
        });



        assignments = dbAssignments.map(a => {
          const isPast = new Date(a.dueDate) < new Date();
          return {
            id: a.id,
            title: a.title,
            description: a.description,
            type: a.type,
            rawDueDate: a.dueDate,
            dueDate: new Date(a.dueDate).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' }),
            isPast,
            submissionsCount: a._count.submissions
          };
        });
      }
    } catch (e) {
      if (requested !== undefined) throw e;
      console.error(e);
    }
  }

  if (requested !== undefined && !offeringId) notFound();

  const totalEnrolledForProps = offeringId ? await db.enrollment.count({ where: { offeringId, status: 'ACTIVE' } }) : 0;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem', minHeight: '100%' }}>
      {params?.from === 'class-rep' && canCreate && offeringId && (
        <Link href={classWorkspaceHref(offeringId)} className="btn-secondary" style={{ width: 'fit-content' }}>Back to class rep tools</Link>
      )}
      {/* ── Masthead ─────────────────────────────────────── */}
      <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.75rem', paddingBottom: '1.25rem', borderBottom: '1px solid var(--border-rule)' }}>
        <div>
          <div style={{ fontFamily: 'var(--font-mono)', fontSize: '0.6rem', letterSpacing: '0.16em', textTransform: 'uppercase', color: 'var(--color-text-muted)', marginBottom: '0.375rem' }}>
            {offeringName}
          </div>
          <h1 className="workspace-responsive-heading" style={{ fontFamily: 'var(--font-sans)', fontStyle: 'normal', fontSize: 'clamp(1.375rem, 1rem + 1.5vw, 1.875rem)', fontWeight: 750, letterSpacing: '-0.025em', color: 'var(--color-text-primary)', lineHeight: 1.15, margin: 0 }}>
            Assignments
          </h1>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.625rem', flexWrap: 'wrap' }}>
          {offeringId && (
            <CreateAssignmentButton offeringId={offeringId} disabled={!canCreate} />
          )}
        </div>
      </div>

      {/* Main Content Card */}
      <AssignmentsListClient assignments={assignments} totalEnrolled={totalEnrolledForProps} canManage={canCreate} />
    </div>
  );
}
