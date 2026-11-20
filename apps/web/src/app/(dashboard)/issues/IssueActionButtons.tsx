'use client';

import React, { useEffect, useId, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';

type IssueDecisionStatus = 'TRIAGED' | 'IN_PROGRESS' | 'RESOLVED' | 'REJECTED';

const ACTION_CONFIG: Record<IssueDecisionStatus, { label: string; verb: string; consequence: string }> = {
  TRIAGED: {
    label: 'Mark triaged',
    verb: 'mark as triaged',
    consequence: 'This records the issue as reviewed and keeps it in the active queue.',
  },
  IN_PROGRESS: {
    label: 'Start work',
    verb: 'mark as in progress',
    consequence: 'This shows work is actively underway and notifies the student.',
  },
  RESOLVED: {
    label: 'Resolve',
    verb: 'resolve',
    consequence: 'This closes the issue as resolved and sends any note to the student.',
  },
  REJECTED: {
    label: 'Reject',
    verb: 'reject',
    consequence: 'This closes the issue as rejected and sends any note to the student.',
  },
};

const AVAILABLE_ACTIONS: Record<string, IssueDecisionStatus[]> = {
  OPEN: ['TRIAGED', 'IN_PROGRESS', 'RESOLVED', 'REJECTED'],
  TRIAGED: ['IN_PROGRESS', 'RESOLVED', 'REJECTED'],
  IN_PROGRESS: ['RESOLVED', 'REJECTED'],
};

export default function IssueActionButtons({
  issueId,
  currentStatus,
  issueTitle,
  initialNotes,
  updatedAt,
}: {
  issueId: string;
  currentStatus: string;
  issueTitle?: string;
  initialNotes?: string | null;
  updatedAt?: string;
}) {
  const router = useRouter();
  const noteFieldId = useId();
  const [pendingStatus, setPendingStatus] = useState<IssueDecisionStatus | null>(null);
  const [note, setNote] = useState(initialNotes ?? '');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [conflict, setConflict] = useState(false);
  const [savedStatus, setSavedStatus] = useState<string | null>(null);

  const confirmationRef = useRef<HTMLParagraphElement>(null);
  const triggerRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  useEffect(() => {
    setNote(initialNotes ?? '');
  }, [initialNotes]);

  useEffect(() => {
    if (pendingStatus) {
      confirmationRef.current?.focus();
    }
  }, [pendingStatus]);

  const effectiveStatus = savedStatus ?? currentStatus;
  const actions = AVAILABLE_ACTIONS[effectiveStatus] ?? [];

  const handleConfirm = async () => {
    if (!pendingStatus || loading) return;
    setLoading(true);
    setError('');
    setConflict(false);
    try {
      const trimmedNote = note.trim();
      const bodyPayload: Record<string, unknown> = {
        status: pendingStatus,
        expectedStatus: currentStatus,
      };
      if (updatedAt) bodyPayload.expectedUpdatedAt = updatedAt;
      if (trimmedNote.length > 0) {
        bodyPayload.resolutionNotes = trimmedNote;
      } else if (initialNotes) {
        bodyPayload.resolutionNotes = null;
      }

      const res = await fetch(`/api/v1/issues/${encodeURIComponent(issueId)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(bodyPayload),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (res.status === 409) {
          setConflict(true);
          setError(data.message || 'This issue was updated elsewhere. Refresh to load the latest state.');
          return;
        }
        throw new Error(data.message || data.error || 'Could not update this issue. Your note is preserved.');
      }

      setSavedStatus(pendingStatus);
      setPendingStatus(null);
      toast.success(`Issue ${ACTION_CONFIG[pendingStatus].verb === 'resolve' ? 'marked resolved' : 'updated'}.`);
      router.refresh();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not update this issue. Your note is preserved.');
    } finally {
      setLoading(false);
    }
  };

  if (effectiveStatus === 'RESOLVED') {
    return <span style={{ fontSize: '0.8125rem', color: 'var(--color-success)', fontWeight: 500 }}>Resolved</span>;
  }
  if (effectiveStatus === 'REJECTED') {
    return <span style={{ fontSize: '0.8125rem', color: 'var(--color-text-muted)', fontWeight: 500 }}>Rejected</span>;
  }

  return (
    <div style={{ textAlign: 'left', minWidth: 'min(100%, 14rem)' }}>
      {pendingStatus ? (
        <div
          role="group"
          aria-label={`Confirm decision for ${issueTitle || 'issue'}`}
          style={{
            border: '1px solid var(--border-subtle)',
            borderRadius: '10px',
            padding: '0.75rem',
            display: 'flex',
            flexDirection: 'column',
            gap: '0.625rem',
          }}
        >
          <p ref={confirmationRef} tabIndex={-1} style={{ margin: 0, fontSize: '0.875rem', color: 'var(--color-text-primary)' }}>
            Confirm {ACTION_CONFIG[pendingStatus].verb}
            {issueTitle ? ` “${issueTitle}”` : ''}? {ACTION_CONFIG[pendingStatus].consequence}
          </p>

          <label htmlFor={noteFieldId} style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
            <span style={{ fontSize: '0.8125rem', color: 'var(--color-text-secondary)' }}>
              Decision or resolution note (optional)
            </span>
            <textarea
              id={noteFieldId}
              className="input"
              rows={2}
              maxLength={2000}
              disabled={loading}
              value={note}
              onChange={event => setNote(event.target.value)}
              placeholder="Add an explanation or next step for the student"
              style={{ minHeight: '44px', fontSize: '1rem' }}
            />
          </label>

          {error && (
            <p role="alert" style={{ margin: 0, fontSize: '0.875rem', color: 'var(--color-danger)' }}>
              {error}
            </p>
          )}

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', justifyContent: 'flex-end' }}>
            {conflict ? (
              <button
                type="button"
                className="btn-secondary"
                style={{ minHeight: '44px' }}
                onClick={() => router.refresh()}
              >
                Refresh issues
              </button>
            ) : null}
            <button
              type="button"
              className="btn-secondary"
              style={{ minHeight: '44px' }}
              disabled={loading}
              onClick={() => {
                const previous = pendingStatus;
                setPendingStatus(null);
                setError('');
                setConflict(false);
                requestAnimationFrame(() => triggerRefs.current[previous]?.focus());
              }}
            >
              Cancel
            </button>
            {!conflict && (
              <button
                type="button"
                className="btn-primary"
                style={{
                  minHeight: '44px',
                  ...(pendingStatus === 'RESOLVED' ? { background: 'var(--color-success)' } : {}),
                }}
                disabled={loading}
                onClick={() => void handleConfirm()}
              >
                {loading ? 'Saving…' : `Confirm ${ACTION_CONFIG[pendingStatus].label.toLowerCase()}`}
              </button>
            )}
          </div>
        </div>
      ) : (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', justifyContent: 'flex-end' }}>
          {actions.map(action => (
            <button
              key={action}
              ref={el => {
                triggerRefs.current[action] = el;
              }}
              type="button"
              onClick={() => {
                setError('');
                setConflict(false);
                setPendingStatus(action);
              }}
              disabled={loading}
              className={action === 'RESOLVED' ? 'btn-primary' : 'btn-secondary'}
              style={{
                minHeight: '44px',
                ...(action === 'RESOLVED' ? { background: 'var(--color-success)' } : {}),
              }}
              aria-label={`${ACTION_CONFIG[action].label}${issueTitle ? ` for ${issueTitle}` : ''}`}
            >
              {ACTION_CONFIG[action].label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
