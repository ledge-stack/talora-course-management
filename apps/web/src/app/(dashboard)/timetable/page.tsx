import { notFound } from 'next/navigation';
import { classWorkspaceHref, withOffering } from '@/lib/workspace-links';
import { canManageOffering, loadCurrentScope } from '@/lib/authorization';
import React from 'react';
import { headers } from 'next/headers';
import { db, Prisma } from '@talora/database';
import { resolveAuthorizedOffering } from '@/lib/getActiveOffering';
import TimetableGrid from './TimetableGrid';
import CourseContactsClient from './CourseContactsClient';
import type { UserScope } from '@talora/auth';
import Link from 'next/link';
import { logError } from '@talora/observability';

export const dynamic = 'force-dynamic';

export default async function TimetablePage({ searchParams }: { searchParams: Promise<{ event?: string; view?: string; offering?: string | string[] }> }) {
  const { event: focusEvent, view, offering: requested } = await searchParams;
  const scopeHeader = (await headers()).get('x-user-scope');
  let events: any[] = [];
  let courseUnits: any[] = [];
  let offeringName = 'Timetable';
  let canEdit = false;
  let canManage = false;
  let loadFailed = false;
  let termDates: { start: string; end: string } | undefined;

  if (scopeHeader) {
    try {
      const scope = await loadCurrentScope(scopeHeader) as UserScope;
      const offering = await resolveAuthorizedOffering(scope, requested, view === 'class' ? undefined : 'student');

      if (offering) {
        termDates = { start: offering.term.startDate.toISOString(), end: offering.term.endDate.toISOString() };
        canManage = await canManageOffering(scope, offering.id);
        canEdit = view === 'class' && canManage;
        offeringName = canEdit ? `${offering.class.name} timetable` : 'My timetable';
        const offeringFilter: Prisma.CourseOfferingWhereInput = canEdit
          ? {
              classId: offering.classId,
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
    if (typeof requested === 'string') query.set('offering', requested);
    if (typeof focusEvent === 'string') query.set('event', focusEvent);
    return (
      <section className="ledger-panel" style={{ padding: '1.5rem' }}>
        <h1>Timetable unavailable</h1>
        <p>We couldn’t load your timetable. Try again in a moment.</p>
        <Link className="btn-secondary" href={`/timetable?${query}`}>Try again</Link>
      </section>
    );
  }

  if (requested !== undefined && view === 'class' && !canEdit) notFound();

  return (
    <div className="timetable-page">
      {canEdit && typeof requested === 'string' && <Link href={classWorkspaceHref(requested)} className="btn-secondary">Back to class rep tools</Link>}
      <TimetableGrid
        key={`${termDates?.start ?? ''}:${canEdit ? offeringName : 'personal'}`}
        heading={offeringName}
        viewLinks={canManage && (
          <nav className="timetable-views" aria-label="Timetable view">
            <Link href="/timetable" aria-current={!canEdit ? 'page' : undefined}>My classes</Link>
            <Link href={typeof requested === 'string' ? withOffering('/timetable?view=class', requested) : '/timetable?view=class'} aria-current={canEdit ? 'page' : undefined}>Full cohort</Link>
          </nav>
        )}
        events={events}
        canEdit={canEdit}
        courseUnits={courseUnits}
        termDates={termDates}
        asOf={new Date().toISOString()}
        focusEvent={typeof focusEvent === 'string' ? focusEvent : undefined}
      />
      <CourseContactsClient courseUnits={courseUnits} canEdit={canEdit} />
    </div>
  );
}
