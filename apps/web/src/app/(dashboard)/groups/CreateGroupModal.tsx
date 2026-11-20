'use client';

import React, { useId, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Modal } from '@/components/ui/Modal';

export default function CreateGroupModal({
  offeringId,
  onClose,
  nextGroupSequence,
  offeringLabel,
}: {
  offeringId: string;
  onClose: () => void;
  nextGroupSequence?: number;
  offeringLabel?: string;
}) {
  const router = useRouter();
  const displayNameId = useId();
  const visibilityId = useId();
  const [displayName, setDisplayName] = useState('');
  const [joinAccess, setJoinAccess] = useState<'open' | 'closed'>('open');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const assignedNumberLabel =
    typeof nextGroupSequence === 'number' && Number.isInteger(nextGroupSequence) && nextGroupSequence > 0
      ? `Group ${nextGroupSequence}`
      : 'Next sequential Group number';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');

    try {
      const res = await fetch(`/api/v1/offerings/${offeringId}/groups`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...(displayName.trim() ? { displayName: displayName.trim() } : {}),
          isOpen: joinAccess === 'open',
        }),
      });

      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        throw new Error(data.message || data.error || 'Failed to create group');
      }

      router.refresh();
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to create group');
    } finally {
      setLoading(false);
    }
  };

  return (
    <Modal
      open
      onOpenChange={open => {
        if (!open && !loading) onClose();
      }}
      title="Create a new group"
      description={
        offeringLabel
          ? `Create a group in ${offeringLabel}.`
          : 'Create a group in the active course offering.'
      }
      className="max-w-md"
    >
      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        {error && (
          <div
            role="alert"
            style={{
              padding: '0.75rem',
              background: 'var(--color-danger-bg)',
              color: 'var(--color-danger)',
              borderRadius: '8px',
              fontSize: '0.875rem',
            }}
          >
            {error}
          </div>
        )}

        <div
          style={{
            padding: '0.75rem 0.875rem',
            border: '1px solid var(--border-strong)',
            borderRadius: '8px',
            background: 'var(--color-bg-surface)',
          }}
        >
          <div style={{ fontSize: '0.875rem', fontWeight: 600, color: 'var(--color-text-primary)' }}>
            Assigned number: {assignedNumberLabel}
          </div>
          <p style={{ margin: '0.25rem 0 0', fontSize: '0.8125rem', color: 'var(--color-text-secondary)', lineHeight: 1.5 }}>
            Group numbers are assigned sequentially for this offering and are never reused, even if a group is archived.
          </p>
        </div>

        <label htmlFor={displayNameId} style={{ display: 'flex', flexDirection: 'column', gap: '0.375rem' }}>
          <span style={{ fontSize: '0.875rem', fontWeight: 500, color: 'var(--color-text-primary)' }}>
            Display name (optional)
          </span>
          <input
            id={displayNameId}
            type="text"
            maxLength={60}
            className="input"
            value={displayName}
            onChange={event => setDisplayName(event.target.value)}
            placeholder={
              typeof nextGroupSequence === 'number'
                ? `Group ${nextGroupSequence} (optional)`
                : 'Optional group name'
            }
            disabled={loading}
            style={{ minHeight: '44px', fontSize: '1rem' }}
          />
          <span style={{ fontSize: '0.75rem', color: 'var(--color-text-secondary)' }}>
            Leave blank to keep {assignedNumberLabel} as the display name.
          </span>
        </label>

        <label htmlFor={visibilityId} style={{ display: 'flex', flexDirection: 'column', gap: '0.375rem' }}>
          <span style={{ fontSize: '0.875rem', fontWeight: 500, color: 'var(--color-text-primary)' }}>
            Join access
          </span>
          <select
            id={visibilityId}
            className="input"
            value={joinAccess}
            onChange={event => setJoinAccess(event.target.value as 'open' | 'closed')}
            disabled={loading}
            style={{ minHeight: '44px', fontSize: '1rem' }}
          >
            <option value="open">Open — students can join without approval</option>
            <option value="closed">Closed · Request only — approval required</option>
          </select>
        </label>

        <div className="flex flex-wrap justify-end gap-2.5 pt-2">
          <button type="button" onClick={onClose} className="btn-secondary" style={{ minHeight: '44px' }} disabled={loading}>
            Cancel
          </button>
          <button type="submit" className="btn-primary" style={{ minHeight: '44px' }} disabled={loading}>
            {loading ? 'Creating…' : 'Create group'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
