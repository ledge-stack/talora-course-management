'use client';

import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';

type RequestItem = { id: string; studentNumber: string | null; registrationNumber: string | null; name: string; email: string; status: string; requestedAt: string };
type Decision = 'APPROVE' | 'DENY';
type Props = { offeringId: string; offeringLabel?: string };

export default function EnrollmentRequestsPanel(props: Props) {
  // A course switch starts a fresh review session before any old rows can act on the new scope.
  return <EnrollmentReview key={props.offeringId} {...props} />;
}

function EnrollmentReview({ offeringId, offeringLabel }: Props) {
  const router = useRouter();
  const titleId = useId();
  const [requests, setRequests] = useState<RequestItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [rowErrors, setRowErrors] = useState<Record<string, string>>({});
  const [savingId, setSavingId] = useState('');
  const [reviewing, setReviewing] = useState<{ id: string; action: Decision } | null>(null);
  const [notice, setNotice] = useState('');
  const busy = useRef(false);
  const mounted = useRef(true);
  const loadController = useRef<AbortController | null>(null);
  const titleRef = useRef<HTMLHeadingElement | null>(null);
  const rowRefs = useRef<Record<string, HTMLElement | null>>({});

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
      if (!controller.signal.aborted) setRequests(allRequests);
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
    setReviewing({ id: request.id, action });
  };

  const decide = async (request: RequestItem, action: Decision) => {
    if (busy.current) return;
    busy.current = true;
    setSavingId(request.id);
    setRowErrors(current => ({ ...current, [request.id]: '' }));
    try {
      const response = await fetch(`/api/v1/offerings/${offeringId}/enrollments/${request.id}`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, reason: (reasons[request.id] || '').trim() }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(typeof payload.error === 'string' ? payload.error : 'Could not save this decision. Try again.');
      if (payload.status !== (action === 'APPROVE' ? 'ACTIVE' : 'DENIED')) throw new Error('The saved decision could not be confirmed. Refresh requests before trying again.');
      if (!mounted.current) return;
      const index = requests.findIndex(item => item.id === request.id);
      const nextId = requests[index + 1]?.id || requests[index - 1]?.id;
      setRequests(current => current.filter(item => item.id !== request.id));
      setReviewing(null);
      setNotice(`${request.name}: ${action === 'APPROVE' ? 'enrollment approved' : 'request denied'}.`);
      requestAnimationFrame(() => (nextId ? rowRefs.current[nextId] : titleRef.current)?.focus());
      router.refresh();
    } catch (cause) {
      if (mounted.current) setRowErrors(current => ({ ...current, [request.id]: cause instanceof Error ? cause.message : 'Could not save this decision. Try again.' }));
    } finally {
      busy.current = false;
      if (mounted.current) setSavingId('');
    }
  };

  return (
    <section id="enrollment-requests" className="ledger-panel" aria-labelledby={titleId} style={{ padding: '1.25rem' }}>
      <h2 id={titleId} ref={titleRef} tabIndex={-1} style={{ marginTop: 0 }}>Enrollment requests awaiting review</h2>
      {offeringLabel && <p style={{ color: 'var(--color-text-secondary)' }}>{offeringLabel}</p>}
      {notice && <p role="status">{notice}</p>}
      <button className="btn-secondary" disabled={loading || !!savingId} onClick={() => void load()}>{loading ? 'Loading…' : 'Refresh requests'}</button>
      {loading && <p role="status">Loading requests…</p>}
      {error && <div role="alert"><p>{error}</p><p>Your decision reasons are retained. Use Refresh requests to try again.</p></div>}
      {!loading && !error && requests.length === 0 && <p style={{ color: 'var(--color-text-secondary)' }}>No students are waiting for approval.</p>}
      {!loading && !error && requests.map(request => (
        <article key={request.id} ref={element => { rowRefs.current[request.id] = element; }} tabIndex={-1} aria-label={`Enrollment request from ${request.name}`} style={{ borderTop: '1px solid var(--border-subtle)', padding: '1rem 0 0', marginTop: '1rem', overflowWrap: 'anywhere' }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: '0.75rem' }}>
            <div>
              <h3 style={{ fontSize: '1rem', margin: 0 }}>{request.name}</h3>
              <p style={{ margin: '0.25rem 0', color: 'var(--color-text-secondary)' }}>Student number: {request.studentNumber || 'Not provided'} · Registration number: {request.registrationNumber || 'Not provided'}</p>
              <p style={{ margin: '0.25rem 0', color: 'var(--color-text-secondary)' }}>{request.email}</p>
            </div>
            <time dateTime={request.requestedAt} style={{ color: 'var(--color-text-secondary)', fontSize: '0.8125rem' }}>Requested {new Date(request.requestedAt).toLocaleString()}</time>
          </div>
          <label style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem', marginTop: '0.75rem' }}>
            <span>Decision reason (required to deny, optional to approve)</span>
            <textarea className="input" rows={2} maxLength={500} disabled={!!savingId} value={reasons[request.id] || ''} onChange={event => { setReasons(current => ({ ...current, [request.id]: event.target.value })); setReviewing(null); }} aria-label={`Decision reason for ${request.name}`} />
          </label>
          {rowErrors[request.id] && <p role="alert">{rowErrors[request.id]}</p>}
          {reviewing?.id === request.id ? <div role="group" aria-label={`Confirm decision for ${request.name}`}>
            <p>{reviewing.action === 'APPROVE' ? `Approve ${request.name} for this offering? This activates enrollment and notifies the student. Private course access still requires their school email and phone verification.` : `Deny ${request.name}'s request? The student will receive the reason shown above.`}</p>
            <div className="flex flex-wrap gap-2">
              <button className="btn-primary" disabled={!!savingId} onClick={() => void decide(request, reviewing.action)}>{savingId ? 'Saving…' : reviewing.action === 'APPROVE' ? 'Confirm approval' : 'Confirm denial'}</button>
              <button className="btn-secondary" disabled={!!savingId} onClick={() => setReviewing(null)}>Keep reviewing</button>
            </div>
          </div> : <div className="flex flex-wrap gap-2 mt-3">
            <button className="btn-secondary" disabled={!!savingId} onClick={() => review(request, 'DENY')}>Deny request</button>
            <button className="btn-primary" disabled={!!savingId} onClick={() => review(request, 'APPROVE')}>Approve enrollment</button>
          </div>}
        </article>
      ))}
    </section>
  );
}
