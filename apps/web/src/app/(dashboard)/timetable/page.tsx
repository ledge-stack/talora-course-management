import { canManageOffering, loadCurrentScope } from '@/lib/authorization';
import { resolveAuthorizedOffering } from '@/lib/getActiveOffering';
import React from 'react';
import { headers } from 'next/headers';
import { db } from '@talora/database';
import TimetableGrid from './TimetableGrid';
import CourseContactsClient from './CourseContactsClient';
import PrintButton from './PrintButton';
import type { UserScope } from '@talora/auth';
import type { CourseUnit, TimetableEvent } from '@talora/database';

export const dynamic = 'force-dynamic';

export default async function TimetablePage() {
  const scopeHeader = headers().get('x-user-scope');
  let events: TimetableEvent[] = [];
  let courseUnits: Array<CourseUnit & { offeringId: string }> = [];
  let offeringName = 'No Offering Selected';
  let canEdit = false;

  if (scopeHeader) {
    try {
      const scope = await loadCurrentScope(scopeHeader) as UserScope;
      const offering = await resolveAuthorizedOffering(scope);

      if (offering) {
        canEdit = await canManageOffering(scope, offering.id);
        offeringName = `${offering.term.name} · ${offering.class.name} Timetable`;

        const isManagerForClass = scope.roles.some(
          role => role.role === 'PLATFORM_ADMIN' ||
            (role.role === 'CLASS_REPRESENTATIVE' && role.classId === offering.classId)
        );
        const accessibleOfferingIds = isManagerForClass
          ? undefined
          : (await db.enrollment.findMany({
              where: {
                studentId: scope.userId,
                offering: { classId: offering.classId, termId: offering.termId },
              },
              select: { offeringId: true },
            })).map(enrollment => enrollment.offeringId);

        // Students see timetable and contact data only for courses they are enrolled in.
        const offeringsForClass = await db.courseOffering.findMany({
          where: {
            classId: offering.classId,
            termId: offering.termId,
            ...(accessibleOfferingIds ? { id: { in: accessibleOfferingIds } } : {}),
          },
          include: { unit: true }
        });
        
        courseUnits = offeringsForClass.map(o => ({
          ...o.unit,
          offeringId: o.id
        }));

        const dbEvents = await db.timetableEvent.findMany({
          where: { offeringId: { in: offeringsForClass.map(o => o.id) } }
        });
        events = dbEvents;
      }
    } catch (error) {
      offeringName = error instanceof Error ? `Error: ${error.message}` : 'Unable to load timetable';
      console.error(error);
    }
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
          <PrintButton />
        </div>
      </div>

      {/* ── Grid ─────────────────────────────────────────── */}
      <div className="ledger-panel" style={{ flex: 1, padding: '1.5rem', display: 'flex', flexDirection: 'column' }}>
        <TimetableGrid 
          events={events} 
          canEdit={canEdit} 
          courseUnits={courseUnits} 
        />
      </div>

      <CourseContactsClient 
        courseUnits={courseUnits} 
        canEdit={canEdit} 
      />
    </div>
  );
}
