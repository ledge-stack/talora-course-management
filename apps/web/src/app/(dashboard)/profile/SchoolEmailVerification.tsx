'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useRouter } from 'next/navigation';

export default function SchoolEmailVerification({ schoolEmail, verified, returnToCourse }: { schoolEmail: string | null; verified: boolean; returnToCourse?: string }) {
  const router = useRouter();
  const [address, setAddress] = useState(schoolEmail ?? '');
  const [otp, setOtp] = useState('');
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
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        if (!schoolEmail && data.code === 'EMAIL_DELIVERY_FAILED') router.refresh();
        throw new Error(data.message || 'Could not send verification code');
      }
      setMessage('Check your school webmail for a 6-digit code.');
      if (!schoolEmail) router.refresh();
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
        body: JSON.stringify({ otp: otp.trim() }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.message || 'Verification failed');
      if (returnToCourse) router.replace(returnToCourse);
      else router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Verification failed');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section id="school-webmail" className="ledger-panel" style={{ padding: '1.5rem' }}>
      <h2 id="school-webmail-heading" style={{ fontSize: '1.125rem', fontWeight: 600, margin: '0 0 0.75rem', color: 'var(--color-text-primary)' }}>
        School webmail access
      </h2>
      {verified ? (
        <><p style={{ margin: 0, color: 'var(--color-success)' }}>Verified: {schoolEmail}</p>{returnToCourse && <Link className="btn-secondary" href={returnToCourse}>Return to course</Link>}</>
      ) : (
        <>
          <p style={{ margin: '0 0 1rem', color: 'var(--color-text-secondary)', fontSize: '0.875rem', lineHeight: 1.5 }}>
            Verify access to your school mailbox to open private class, group, and assignment information. This proves mailbox ownership only; it does not verify your student or registration numbers.
          </p>
          {!schoolEmail ? (
            <form className="profile-form-limit" aria-labelledby="school-webmail-heading" onSubmit={requestCode}>
              <label htmlFor="profile-school-email">School webmail address</label>
              <div className="profile-input-row">
                <input id="profile-school-email"
                  className="input"
                  type="email"
                  value={address}
                  onChange={event => setAddress(event.target.value)}
                  placeholder="name@students.mak.ac.ug"
                  required
                  style={{ flex: '1 1 14rem', minHeight: '44px', fontSize: '1rem' }}
                />
                <button className="btn-primary" type="submit" disabled={busy} style={{ minHeight: '44px' }}>
                  {busy ? 'Sending…' : 'Send code'}
                </button>
              </div>
            </form>
          ) : (
            <>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.75rem', flexWrap: 'wrap', marginBottom: '1rem' }}>
                <span style={{ fontWeight: 500, color: 'var(--color-text-primary)', overflowWrap: 'anywhere' }}>{schoolEmail}</span>
                <button className="btn-secondary" type="button" onClick={() => void requestCode()} disabled={busy} style={{ minHeight: '44px' }}>
                  {busy ? 'Sending…' : 'Resend code'}
                </button>
              </div>
              <form className="profile-form-limit" aria-labelledby="school-webmail-heading" onSubmit={verify} style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                <label htmlFor="profile-school-otp" id="profile-school-otp-hint" style={{ margin: 0, fontSize: '0.8125rem', color: 'var(--color-text-secondary)' }}>
                  Enter the 6-digit verification code sent to {schoolEmail}.
                </label>
                <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
                  <input
                    className="input profile-otp"
                    type="text"
                    id="profile-school-otp"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    pattern="\d{6}"
                    maxLength={6}
                    value={otp}
                    onChange={event => setOtp(event.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="123456"
                    required
                    style={{ minHeight: '44px', fontSize: '1rem', fontFamily: 'var(--font-mono)', letterSpacing: '0.2em' }}
                  />
                  <button className="btn-primary" type="submit" disabled={busy || otp.trim().length !== 6} style={{ minHeight: '44px' }}>
                    {busy ? 'Verifying…' : 'Verify mailbox'}
                  </button>
                </div>
              </form>
            </>
          )}
          {message && (
            <p role="status" aria-live="polite" style={{ color: 'var(--color-success)', fontSize: '0.875rem', marginTop: '0.75rem' }}>
              {message}
            </p>
          )}
          {error && (
            <p role="alert" style={{ color: 'var(--color-danger)', fontSize: '0.875rem', marginTop: '0.75rem' }}>
              {error}
            </p>
          )}
        </>
      )}
    </section>
  );
}
