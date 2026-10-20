'use client';

import { useState } from 'react';
import { toast } from 'sonner';

export default function EnrollmentPolicyControl({ offeringId, override, institutionDefault }: {
  offeringId: string;
  override: boolean | null;
  institutionDefault: boolean;
}) {
  const [value, setValue] = useState<'inherit' | 'automatic' | 'approval'>(
    override === null ? 'inherit' : override ? 'approval' : 'automatic',
  );
  const [savedValue, setSavedValue] = useState(value);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const effectiveApproval = value === 'inherit' ? institutionDefault : value === 'approval';

  const save = async () => {
    setSaving(true);
    setError('');
    try {
      const response = await fetch(`/api/v1/offerings/${offeringId}/enrollment-policy`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ requiresApproval: value === 'inherit' ? null : value === 'approval' }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || 'Could not update enrollment policy.');
      setSavedValue(value);
      toast.success('Offering enrollment policy saved.');
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : 'Could not update enrollment policy.';
      setError(message);
      toast.error(message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="ledger-panel" aria-labelledby="offering-enrollment-policy" style={{ padding: '1rem', display: 'flex', alignItems: 'end', justifyContent: 'space-between', gap: '1rem', flexWrap: 'wrap' }}>
      <div style={{ minWidth: 'min(100%, 20rem)' }}>
        <h2 id="offering-enrollment-policy" style={{ fontSize: '1rem', margin: '0 0 0.35rem' }}>Enrollment requests</h2>
        <label style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
          <span style={{ color: 'var(--color-text-secondary)', fontSize: '0.875rem' }}>Policy for this offering</span>
          <select className="select" value={value} disabled={saving} onChange={event => setValue(event.target.value as typeof value)}>
            <option value="inherit">Use institution default</option>
            <option value="automatic">Accept automatically</option>
            <option value="approval">Require approval</option>
          </select>
        </label>
        <p style={{ margin: '0.4rem 0 0', color: 'var(--color-text-secondary)', fontSize: '0.8125rem' }}>
          New requests are {effectiveApproval ? 'held for your review' : 'accepted immediately'}.
        </p>
        {error && <p role="alert" style={{ color: 'var(--color-danger)', margin: '0.35rem 0 0' }}>{error}</p>}
      </div>
      <button className="btn-secondary" disabled={saving || value === savedValue} onClick={() => void save()}>
        {saving ? 'Saving…' : 'Save policy'}
      </button>
    </section>
  );
}
