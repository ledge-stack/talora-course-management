'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';

type Decision = 'APPROVED' | 'REJECTED';
type Props = { requestId: string; studentName: string; fromGroup: string; targetGroup: string; kind: 'join' | 'leave' | 'transfer' };

export default function RequestActionButtons({ requestId, studentName, fromGroup, targetGroup, kind }: Props) {
  const router = useRouter();
  const [decision, setDecision] = useState<Decision | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [conflict, setConflict] = useState(false);
  const [saved, setSaved] = useState(false);
  const confirmation = useRef<HTMLParagraphElement>(null);
  const approveButton = useRef<HTMLButtonElement>(null);
  const rejectButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (decision) confirmation.current?.focus();
  }, [decision]);

  const review = (next: Decision) => {
    setError(null);
    setConflict(false);
    setDecision(next);
  };

  const handleAction = async () => {
    if (!decision || loading || saved) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/v1/group-change-requests/${encodeURIComponent(requestId)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: decision }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setConflict(res.status === 409);
        throw new Error(
          typeof data.message === 'string'
            ? data.message
            : typeof data.error === 'string'
              ? data.error
              : 'Could not save this decision. Try again.',
        );
      }
      setSaved(true);
      toast.success(`${studentName}'s request was ${decision === 'APPROVED' ? 'approved' : 'rejected'}.`);
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not save this decision. Try again.');
    } finally {
      setLoading(false);
    }
  };

  const consequence =
    kind === 'leave'
      ? `remove ${studentName} from ${fromGroup}`
      : kind === 'join'
        ? `add ${studentName} to ${targetGroup}`
        : `move ${studentName} from ${fromGroup} to ${targetGroup}`;

  return (
    <div style={{ textAlign: 'left', minWidth: 'min(100%, 12rem)' }}>
      {decision ? (
        <div role="group" aria-label={`Confirm decision for ${studentName}`}>
          <p ref={confirmation} tabIndex={-1} style={{ margin: '0 0 0.5rem', fontSize: '0.875rem' }}>
            {saved
              ? 'Decision saved. Updating requests…'
              : decision === 'APPROVED'
                ? `Approve this request and ${consequence}?`
                : `Reject ${studentName}'s request? Their group membership will not change.`}
          </p>
          {error && (
            <p role="alert" style={{ color: 'var(--color-danger)', fontSize: '0.875rem', margin: '0 0 0.5rem' }}>
              {error}
            </p>
          )}
          {conflict ? (
            <button
              type="button"
              className="btn-secondary"
              style={{ minHeight: '44px' }}
              onClick={() => router.refresh()}
            >
              Refresh requests
            </button>
          ) : (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
              <button
                type="button"
                className="btn-secondary"
                style={{ minHeight: '44px' }}
                disabled={loading || saved}
                onClick={() => {
                  const previous = decision;
                  setDecision(null);
                  setError(null);
                  requestAnimationFrame(() => (previous === 'APPROVED' ? approveButton : rejectButton).current?.focus());
                }}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn-primary"
                style={{ minHeight: '44px' }}
                disabled={loading || saved}
                onClick={() => void handleAction()}
              >
                {loading ? 'Saving…' : decision === 'APPROVED' ? 'Confirm approval' : 'Confirm rejection'}
              </button>
            </div>
          )}
        </div>
      ) : (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', justifyContent: 'flex-end' }}>
          <button
            ref={rejectButton}
            type="button"
            onClick={() => review('REJECTED')}
            className="btn-secondary"
            style={{ minHeight: '44px' }}
            aria-label={`Reject request from ${studentName}`}
          >
            Reject
          </button>
          <button
            ref={approveButton}
            type="button"
            onClick={() => review('APPROVED')}
            className="btn-primary"
            style={{ minHeight: '44px' }}
            aria-label={`Approve request from ${studentName}`}
          >
            Approve
          </button>
        </div>
      )}
    </div>
  );
}
