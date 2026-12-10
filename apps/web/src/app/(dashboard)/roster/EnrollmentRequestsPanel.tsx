'use client';

import { classWorkspaceHref } from '@/lib/workspace-links';

import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';

type RequestItem = { id: string; studentNumber: string | null; registrationNumber: string | null; name: string; email: string; status: string; requestedAt: string };
type Decision = 'APPROVE' | 'DENY';
type Props = {
  offeringId: string;
  offeringLabel?: string;
  fromQueue?: boolean;
  focusEnrollmentId?: string;
};

export default function EnrollmentRequestsPanel(props: Props) {
  // A course switch starts a fresh review session before any old rows can act on the new scope.
  return <EnrollmentReview key={props.offeringId} {...props} />;
}

function EnrollmentReview({
  offeringId,
  offeringLabel,
  fromQueue: initialFromQueue = false,
  focusEnrollmentId: initialFocusEnrollmentId = '',
}: Props) {
  const router = useRouter();
  const titleId = useId();
  const [requests, setRequests] = useState<RequestItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [rowErrors, setRowErrors] = useState<Record<string, string>>({});
  const [rowConflicts, setRowConflicts] = useState<Record<string, boolean>>({});
  const [savingId, setSavingId] = useState('');
  const [reviewing, setReviewing] = useState<{ id: string; action: Decision } | null>(null);
  const [notice, setNotice] = useState('');
  const [fromQueue, setFromQueue] = useState(initialFromQueue);
  const [focusEnrollmentId, setFocusEnrollmentId] = useState(initialFocusEnrollmentId);
  const busy = useRef(false);
  const mounted = useRef(true);
  const loadController = useRef<AbortController | null>(null);
  const titleRef = useRef<HTMLHeadingElement | null>(null);
  const rowRefs = useRef<Record<string, HTMLElement | null>>({});

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    if (params.get('from') === 'queue') setFromQueue(true);
    const focused = params.get('focusEnrollment') || '';
    if (focused) setFocusEnrollmentId(focused);
  }, []);

  useEffect(() => {
    if (!focusEnrollmentId || loading) return;
    const target = rowRefs.current[focusEnrollmentId];
    if (target) target.focus();
  }, [focusEnrollmentId, loading, requests.length]);

  const load = useCallback(async () => {
    loadController.current?.abort();
    const controller = new AbortController();
    loadController.current = controller;
    setLoading(true);
    setError('');
    setReviewing(null);
    try {
      const allRequests: RequestItem[] = [];
      let page = 1;
      let hasMore = true;
      while (hasMore) {
        const response = await fetch(`/api/v1/offerings/${offeringId}/enrollments?status=PENDING&page=${page}&limit=100`, { signal: controller.signal });
        const payload = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(typeof payload.error === 'string' ? payload.error : 'Could not load enrollment requests.');
        if (!Array.isArray(payload.data)) throw new Error('Could not read the enrollment request list. Try again.');
        allRequests.push(...payload.data);
        hasMore = payload.pagination?.hasMore === true;
        page += 1;
      }
      if (!controller.signal.aborted) {
        setRequests(allRequests);
        setRowConflicts({});
      }
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : 'Could not load enrollment requests.');
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }, [offeringId]);

  useEffect(() => {
    mounted.current = true;
    void load();
    return () => { mounted.current = false; loadController.current?.abort(); };
  }, [load]);

  const review = (request: RequestItem, action: Decision) => {
    setNotice('');
    if (action === 'DENY' && (reasons[request.id] || '').trim().length < 3) {
      setRowErrors(current => ({ ...current, [request.id]: 'Add a reason of at least 3 characters before denying this request.' }));
      return;
    }
    setRowErrors(current => ({ ...current, [request.id]: '' }));
    setRowConflicts(current => ({ ...current, [request.id]: false }));
    setReviewing({ id: request.id, action });
  };

  const decide = async (request: RequestItem, action: Decision) => {
    if (busy.current) return;
    busy.current = true;
    setSavingId(request.id);
    setRowErrors(current => ({ ...current, [request.id]: '' }));
    setRowConflicts(current => ({ ...current, [request.id]: false }));
    try {
      const response = await fetch(`/api/v1/offerings/${offeringId}/enrollments/${request.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, reason: (reasons[request.id] || '').trim() }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        if (response.status === 409 && mounted.current) {
          setRowConflicts(current => ({ ...current, [request.id]: true }));
        }
        throw new Error(
          typeof payload.message === 'string'
            ? payload.message
            : typeof payload.error === 'string'
              ? payload.error
              : response.status === 409
                ? 'This request has already been decided elsewhere. Refresh requests to continue.'
                : 'Could not save this decision. Try again.',
        );
      }
      if (payload.status !== (action === 'APPROVE' ? 'ACTIVE' : 'DENIED')) {
        throw new Error('The saved decision could not be confirmed. Refresh requests before trying again.');
      }
      if (!mounted.current) return;
      const index = requests.findIndex(item => item.id === request.id);
      const nextId = requests[index + 1]?.id || requests[index - 1]?.id;
      setRequests(current => current.filter(item => item.id !== request.id));
      setReviewing(null);
      setNotice(`${request.name}: ${action === 'APPROVE' ? 'enrollment approved' : 'request denied'}.`);
      requestAnimationFrame(() => (nextId ? rowRefs.current[nextId] : titleRef.current)?.focus());
      router.refresh();
    } catch (cause) {
      if (mounted.current) {
        setRowErrors(current => ({
          ...current,
          [request.id]: cause instanceof Error ? cause.message : 'Could not save this decision. Try again.',
        }));
      }
    } finally {
      busy.current = false;
      if (mounted.current) setSavingId('');
    }
  };

  return (
    <section id="enrollment-requests" className="ledger-panel" aria-labelledby={titleId} style={{ padding: '1.25rem' }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '0.75rem' }}>
        <h2 id={titleId} ref={titleRef} tabIndex={-1} style={{ margin: 0 }}>Enrollment requests awaiting review</h2>
        {fromQueue && (
          <a
            href={classWorkspaceHref(offeringId)}
            className="btn-secondary"
            style={{ minHeight: '44px', display: 'inline-flex', alignItems: 'center', textDecoration: 'none' }}
          >
            Back to work queue
          </a>
        )}
      </div>
      {offeringLabel && <p style={{ color: 'var(--color-text-secondary)', marginTop: '0.5rem' }}>{offeringLabel}</p>}
      {notice && <p role="status" aria-live="polite">{notice}</p>}
      <button
        type="button"
        className="btn-secondary"
        style={{ minHeight: '44px' }}
        disabled={loading || !!savingId}
        onClick={() => void load()}
      >
        {loading ? 'Loading…' : 'Refresh requests'}
      </button>
      {loading && <p role="status" aria-live="polite" style={{ marginTop: '0.75rem' }}>Loading requests…</p>}
      {error && (
        <div role="alert" style={{ marginTop: '0.75rem' }}>
          <p>{error}</p>
          <p>Your decision reasons are retained. Use Refresh requests to try again.</p>
        </div>
      )}
      {!loading && !error && requests.length === 0 && (
        <p style={{ color: 'var(--color-text-secondary)', marginTop: '0.75rem' }}>No students are waiting for approval.</p>
      )}
      {!loading && !error && requests.map(request => {
        const isFocused = Boolean(focusEnrollmentId && focusEnrollmentId === request.id);
        return (
          <article
            key={request.id}
            id={`enrollment-request-${request.id}`}
            ref={element => { rowRefs.current[request.id] = element; }}
            tabIndex={-1}
            aria-label={`Enrollment request from ${request.name}`}
            style={{
              border: isFocused ? '1px solid var(--color-primary)' : '1px solid var(--border-subtle)',
              background: isFocused ? 'var(--color-primary-transparent)' : 'transparent',
              borderRadius: '10px',
              padding: '1rem',
              marginTop: '1rem',
              overflowWrap: 'anywhere',
            }}
          >
            <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: '0.75rem' }}>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                  <h3 style={{ fontSize: '1rem', margin: 0 }}>{request.name}</h3>
                  {isFocused && <span className="badge badge-primary">Selected from queue</span>}
                </div>
                <p style={{ margin: '0.25rem 0', color: 'var(--color-text-secondary)' }}>
                  Student number: {request.studentNumber || 'Not provided'} · Registration number: {request.registrationNumber || 'Not provided'}
                </p>
                <p style={{ margin: '0.25rem 0', color: 'var(--color-text-secondary)' }}>{request.email}</p>
              </div>
              <time dateTime={request.requestedAt} style={{ color: 'var(--color-text-secondary)', fontSize: '0.8125rem' }}>
                Requested {new Date(request.requestedAt).toLocaleString()}
              </time>
            </div>
            <label style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem', marginTop: '0.75rem' }}>
              <span>Decision reason (required to deny, optional to approve)</span>
              <textarea
                className="input"
                rows={2}
                maxLength={500}
                disabled={!!savingId}
                value={reasons[request.id] || ''}
                onChange={event => {
                  setReasons(current => ({ ...current, [request.id]: event.target.value }));
                  setReviewing(null);
                }}
                aria-label={`Decision reason for ${request.name}`}
                style={{ minHeight: '44px', fontSize: '1rem' }}
              />
            </label>
            {rowErrors[request.id] && (
              <div role="alert" style={{ marginTop: '0.5rem', color: 'var(--color-danger)' }}>
                <p style={{ margin: 0 }}>{rowErrors[request.id]}</p>
                {rowConflicts[request.id] && (
                  <button
                    type="button"
                    className="btn-secondary"
                    style={{ minHeight: '44px', marginTop: '0.5rem' }}
                    onClick={() => void load()}
                  >
                    Refresh requests
                  </button>
                )}
              </div>
            )}
            {reviewing?.id === request.id ? (
              <div role="group" aria-label={`Confirm decision for ${request.name}`} style={{ marginTop: '0.75rem' }}>
                <p style={{ margin: '0 0 0.5rem' }}>
                  {reviewing.action === 'APPROVE'
                    ? `Approve ${request.name} for this offering? This activates enrollment and notifies the student. Private course access still requires their school email and phone verification.`
                    : `Deny ${request.name}'s request? The student will receive the reason shown above.`}
                </p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    className="btn-primary"
                    style={{ minHeight: '44px' }}
                    disabled={!!savingId}
                    onClick={() => void decide(request, reviewing.action)}
                  >
                    {savingId ? 'Saving…' : reviewing.action === 'APPROVE' ? 'Confirm approval' : 'Confirm denial'}
                  </button>
                  <button
                    type="button"
                    className="btn-secondary"
                    style={{ minHeight: '44px' }}
                    disabled={!!savingId}
                    onClick={() => setReviewing(null)}
                  >
                    Keep reviewing
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex flex-wrap gap-2 mt-3">
                <button
                  type="button"
                  className="btn-secondary"
                  style={{ minHeight: '44px' }}
                  disabled={!!savingId}
                  onClick={() => review(request, 'DENY')}
                >
                  Deny request
                </button>
                <button
                  type="button"
                  className="btn-primary"
                  style={{ minHeight: '44px' }}
                  disabled={!!savingId}
                  onClick={() => review(request, 'APPROVE')}
                >
                  Approve enrollment
                </button>
              </div>
            )}
          </article>
        );
      })}
    </section>
  );
}
