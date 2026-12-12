'use client';

import React, { useRef, useState, useTransition } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';

const campusDate = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Africa/Kampala', year: 'numeric', month: '2-digit', day: '2-digit',
});

type Offering = {
  id: string;
  unit?: { code?: string; title?: string };
  class?: { name?: string };
  term?: { id?: string; name?: string; startDate?: string; endDate?: string };
};

export default function CourseSwitcher({
  availableOfferings,
  activeOfferingId,
  asOf,
  personalOfferingIds,
}: {
  availableOfferings: Offering[];
  activeOfferingId: string | null;
  asOf?: string;
  personalOfferingIds?: string[];
}) {
  const router = useRouter();
  const pathname = usePathname();
  const isTimetable = pathname === '/timetable';
  const isGroups = pathname === '/groups' || pathname === '/groups/mine';
  const searchParams = useSearchParams();
  const selectedId = (isGroups ? searchParams?.get('offering') : null) || activeOfferingId;
  const [isUpdating, setIsUpdating] = useState(false);
  const [isRefreshing, startTransition] = useTransition();
  const busy = useRef(false);
  const [error, setError] = useState('');

  const label = (offering: Offering) =>
    [offering.unit?.code, offering.unit?.title, offering.class?.name, offering.term?.name]
      .filter(Boolean)
      .join(' · ') || offering.id;
  const selected = availableOfferings.find(offering => offering.id === selectedId);
  const terms = Array.from(new Map(availableOfferings.flatMap(({ term }) => term?.id ? [[term.id, term] as const] : [])).values())
    .sort((a, b) => (b.startDate ?? '').localeCompare(a.startDate ?? ''));
  const semesterLabel = (term: NonNullable<Offering['term']>) => {
    if (isGroups) return term.name?.replace(/^Semester (\d+) (\d{4})\/(?:\d{2})?(\d{2})$/, 'S$1 $2/$3');
    if (!asOf || !term.startDate || !term.endDate) return term.name;
    const today = campusDate.format(new Date(asOf));
    const start = campusDate.format(new Date(term.startDate));
    const end = campusDate.format(new Date(term.endDate));
    const status = start && start > today ? 'Upcoming' : end && end < today ? 'Past' : 'Current';
    const name = isTimetable
      ? term.name?.replace(/^Semester (\d+) (\d{4})\/(\d{2})(\d{2})$/, 'S$1 $2/$4')
      : term.name;
    return `${name} · ${status}`;
  };
  const semesterId = selected?.term?.id;
  const personalOfferings = pathname === '/' && personalOfferingIds
    ? availableOfferings.filter(offering => personalOfferingIds.includes(offering.id))
    : [];
  const personalTerms = terms.filter(term => personalOfferings.some(offering => offering.term?.id === term.id));
  const today = asOf && campusDate.format(new Date(asOf));
  const personalTermId = personalOfferings.find(offering => offering.id === activeOfferingId)?.term?.id
    ?? personalTerms.find(term => today && term.startDate && term.endDate &&
      campusDate.format(new Date(term.startDate)) <= today && campusDate.format(new Date(term.endDate)) >= today)?.id
    ?? personalTerms[0]?.id;
  const displayedCourseLabel = (offering: Offering) =>
    offering.term?.id ? [offering.unit?.code, offering.unit?.title, offering.class?.name].filter(Boolean).join(' · ') || label(offering) : label(offering);
  const visibleOfferings = semesterId
    ? availableOfferings.filter(offering => offering.term?.id === semesterId)
    : availableOfferings;

  const handleChange = async (newOfferingId: string) => {
    if (!newOfferingId || newOfferingId === selectedId || busy.current) return;

    busy.current = true;
    setIsUpdating(true);
    setError('');
    try {
      const response = await fetch('/api/v1/active-offering', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ offeringId: newOfferingId }),
      });
      if (!response.ok) throw new Error('Unable to change course. Try again.');
      startTransition(() => {
        if (isGroups) {
          const params = new URLSearchParams(searchParams?.toString());
          params.set('offering', newOfferingId);
          router.replace(`${pathname}?${params}`, { scroll: false });
        } else {
          router.refresh();
        }
      });
    } catch {
      setError('Unable to change course. Try again.');
    } finally {
      busy.current = false;
      setIsUpdating(false);
    }
  };

  if (!availableOfferings || availableOfferings.length === 0) return null;

  return (
    <div className="workspace-switchers" style={{ position: 'relative', display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
      {!!terms.length && (
        <select
          className="workspace-semester timetable-select workspace-standard-semester"
          aria-label="Semester"
          title={selected?.term ? (isGroups ? selected.term.name : semesterLabel(selected.term)) : undefined}
          value={semesterId ?? ''}
          disabled={isUpdating || isRefreshing}
          onChange={event => {
            const offering = availableOfferings.find(item => item.term?.id === event.target.value);
            if (offering) void handleChange(offering.id);
          }}
        >
          {!semesterId && <option value="">Select a semester</option>}
          {terms.map(term => <option key={term.id} value={term.id}>{semesterLabel(term)}</option>)}
        </select>
      )}
      {personalTerms.length === 1 && <span className="workspace-home-semester home-term-caption">
        {personalTerms[0].name}
      </span>}
      {personalTerms.length > 1 && (
        <select className="workspace-semester workspace-home-semester" aria-label="Semester"
          value={personalTermId ?? ''} disabled={isUpdating || isRefreshing}
          onChange={event => {
            const offering = personalOfferings.find(item => item.term?.id === event.target.value);
            if (offering) void handleChange(offering.id);
          }}>
          {personalTerms.map(term => <option key={term.id} value={term.id}>{semesterLabel(term)}</option>)}
        </select>
      )}
      {!isTimetable && <div className="workspace-offering-picker"
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: '0.5rem',
          minHeight: '44px',
          padding: '0 0.625rem',
          background: 'var(--color-bg-surface)',
          border: '1px solid var(--border-strong)',
          borderRadius: '6px',
          transition: 'opacity 0.2s',
          opacity: isUpdating || isRefreshing ? 0.7 : 1,
          pointerEvents: isUpdating || isRefreshing ? 'none' : 'auto',
          position: 'relative',
        }}
      >
        <select
          aria-label="Current course offering"
          aria-busy={isUpdating || isRefreshing}
          title={selected ? label(selected) : 'Select a course offering'}
          disabled={isUpdating || isRefreshing}
          value={selected?.id || ''}
          onChange={e => handleChange(e.target.value)}
          style={{
            background: 'transparent',
            border: 'none',
            color: 'var(--color-text-primary)',
            fontSize: '1rem',
            fontWeight: 600,
            minHeight: '44px',
            cursor: 'pointer',
            appearance: 'none',
            minWidth: 0,
            paddingRight: '1.25rem',
            maxWidth: 'min(100%, 19rem)',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
            overflow: 'hidden',
          }}
        >
          {!selected && <option value="">Select a course offering</option>}
          {visibleOfferings.map(o => (
            <option key={o.id} value={o.id} style={{ color: 'var(--color-text-primary)', background: 'var(--color-bg-surface)' }}>
              {displayedCourseLabel(o)}
            </option>
          ))}
        </select>
        <div
          aria-hidden="true"
          style={{ position: 'absolute', right: '0.5rem', pointerEvents: 'none', display: 'flex', color: 'var(--color-text-secondary)' }}
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <polyline points="6 9 12 15 18 9" />
          </svg>
        </div>
      </div>}
      {(isUpdating || isRefreshing) && (
        <span role="status" aria-live="polite" style={{ fontSize: '0.75rem', color: 'var(--color-text-secondary)' }}>
          Switching workspace…
        </span>
      )}
      {error && (
        <span role="alert" style={{ color: 'var(--color-danger)', fontSize: '0.75rem' }}>
          {error}
        </span>
      )}
    </div>
  );
}
