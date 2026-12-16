'use client';

import React, { useRef, useState, useTransition } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { ChevronDown } from 'lucide-react';
import { getTopbarConfig, type TopbarScopeMode } from '@/lib/navigation';

const campusDate = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Africa/Kampala',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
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
  mode: explicitMode,
  compact = false,
}: {
  availableOfferings: Offering[];
  activeOfferingId: string | null;
  asOf?: string;
  personalOfferingIds?: string[];
  mode?: TopbarScopeMode;
  compact?: boolean;
}) {
  const router = useRouter();
  const pathname = usePathname() || '/';
  const resolvedMode = explicitMode ?? getTopbarConfig(pathname).mode;
  const isGroups = pathname === '/groups' || pathname === '/groups/mine';
  const searchParams = useSearchParams();
  const selectedId = (isGroups ? searchParams?.get('offering') : null) || activeOfferingId;
  const [isUpdating, setIsUpdating] = useState(false);
  const [isRefreshing, startTransition] = useTransition();
  const busy = useRef(false);
  const [error, setError] = useState('');

  if (!availableOfferings || availableOfferings.length === 0 || resolvedMode === 'global') {
    return null;
  }

  const label = (offering: Offering) =>
    [offering.unit?.code, offering.unit?.title, offering.class?.name, offering.term?.name]
      .filter(Boolean)
      .join(' · ') || offering.id;

  const selected = availableOfferings.find(offering => offering.id === selectedId);
  const terms = Array.from(new Map(availableOfferings.flatMap(({ term }) => (term?.id ? [[term.id, term] as const] : []))).values())
    .sort((a, b) => (b.startDate ?? '').localeCompare(a.startDate ?? ''));

  const termStatus = (term: NonNullable<Offering['term']>): string | null => {
    if (!asOf || !term.startDate || !term.endDate) return null;
    const today = campusDate.format(new Date(asOf));
    const start = campusDate.format(new Date(term.startDate));
    const end = campusDate.format(new Date(term.endDate));
    if (start && start > today) return 'Upcoming';
    if (end && end < today) return 'Past';
    return 'Current';
  };

  const fullSemesterLabel = (term: NonNullable<Offering['term']>) => {
    const status = termStatus(term);
    if (!status) return term.name ?? 'Select a semester';
    return `${term.name} · ${status}`;
  };

  const compactSemesterLabel = (term: NonNullable<Offering['term']>) => {
    const shortName = term.name?.replace(/^Semester (\d+) (?:\d{2})?(\d{2})\/(?:\d{2})?(\d{2})$/, 'S$1 $2/$3') ?? term.name;
    const status = termStatus(term);
    if (isGroups || !status) return shortName ?? 'Select a semester';
    return `${shortName} · ${status}`;
  };

  const semesterId = selected?.term?.id;
  const personalOfferings = resolvedMode === 'home' && personalOfferingIds
    ? availableOfferings.filter(offering => personalOfferingIds.includes(offering.id))
    : [];
  const personalTerms = terms.filter(term => personalOfferings.some(offering => offering.term?.id === term.id));
  const today = asOf && campusDate.format(new Date(asOf));
  const personalTermId = personalOfferings.find(offering => offering.id === activeOfferingId)?.term?.id
    ?? personalTerms.find(term => today && term.startDate && term.endDate &&
      campusDate.format(new Date(term.startDate)) <= today && campusDate.format(new Date(term.endDate)) >= today)?.id
    ?? personalTerms[0]?.id;

  const displayedCourseLabel = (offering: Offering) =>
    offering.term?.id
      ? [offering.unit?.code, offering.unit?.title, offering.class?.name].filter(Boolean).join(' · ') || label(offering)
      : label(offering);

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

  if (resolvedMode === 'home') {
    if (personalTerms.length === 0 && !error) return null;
    const personalSelectedTerm = personalTerms.find(term => term.id === personalTermId) ?? personalTerms[0];
    const personalSemesterDisplay = personalSelectedTerm
      ? fullSemesterLabel(personalSelectedTerm)
      : 'Select a semester';

    return (
      <div className="workspace-switchers workspace-switchers-home">
        {personalTerms.length === 1 && (
          <span className="home-term-caption">{fullSemesterLabel(personalTerms[0])}</span>
        )}
        {personalTerms.length > 1 && (
          <div
            className="workspace-select-shell workspace-semester-shell"
            style={{
              opacity: isUpdating || isRefreshing ? 0.7 : 1,
              pointerEvents: isUpdating || isRefreshing ? 'none' : 'auto',
            }}
          >
            <span className="workspace-select-display" aria-hidden="true">
              <span className="workspace-select-text">{personalSemesterDisplay}</span>
              <ChevronDown size={15} strokeWidth={1.75} className="workspace-select-chevron" />
            </span>
            <select
              className="workspace-select-native"
              aria-label="Semester"
              title={personalSelectedTerm ? fullSemesterLabel(personalSelectedTerm) : undefined}
              value={personalTermId ?? ''}
              disabled={isUpdating || isRefreshing}
              onChange={event => {
                const offering = personalOfferings.find(item => item.term?.id === event.target.value);
                if (offering) void handleChange(offering.id);
              }}
            >
              {personalTerms.map(term => (
                <option key={term.id} value={term.id}>
                  {fullSemesterLabel(term)}
                </option>
              ))}
            </select>
          </div>
        )}
        {(isUpdating || isRefreshing) && (
          <span role="status" aria-live="polite" className="workspace-switchers-status">
            Switching…
          </span>
        )}
        {error && (
          <span role="alert" className="workspace-switchers-error">
            {error}
          </span>
        )}
      </div>
    );
  }

  const standardSemesterDisplay = selected?.term
    ? (resolvedMode === 'offering' || compact ? compactSemesterLabel(selected.term) : fullSemesterLabel(selected.term))
    : 'Select a semester';
  const offeringDisplay = selected ? displayedCourseLabel(selected) : 'Select a course offering';

  return (
    <div
      className={`workspace-switchers ${resolvedMode === 'offering' ? 'workspace-switchers-offering' : 'workspace-switchers-semester'}`}
    >
      {!!terms.length && (
        <div
          className="workspace-select-shell workspace-semester-shell"
          style={{
            opacity: isUpdating || isRefreshing ? 0.7 : 1,
            pointerEvents: isUpdating || isRefreshing ? 'none' : 'auto',
          }}
        >
          <span className="workspace-select-display" aria-hidden="true">
            <span className="workspace-select-text">{standardSemesterDisplay}</span>
            <ChevronDown size={15} strokeWidth={1.75} className="workspace-select-chevron" />
          </span>
          <select
            className="workspace-select-native timetable-select"
            aria-label="Semester"
            title={selected?.term ? fullSemesterLabel(selected.term) : undefined}
            value={semesterId ?? ''}
            disabled={isUpdating || isRefreshing}
            onChange={event => {
              const offering = availableOfferings.find(item => item.term?.id === event.target.value);
              if (offering) void handleChange(offering.id);
            }}
          >
            {!semesterId && <option value="">Select a semester</option>}
            {terms.map(term => (
              <option key={term.id} value={term.id}>
                {fullSemesterLabel(term)}
              </option>
            ))}
          </select>
        </div>
      )}
      {resolvedMode === 'offering' && (
        <div
          className="workspace-select-shell workspace-offering-shell"
          style={{
            opacity: isUpdating || isRefreshing ? 0.7 : 1,
            pointerEvents: isUpdating || isRefreshing ? 'none' : 'auto',
          }}
        >
          <span className="workspace-select-display" aria-hidden="true">
            <span className="workspace-select-text">{offeringDisplay}</span>
            <ChevronDown size={15} strokeWidth={1.75} className="workspace-select-chevron" />
          </span>
          <select
            className="workspace-select-native"
            aria-label="Current course offering"
            aria-busy={isUpdating || isRefreshing}
            title={selected ? label(selected) : 'Select a course offering'}
            disabled={isUpdating || isRefreshing}
            value={selected?.id || ''}
            onChange={e => handleChange(e.target.value)}
          >
            {!selected && <option value="">Select a course offering</option>}
            {visibleOfferings.map(o => (
              <option
                key={o.id}
                value={o.id}
                style={{ color: 'var(--color-text-primary)', background: 'var(--color-bg-surface)' }}
              >
                {displayedCourseLabel(o)}
              </option>
            ))}
          </select>
        </div>
      )}
      {(isUpdating || isRefreshing) && (
        <span role="status" aria-live="polite" className="workspace-switchers-status">
          Switching…
        </span>
      )}
      {error && (
        <span role="alert" className="workspace-switchers-error">
          {error}
        </span>
      )}
    </div>
  );
}
