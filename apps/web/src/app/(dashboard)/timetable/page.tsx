import { canManageOffering, loadCurrentScope } from '@/lib/authorization';
import React from 'react';
import { headers } from 'next/headers';
import { db, Prisma } from '@talora/database';
import { resolveAuthorizedOffering } from '@/lib/getActiveOffering';
import TimetableGrid from './TimetableGrid';
import CourseContactsClient from './CourseContactsClient';
import PrintButton from './PrintButton';
import type { UserScope } from '@talora/auth';
import Link from 'next/link';
import { logError } from '@talora/observability';

export const dynamic = 'force-dynamic';

export default async function TimetablePage({ searchParams }: { searchParams: Promise<{ event?: string; view?: string }> }) {
  const { event: focusEvent, view } = await searchParams;
  const scopeHeader = (await headers()).get('x-user-scope');
  let events: any[] = [];
  let courseUnits: any[] = [];
  let offeringName = 'No Offering Selected';
  let canEdit = false;
  let canManage = false;
  let loadFailed = false;

  if (scopeHeader) {
    try {
      const scope = await loadCurrentScope(scopeHeader) as UserScope;
      const offering = await resolveAuthorizedOffering(scope);

      if (offering) {
        canManage = await canManageOffering(scope, offering.id);
        canEdit = view === 'class' && canManage;
        offeringName = canEdit ? `${offering.term.name} · ${offering.class.name} Timetable` : `My timetable · ${offering.term.name}`;
        const isPlatformAdmin = scope.roles.some(r => r.role === 'PLATFORM_ADMIN');
        const repClassIds = scope.roles.flatMap(r => r.role === 'CLASS_REPRESENTATIVE' && r.classId ? [r.classId] : []);
        const offeringFilter: Prisma.CourseOfferingWhereInput = canEdit
          ? {
              ...(!isPlatformAdmin ? { classId: { in: repClassIds } } : {}),
              termId: offering.termId,
              term: { institutionId: offering.term.institutionId },
            }
          : { termId: offering.termId, term: { institutionId: offering.term.institutionId }, enrollments: { some: { studentId: scope.userId, status: 'ACTIVE', student: { schoolEmailVerifiedAt: { not: null }, phoneVerifiedAt: { not: null } } } } };
        const authorizedOfferings = await db.courseOffering.findMany({
          where: offeringFilter,
          include: { unit: true },
        });
        
        courseUnits = authorizedOfferings.map(o => ({
          ...o.unit,
          offeringId: o.id
        }));

        const dbEvents = await db.timetableEvent.findMany({
          where: { offeringId: { in: authorizedOfferings.map(o => o.id) } }
        });
        events = dbEvents;
      }
    } catch (error) {
      loadFailed = true;
      logError('Could not load timetable', error, { module: 'timetable', action: 'PAGE_LOAD' });
    }
  }

  if (loadFailed) {
    const query = new URLSearchParams();
    if (view === 'class') query.set('view', view);
    if (typeof focusEvent === 'string') query.set('event', focusEvent);
    return (
      <section className="ledger-panel" style={{ padding: '1.5rem' }}>
        <h1>Timetable unavailable</h1>
        <p>We couldn’t load your timetable. Try again in a moment.</p>
        <Link className="btn-secondary" href={`/timetable?${query}`}>Try again</Link>
      </section>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem', minHeight: '100%' }}>

      {/* ── Masthead ─────────────────────────────────────── */}
      <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.75rem', paddingBottom: '1.25rem', borderBottom: '1px solid var(--border-rule)' }}>
        <div>
          <div style={{ fontFamily: 'var(--font-mono)', fontSize: '0.6rem', letterSpacing: '0.16em', textTransform: 'uppercase', color: 'var(--color-text-muted)', marginBottom: '0.375rem' }}>
            Class Schedule
          </div>
          <h1 style={{ fontFamily: 'var(--font-display)', fontStyle: 'italic', fontSize: 'clamp(1.5rem, 3vw, 2rem)', fontWeight: 800, letterSpacing: '-0.03em', color: 'var(--color-text-primary)', lineHeight: 1.1, margin: 0 }}>
            {offeringName}
          </h1>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.625rem', flexWrap: 'wrap' }}>
           {canManage && <Link className="btn-secondary" href={canEdit ? '/timetable' : '/timetable?view=class'}>{canEdit ? 'My timetable' : 'Class timetable'}</Link>}
          {!!events.length && <PrintButton />}
        </div>
      </div>

      {/* ── Grid ─────────────────────────────────────────── */}
      <div className="ledger-panel" style={{ flex: 1, padding: '1.5rem', display: 'flex', flexDirection: 'column' }}>
        <TimetableGrid 
          events={events} 
          canEdit={canEdit} 
          courseUnits={courseUnits}
          focusEvent={typeof focusEvent === 'string' ? focusEvent : undefined}
        />
      </div>

      <CourseContactsClient 
        courseUnits={courseUnits} 
        canEdit={canEdit} 
      />
    </div>
  );
}
