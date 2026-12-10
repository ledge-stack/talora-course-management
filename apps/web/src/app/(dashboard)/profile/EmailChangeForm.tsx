'use client';

import { useState } from 'react';

export default function EmailChangeForm({ email, verified }: {
  email: string;
  verified: boolean;
}) {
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
      window.location.assign('/login?emailChanged=1');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Email verification failed.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="ledger-panel" style={{ padding: '1.5rem' }}>
      <h2 id="personal-email-heading">Personal email</h2>
      <p style={{ margin: '0 0 0.75rem', color: 'var(--color-text-primary)', display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
        <span>{email}</span>
        <span className={verified ? 'badge badge-success' : 'badge'}>{verified ? 'Verified' : 'Unverified'}</span>
      </p>
      <p style={{ margin: '0 0 1rem', color: 'var(--color-text-secondary)', fontSize: '0.875rem' }}>
        This is your sign-in and recovery address. A new address becomes active only after its code is verified; your current address stays active until then.
      </p>
      {hasCode && (
        <p style={{ margin: '0 0 1rem', fontSize: '0.875rem', color: 'var(--color-text-primary)' }}>
          Code sent to <strong>{address}</strong>.
        </p>
      )}
      {!hasCode ? (
        <form className="profile-form-limit" aria-labelledby="personal-email-heading" onSubmit={requestCode} style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
          <label htmlFor="new-personal-email" style={{ fontSize: '0.875rem', color: 'var(--color-text-secondary)' }}>
            New personal email address
          </label>
          <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap', alignItems: 'center' }}>
            <input
              id="new-personal-email"
              name="email"
              className="input"
              type="email"
              autoComplete="email"
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              value={address}
              onChange={event => {
                setAddress(event.target.value);
                if (error) setError('');
              }}
              placeholder="you@example.com"
              required
              style={{ flex: '1 1 240px', fontSize: 'max(1rem, 1em)' }}
            />
            <button className="btn-primary" type="submit" disabled={busy}>
              {busy ? 'Sending…' : 'Send verification code'}
            </button>
          </div>
        </form>
      ) : (
        <div>
          <form className="profile-form-limit" aria-labelledby="personal-email-heading" onSubmit={verify} style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
            <label htmlFor="email-change-otp" style={{ fontSize: '0.875rem', color: 'var(--color-text-secondary)' }}>
              6-digit verification code
            </label>
            <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap', alignItems: 'center' }}>
              <input
                id="email-change-otp"
                name="otp"
                className="input"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                maxLength={6}
                pattern="[0-9]{6}"
                value={otp}
                onChange={event => {
                  setOtp(event.target.value.replace(/\D/g, '').slice(0, 6));
                  if (error) setError('');
                }}
                placeholder="123456"
                required
                style={{ flex: '1 1 180px', fontSize: 'max(1rem, 1em)' }}
              />
              <button className="btn-primary" type="submit" disabled={busy}>
                {busy ? 'Verifying…' : 'Verify and change email'}
              </button>
            </div>
          </form>
          <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap', marginTop: '0.75rem' }}>
            <button className="btn-ghost" type="button" onClick={() => requestCode()} disabled={busy}>
              Resend code
            </button>
            <button
              className="btn-ghost"
              type="button"
              onClick={() => {
                setHasCode(false);
                setOtp('');
                setMessage('');
                setError('');
              }}
              disabled={busy}
            >
              Use another address
            </button>
          </div>
        </div>
      )}
      {message && (
        <p role="status" aria-live="polite" style={{ color: 'var(--color-success)', fontSize: '0.875rem', marginTop: '0.75rem', marginBottom: 0 }}>
          {message}
        </p>
      )}
      {error && (
        <p role="alert" style={{ color: 'var(--color-danger)', fontSize: '0.875rem', marginTop: '0.75rem', marginBottom: 0 }}>
          {error}
        </p>
      )}
    </section>
  );
}
