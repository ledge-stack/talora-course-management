import { classWorkspaceHref } from '@/lib/workspace-links';
import Link from 'next/link';
import { loadCurrentScope } from '@/lib/authorization';
import React from 'react';
import { notFound } from 'next/navigation';
import { headers } from 'next/headers';
import { db } from '@talora/database';
import { canManageOffering } from '@/lib/authorization';
import { resolveAuthorizedOffering } from '@/lib/getActiveOffering';
import { logError } from '@talora/observability';


import RosterClient from './RosterClient';
import EnrollmentPolicyControl from './EnrollmentPolicyControl';
import EnrollmentRequestsPanel from './EnrollmentRequestsPanel';
// eslint-disable-next-line @typescript-eslint/no-unused-vars
import type { UserScope } from '@talora/auth';

const extractYY = (identifier: string | null) => {
  if (!identifier) return null;
  const match = identifier.match(/^(\d{2})/);
  return match ? parseInt(match[1]) : null;
};

type PageProps = { searchParams?: Promise<{ offering?: string | string[]; from?: string; focusEnrollment?: string }> };

export default async function RosterPage(): Promise<React.JSX.Element>;
export default async function RosterPage(props: PageProps): Promise<React.JSX.Element>;
export default async function RosterPage({ searchParams }: PageProps = {}) {
  const params = await searchParams;
  const requested = params?.offering;
  const scopeHeader = (await headers()).get('x-user-scope');
  let students: any[] = [];
  let offeringName = 'No Offering Selected';
  let canEdit = false;
  let offering: any = null;
  let institutionEnrollmentRequiresApproval = false;

  if (scopeHeader) {
    try {
      const scope = await loadCurrentScope(scopeHeader);
      
      offering = await resolveAuthorizedOffering(scope, requested);

      if (offering) {
        offeringName = `${offering.term.name} · ${offering.unit.title} · ${offering.class.name}`;
        const institution = await db.institution.findUnique({ where: { id: offering.term.institutionId }, select: { enrollmentRequiresApproval: true } });
        institutionEnrollmentRequiresApproval = institution?.enrollmentRequiresApproval || false;
        canEdit = await canManageOffering(scope, offering.id);

        if (canEdit) {
        
        // Find Class Representative to establish baseline YY
        const classRepRole = await db.userRole.findFirst({
          where: { role: 'CLASS_REPRESENTATIVE', classId: offering.class.id },
          include: { user: true }
        });
        
        const repYY = classRepRole ? extractYY(classRepRole.user.registrationNumber || classRepRole.user.studentNumber) : null;

        const rosterUsers = await db.user.findMany({
          where: {
            OR: [
              { enrollments: { some: { offeringId: offering.id, status: 'ACTIVE' } } },
              { memberships: { some: { offeringId: offering.id, archivedAt: null, group: { status: { not: 'ARCHIVED' } }, enrollment: { status: 'ACTIVE' } } } }
            ]
          },
          include: {
            memberships: {
              where: { offeringId: offering.id, archivedAt: null, group: { status: { not: 'ARCHIVED' } } },
              include: { group: true }
            }
          },
          orderBy: { fullName: 'asc' }
        });

        students = rosterUsers.map(user => {
          const studentYY = extractYY(user.registrationNumber || user.studentNumber);
          const isRetaker = (repYY && studentYY && studentYY < repYY && !user.tookGapYear) ? true : false;

          return {
            id: user.id,
            userId: user.id,
            name: user.fullName,
            studentNumber: user.studentNumber,
            registrationNumber: user.registrationNumber,
            email: user.email,
            phoneNumber: user.phoneNumber,
            group: user.memberships[0]?.group?.name || 'Unassigned',
            isRetaker,
            tookGapYear: user.tookGapYear
          };
        });
        }
      }
    } catch (e) {
      logError('Failed to load roster page', e, { module: 'Roster', action: 'SSR_LOAD' });
      throw e;
    }
  }


  if (requested !== undefined && !canEdit) notFound();

  const retakerCount = students.filter(s => s.isRetaker).length;
  const unassignedCount = students.filter(s => s.group === 'Unassigned').length;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem', minHeight: '100%' }}>
      {params?.from === 'class-rep' && canEdit && offering?.id && (
        <Link href={classWorkspaceHref(offering.id)} className="btn-secondary" style={{ width: 'fit-content' }}>Back to class rep tools</Link>
      )}

      {/* ── Masthead ─────────────────────────────────────── */}
      <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.75rem', paddingBottom: '1.25rem', borderBottom: '1px solid var(--border-rule)' }}>
        <div>
          <h1 style={{ fontFamily: 'var(--font-sans)', fontStyle: 'normal', fontSize: 'clamp(1.375rem, 1rem + 1.5vw, 1.875rem)', fontWeight: 750, letterSpacing: '-0.025em', color: 'var(--color-text-primary)', lineHeight: 1.15, margin: 0 }}>
            {offeringName}
          </h1>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.625rem', flexWrap: 'wrap' }}>
          {/* Stat chips */}
          {canEdit && <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.6875rem', color: 'var(--color-text-muted)', paddingRight: '0.5rem', borderRight: '1px solid var(--border-subtle)' }}>
              <strong style={{ color: 'var(--color-text-primary)', fontFamily: 'var(--font-sans)', fontVariantNumeric: 'tabular-nums', fontSize: '1rem', fontWeight: 700 }}>{students.length}</strong> enrolled
            </span>
            {retakerCount > 0 && (
              <span className="badge badge-warning">{retakerCount} retakers</span>
            )}
            {unassignedCount > 0 && (
              <span className="badge badge-danger">{unassignedCount} unassigned</span>
            )}
          </div>}

          {offering && canEdit && (
            <a href={`/api/v1/offerings/${offering.id}/export`} className="btn-secondary" style={{ textDecoration: 'none', fontSize: '0.8125rem', padding: '0.4rem 0.875rem' }} download>
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
              Export
            </a>
          )}
          {canEdit && (
            <a href="/roster/import" className="btn-primary" style={{ textDecoration: 'none', fontSize: '0.8125rem', padding: '0.4rem 0.875rem' }}>
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>
              Import
            </a>
          )}
        </div>
      </div>

      {/* ── Roster table card ────────────────────────────── */}
      {canEdit && offering && (
        <>
          <EnrollmentPolicyControl
            offeringId={offering.id}
            override={offering.enrollmentRequiresApproval}
            institutionDefault={institutionEnrollmentRequiresApproval}
          />
          <EnrollmentRequestsPanel
            key={offering.id}
            offeringId={offering.id}
            offeringLabel={offeringName}
            fromQueue={params?.from === 'queue'}
            focusEnrollmentId={typeof params?.focusEnrollment === 'string' ? params.focusEnrollment : undefined}
          />
        </>
      )}

      <div className="ledger-panel" style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
        {canEdit ? (
          <RosterClient students={students} canEdit={canEdit} offeringId={offering?.id} />
        ) : (
          <p role="status" style={{ padding: '1.5rem', color: 'var(--color-text-secondary)' }}>
            The full class roster is available to the assigned class representatives and institution administrators.
          </p>
        )}
      </div>
    </div>
  );
}
