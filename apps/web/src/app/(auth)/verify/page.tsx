'use client';

import React, { useState, useEffect, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';

function VerifyForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const email = searchParams.get('email') || '';
  const [deliveryFailed, setDeliveryFailed] = useState(searchParams.get('delivery') === 'failed');
  const [schoolDeliveryFailed, setSchoolDeliveryFailed] = useState(searchParams.get('schoolDelivery') === 'failed');

  const [otp, setOtp] = useState('');
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [loading, setLoading] = useState(false);
  const [resending, setResending] = useState(false);
  const [schoolEmailStep, setSchoolEmailStep] = useState(false);
  const [schoolEmailSetup, setSchoolEmailSetup] = useState(false);
  const [schoolEmail, setSchoolEmail] = useState('');

  useEffect(() => {
    if (!email) {
      router.push('/login');
    }
  }, [email, router]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');

    try {
      const res = await fetch(schoolEmailStep ? '/api/v1/auth/verify-school-email' : '/api/v1/auth/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(schoolEmailStep ? { otp } : { email, otp })
      });
      const data = await res.json();
      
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
        window.location.href = '/';
      }
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleSchoolEmailSetup = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    try {
      const res = await fetch('/api/v1/auth/school-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ schoolEmail }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Could not send a code to that address');
      setSchoolEmailSetup(false);
      setSchoolEmailStep(true);
      setSuccessMsg(`A school webmail code was sent to ${schoolEmail}.`);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleResend = async () => {
    if (!email) return;
    setResending(true);
    setError('');
    setSuccessMsg('');

    try {
      const res = await fetch(schoolEmailStep ? '/api/v1/auth/resend-school-email' : '/api/v1/auth/resend-verification', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(schoolEmailStep ? {} : { email })
      });
      const data = await res.json();
      
      if (!res.ok) {
        throw new Error(data.error || 'Failed to resend code');
      }
      setDeliveryFailed(false);
      setSchoolDeliveryFailed(false);
      setSuccessMsg(data.message || 'A new verification code has been sent.');
    } catch (err: any) {
      setError(err.message);
    } finally {
      setResending(false);
    }
  };

  return (
    <>
      <div style={{ textAlign: 'center', marginBottom: '2.5rem' }}>
        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem', marginBottom: '1rem' }}>
          <div style={{ width: '32px', height: '32px', borderRadius: '8px', background: 'var(--color-primary)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'white', fontWeight: 800, fontSize: '1.25rem' }}>T</div>
          <span style={{ fontSize: '1.5rem', fontWeight: 800, fontFamily: 'var(--font-display)', letterSpacing: '-0.02em', color: 'var(--color-text-primary)' }}>Talora</span>
        </div>
        <h1 style={{ fontSize: '1.5rem', fontWeight: 600, color: 'var(--color-text-primary)', marginBottom: '0.5rem' }}>{schoolEmailSetup ? 'Add school webmail' : schoolEmailStep ? 'Verify school webmail' : 'Verify email'}</h1>
        <p style={{ color: 'var(--color-text-secondary)', fontSize: '0.875rem' }}>
          {schoolEmailSetup
            ? 'Verify your school mailbox to unlock private class, group, and assignment information. You can continue with limited access and add it later.'
            : schoolEmailStep
            ? schoolDeliveryFailed
              ? 'We could not send your school webmail code. Request a new code below. Private class, group, and assignment information stays unavailable until that mailbox is verified.'
              : 'Enter the code sent to your school webmail. This unlocks private class, group, and assignment information; it does not verify your student or registration numbers.'
            : deliveryFailed
            ? <>Your account was saved, but we could not send a code to <strong>{email}</strong>. Request a new code below. You can return later by signing in.</>
            : <>Enter the 6-digit code for <strong>{email}</strong>. If it has not arrived, request a new one below.</>}
        </p>
      </div>

      {error && (
        <div role="alert" style={{ marginBottom: '1.5rem', padding: '0.875rem', background: 'var(--color-danger-bg)', color: 'var(--color-danger)', borderRadius: 'var(--radius-md)', fontSize: '0.875rem', border: '1px solid rgba(239, 68, 68, 0.2)' }}>
          {error}
        </div>
      )}

      {successMsg && (
        <div role="status" style={{ marginBottom: '1.5rem', padding: '0.875rem', background: 'rgba(16, 185, 129, 0.1)', color: 'var(--color-success)', borderRadius: 'var(--radius-md)', fontSize: '0.875rem', border: '1px solid rgba(16, 185, 129, 0.2)' }}>
          {successMsg}
        </div>
      )}

      {schoolEmailSetup ? <form onSubmit={handleSchoolEmailSetup} style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
        <div>
          <label htmlFor="school-email" className="label">School webmail address</label>
          <input id="school-email" name="schoolEmail" autoComplete="email" type="email" className="input" placeholder="name@students.mak.ac.ug" value={schoolEmail} onChange={event => setSchoolEmail(event.target.value)} required />
        </div>
        <button type="submit" className="btn-primary" style={{ width: '100%', padding: '0.75rem' }} disabled={loading}>{loading ? 'Sending code…' : 'Send verification code'}</button>
        <button type="button" className="btn-secondary" style={{ width: '100%', padding: '0.75rem' }} onClick={() => { window.location.href = '/'; }}>Continue with limited access</button>
      </form> : <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
        <div>
          <label htmlFor="verification-code" className="label">{schoolEmailStep ? 'School webmail code' : 'Verification code'}</label>
          <input 
            id="verification-code"
            name="verificationCode"
            autoComplete="one-time-code"
            inputMode="numeric"
            type="text" 
            className="input" 
            placeholder="e.g. 123456"
            value={otp} 
            onChange={e => setOtp(e.target.value)} 
            required 
            maxLength={6}
            style={{ fontSize: '1.25rem', letterSpacing: '2px', textAlign: 'center' }}
          />
        </div>

        <button 
          type="submit" 
          className="btn-primary" 
          style={{ width: '100%', marginTop: '0.5rem', padding: '0.75rem', fontSize: '0.9375rem' }}
          disabled={loading || otp.length < 6}
        >
          {loading ? 'Verifying...' : 'Verify and Continue'}
        </button>

        <div style={{ textAlign: 'center', marginTop: '1rem' }}>
          <p style={{ fontSize: '0.875rem', color: 'var(--color-text-secondary)' }}>
            Didn't receive the code?{' '}
            <button 
              type="button" 
              onClick={handleResend}
              disabled={resending}
              style={{ background: 'none', border: 'none', color: 'var(--color-primary)', fontWeight: 500, cursor: resending ? 'not-allowed' : 'pointer', padding: 0 }}
            >
              {resending ? 'Sending...' : 'Request a new code'}
            </button>
          </p>
          <p style={{ fontSize: '0.75rem', color: 'var(--color-text-secondary)' }}>Codes expire after 15 minutes. You can request up to 3 new codes per hour. If delivery keeps failing, contact your institution administrator.</p>
          {!schoolEmailStep && <p style={{ fontSize: '0.75rem', color: 'var(--color-text-secondary)' }}>Already verified? <Link href="/login" style={{ color: 'var(--color-primary)' }}>Sign in</Link>.</p>}
        </div>
      </form>}
    </>
  );
}

export default function VerifyPage() {
  return (
    <div style={{ display: 'flex', minHeight: '100vh', alignItems: 'center', justifyContent: 'center', background: 'var(--color-bg-base)', padding: '1rem' }}>
      <div className="glass-panel" style={{ width: '100%', maxWidth: '440px', padding: '2.5rem' }}>
        <Suspense fallback={<div style={{ textAlign: 'center', padding: '2rem' }}>Loading...</div>}>
          <VerifyForm />
        </Suspense>
      </div>
    </div>
  );
}
