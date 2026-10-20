'use client';

import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';

type Claim = {
  id: string;
  studentNumber: string | null;
  registrationNumber: string | null;
  createdAt: string;
  claimant: {
    id: string;
    fullName: string;
    email: string;
    studentNumber: string | null;
    registrationNumber: string | null;
  };
};

export default function IdentifierClaimsPage() {
  const [claims, setClaims] = useState<Claim[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [studentNumbers, setStudentNumbers] = useState<Record<string, string>>({});
  const [registrationNumbers, setRegistrationNumbers] = useState<Record<string, string>>({});
  const [savingId, setSavingId] = useState('');

  const loadClaims = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const response = await fetch('/api/v1/admin/identifier-claims');
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || 'Could not load identifier claims.');
      setClaims(payload.data);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not load identifier claims.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void loadClaims(); }, [loadClaims]);

  const review = async (claim: Claim, action: 'APPROVE' | 'REJECT') => {
    const reason = (reasons[claim.id] || '').trim();
    if (reason.length < 3) {
      toast.error('Add a short reason so the decision is auditable.');
      return;
    }
    setSavingId(claim.id);
    try {
      const response = await fetch(`/api/v1/admin/identifier-claims/${claim.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action,
          reason,
          ...(action === 'APPROVE' ? {
            studentNumber: studentNumbers[claim.id] ?? claim.studentNumber ?? claim.claimant.studentNumber ?? '',
            registrationNumber: registrationNumbers[claim.id] ?? claim.registrationNumber ?? claim.claimant.registrationNumber ?? '',
          } : {}),
        }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || 'Could not save the decision.');
      setClaims(current => current.filter(item => item.id !== claim.id));
      toast.success(action === 'APPROVE' ? 'Identifiers updated and claim approved.' : 'Claim rejected.');
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : 'Could not save the decision.');
    } finally {
      setSavingId('');
    }
  };

  return (
    <main style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem', maxWidth: '72rem' }}>
      <header className="page-header">
        <h1>Identifier review</h1>
        <p style={{ color: 'var(--color-text-secondary)', margin: 0 }}>
          Review student and registration number changes that conflict with another record in this institution.
          Mailbox verification does not confirm these identifiers.
        </p>
      </header>

      {error && (
        <section role="alert" className="ledger-panel" style={{ padding: '1rem' }}>
          <p style={{ marginTop: 0 }}>{error}</p>
          <button className="btn-secondary" onClick={() => void loadClaims()}>Try again</button>
        </section>
      )}

      {loading ? <p role="status" aria-live="polite">Loading claims…</p> : null}
      {!loading && !error && claims.length === 0 && (
        <section className="ledger-panel" style={{ padding: '1.5rem' }}>
          <h2 style={{ marginTop: 0 }}>No claims awaiting review</h2>
          <p style={{ color: 'var(--color-text-secondary)', marginBottom: 0 }}>
            Conflicting identifier changes will appear here for institution administrators.
          </p>
        </section>
      )}

      {!loading && claims.map(claim => (
        <article key={claim.id} className="ledger-panel" style={{ padding: '1.25rem' }} aria-labelledby={`claim-${claim.id}`}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: '1rem', flexWrap: 'wrap', borderBottom: '1px solid var(--border-subtle)', paddingBottom: '1rem', marginBottom: '1rem' }}>
            <div>
              <h2 id={`claim-${claim.id}`} style={{ margin: 0 }}>{claim.claimant.fullName}</h2>
              <p style={{ margin: '0.25rem 0 0', color: 'var(--color-text-secondary)' }}>{claim.claimant.email}</p>
            </div>
            <time dateTime={claim.createdAt} style={{ color: 'var(--color-text-secondary)', fontSize: '0.875rem' }}>
              Requested {new Date(claim.createdAt).toLocaleDateString()}
            </time>
          </div>

          <dl style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(14rem, 1fr))', gap: '1rem', margin: '0 0 1rem' }}>
            <div>
              <dt style={{ color: 'var(--color-text-secondary)', fontSize: '0.8125rem' }}>Current student number</dt>
              <dd className="reg-number" style={{ margin: '0.2rem 0 0' }}>{claim.claimant.studentNumber || 'Missing'}</dd>
            </div>
            <div>
              <dt style={{ color: 'var(--color-text-secondary)', fontSize: '0.8125rem' }}>Requested student number</dt>
              <dd className="reg-number" style={{ margin: '0.2rem 0 0' }}>{claim.studentNumber || 'No change'}</dd>
            </div>
            <div>
              <dt style={{ color: 'var(--color-text-secondary)', fontSize: '0.8125rem' }}>Current registration number</dt>
              <dd className="reg-number" style={{ margin: '0.2rem 0 0' }}>{claim.claimant.registrationNumber || 'Missing'}</dd>
            </div>
            <div>
              <dt style={{ color: 'var(--color-text-secondary)', fontSize: '0.8125rem' }}>Requested registration number</dt>
              <dd className="reg-number" style={{ margin: '0.2rem 0 0' }}>{claim.registrationNumber || 'No change'}</dd>
            </div>
          </dl>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(14rem, 1fr))', gap: '1rem' }}>
            <label style={{ display: 'flex', flexDirection: 'column', gap: '0.375rem' }}>
              <span>Approved student number</span>
              <input className="input reg-number" aria-label={`Approved student number for ${claim.claimant.fullName}`} value={studentNumbers[claim.id] ?? claim.studentNumber ?? claim.claimant.studentNumber ?? ''} onChange={event => setStudentNumbers(current => ({ ...current, [claim.id]: event.target.value }))} />
            </label>
            <label style={{ display: 'flex', flexDirection: 'column', gap: '0.375rem' }}>
              <span>Approved registration number</span>
              <input className="input reg-number" aria-label={`Approved registration number for ${claim.claimant.fullName}`} value={registrationNumbers[claim.id] ?? claim.registrationNumber ?? claim.claimant.registrationNumber ?? ''} onChange={event => setRegistrationNumbers(current => ({ ...current, [claim.id]: event.target.value }))} />
            </label>
          </div>
          <label style={{ display: 'flex', flexDirection: 'column', gap: '0.375rem', marginTop: '1rem' }}>
            <span>Decision reason <span aria-hidden="true">(required)</span></span>
            <textarea className="input" rows={2} maxLength={500} value={reasons[claim.id] || ''} onChange={event => setReasons(current => ({ ...current, [claim.id]: event.target.value }))} aria-label={`Decision reason for ${claim.claimant.fullName}`} />
          </label>
          <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap', justifyContent: 'flex-end', marginTop: '1rem' }}>
            <button className="btn-secondary" disabled={savingId === claim.id} onClick={() => void review(claim, 'REJECT')}>Reject claim</button>
            <button className="btn-primary" disabled={savingId === claim.id} onClick={() => void review(claim, 'APPROVE')}>
              {savingId === claim.id ? 'Saving…' : 'Approve identifiers'}
            </button>
          </div>
        </article>
      ))}
    </main>
  );
}
