'use client';

import React, { useEffect, useId, useRef, useState } from 'react';
import Link from 'next/link';
import { Check, Copy, ExternalLink, Share2 } from 'lucide-react';

interface ClassEnrollmentLinkCardProps {
  classId: string;
  className: string;
}

export function ClassEnrollmentLinkCard({ classId, className }: ClassEnrollmentLinkCardProps) {
  const enrollPath = `/enroll?class=${encodeURIComponent(classId)}`;
  const [origin, setOrigin] = useState('');
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>('idle');
  const [copyAnnouncement, setCopyAnnouncement] = useState('');
  const copyTimerRef = useRef<number | null>(null);
  const lastAnnouncementRef = useRef('');
  const urlInputId = useId();

  useEffect(() => {
    setOrigin(window.location.origin);
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const enrollUrl = origin ? `${origin}${enrollPath}` : enrollPath;

  const handleCopy = async () => {
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
    }

    let ok = false;
    try {
      await navigator.clipboard.writeText(enrollUrl);
      ok = true;
    } catch {
      ok = false;
    }

    let message = ok ? 'Copied' : 'Copy failed';
    if (message === lastAnnouncementRef.current) {
      message += '\u00A0';
    }
    lastAnnouncementRef.current = message;

    setCopyState(ok ? 'copied' : 'failed');
    setCopyAnnouncement('');
    window.requestAnimationFrame(() => setCopyAnnouncement(message));

    copyTimerRef.current = window.setTimeout(() => {
      setCopyState('idle');
      setCopyAnnouncement('');
    }, 2500);
  };

  return (
    <section
      className="study-panel"
      aria-labelledby="class-enroll-link-heading"
      style={{ display: 'flex', flexDirection: 'column', gap: '0.875rem', padding: '1.25rem' }}
    >
      <div>
        <div
          className="eyebrow"
          style={{ marginBottom: '0.25rem', display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}
        >
          <Share2 size={14} strokeWidth={1.75} aria-hidden="true" style={{ color: 'var(--color-info)' }} />
          Student enrollment link
        </div>
        <h2
          id="class-enroll-link-heading"
          style={{
            margin: 0,
            fontFamily: 'var(--font-display)',
            fontStyle: 'italic',
            fontWeight: 700,
            fontSize: '1.25rem',
            color: 'var(--color-text-primary)',
          }}
        >
          Share {className} courses
        </h2>
        <p style={{ margin: '0.25rem 0 0', fontSize: '0.85rem', color: 'var(--color-text-secondary)' }}>
          Share this direct link in your class group chat so students see only {className} offerings right after signing in.
        </p>
      </div>

      <div style={{ display: 'flex', gap: '0.625rem', alignItems: 'center', flexWrap: 'wrap' }}>
        <input
          id={urlInputId}
          type="text"
          readOnly
          aria-label={`Class enrollment share link for ${className}`}
          value={enrollUrl}
          className="input"
          onFocus={(e) => e.currentTarget.select()}
          style={{
            flex: '1 1 260px',
            minWidth: 0,
            minHeight: '44px',
            fontFamily: 'var(--font-mono)',
            fontSize: '0.8125rem',
          }}
        />
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
          <button
            type="button"
            className="btn-primary"
            onClick={handleCopy}
            data-copied={copyState === 'copied' ? '' : undefined}
            data-failed={copyState === 'failed' ? '' : undefined}
            style={{ minHeight: '44px', gap: '0.45rem' }}
          >
            {copyState === 'copied' ? (
              <Check size={16} strokeWidth={1.75} aria-hidden="true" />
            ) : (
              <Copy size={16} strokeWidth={1.75} aria-hidden="true" />
            )}
            Copy link
          </button>
          <Link href={enrollPath} className="btn-secondary" style={{ minHeight: '44px', gap: '0.4rem' }}>
            <ExternalLink size={15} strokeWidth={1.75} aria-hidden="true" />
            Preview link
          </Link>
          <span
            role="status"
            style={{
              fontSize: '0.78rem',
              fontFamily: 'var(--font-mono)',
              color: copyState === 'failed' ? 'var(--color-danger)' : 'var(--color-success)',
              opacity: copyAnnouncement ? 1 : 0,
              transition: 'opacity 0.15s ease',
              minWidth: '4.25rem',
            }}
          >
            {copyAnnouncement}
          </span>
        </span>
      </div>
    </section>
  );
}
