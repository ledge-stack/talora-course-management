import React from 'react';
import Link from 'next/link';
import {
  DATA_CATEGORIES,
  DATA_PROCESSORS,
  POLICY_EFFECTIVE_DATE,
  POLICY_VERSION,
  PRIVACY_CONTACT_CHANNEL,
} from '@/lib/policy';

export const metadata = {
  title: 'Privacy Notice | Talora',
  description:
    'Plain-language privacy notice, data visibility rules, retention schedule, subprocessors, and user rights for Talora.',
};

export default function PrivacyNoticePage() {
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
        id="privacy-content"
        style={{
          maxWidth: '920px',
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
            Privacy Notice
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
            Talora helps university class representatives, students, and institution administrators coordinate course offerings, study groups, coursework, and announcements. This notice explains in plain language what information Talora collects, who can see it, how long it is kept, and how to submit privacy requests.
          </p>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.625rem', alignItems: 'center' }}>
            <span className="badge badge-subtle">Policy version {POLICY_VERSION}</span>
            <span className="badge badge-subtle">Effective {POLICY_EFFECTIVE_DATE}</span>
          </div>
        </header>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '2.5rem' }}>
          <section aria-labelledby="visibility-rules-heading">
            <h2
              id="visibility-rules-heading"
              className="font-display"
              style={{
                fontSize: '1.35rem',
                color: 'var(--color-text-primary)',
                marginBottom: '0.75rem',
              }}
            >
              Visibility and verification boundaries
            </h2>
            <ul
              style={{
                maxWidth: '68ch',
                margin: 0,
                paddingLeft: '1.25rem',
                color: 'var(--color-text-secondary)',
                display: 'flex',
                flexDirection: 'column',
                gap: '0.65rem',
                lineHeight: 1.6,
              }}
            >
              <li>
                <strong style={{ color: 'var(--color-text-primary)' }}>Separate proofs:</strong> Phone verification, personal-email verification, and school-webmail verification are tracked separately. Verifying school webmail confirms mailbox access only; it does not automatically validate your student or registration numbers.
              </li>
              <li>
                <strong style={{ color: 'var(--color-text-primary)' }}>Personal-email access boundary:</strong> Students without school webmail access may register and enroll using a personal email address, but private class, group, coursework, and announcement details remain withheld until school webmail is verified against your institution’s trusted domain.
              </li>
              <li>
                <strong style={{ color: 'var(--color-text-primary)' }}>Phone number privacy:</strong> Student phone numbers are private by default. Other group members’ phone numbers are hidden; <strong style={{ color: 'var(--color-text-primary)' }}>only a group leader’s verified phone number</strong> is shown inside the group join or request context to students enrolled in the same course offering.
              </li>
              <li>
                <strong style={{ color: 'var(--color-text-primary)' }}>Roster scoping:</strong> Students only view members of their own group. Full offering rosters and exports are restricted strictly to scoped class representatives for that class and institution administrators.
              </li>
            </ul>
          </section>

          <section aria-labelledby="data-categories-heading">
            <h2
              id="data-categories-heading"
              className="font-display"
              style={{
                fontSize: '1.35rem',
                color: 'var(--color-text-primary)',
                marginBottom: '0.5rem',
              }}
            >
              Information collected, purpose, visibility, and retention
            </h2>
            <p
              style={{
                maxWidth: '68ch',
                color: 'var(--color-text-secondary)',
                fontSize: '0.9375rem',
                marginBottom: '1rem',
              }}
            >
              Each category below serves a specific academic coordination need and follows a defined retention rule.
            </p>
            <div
              tabIndex={0}
              role="region"
              aria-labelledby="data-categories-caption"
              className="policy-table-wrapper"
            >
              <table className="policy-table">
                <caption id="data-categories-caption">
                  Data categories, coordination purpose, viewer scope, and retention schedule
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Category</th>
                    <th scope="col">Examples</th>
                    <th scope="col">Purpose</th>
                    <th scope="col">Who can see it</th>
                    <th scope="col">Retention schedule</th>
                  </tr>
                </thead>
                <tbody>
                  {DATA_CATEGORIES.map((item) => (
                    <tr key={item.id}>
                      <th scope="row">{item.category}</th>
                      <td data-label="Examples">{item.examples}</td>
                      <td data-label="Purpose">{item.purpose}</td>
                      <td data-label="Who can see it">{item.visibility}</td>
                      <td data-label="Retention schedule">{item.retention}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section aria-labelledby="processors-heading">
            <h2
              id="processors-heading"
              className="font-display"
              style={{
                fontSize: '1.35rem',
                color: 'var(--color-text-primary)',
                marginBottom: '0.5rem',
              }}
            >
              Service providers (data processors)
            </h2>
            <p
              style={{
                maxWidth: '68ch',
                color: 'var(--color-text-secondary)',
                fontSize: '0.9375rem',
                marginBottom: '1rem',
              }}
            >
              Talora sends personal or institutional data only to the deployed infrastructure services listed below. No additional processor is added without updating this inventory and institutional review.
            </p>
            <div
              tabIndex={0}
              role="region"
              aria-labelledby="data-processors-caption"
              className="policy-table-wrapper"
            >
              <table className="policy-table">
                <caption id="data-processors-caption">
                  Deployed infrastructure services, data shared, and operational bounds
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Service</th>
                    <th scope="col">Role</th>
                    <th scope="col">Data processed</th>
                    <th scope="col">Trigger &amp; safeguards</th>
                  </tr>
                </thead>
                <tbody>
                  {DATA_PROCESSORS.map((proc) => (
                    <tr key={proc.id}>
                      <th scope="row">{proc.service}</th>
                      <td data-label="Role">{proc.providerRole}</td>
                      <td data-label="Data processed">{proc.dataSent}</td>
                      <td data-label="Trigger & safeguards">{proc.triggerAndBounds}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section aria-labelledby="rights-heading">
            <h2
              id="rights-heading"
              className="font-display"
              style={{
                fontSize: '1.35rem',
                color: 'var(--color-text-primary)',
                marginBottom: '0.75rem',
              }}
            >
              Your privacy rights and request handling
            </h2>
            <div
              style={{
                maxWidth: '68ch',
                color: 'var(--color-text-secondary)',
                display: 'flex',
                flexDirection: 'column',
                gap: '0.75rem',
                lineHeight: 1.65,
              }}
            >
              <p style={{ margin: 0 }}>
                <strong style={{ color: 'var(--color-text-primary)' }}>Access, correction, export, and deletion:</strong> You may ask to review the personal data held on your account, correct inaccurate identifiers or profile fields, receive an export of your account record, or request account deactivation/deletion.
              </p>
              <p style={{ margin: 0 }}>
                <strong style={{ color: 'var(--color-text-primary)' }}>Owner and contact channel:</strong> Requests are overseen by{' '}
                <strong style={{ color: 'var(--color-text-primary)' }}>{PRIVACY_CONTACT_CHANNEL}</strong>.
                Duplicate student or registration number claims are reviewed by your scoped institution administrator through the in-app claim review queue without disclosing another person’s account details.
              </p>
              <p style={{ margin: 0 }}>
                <strong style={{ color: 'var(--color-text-primary)' }}>Identity check and timeframe:</strong> Before fulfilling a manual export or deletion request, the administrator confirms requester identity using existing verified account proofs (signed-in session or verified school/personal email ownership — student numbers alone are never accepted as sufficient proof). Requests are acknowledged within 5 business days and completed within 30 calendar days, with an audit log entry recording the completed action without storing sensitive payload contents.
              </p>
              <p style={{ margin: 0 }}>
                <strong style={{ color: 'var(--color-text-primary)' }}>Conflicts with required academic records:</strong> Where institutional policy or term continuity requires keeping historical enrollment, group archive, or assignment submission records, Talora deactivates the login account, clears transient tokens and private phone contact details, and retains only the minimum academic history required by the institution.
              </p>
            </div>
          </section>

          <section aria-labelledby="consent-updates-heading">
            <h2
              id="consent-updates-heading"
              className="font-display"
              style={{
                fontSize: '1.35rem',
                color: 'var(--color-text-primary)',
                marginBottom: '0.75rem',
              }}
            >
              Consent scope and policy updates
            </h2>
            <p
              style={{
                maxWidth: '68ch',
                color: 'var(--color-text-secondary)',
                lineHeight: 1.65,
                margin: 0,
              }}
            >
              Confirming the registration notice records your acknowledgement of policy version{' '}
              <code className="font-mono" style={{ color: 'var(--color-text-primary)' }}>
                {POLICY_VERSION}
              </code>
              . Accepting these terms does not grant blanket permission to collect or share unnecessary personal data or enable external AI processing: features such as optional AI parsing of section-based spreadsheets remain disabled unless an authorized representative explicitly opts in per import. Material changes increment the policy version date and are announced prior to enforcement.
            </p>
          </section>
        </div>

        <nav
          aria-label="Policy navigation"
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
            <Link href="/terms" className="btn-secondary" style={{ minHeight: '44px' }}>
              Read Terms and Conditions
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
