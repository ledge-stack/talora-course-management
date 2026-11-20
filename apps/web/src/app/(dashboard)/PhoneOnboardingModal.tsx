'use client';

import React, { useState, useEffect, useRef } from 'react';
import PhoneInput from 'react-phone-number-input';
import flags from 'react-phone-number-input/flags';
import 'react-phone-number-input/style.css';
import { auth } from '@/lib/firebase';
import { RecaptchaVerifier, signInWithPhoneNumber, ConfirmationResult } from 'firebase/auth';
import { PHONE_CODE_COOLDOWN_MS, phoneConfirmError, phoneSendError, secondsUntilPhoneResend } from '@/lib/phone-code';
import { useWebOtp } from '@/lib/use-web-otp';

export default function PhoneOnboardingModal({ userId, initialPhoneNumber, termsAlreadyAccepted }: {
  userId: string;
  initialPhoneNumber: string;
  termsAlreadyAccepted: boolean;
}) {
  const [phoneNumber, setPhoneNumber] = useState(initialPhoneNumber);
  const [acceptedTerms, setAcceptedTerms] = useState(termsAlreadyAccepted);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  
  const [otpSent, setOtpSent] = useState(false);
  const [otpCode, setOtpCode] = useState('');
  const [confirmationResult, setConfirmationResult] = useState<ConfirmationResult | null>(null);
  const [phoneConfirmed, setPhoneConfirmed] = useState(false);
  const verifierRef = useRef<RecaptchaVerifier | null>(null);
  const [resendAvailableAt, setResendAvailableAt] = useState(0);
  const [resendSeconds, setResendSeconds] = useState(0);

  useEffect(() => {
    return () => {
      try { verifierRef.current?.clear(); } catch { /* A failed challenge may already be cleared. */ }
      verifierRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!resendAvailableAt) return;
    const tick = () => setResendSeconds(secondsUntilPhoneResend(resendAvailableAt));
    tick();
    const timer = window.setInterval(tick, 1_000);
    return () => window.clearInterval(timer);
  }, [resendAvailableAt]);

  const requestPhoneCode = async () => {
    setLoading(true);
    setError('');
    try {
      const verifier = verifierRef.current ?? new RecaptchaVerifier(auth, 'recaptcha-container', { size: 'invisible' });
      verifierRef.current = verifier;
      const result = await signInWithPhoneNumber(auth, phoneNumber, verifier);
      setConfirmationResult(result);
      setOtpCode('');
      setOtpSent(true);
      setResendAvailableAt(Date.now() + PHONE_CODE_COOLDOWN_MS);
    } catch (error: unknown) {
      try { verifierRef.current?.clear(); } catch { /* The provider may have cleared it. */ }
      verifierRef.current = null;
      setError(phoneSendError(error));
    } finally {
      setLoading(false);
    }
  };

  const { abort: abortWebOtp } = useWebOtp(otpSent && !phoneConfirmed, code => setOtpCode(code.replace(/\D/g, '').slice(0, 6)));

  const handleSendOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!phoneNumber) {
      setError('Please provide a valid phone number.');
      return;
    }
    if (!acceptedTerms) {
      setError('You must accept the Terms and Conditions to continue.');
      return;
    }
    setLoading(true);
    try {
      await auth.authStateReady();
      const verifiedUser = auth.currentUser;
      if (verifiedUser?.phoneNumber === phoneNumber) {
        await verifiedUser.getIdToken(true);
        setPhoneConfirmed(true);
        setError('');
        setOtpSent(true);
        return;
      }
    } catch {
      // Fall back to fresh SMS verification if existing Firebase state cannot be refreshed.
    } finally {
      setLoading(false);
    }

    const waitSeconds = secondsUntilPhoneResend(resendAvailableAt);
    if (waitSeconds > 0) {
      setError(`Wait ${waitSeconds}s before requesting another phone code.`);
      return;
    }
    setPhoneConfirmed(false);

    await requestPhoneCode();
  };

  const handleResendOtp = async () => {
    if (loading || phoneConfirmed || secondsUntilPhoneResend(resendAvailableAt) > 0) return;
    abortWebOtp();
    await requestPhoneCode();
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if ((!otpCode || !confirmationResult) && !phoneConfirmed) return;

    abortWebOtp();
    setLoading(true);
    setError('');
    let confirmed = phoneConfirmed;

    try {
      const verifiedUser = phoneConfirmed ? auth.currentUser : (await confirmationResult!.confirm(otpCode)).user;
      if (!verifiedUser || verifiedUser.phoneNumber !== phoneNumber) {
        setPhoneConfirmed(false);
        throw new Error('PHONE_VERIFICATION_EXPIRED');
      }
      setPhoneConfirmed(true);
      confirmed = true;
      const firebaseIdToken = await verifiedUser.getIdToken();

      const res = await fetch(`/api/v1/users/${userId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phoneNumber, acceptedTerms, firebaseIdToken }) 
      });
      
      const data = await res.json();
      
      if (!res.ok) {
        throw new Error(data.message || data.error || 'Failed to update profile');
      }

      window.location.reload();
    } catch (err: unknown) {
      setError(err instanceof Error && err.message === 'PHONE_VERIFICATION_EXPIRED'
        ? 'Phone verification expired. Go back and request a new code.'
        : confirmed
        ? 'Your number was verified, but we could not save it. Retry below.'
        : phoneConfirmError(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="modal-content" style={{ background: 'var(--color-bg-surface)', padding: 'clamp(1.25rem, 4vw, 2rem)', borderRadius: '16px', maxWidth: '450px', width: '100%', boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.5)' }}>
      <div id="recaptcha-container"></div>
      <div style={{ textAlign: 'center', marginBottom: '2rem' }}>
          <div style={{ width: '48px', height: '48px', background: 'var(--color-primary-transparent)', color: 'var(--color-primary)', borderRadius: '12px', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 1rem auto' }}>
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"/></svg>
          </div>
          <h1 style={{ fontFamily: 'var(--font-display)', fontStyle: 'italic', fontSize: '1.5rem', fontWeight: 700, color: 'var(--color-text-primary)', margin: 0 }}>One more step</h1>
          <p style={{ color: 'var(--color-text-secondary)', marginTop: '0.5rem', fontSize: '0.9375rem', lineHeight: 1.5 }}>{otpSent ? 'Enter the verification code sent to your phone.' : 'Verify a phone number to continue. This confirms access to your phone number only, separately from school email and student identifiers.'}</p>
        </div>

        {error && (
          <div role="alert" style={{ padding: '0.75rem', background: 'var(--color-danger-bg)', color: 'var(--color-danger)', borderRadius: '8px', fontSize: '0.875rem', marginBottom: '1.5rem', textAlign: 'center', border: '1px solid var(--color-danger)' }}>
            {error}
          </div>
        )}

        {!otpSent ? (
          <form onSubmit={handleSendOtp} style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
            <div>
              <label htmlFor="phone-onboarding-number" style={{ display: 'block', fontSize: '0.875rem', marginBottom: '0.5rem', color: 'var(--color-text-secondary)', fontWeight: 500 }}>Phone number</label>
              <PhoneInput
                flags={flags}
                id="phone-onboarding-number"
                international
                defaultCountry="UG"
                className="input phone-input"
                value={phoneNumber}
                onChange={(value) => setPhoneNumber(value || '')}
                style={{ 
                  '--PhoneInputCountryFlag-height': '16px',
                  '--PhoneInput-color--focus': 'var(--color-primary)',
                  minHeight: '44px',
                  fontSize: '1rem'
                } as any}
              />
            </div>

            {!termsAlreadyAccepted && <label style={{ display: 'flex', alignItems: 'flex-start', gap: '0.75rem', cursor: 'pointer', minHeight: '44px', padding: '1rem', background: 'rgba(255,255,255,0.03)', borderRadius: '8px', border: '1px solid var(--border-subtle)' }}>
              <input
                type="checkbox" 
                required
                checked={acceptedTerms}
                onChange={(e) => setAcceptedTerms(e.target.checked)}
                style={{ marginTop: '0.2rem', width: '20px', height: '20px', accentColor: 'var(--color-primary)', flexShrink: 0 }}
              />
              <span style={{ fontSize: '0.875rem', color: 'var(--color-text-secondary)', lineHeight: 1.5 }}>
                I agree to the <a href="/terms" target="_blank" rel="noopener noreferrer" style={{ color: 'var(--color-primary)', textDecoration: 'underline' }}>Terms and Conditions</a> and acknowledge the <a href="/privacy" target="_blank" rel="noopener noreferrer" style={{ color: 'var(--color-primary)', textDecoration: 'underline' }}>Privacy Notice</a> for academic coordination.
              </span>
            </label>}

            <button type="submit" className="btn-primary" style={{ width: '100%', minHeight: '44px', marginTop: '0.5rem', padding: '0.75rem', fontSize: '1rem' }} disabled={loading}>
              {loading ? 'Sending code…' : phoneConfirmed ? 'Continue with verified phone' : 'Send verification code'}
            </button>
          </form>
        ) : (
          <form onSubmit={handleVerifyOtp} style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
            {phoneConfirmed ? <p style={{ margin: 0, color: 'var(--color-text-secondary)' }}>Your phone number is verified. Save it without another SMS code.</p> : <div>
              <label htmlFor="phone-onboarding-code" style={{ display: 'block', fontSize: '0.875rem', marginBottom: '0.35rem', color: 'var(--color-text-secondary)', fontWeight: 500 }}>Verification code</label>
              <p id="phone-onboarding-hint" style={{ margin: '0 0 0.5rem', fontSize: '0.8125rem', color: 'var(--color-text-secondary)' }}>
                Enter the 6-digit SMS code sent to {phoneNumber}.
              </p>
              <input
                id="phone-onboarding-code"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="\d{6}"
                maxLength={6}
                aria-describedby="phone-onboarding-hint"
                className="input"
                value={otpCode}
                onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="123456"
                required
                style={{ width: '100%', minHeight: '48px', fontFamily: 'var(--font-mono)', letterSpacing: '0.35em', textAlign: 'center', fontSize: '1.25rem' }}
              />
              <div style={{ marginTop: '0.75rem', fontSize: '0.8125rem', color: 'var(--color-text-secondary)' }}>
                <button type="button" onClick={handleResendOtp} disabled={loading || resendSeconds > 0} style={{ border: 0, background: 'none', minHeight: '44px', padding: '0.25rem 0', color: 'var(--color-primary)', cursor: resendSeconds > 0 ? 'not-allowed' : 'pointer', fontWeight: 500 }}>
                  {loading ? 'Sending…' : 'Resend phone code'}
                </button>
                {resendSeconds > 0 && <span aria-live="polite"> Available in {resendSeconds}s.</span>}
                <p style={{ margin: '0.25rem 0 0', fontSize: '0.75rem', color: 'var(--color-text-muted)', lineHeight: 1.4 }}>
                  If SMS delivery keeps failing, wait for the timer to retry or contact your institution administrator.
                </p>
              </div>
            </div>}
            <button type="submit" className="btn-primary" style={{ width: '100%', minHeight: '44px', marginTop: '0.5rem', padding: '0.75rem', fontSize: '1rem' }} disabled={loading}>
              {loading ? 'Working…' : phoneConfirmed ? 'Retry saving number' : 'Verify and save'}
            </button>
            <button type="button" onClick={() => { setOtpSent(false); setOtpCode(''); }} className="btn-secondary" style={{ width: '100%', minHeight: '44px' }} disabled={loading}>
              Back
            </button>
          </form>
        )}
      </div>
  );
}
