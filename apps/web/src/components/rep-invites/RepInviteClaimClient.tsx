'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { AlertCircle, ArrowRight, CheckCircle2, Clock, ShieldCheck } from 'lucide-react';

interface InvitePreview {
  institutionName: string;
  classId: string;
  className: string;
  classYear: number;
  expiresAt: string;
}

interface CurrentUser {
  id: string;
  fullName: string;
  email: string;
  phoneVerified: boolean;
  schoolEmail: string | null;
  schoolEmailVerified: boolean;
  roles: Array<{ role: string; classId?: string }>;
}

interface RepInviteClaimClientProps {
  token: string;
}

type ClaimStage =
  | { kind: 'loading' }
  | { kind: 'invalid'; message: string }
  | { kind: 'ready'; preview: InvitePreview; user: CurrentUser | null }
  | { kind: 'claimed'; className: string; redirectTo: string };

export function RepInviteClaimClient({ token }: RepInviteClaimClientProps) {
  const [stage, setStage] = useState<ClaimStage>({ kind: 'loading' });
  const [submitting, setSubmitting] = useState(false);
  const [claimError, setClaimError] = useState('');

  useEffect(() => {
    let cancelled = false;

    async function loadInviteContext() {
      try {
        const [previewRes, meRes] = await Promise.all([
          fetch('/api/v1/rep-invites/preview', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ token }),
          }),
          fetch('/api/v1/me', { cache: 'no-store' }),
        ]);

        const previewPayload = await previewRes.json().catch(() => ({}));
        if (!previewRes.ok || !previewPayload?.data) {
          if (!cancelled) {
            setStage({
              kind: 'invalid',
              message:
                typeof previewPayload?.message === 'string'
                  ? previewPayload.message
                  : 'This representative invite link is invalid, expired, or has already been used.',
            });
          }
          return;
        }

        let user: CurrentUser | null = null;
        if (meRes.ok) {
          const mePayload = await meRes.json().catch(() => null);
          if (mePayload?.user) {
            user = mePayload.user as CurrentUser;
          }
        }

        if (!cancelled) {
          setStage({
            kind: 'ready',
            preview: previewPayload.data as InvitePreview,
            user,
          });
        }
      } catch {
        if (!cancelled) {
          setStage({
            kind: 'invalid',
            message: 'Unable to load invite details right now. Refresh the page or ask your administrator for a new link.',
          });
        }
      }
    }

    void loadInviteContext();
    return () => {
      cancelled = true;
    };
  }, [token]);

  const invitePath = `/invite/rep/${encodeURIComponent(token)}`;
  const loginHref = `/login?next=${encodeURIComponent(invitePath)}`;
  const registerHref = `/register?next=${encodeURIComponent(invitePath)}`;
  const verifyHref = `/verify?next=${encodeURIComponent(invitePath)}`;

  const handleClaim = async () => {
    if (stage.kind !== 'ready' || submitting) return;
    setSubmitting(true);
    setClaimError('');

    try {
      const res = await fetch('/api/v1/rep-invites/claim', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token }),
      });
      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        setClaimError(typeof data?.message === 'string' ? data.message : 'Unable to claim this invite.');
        return;
      }

      setStage({
        kind: 'claimed',
        className: typeof data?.className === 'string' ? data.className : stage.preview.className,
        redirectTo: typeof data?.redirectTo === 'string' ? data.redirectTo : '/class-rep',
      });
    } catch {
      setClaimError('A network error occurred while claiming the invite. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      style={{
        minHeight: '100dvh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 'clamp(1rem, 4vw, 2rem)',
        background: 'var(--color-bg-base)',
        fontFamily: 'var(--font-sans)',
      }}
    >
      <div
        className="glass-panel"
        style={{
          width: '100%',
          maxWidth: '500px',
          padding: 'clamp(1.25rem, 4vw, 2.25rem)',
          borderRadius: '12px',
          display: 'flex',
          flexDirection: 'column',
          gap: '1.25rem',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.75rem', flexWrap: 'wrap' }}>
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.625rem' }}>
            <div
              style={{
                width: '32px',
                height: '32px',
                borderRadius: '8px',
                background: 'var(--color-primary-btn)',
                color: 'var(--color-primary-btn-fg)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontFamily: 'var(--font-display)',
                fontStyle: 'italic',
                fontWeight: 700,
                fontSize: '1.2rem',
              }}
            >
              T
            </div>
            <span
              style={{
                fontFamily: 'var(--font-display)',
                fontStyle: 'italic',
                fontWeight: 700,
                fontSize: '1.25rem',
                color: 'var(--color-text-primary)',
                letterSpacing: '-0.02em',
              }}
            >
              Talora
            </span>
          </div>
          <span
            className="badge"
            style={{
              background: 'var(--color-info-bg)',
              color: 'var(--color-info)',
              fontFamily: 'var(--font-mono)',
              fontSize: '0.7rem',
              letterSpacing: '0.08em',
              textTransform: 'uppercase',
            }}
          >
            Class rep invite
          </span>
        </div>

        {stage.kind === 'loading' && (
          <div role="status" aria-live="polite" style={{ padding: '1.5rem 0', color: 'var(--color-text-secondary)', fontSize: '0.9375rem' }}>
            Checking representative invite details…
          </div>
        )}

        {stage.kind === 'invalid' && (
          <>
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: '0.75rem', padding: '1rem', borderRadius: '8px', background: 'var(--color-danger-bg)', border: '1px solid var(--color-danger)', color: 'var(--color-danger)' }}>
              <AlertCircle size={18} strokeWidth={1.75} aria-hidden="true" style={{ flexShrink: 0, marginTop: '2px' }} />
              <div style={{ fontSize: '0.875rem', lineHeight: 1.55 }}>
                <strong style={{ display: 'block', marginBottom: '0.25rem' }}>Invite unavailable</strong>
                {stage.message}
              </div>
            </div>
            <p style={{ margin: 0, fontSize: '0.875rem', color: 'var(--color-text-secondary)', lineHeight: 1.55 }}>
              Representative links are single-use and expire automatically. Ask your institution administrator to issue a fresh invite link for your class.
            </p>
            <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
              <Link href="/login" className="btn-primary" style={{ minHeight: '44px', flex: '1 1 160px', textAlign: 'center', justifyContent: 'center' }}>
                Go to sign in
              </Link>
              <Link href="/" className="btn-secondary" style={{ minHeight: '44px', flex: '1 1 140px', textAlign: 'center', justifyContent: 'center' }}>
                Return home
              </Link>
            </div>
          </>
        )}

        {stage.kind === 'claimed' && (
          <>
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: '0.75rem', padding: '1rem', borderRadius: '8px', background: 'var(--color-success-bg)', border: '1px solid var(--color-success)', color: 'var(--color-success)' }}>
              <CheckCircle2 size={20} strokeWidth={1.75} aria-hidden="true" style={{ flexShrink: 0, marginTop: '2px' }} />
              <div style={{ fontSize: '0.9rem', lineHeight: 1.5 }}>
                <strong style={{ display: 'block', marginBottom: '0.25rem' }}>Class Representative access active</strong>
                You now coordinate <strong>{stage.className}</strong>. Permissions are limited strictly to this class.
              </div>
            </div>
            <Link href={stage.redirectTo} className="btn-primary" style={{ minHeight: '44px', justifyContent: 'center', gap: '0.5rem' }}>
              Open Class Rep Hub
              <ArrowRight size={16} strokeWidth={1.75} aria-hidden="true" />
            </Link>
          </>
        )}

        {stage.kind === 'ready' && (() => {
          const { preview, user } = stage;
          const alreadyRepForClass = Boolean(
            user?.roles.some((r) => r.role === 'CLASS_REPRESENTATIVE' && r.classId === preview.classId),
          );
          const needsVerification = Boolean(user && (!user.phoneVerified || !user.schoolEmailVerified));

          return (
            <>
              <div>
                <p style={{ margin: '0 0 0.35rem', fontFamily: 'var(--font-mono)', fontSize: '0.72rem', letterSpacing: '0.08em', textTransform: 'uppercase', color: 'var(--color-text-muted)' }}>
                  {preview.institutionName}
                </p>
                <h1 style={{ margin: 0, fontFamily: 'var(--font-display)', fontStyle: 'italic', fontWeight: 700, fontSize: '1.625rem', lineHeight: 1.2, color: 'var(--color-text-primary)' }}>
                  {preview.className}
                </h1>
                <div style={{ marginTop: '0.625rem', display: 'flex', alignItems: 'center', gap: '0.35rem 0.875rem', flexWrap: 'wrap', fontFamily: 'var(--font-mono)', fontSize: '0.75rem', color: 'var(--color-text-secondary)' }}>
                  <span>Cohort {preview.classYear}</span>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                    <Clock size={13} strokeWidth={1.75} aria-hidden="true" />
                    Expires {new Date(preview.expiresAt).toLocaleString()}
                  </span>
                </div>
              </div>

              <div style={{ padding: '0.875rem 1rem', borderRadius: '8px', background: 'var(--color-bg-surface-hover)', border: '1px solid var(--border-subtle)', fontSize: '0.84rem', color: 'var(--color-text-secondary)', lineHeight: 1.55 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: 'var(--color-text-primary)', fontWeight: 600, marginBottom: '0.25rem' }}>
                  <ShieldCheck size={16} strokeWidth={1.75} aria-hidden="true" style={{ color: 'var(--color-info)' }} />
                  Class-isolated permission scope
                </div>
                Accepting grants the <strong>Class Representative</strong> role strictly for{' '}
                <strong>{preview.className}</strong>. Other courses and classes stay isolated.
              </div>

              {claimError && (
                <div role="alert" style={{ padding: '0.875rem 1rem', borderRadius: '8px', background: 'var(--color-danger-bg)', border: '1px solid var(--color-danger)', color: 'var(--color-danger)', fontSize: '0.875rem', lineHeight: 1.5 }}>
                  {claimError}
                </div>
              )}

              {!user && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                  <p style={{ margin: 0, fontSize: '0.875rem', color: 'var(--color-text-secondary)', lineHeight: 1.5 }}>
                    Sign in with your verified student account — or register as a student first — to accept this representative role.
                  </p>
                  <Link href={loginHref} className="btn-primary" style={{ minHeight: '44px', justifyContent: 'center' }}>
                    Sign in to accept
                  </Link>
                  <Link href={registerHref} className="btn-secondary" style={{ minHeight: '44px', justifyContent: 'center' }}>
                    Create student account
                  </Link>
                </div>
              )}

              {user && alreadyRepForClass && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                  <div style={{ padding: '0.875rem 1rem', borderRadius: '8px', background: 'var(--color-info-bg)', border: '1px solid var(--color-info)', color: 'var(--color-text-primary)', fontSize: '0.875rem', lineHeight: 1.5 }}>
                    You already hold the Class Representative role for <strong>{preview.className}</strong>. This invite link remains unused.
                  </div>
                  <Link href="/class-rep" className="btn-primary" style={{ minHeight: '44px', justifyContent: 'center' }}>
                    Open Class Rep Hub
                  </Link>
                </div>
              )}

              {user && !alreadyRepForClass && needsVerification && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.875rem' }}>
                  <div style={{ padding: '0.875rem 1rem', borderRadius: '8px', background: 'var(--color-warning-bg)', border: '1px solid var(--color-warning)', color: 'var(--color-text-primary)', fontSize: '0.875rem', lineHeight: 1.55 }}>
                    <strong style={{ display: 'block', marginBottom: '0.35rem' }}>Verification needed before claiming</strong>
                    Your invite link has <strong>not</strong> been used yet. Complete the required verification checks below for{' '}
                    <strong>{user.fullName}</strong>:
                    <ul style={{ margin: '0.5rem 0 0', paddingLeft: '1.25rem' }}>
                      <li>Phone verification: {user.phoneVerified ? 'Verified' : 'Required'}</li>
                      <li>School webmail verification: {user.schoolEmailVerified ? 'Verified' : 'Required'}</li>
                    </ul>
                  </div>
                  {!user.schoolEmailVerified && (
                    <Link href={verifyHref} className="btn-primary" style={{ minHeight: '44px', justifyContent: 'center' }}>
                      Verify school webmail
                    </Link>
                  )}
                  <Link href="/profile" className="btn-secondary" style={{ minHeight: '44px', justifyContent: 'center' }}>
                    Open account profile
                  </Link>
                </div>
              )}

              {user && !alreadyRepForClass && !needsVerification && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.875rem' }}>
                  <div style={{ fontSize: '0.84rem', color: 'var(--color-text-secondary)' }}>
                    Signed in as <strong style={{ color: 'var(--color-text-primary)' }}>{user.fullName}</strong> ({user.email})
                  </div>
                  <button
                    type="button"
                    className="btn-primary"
                    onClick={handleClaim}
                    disabled={submitting}
                    style={{ minHeight: '44px', width: '100%', justifyContent: 'center' }}
                  >
                    {submitting ? 'Activating role…' : 'Accept Class Representative role'}
                  </button>
                </div>
              )}
            </>
          );
        })()}
      </div>
    </div>
  );
}
