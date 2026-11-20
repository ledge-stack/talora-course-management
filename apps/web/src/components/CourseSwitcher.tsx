'use client';

import React, { useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';

type Offering = {
  id: string;
  unit?: { code?: string; title?: string };
  class?: { name?: string };
  term?: { name?: string };
};

export default function CourseSwitcher({
  availableOfferings,
  activeOfferingId,
}: {
  availableOfferings: Offering[];
  activeOfferingId: string | null;
}) {
  const router = useRouter();
  const [isUpdating, setIsUpdating] = useState(false);
  const [isRefreshing, startTransition] = useTransition();
  const busy = useRef(false);
  const [error, setError] = useState('');

  const label = (offering: Offering) =>
    [offering.unit?.code, offering.unit?.title, offering.class?.name, offering.term?.name]
      .filter(Boolean)
      .join(' · ') || offering.id;
  const selected = availableOfferings.find(offering => offering.id === activeOfferingId);

  const handleChange = async (newOfferingId: string) => {
    if (!newOfferingId || newOfferingId === activeOfferingId || busy.current) return;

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
      startTransition(() => router.refresh());
    } catch {
      setError('Unable to change course. Try again.');
    } finally {
      busy.current = false;
      setIsUpdating(false);
    }
  };

  if (!availableOfferings || availableOfferings.length === 0) return null;

  return (
    <div style={{ position: 'relative', display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
      <div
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
            paddingRight: '1.25rem',
            maxWidth: 'min(52vw, 22rem)',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
            overflow: 'hidden',
          }}
        >
          {!selected && <option value="">Select a course offering</option>}
          {availableOfferings.map(o => (
            <option key={o.id} value={o.id} style={{ color: 'var(--color-text-primary)', background: 'var(--color-bg-surface)' }}>
              {label(o)}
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
      </div>
      {(isUpdating || isRefreshing) && (
        <span role="status" aria-live="polite" style={{ fontSize: '0.75rem', color: 'var(--color-text-secondary)' }}>
          Switching course…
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
