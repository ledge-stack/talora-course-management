'use client';

import React, { useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';

type Offering = { id: string; unit?: { code?: string; title?: string }; class?: { name?: string }; term?: { name?: string } };

export default function CourseSwitcher({ 
  availableOfferings, 
  activeOfferingId 
}: { 
  availableOfferings: Offering[],
  activeOfferingId: string | null 
}) {
  const router = useRouter();
  const [isUpdating, setIsUpdating] = useState(false);
  const [isRefreshing, startTransition] = useTransition();
  const busy = useRef(false);
  const [error, setError] = useState('');
  const label = (offering: Offering) => [offering.unit?.code, offering.unit?.title, offering.class?.name, offering.term?.name].filter(Boolean).join(' · ') || offering.id;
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
          display: 'flex', alignItems: 'center', gap: '0.5rem',
          padding: '0.375rem 0.5rem',
          background: 'var(--color-bg-surface)',
          border: '1px solid var(--border-subtle)',
          borderRadius: '6px',
          transition: 'opacity 0.2s',
          opacity: isUpdating || isRefreshing ? 0.7 : 1,
          pointerEvents: isUpdating || isRefreshing ? 'none' : 'auto',
          position: 'relative'
        }}
      >
        <select 
          aria-label="Current course offering"
          title={selected ? label(selected) : 'Select a course offering'}
          disabled={isUpdating || isRefreshing}
          value={selected?.id || ''}
          onChange={(e) => handleChange(e.target.value)}
          style={{
            background: 'transparent',
            border: 'none',
            color: 'var(--color-text-primary)',
            fontSize: '0.75rem',
            fontWeight: 600,
            cursor: 'pointer',
            appearance: 'none',
            paddingRight: '1rem',
            maxWidth: 'min(40vw, 20rem)',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
            overflow: 'hidden'
          }}
        >
          {!selected && <option value="">Select a course offering</option>}
          {availableOfferings.map(o => (
            <option key={o.id} value={o.id} style={{ color: 'var(--color-text-primary)' }}>
              {label(o)}
            </option>
          ))}
        </select>
        <div style={{ position: 'absolute', right: '0.375rem', pointerEvents: 'none', display: 'flex', color: 'var(--color-text-secondary)' }}>
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="6 9 12 15 18 9"></polyline></svg>
        </div>
      </div>
      {error && <span role="alert" style={{ color: 'var(--color-danger)', fontSize: '0.75rem' }}>{error}</span>}
    </div>
  );
}
