import React from 'react';
import Link from 'next/link';
import {
  POLICY_EFFECTIVE_DATE,
  POLICY_VERSION,
  PRIVACY_CONTACT_CHANNEL,
} from '@/lib/policy';

export const metadata = {
  title: 'Terms and Conditions | Talora',
  description:
    'Platform terms of use, student contact privacy boundaries, and academic continuity rules for Talora.',
};

export default function TermsPage() {
  return (
    <div
      style={{
        minHeight: '100dvh',
        backgroundColor: 'var(--color-bg-base)',
        color: 'var(--color-text-primary)',
        padding: 'clamp(1.25rem, 4vw, 3rem) clamp(1rem, 3vw, 2rem)',
      }}
    >
      <main
        id="terms-content"
        style={{
          maxWidth: '780px',
          margin: '0 auto',
          backgroundColor: 'var(--color-bg-surface)',
          border: '1px solid var(--border-subtle)',
          borderRadius: '12px',
          padding: 'clamp(1.5rem, 4vw, 3rem)',
        }}
      >
        <header
          style={{
            paddingBottom: '1.5rem',
            borderBottom: '1px solid var(--border-rule)',
            marginBottom: '2rem',
          }}
        >
          <h1
            className="font-display"
            style={{
              fontSize: 'clamp(1.85rem, 3.5vw, 2.35rem)',
              fontWeight: 700,
              color: 'var(--color-text-primary)',
              marginBottom: '0.75rem',
            }}
          >
            Terms and Conditions
          </h1>
          <p
            style={{
              maxWidth: '68ch',
              color: 'var(--color-text-secondary)',
              fontSize: '0.95rem',
              lineHeight: 1.65,
              margin: '0 0 1rem',
            }}
          >
            These terms govern your use of Talora alongside our{' '}
            <Link
              href="/privacy"
              style={{ color: 'var(--color-primary)', textDecoration: 'underline' }}
            >
              Privacy Notice
            </Link>
            . Accepting them enables participation in institution-managed course coordination without granting blanket permission to collect or share unrelated personal information.
          </p>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.625rem', alignItems: 'center' }}>
            <span className="badge badge-subtle">Policy version {POLICY_VERSION}</span>
            <span className="badge badge-subtle">Effective {POLICY_EFFECTIVE_DATE}</span>
          </div>
        </header>

        <div
          style={{
            maxWidth: '68ch',
            color: 'var(--color-text-secondary)',
            display: 'flex',
            flexDirection: 'column',
            gap: '1.75rem',
            lineHeight: 1.65,
          }}
        >
          <section aria-labelledby="terms-intro">
            <h2 id="terms-intro" className="font-display" style={{ fontSize: '1.2rem', color: 'var(--color-text-primary)', marginBottom: '0.5rem' }}>
              Purpose and scope
            </h2>
            <p style={{ margin: 0 }}>
              Talora is an academic coordination workspace for class representatives, students, and institution administrators. You agree to use the service solely for legitimate coursework, enrollment, group coordination, and class administration within your institution.
            </p>
          </section>

          <section aria-labelledby="terms-privacy">
            <h2 id="terms-privacy" className="font-display" style={{ fontSize: '1.2rem', color: 'var(--color-text-primary)', marginBottom: '0.5rem' }}>
              Data usage, contact privacy, and access limits
            </h2>
            <p style={{ margin: 0 }}>
              Talora collects your name, email addresses, student/registration numbers, and phone number strictly for academic coordination and account security as detailed in the{' '}
              <Link href="/privacy" style={{ color: 'var(--color-primary)', textDecoration: 'underline' }}>
                Privacy Notice
              </Link>
              . Students’ phone numbers stay private by default; only a group leader’s verified phone number is shown in the group join or request context to students enrolled in that same offering. Students registering with personal email may enroll in offerings, while private class, group, and assignment content stays restricted until school webmail is verified.
            </p>
          </section>

          <section aria-labelledby="terms-integrity">
            <h2 id="terms-integrity" className="font-display" style={{ fontSize: '1.2rem', color: 'var(--color-text-primary)', marginBottom: '0.5rem' }}>
              Academic integrity and acceptable use
            </h2>
            <p style={{ margin: 0 }}>
              Submissions, materials, and issue reports uploaded through Talora must respect your institution’s academic-integrity rules and copyright requirements. Submitting false student or registration identifiers, attempting unauthorized access to other classes or offerings, harassment, spam, or uploading malicious files is prohibited and may lead to account suspension.
            </p>
          </section>

          <section aria-labelledby="terms-security">
            <h2 id="terms-security" className="font-display" style={{ fontSize: '1.2rem', color: 'var(--color-text-primary)', marginBottom: '0.5rem' }}>
              Account credentials and separate proofs
            </h2>
            <p style={{ margin: 0 }}>
              You are responsible for keeping your password and verification codes confidential. Student and registration numbers are roster identifiers rather than login credentials or secret recovery keys; email and phone verification confirm mailbox or device control only.
            </p>
          </section>

          <section aria-labelledby="terms-continuity">
            <h2 id="terms-continuity" className="font-display" style={{ fontSize: '1.2rem', color: 'var(--color-text-primary)', marginBottom: '0.5rem' }}>
              Academic continuity and data retention
            </h2>
            <p style={{ margin: 0 }}>
              To preserve accurate institutional academic records, past course offerings, enrollments, coursework submissions, and archived study groups (including their non-reused offering-scoped numbers) remain preserved after a term concludes rather than being silently deleted. Transient security artifacts (such as expired OTP codes, rate-limit buckets, revoked sessions, and older read notifications) are purged automatically on the schedule published in our{' '}
              <Link href="/privacy" style={{ color: 'var(--color-primary)', textDecoration: 'underline' }}>
                Privacy Notice
              </Link>
              .
            </p>
          </section>

          <section aria-labelledby="terms-moderation">
            <h2 id="terms-moderation" className="font-display" style={{ fontSize: '1.2rem', color: 'var(--color-text-primary)', marginBottom: '0.5rem' }}>
              Moderation, policy updates, and contact
            </h2>
            <p style={{ margin: 0 }}>
              Institution administrators and scoped class representatives may moderate uploaded materials, resolve duplicate identifier claims, or adjust enrollments and groups within institutional rules. Questions, privacy requests, or dispute escalations may be directed to{' '}
              <strong style={{ color: 'var(--color-text-primary)' }}>{PRIVACY_CONTACT_CHANNEL}</strong>.
            </p>
          </section>

          <section aria-labelledby="terms-liability">
            <h2 id="terms-liability" className="font-display" style={{ fontSize: '1.2rem', color: 'var(--color-text-primary)', marginBottom: '0.5rem' }}>
              Service availability
            </h2>
            <p style={{ margin: 0 }}>
              Talora is operated on a reasonable-efforts basis to support class coordination alongside institutional communication channels. Always verify official university deadlines through your department as well as Talora notifications.
            </p>
          </section>
        </div>

        <nav
          aria-label="Terms navigation"
          style={{
            marginTop: '2.5rem',
            paddingTop: '1.5rem',
            borderTop: '1px solid var(--border-rule)',
            display: 'flex',
            flexWrap: 'wrap',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '0.75rem',
          }}
        >
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.75rem' }}>
            <Link href="/privacy" className="btn-secondary" style={{ minHeight: '44px' }}>
              Read Privacy Notice
            </Link>
            <Link href="/register" className="btn-secondary" style={{ minHeight: '44px' }}>
              Create Account
            </Link>
          </div>
          <Link href="/" className="btn-primary" style={{ minHeight: '44px' }}>
            Return to Dashboard
          </Link>
        </nav>
      </main>
    </div>
  );
}
