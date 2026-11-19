'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';

interface SubmissionClientProps {
  assignmentId: string;
  initialSubmission: { id: string; fileUrl: string; submittedAt: string; submittedBy?: string } | null;
  hasGroup?: boolean;
  isPast?: boolean;
}

export default function SubmissionClient({
  assignmentId,
  initialSubmission,
  hasGroup = true,
  isPast = false,
}: SubmissionClientProps) {
  const router = useRouter();
  const [fileUrl, setFileUrl] = useState(initialSubmission?.fileUrl || '');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isPast) {
      setError('Submissions are closed because the deadline has passed.');
      return;
    }
    const trimmed = fileUrl.trim();
    if (!trimmed) {
      setError('Please provide an HTTPS URL to your submission.');
      return;
    }

    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== 'https:') {
        setError('Please enter a valid HTTPS URL (e.g., https://github.com/…).');
        return;
      }
    } catch {
      setError('Please enter a valid HTTPS URL (e.g., https://github.com/…).');
      return;
    }

    setIsSubmitting(true);
    setError(null);

    try {
      const res = await fetch(`/api/v1/assignments/${assignmentId}/submissions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ fileUrl: trimmed }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Failed to submit assignment');
      }

      router.refresh();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to submit assignment');
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!hasGroup) {
    return (
      <div className="ledger-panel" style={{ padding: '1.5rem', display: 'flex', flexDirection: 'column', gap: '0.75rem', alignItems: 'flex-start' }}>
        <div className="eyebrow">Your group's work</div>
        <p style={{ color: 'var(--color-text-secondary)', fontSize: '0.875rem', margin: 0 }}>
          You need to be in a group for this course before you can submit — assignments are turned in once per group, by any member.
        </p>
        <Link href="/groups" className="btn-primary">Find a group</Link>
      </div>
    );
  }

  return (
    <div className="ledger-panel" style={{ padding: '1.5rem', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', borderBottom: '1px solid var(--border-rule)', paddingBottom: '1rem', marginBottom: '0.5rem' }}>
        <div className="eyebrow">Your group's work</div>
        {initialSubmission && (
          <span className="badge badge-success">
            Submitted <span className="reg-number" style={{ color: 'inherit' }}>{initialSubmission.submittedAt}</span>
          </span>
        )}
      </div>

      {initialSubmission?.submittedBy && (
        <div style={{ fontSize: '0.8125rem', color: 'var(--color-text-muted)', marginTop: '-0.5rem' }}>
          Submitted by <span style={{ color: 'var(--color-text-secondary)', fontWeight: 500 }}>{initialSubmission.submittedBy}</span>
        </div>
      )}

      {isPast && (
        <div role="status" style={{ padding: '0.75rem', background: 'var(--color-danger-bg)', color: 'var(--color-danger)', borderRadius: '8px', fontSize: '0.875rem' }}>
          The deadline has passed. Submissions are now closed for this assignment.
        </div>
      )}

      <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
          <label htmlFor="submissionUrl" style={{ fontSize: '0.875rem', fontWeight: 500, color: 'var(--color-text-secondary)' }}>Submission link (Google Drive, GitHub, Figma, etc.)</label>
          <input
            type="url"
            id="submissionUrl"
            className="input"
            value={fileUrl}
            onChange={(e) => setFileUrl(e.target.value)}
            placeholder="https://…"
            disabled={isPast || isSubmitting}
          />
        </div>

        {error && (
          <div role="alert" style={{ padding: '0.75rem', background: 'var(--color-danger-bg)', color: 'var(--color-danger)', borderRadius: '8px', fontSize: '0.875rem' }}>
            {error}
          </div>
        )}

        {!isPast && (
          <button
            type="submit"
            className="btn-primary"
            disabled={isSubmitting || (!initialSubmission && !fileUrl.trim())}
            style={{ alignSelf: 'flex-start', marginTop: '0.5rem' }}
          >
            {isSubmitting ? 'Submitting…' : initialSubmission ? 'Update submission' : 'Turn in for your group'}
          </button>
        )}
      </form>
    </div>
  );
}
