'use client';

import { useEffect, useState } from 'react';
import { toast } from 'sonner';

export default function EnrollmentSettingsPage() {
  const [requiresApproval, setRequiresApproval] = useState(false);
  const [savedValue, setSavedValue] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    fetch('/api/v1/institution/enrollment-policy').then(async response => {
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || 'Could not load enrollment settings.');
      setRequiresApproval(payload.data.enrollmentRequiresApproval);
      setSavedValue(payload.data.enrollmentRequiresApproval);
    }).catch(cause => setError(cause instanceof Error ? cause.message : 'Could not load enrollment settings.'))
      .finally(() => setLoading(false));
  }, []);

  const save = async () => {
    setSaving(true);
    setError('');
    try {
      const response = await fetch('/api/v1/institution/enrollment-policy', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ requiresApproval }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || 'Could not save enrollment settings.');
      setSavedValue(requiresApproval);
      toast.success('Default enrollment policy saved.');
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : 'Could not save enrollment settings.';
      setError(message);
      toast.error(message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <main style={{ maxWidth: '48rem', display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
      <header className="page-header">
        <h1>Enrollment policy</h1>
        <p style={{ margin: 0, color: 'var(--color-text-secondary)' }}>
          Choose how new course requests are handled across this institution. Representatives can override the rule for an individual offering.
        </p>
      </header>
      {error && <p role="alert" className="ledger-panel" style={{ padding: '0.875rem', color: 'var(--color-danger)' }}>{error}</p>}
      {loading ? <p role="status">Loading policy…</p> : (
        <section className="ledger-panel" aria-labelledby="enrollment-policy-title" style={{ padding: '1.25rem' }}>
          <h2 id="enrollment-policy-title" style={{ marginTop: 0 }}>Default for new enrollments</h2>
          <fieldset disabled={saving} style={{ border: 0, padding: 0, margin: 0, display: 'grid', gap: '1rem' }}>
            <legend className="sr-only">Select the institution default enrollment policy</legend>
            <label style={{ display: 'flex', gap: '0.75rem', alignItems: 'flex-start', cursor: 'pointer' }}>
              <input type="radio" name="approval" value="automatic" checked={!requiresApproval} onChange={() => setRequiresApproval(false)} />
              <span><strong>Accept automatically</strong><br /><span style={{ color: 'var(--color-text-secondary)' }}>Students are enrolled as soon as they choose an offering.</span></span>
            </label>
            <label style={{ display: 'flex', gap: '0.75rem', alignItems: 'flex-start', cursor: 'pointer' }}>
              <input type="radio" name="approval" value="approval" checked={requiresApproval} onChange={() => setRequiresApproval(true)} />
              <span><strong>Require representative or administrator approval</strong><br /><span style={{ color: 'var(--color-text-secondary)' }}>Students can request enrollment, but private course information stays locked until an authorized person approves.</span></span>
            </label>
          </fieldset>
          <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '1.25rem' }}>
            <button className="btn-primary" onClick={() => void save()} disabled={saving || loading || requiresApproval === savedValue}>
              {saving ? 'Saving…' : 'Save default'}
            </button>
          </div>
        </section>
      )}
    </main>
  );
}
