'use client';

import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';

type RequestItem = { id: string; studentNumber: string | null; registrationNumber: string | null; name: string; email: string; status: string; requestedAt: string };

export default function EnrollmentRequestsPanel({ offeringId }: { offeringId: string }) {
  const [requests, setRequests] = useState<RequestItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [savingId, setSavingId] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const allRequests: RequestItem[] = [];
      let page = 1;
      let hasMore = true;
      while (hasMore) {
        const response = await fetch(`/api/v1/offerings/${offeringId}/enrollments?status=PENDING&page=${page}&limit=100`);
        const payload = await response.json();
        if (!response.ok) throw new Error(payload.error || 'Could not load enrollment requests.');
        allRequests.push(...payload.data);
        hasMore = payload.pagination?.hasMore ?? false;
        page += 1;
      }
      setRequests(allRequests);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not load enrollment requests.');
    } finally {
      setLoading(false);
    }
  }, [offeringId]);

  useEffect(() => { void load(); }, [load]);

  const decide = async (request: RequestItem, action: 'APPROVE' | 'DENY') => {
    const reason = (reasons[request.id] || '').trim();
    if (action === 'DENY' && reason.length < 3) {
      toast.error('Add a short reason before denying this request.');
      return;
    }
    setSavingId(request.id);
    try {
      const response = await fetch(`/api/v1/offerings/${offeringId}/enrollments/${request.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, reason }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || 'Could not save this decision.');
      setRequests(current => current.filter(item => item.id !== request.id));
      toast.success(action === 'APPROVE' ? 'Student enrolled.' : 'Request denied.');
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : 'Could not save this decision.');
    } finally {
      setSavingId('');
    }
  };

  return (
    <section className="ledger-panel" aria-labelledby="enrollment-requests-title" style={{ padding: '1.25rem' }}>
      <h2 id="enrollment-requests-title" style={{ marginTop: 0 }}>Requests awaiting review</h2>
      {loading && <p role="status" aria-live="polite">Loading requests…</p>}
      {error && <div role="alert"><p>{error}</p><button className="btn-secondary" onClick={() => void load()}>Try again</button></div>}
      {!loading && !error && requests.length === 0 && <p style={{ color: 'var(--color-text-secondary)', marginBottom: 0 }}>No students are waiting for approval.</p>}
      {!loading && !error && requests.map(request => (
        <article key={request.id} style={{ borderTop: '1px solid var(--border-subtle)', padding: '1rem 0 0', marginTop: '1rem' }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: '0.75rem' }}>
            <div>
              <h3 style={{ fontSize: '1rem', margin: 0 }}>{request.name}</h3>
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
            <textarea className="input" rows={2} maxLength={500} value={reasons[request.id] || ''} onChange={event => setReasons(current => ({ ...current, [request.id]: event.target.value }))} aria-label={`Decision reason for ${request.name}`} />
          </label>
          <div style={{ display: 'flex', gap: '0.5rem', justifyContent: 'flex-end', marginTop: '0.75rem', flexWrap: 'wrap' }}>
            <button className="btn-secondary" disabled={savingId === request.id} onClick={() => void decide(request, 'DENY')}>Deny request</button>
            <button className="btn-primary" disabled={savingId === request.id} onClick={() => void decide(request, 'APPROVE')}>
              {savingId === request.id ? 'Saving…' : 'Approve enrollment'}
            </button>
          </div>
        </article>
      ))}
    </section>
  );
}
