'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';

export default function SchoolEmailVerification({ schoolEmail, verified }: { schoolEmail: string | null; verified: boolean }) {
  const router = useRouter();
  const [address, setAddress] = useState(schoolEmail ?? '');
  const [otp, setOtp] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  async function requestCode(event?: React.FormEvent) {
    event?.preventDefault();
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const endpoint = schoolEmail ? '/api/v1/auth/resend-school-email' : '/api/v1/auth/school-email';
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(schoolEmail ? {} : { schoolEmail: address }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || 'Could not send verification code');
      setSent(true);
      setMessage('Check your school webmail for a 6-digit code.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not send verification code');
    } finally {
      setBusy(false);
    }
  }

  async function verify(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const response = await fetch('/api/v1/auth/verify-school-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ otp }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || 'Verification failed');
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Verification failed');
    } finally {
      setBusy(false);
    }
  }

  return <section className="ledger-panel" style={{ padding: '1.5rem' }}>
    <div className="eyebrow" style={{ marginBottom: '0.75rem' }}>School webmail access</div>
    {verified ? <p style={{ margin: 0, color: 'var(--color-success)' }}>Verified: {schoolEmail}</p> : <>
      <p style={{ margin: '0 0 1rem', color: 'var(--color-text-secondary)', fontSize: '0.875rem' }}>
        Verify access to your school mailbox to open private class, group, and assignment information. This does not verify your student or registration numbers.
      </p>
      {!schoolEmail && <form onSubmit={requestCode} style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
        <input className="input" type="email" value={address} onChange={event => setAddress(event.target.value)} placeholder="name@students.mak.ac.ug" required aria-label="School webmail address" />
        <button className="btn-primary" type="submit" disabled={busy}>{busy ? 'Sending…' : 'Send code'}</button>
      </form>}
      {schoolEmail && !sent && <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
        <span>{schoolEmail}</span>
        <button className="btn-secondary" type="button" onClick={() => requestCode()} disabled={busy}>{busy ? 'Sending…' : 'Resend code'}</button>
      </div>}
      {sent && <form onSubmit={verify} style={{ display: 'flex', gap: '0.75rem', marginTop: '1rem', flexWrap: 'wrap' }}>
        <input className="input" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={otp} onChange={event => setOtp(event.target.value)} placeholder="6-digit code" required aria-label="School webmail verification code" />
        <button className="btn-primary" type="submit" disabled={busy || otp.length !== 6}>{busy ? 'Verifying…' : 'Verify mailbox'}</button>
      </form>}
      {message && <p role="status" style={{ color: 'var(--color-success)', fontSize: '0.875rem' }}>{message}</p>}
      {error && <p role="alert" style={{ color: 'var(--color-danger)', fontSize: '0.875rem' }}>{error}</p>}
    </>}
  </section>;
}
