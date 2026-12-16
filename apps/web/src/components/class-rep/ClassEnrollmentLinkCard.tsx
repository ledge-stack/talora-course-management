'use client';

import React, { useEffect, useId, useRef, useState } from 'react';
import Link from 'next/link';
import { Check, Copy, ExternalLink, Share2 } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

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
    <Card aria-labelledby="class-enroll-link-heading">
      <CardContent className="flex flex-col gap-3.5 p-4 sm:p-5">
        <div>
          <div className="eyebrow mb-1 inline-flex items-center gap-1.5">
            <Share2 size={14} strokeWidth={1.75} aria-hidden="true" className="text-info" />
            Student enrollment link
          </div>
          <h2
            id="class-enroll-link-heading"
            className="m-0 font-bold text-xl text-text-primary"
          >
            Share {className} courses
          </h2>
          <p className="mt-1 mb-0 text-[0.85rem] text-text-secondary">
            Share this direct link in your class group chat so students see only {className} offerings right after signing in.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Input
            id={urlInputId}
            type="text"
            readOnly
            aria-label={`Class enrollment share link for ${className}`}
            value={enrollUrl}
            onFocus={e => e.currentTarget.select()}
            className="min-w-0 flex-[1_1_260px] font-mono text-[0.8125rem]"
          />
          <span className="inline-flex flex-wrap items-center gap-2">
            <Button
              type="button"
              onClick={handleCopy}
              data-copied={copyState === 'copied' ? '' : undefined}
              data-failed={copyState === 'failed' ? '' : undefined}
            >
              {copyState === 'copied' ? (
                <Check size={16} strokeWidth={1.75} aria-hidden="true" />
              ) : (
                <Copy size={16} strokeWidth={1.75} aria-hidden="true" />
              )}
              Copy link
            </Button>
            <Button variant="secondary" asChild>
              <Link href={enrollPath}>
                <ExternalLink size={15} strokeWidth={1.75} aria-hidden="true" />
                Preview link
              </Link>
            </Button>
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
      </CardContent>
    </Card>
  );
}
