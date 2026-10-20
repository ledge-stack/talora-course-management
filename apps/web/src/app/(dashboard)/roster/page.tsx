import { loadCurrentScope } from '@/lib/authorization';
import React from 'react';
import { cookies, headers } from 'next/headers';
import { db } from '@talora/database';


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

export default async function RosterPage() {
  const scopeHeader = (await headers()).get('x-user-scope');
  let students: any[] = [];
  let offeringName = 'No Offering Selected';
  let canEdit = false;
  let offering: any = null;
  let institutionEnrollmentRequiresApproval = false;

  if (scopeHeader) {
    try {
      const scope = await loadCurrentScope(scopeHeader);
      
      const activeOfferingId = (await cookies()).get('active_offering_id')?.value;
      if (activeOfferingId) {
        offering = await db.courseOffering.findUnique({
          where: { id: activeOfferingId },
          include: { unit: true, term: true, class: true },
        });
      }
      
      if (!offering) {
        const firstEnrollment = await db.enrollment.findFirst({
          where: { studentId: scope.userId, status: 'ACTIVE' },
          include: { offering: { include: { unit: true, term: true, class: true } } },
        });
        if (firstEnrollment) {
          offering = firstEnrollment.offering;
        } else {
          // If not enrolled but they are a Class Rep, find an offering for their class
          const repRole = scope.roles.find((r: any) => r.role === 'CLASS_REPRESENTATIVE');
          if (repRole?.classId) {
            offering = await db.courseOffering.findFirst({
              where: { classId: repRole.classId },
              include: { unit: true, term: true, class: true },
            });
          }
        }
      }

      if (offering) {
        offeringName = `${offering.term.name} · ${offering.unit.title} · ${offering.class.name}`;
        const institution = await db.institution.findUnique({ where: { id: offering.term.institutionId }, select: { enrollmentRequiresApproval: true } });
        institutionEnrollmentRequiresApproval = institution?.enrollmentRequiresApproval || false;
        canEdit = scope.roles.some((role: any) =>
          role.role === 'PLATFORM_ADMIN' ||
          (role.role === 'CLASS_REPRESENTATIVE' && role.classId === offering.classId)
        );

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
              { memberships: { some: { offeringId: offering.id, enrollment: { status: 'ACTIVE' } } } }
            ]
          },
          include: {
            memberships: {
              where: { offeringId: offering.id },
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
      console.error(e);
    }
  }


  const retakerCount = students.filter(s => s.isRetaker).length;
  const unassignedCount = students.filter(s => s.group === 'Unassigned').length;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem', minHeight: '100%' }}>

      {/* ── Masthead ─────────────────────────────────────── */}
      <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.75rem', paddingBottom: '1.25rem', borderBottom: '1px solid var(--border-rule)' }}>
        <div>
          <h1 style={{ fontFamily: 'var(--font-display)', fontStyle: 'italic', fontSize: 'clamp(1.5rem, 3vw, 2rem)', fontWeight: 800, letterSpacing: '-0.03em', color: 'var(--color-text-primary)', lineHeight: 1.1, margin: 0 }}>
            {offeringName}
          </h1>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.625rem', flexWrap: 'wrap' }}>
          {/* Stat chips */}
          {canEdit && <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.6875rem', color: 'var(--color-text-muted)', paddingRight: '0.5rem', borderRight: '1px solid var(--border-subtle)' }}>
              <strong style={{ color: 'var(--color-text-primary)', fontFamily: 'var(--font-display)', fontSize: '1rem', fontWeight: 800 }}>{students.length}</strong> enrolled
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
          <EnrollmentRequestsPanel offeringId={offering.id} />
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
