'use client';

import React, { useState, useEffect, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { deriveActivationStep, type ServerVerificationFacts } from '@/lib/activation-state';
import { safeRedirectPath } from '@/lib/safe-redirect';

function VerifyForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const email = searchParams.get('email') || '';
  const nextPath = safeRedirectPath(searchParams.get('next'));
  const [deliveryFailed, setDeliveryFailed] = useState(searchParams.get('delivery') === 'failed');
  const [schoolDeliveryFailed, setSchoolDeliveryFailed] = useState(searchParams.get('schoolDelivery') === 'failed');

  const [checkingSession, setCheckingSession] = useState(true);
  const [resumedFromServer, setResumedFromServer] = useState(false);
  const [otp, setOtp] = useState('');
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [loading, setLoading] = useState(false);
  const [resending, setResending] = useState(false);
  const [schoolEmailStep, setSchoolEmailStep] = useState(false);
  const [schoolEmailSetup, setSchoolEmailSetup] = useState(false);
  const [schoolEmail, setSchoolEmail] = useState('');

  useEffect(() => {
    let cancelled = false;

    async function syncServerActivationState() {
      try {
        const res = await fetch('/api/v1/me', { cache: 'no-store' });
        if (res.ok) {
          const payload = await res.json().catch(() => null);
          const verification = payload?.user?.verification as ServerVerificationFacts | undefined;
          if (!cancelled && verification) {
            const nextStep = deriveActivationStep(verification);
            if (nextStep === 'COMPLETE' || nextStep === 'VERIFY_PHONE') {
              router.replace(nextPath ?? '/');
              return;
            }
            if (nextStep === 'VERIFY_SCHOOL_EMAIL') {
              setSchoolEmailStep(true);
              setSchoolEmailSetup(false);
              setSchoolEmail(typeof payload.user.schoolEmail === 'string' ? payload.user.schoolEmail : '');
              setResumedFromServer(true);
              setCheckingSession(false);
              return;
            }
            if (nextStep === 'SETUP_SCHOOL_EMAIL') {
              setSchoolEmailSetup(true);
              setSchoolEmailStep(false);
              setResumedFromServer(true);
              setCheckingSession(false);
              return;
            }
          }
        }
      } catch {
        // Fall through to unauthenticated email verification flow when /api/v1/me cannot be loaded.
      }

      if (cancelled) return;
      if (!cancelled && !email) {
        router.replace(nextPath ? `/login?next=${encodeURIComponent(nextPath)}` : '/login');
        return;
      }
      setCheckingSession(false);
    }

    void syncServerActivationState();
    return () => {
      cancelled = true;
    };
  }, [email, nextPath, router]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    setSuccessMsg('');

    try {
      const res = await fetch(schoolEmailStep ? '/api/v1/auth/verify-school-email' : '/api/v1/auth/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(schoolEmailStep ? { otp: otp.trim() } : { email, otp: otp.trim() }),
      });
      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        throw new Error(data.error || data.message || 'Verification failed');
      }

      if (!schoolEmailStep && data.requiresSchoolEmailVerification) {
        setSchoolEmailStep(true);
        setOtp('');
      } else if (!schoolEmailStep && data.requiresSchoolEmailSetup) {
        setSchoolEmailSetup(true);
        setOtp('');
      } else {
        window.location.assign(nextPath ?? '/');
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Verification failed');
    } finally {
      setLoading(false);
    }
  };

  const handleSchoolEmailSetup = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    setSuccessMsg('');
    try {
      const res = await fetch('/api/v1/auth/school-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ schoolEmail }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.message || 'Could not send a code to that address');
      setSchoolEmailSetup(false);
      setSchoolEmailStep(true);
      setOtp('');
      setSuccessMsg(`A school webmail code was sent to ${schoolEmail}.`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not send a code to that address');
    } finally {
      setLoading(false);
    }
  };

  const handleResend = async () => {
    if (!schoolEmailStep && !email) return;
    setResending(true);
    setError('');
    setSuccessMsg('');

    try {
      const res = await fetch(
        schoolEmailStep ? '/api/v1/auth/resend-school-email' : '/api/v1/auth/resend-verification',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(schoolEmailStep ? {} : { email }),
        },
      );
      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        throw new Error(data.error || data.message || 'Failed to resend code');
      }
      setDeliveryFailed(false);
      setSchoolDeliveryFailed(false);
      setSuccessMsg(data.message || 'A new verification code has been sent.');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to resend code');
    } finally {
      setResending(false);
    }
  };

  if (checkingSession) {
    return (
      <div role="status" aria-live="polite" style={{ textAlign: 'center', padding: '2rem', color: 'var(--color-text-secondary)' }}>
        Checking your account verification status…
      </div>
    );
  }

  return (
    <>
      <div style={{ textAlign: 'center', marginBottom: '2rem' }}>
        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem', marginBottom: '1rem' }}>
          <div style={{ width: '32px', height: '32px', borderRadius: '8px', background: 'var(--color-primary-btn)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--color-primary-btn-fg)', fontFamily: 'var(--font-display)', fontStyle: 'italic', fontWeight: 700, fontSize: '1.25rem' }}>T</div>
          <span style={{ fontSize: '1.5rem', fontWeight: 800, fontFamily: 'var(--font-display)', letterSpacing: '-0.02em', color: 'var(--color-text-primary)' }}>Talora</span>
        </div>
        <h1 style={{ fontSize: '1.5rem', fontWeight: 600, color: 'var(--color-text-primary)', marginBottom: '0.5rem' }}>
          {schoolEmailSetup ? 'Add school webmail' : schoolEmailStep ? 'Verify school webmail' : 'Verify sign-in email'}
        </h1>
        <p style={{ color: 'var(--color-text-secondary)', fontSize: '0.9rem', lineHeight: 1.5 }}>
          {schoolEmailSetup ? (
            'Verify your school mailbox to unlock private class, group, and assignment information. You can also enroll with your personal email under limited access and add school webmail later.'
          ) : schoolEmailStep ? (
            schoolDeliveryFailed ? (
              'We could not send your school webmail code. Request a new code below. Private class, group, and assignment information stays unavailable until that mailbox is verified.'
            ) : (
              <>
                {resumedFromServer ? 'Welcome back. ' : ''}
                Enter the 6-digit code sent to <strong>{schoolEmail || 'your school webmail'}</strong>. This proves mailbox access only; it does not verify your student or registration numbers.
              </>
            )
          ) : deliveryFailed ? (
            <>Your account was saved, but we could not send a code to <strong>{email}</strong>. Request a new code below. You can return later by signing in.</>
          ) : (
            <>Enter the 6-digit code for <strong>{email}</strong>. If it has not arrived, request a new one below.</>
          )}
        </p>
      </div>

      {error && (
        <div role="alert" style={{ marginBottom: '1.25rem', padding: '0.875rem', background: 'var(--color-danger-bg)', color: 'var(--color-danger)', borderRadius: '8px', fontSize: '0.875rem', border: '1px solid var(--color-danger)' }}>
          {error}
        </div>
      )}

      {successMsg && (
        <div role="status" aria-live="polite" style={{ marginBottom: '1.25rem', padding: '0.875rem', background: 'var(--color-success-bg)', color: 'var(--color-success)', borderRadius: '8px', fontSize: '0.875rem', border: '1px solid var(--color-success)' }}>
          {successMsg}
        </div>
      )}

      {schoolEmailSetup ? (
        <form onSubmit={handleSchoolEmailSetup} style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          <div>
            <label htmlFor="school-email" className="label">School webmail address</label>
            <input
              id="school-email"
              name="schoolEmail"
              autoComplete="email"
              type="email"
              className="input"
              placeholder="name@students.mak.ac.ug"
              value={schoolEmail}
              onChange={event => setSchoolEmail(event.target.value)}
              required
              style={{ minHeight: '44px', fontSize: '1rem', width: '100%' }}
            />
          </div>
          <button type="submit" className="btn-primary" style={{ width: '100%', minHeight: '44px' }} disabled={loading}>
            {loading ? 'Sending code…' : 'Send verification code'}
          </button>
          <button
            type="button"
            className="btn-secondary"
            style={{ width: '100%', minHeight: '44px' }}
            onClick={() => { window.location.assign('/enroll'); }}
          >
            Continue with limited access
          </button>
        </form>
      ) : (
        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          <div>
            <label htmlFor="verification-code" className="label">
              {schoolEmailStep ? 'School webmail code' : 'Verification code'}
            </label>
            <p id="verify-otp-hint" style={{ margin: '0 0 0.5rem', fontSize: '0.8125rem', color: 'var(--color-text-secondary)' }}>
              Enter the 6-digit numeric code (for example, 123456).
            </p>
            <input
              id="verification-code"
              name="verificationCode"
              autoComplete="one-time-code"
              inputMode="numeric"
              pattern="\d{6}"
              type="text"
              className="input"
              placeholder="123456"
              aria-describedby="verify-otp-hint"
              value={otp}
              onChange={e => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
              required
              maxLength={6}
              style={{
                width: '100%',
                minHeight: '48px',
                fontSize: '1.25rem',
                letterSpacing: '0.35em',
                textAlign: 'center',
                fontFamily: 'var(--font-mono)',
              }}
            />
          </div>

          <button
            type="submit"
            className="btn-primary"
            style={{ width: '100%', minHeight: '44px', fontSize: '0.9375rem' }}
            disabled={loading || otp.trim().length < 6}
          >
            {loading ? 'Verifying…' : 'Verify and continue'}
          </button>

          {schoolEmailStep && (
            <button
              type="button"
              className="btn-secondary"
              style={{ width: '100%', minHeight: '44px' }}
              onClick={() => { window.location.assign('/enroll'); }}
            >
              Continue with limited access
            </button>
          )}

          <div style={{ textAlign: 'center', marginTop: '0.5rem' }}>
            <p style={{ fontSize: '0.875rem', color: 'var(--color-text-secondary)', marginBottom: '0.5rem' }}>
              Didn’t receive the code?{' '}
              <button
                type="button"
                onClick={handleResend}
                disabled={resending}
                style={{
                  background: 'none',
                  border: 'none',
                  color: 'var(--color-primary)',
                  fontWeight: 600,
                  cursor: resending ? 'not-allowed' : 'pointer',
                  padding: '0.25rem',
                  minHeight: '44px',
                }}
              >
                {resending ? 'Sending…' : 'Request a new code'}
              </button>
            </p>
            <p style={{ fontSize: '0.75rem', color: 'var(--color-text-secondary)', lineHeight: 1.5 }}>
              Codes expire after 15 minutes (up to 3 new codes per hour). If delivery keeps failing, continue with limited access or contact your institution administrator.
            </p>
            {!schoolEmailStep && (
              <p style={{ fontSize: '0.75rem', color: 'var(--color-text-secondary)' }}>
                Already verified? <Link href={nextPath ? `/login?next=${encodeURIComponent(nextPath)}` : '/login'} style={{ color: 'var(--color-primary)' }}>Sign in</Link>.
              </p>
            )}
          </div>
        </form>
      )}
    </>
  );
}

export default function VerifyPage() {
  return (
    <div style={{ display: 'flex', minHeight: '100dvh', alignItems: 'center', justifyContent: 'center', background: 'var(--color-bg-base)', padding: '1rem' }}>
      <div className="glass-panel" style={{ width: '100%', maxWidth: '440px', padding: 'clamp(1.25rem, 4vw, 2.5rem)' }}>
        <Suspense fallback={<div style={{ textAlign: 'center', padding: '2rem' }}>Loading…</div>}>
          <VerifyForm />
        </Suspense>
      </div>
    </div>
  );
}
