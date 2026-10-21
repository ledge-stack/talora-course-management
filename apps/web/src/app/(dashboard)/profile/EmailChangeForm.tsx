'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';

export default function EmailChangeForm({ email, verified }: {
  email: string;
  verified: boolean;
}) {
  const router = useRouter();
  const [address, setAddress] = useState('');
  const [otp, setOtp] = useState('');
  const [hasCode, setHasCode] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  async function requestCode(event?: React.FormEvent | React.MouseEvent) {
    event?.preventDefault();
    setBusy(true);
    setMessage('');
    setError('');
    try {
      const response = await fetch('/api/v1/auth/change-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: address }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || 'Could not send verification code.');
      setHasCode(!data.alreadyCurrent);
      setMessage(data.alreadyCurrent ? 'That is already your current email.' : data.message);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not send verification code.');
    } finally {
      setBusy(false);
    }
  }

  async function verify(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const response = await fetch('/api/v1/auth/verify-email-change', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ otp }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || 'Email verification failed.');
      router.replace('/login?emailChanged=1');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Email verification failed.');
    } finally {
      setBusy(false);
    }
  }

  return <section className="ledger-panel" style={{ padding: '1.5rem' }}>
    <div className="eyebrow" style={{ marginBottom: '0.75rem' }}>Personal email</div>
    <p style={{ margin: '0 0 0.75rem', color: 'var(--color-text-primary)' }}>
      {email} <span className={verified ? 'badge badge-success' : 'badge'}>{verified ? 'Verified' : 'Unverified'}</span>
    </p>
    <p style={{ margin: '0 0 1rem', color: 'var(--color-text-secondary)', fontSize: '0.875rem' }}>
      This is your sign-in and recovery address. A new address becomes active only after its code is verified; your current address stays active until then.
    </p>
    {hasCode && <p style={{ margin: '0 0 1rem', fontSize: '0.875rem' }}>Code sent to <strong>{address}</strong>.</p>}
    {!hasCode ? <form onSubmit={requestCode} style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
      <input className="input" type="email" autoComplete="email" value={address} onChange={event => setAddress(event.target.value)} placeholder="you@example.com" required aria-label="New personal email address" />
      <button className="btn-primary" type="submit" disabled={busy}>{busy ? 'Sending…' : 'Send verification code'}</button>
    </form> : <>
      <form onSubmit={verify} style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
        <input className="input" inputMode="numeric" autoComplete="one-time-code" maxLength={6} pattern="[0-9]{6}" value={otp} onChange={event => setOtp(event.target.value.replace(/\D/g, '').slice(0, 6))} placeholder="6-digit code" required aria-label="Email verification code" />
        <button className="btn-primary" type="submit" disabled={busy || otp.length !== 6}>{busy ? 'Verifying…' : 'Verify and change email'}</button>
      </form>
      <button className="btn-ghost" type="button" onClick={() => requestCode()} disabled={busy} style={{ marginTop: '0.75rem' }}>Resend code</button>
    </>}
    {message && <p role="status" aria-live="polite" style={{ color: 'var(--color-success)', fontSize: '0.875rem' }}>{message}</p>}
    {error && <p role="alert" style={{ color: 'var(--color-danger)', fontSize: '0.875rem' }}>{error}</p>}
  </section>;
}
