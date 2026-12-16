'use client';

import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Check, Copy, Link2, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { ConfirmModal } from '@/components/ui/Modals';

export interface RepInviteClassCohort {
  id: string;
  name: string;
  year: number;
  studyYear?: number | null;
}

export interface RepInviteItem {
  id: string;
  classId: string;
  className: string;
  classYear: number;
  note: string | null;
  status: 'ACTIVE' | 'CLAIMED' | 'REVOKED' | 'EXPIRED';
  expiresAt: string;
  claimedAt: string | null;
  revokedAt: string | null;
  createdAt: string;
  createdByName: string | null;
  claimedByName: string | null;
}

interface GeneratedInvite {
  id: string;
  className: string;
  expiresAt: string;
  inviteUrl: string;
}

interface RepInvitesPanelProps {
  onClassesLoaded?: (classes: RepInviteClassCohort[]) => void;
}

const EXPIRY_OPTIONS = [
  { value: 24, label: '24 hours' },
  { value: 72, label: '72 hours (Recommended)' },
  { value: 168, label: '7 days' },
];

export function RepInvitesPanel({ onClassesLoaded }: RepInvitesPanelProps) {
  const [classes, setClasses] = useState<RepInviteClassCohort[]>([]);
  const [invites, setInvites] = useState<RepInviteItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  const [selectedClassId, setSelectedClassId] = useState('');
  const [expiresInHours, setExpiresInHours] = useState(72);
  const [note, setNote] = useState('');
  const [creating, setCreating] = useState(false);
  const [classError, setClassError] = useState('');
  const [submitError, setSubmitError] = useState('');

  const [generatedInvite, setGeneratedInvite] = useState<GeneratedInvite | null>(null);
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>('idle');
  const [copyAnnouncement, setCopyAnnouncement] = useState('');
  const copyTimerRef = useRef<number | null>(null);
  const lastAnnouncementRef = useRef('');
  const onClassesLoadedRef = useRef(onClassesLoaded);
  onClassesLoadedRef.current = onClassesLoaded;

  const [pendingRevoke, setPendingRevoke] = useState<RepInviteItem | null>(null);

  const classSelectRef = useRef<HTMLSelectElement | null>(null);
  const classSelectId = useId();
  const classErrorId = useId();
  const expirySelectId = useId();
  const noteInputId = useId();
  const generatedLinkId = useId();

  const loadInvites = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const res = await fetch('/api/v1/admin/rep-invites', { cache: 'no-store' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(typeof data?.message === 'string' ? data.message : 'Failed to load class invite links');
      }
      const nextClasses = Array.isArray(data?.classes) ? (data.classes as RepInviteClassCohort[]) : [];
      const nextInvites = Array.isArray(data?.data) ? (data.data as RepInviteItem[]) : [];
      setClasses(nextClasses);
      setInvites(nextInvites);
      onClassesLoadedRef.current?.(nextClasses);
    } catch (err: unknown) {
      setLoadError(err instanceof Error ? err.message : 'Failed to load class invite links');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadInvites();
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, [loadInvites]);

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError('');

    if (!selectedClassId) {
      setClassError('Select the class cohort this invite link will manage.');
      classSelectRef.current?.focus();
      return;
    }

    setClassError('');
    setCreating(true);
    try {
      const res = await fetch('/api/v1/admin/rep-invites', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          classId: selectedClassId,
          expiresInHours,
          note: note.trim() || undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.data) {
        throw new Error(typeof data?.message === 'string' ? data.message : 'Failed to generate invite link');
      }

      setGeneratedInvite({
        id: data.data.id,
        className: data.data.className,
        expiresAt: data.data.expiresAt,
        inviteUrl: data.data.inviteUrl,
      });
      setCopyState('idle');
      setCopyAnnouncement('');
      setNote('');
      toast.success(`Invite link created for ${data.data.className}.`);
      await loadInvites();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to generate invite link';
      setSubmitError(msg);
      toast.error(msg);
    } finally {
      setCreating(false);
    }
  };

  const handleCopyLink = async () => {
    if (!generatedInvite?.inviteUrl) return;

    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
    }

    let ok = false;
    try {
      await navigator.clipboard.writeText(generatedInvite.inviteUrl);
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

  const handleRevoke = async (invite: RepInviteItem) => {
    try {
      const res = await fetch(`/api/v1/admin/rep-invites/${invite.id}`, {
        method: 'DELETE',
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(typeof data?.message === 'string' ? data.message : 'Failed to revoke invite');
      }
      toast.success(`Revoked invite for ${invite.className}.`);
      await loadInvites();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to revoke invite');
    }
  };

  const statusBadgeStyle = (status: RepInviteItem['status']): React.CSSProperties => {
    switch (status) {
      case 'ACTIVE':
        return { background: 'var(--color-info-bg)', color: 'var(--color-info)' };
      case 'CLAIMED':
        return { background: 'var(--color-success-bg)', color: 'var(--color-success)' };
      case 'REVOKED':
        return { background: 'var(--color-danger-bg)', color: 'var(--color-danger)' };
      case 'EXPIRED':
      default:
        return { background: 'var(--color-bg-surface-hover)', color: 'var(--color-text-muted)' };
    }
  };

  return (
    <section className="ledger-panel" style={{ padding: '1.25rem', display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '1rem', flexWrap: 'wrap' }}>
        <div>
          <div className="eyebrow" style={{ marginBottom: '0.25rem' }}>Class representative onboarding</div>
          <h2 style={{ margin: 0, fontFamily: 'var(--font-display)', fontStyle: 'italic', fontSize: '1.25rem', color: 'var(--color-text-primary)' }}>
            Single-use class rep invite links
          </h2>
          <p style={{ margin: '0.25rem 0 0', fontSize: '0.85rem', color: 'var(--color-text-secondary)' }}>
            Generate an expiring link bound to one class cohort. Only one verified student in this institution can claim it.
          </p>
        </div>
      </div>

      <form onSubmit={handleGenerate} noValidate style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 210px), 1fr))', gap: '0.875rem', alignItems: 'end' }}>
        <div>
          <label htmlFor={classSelectId} className="label">Class cohort</label>
          <select
            ref={classSelectRef}
            id={classSelectId}
            className="select"
            value={selectedClassId}
            aria-invalid={classError ? 'true' : 'false'}
            aria-describedby={classError ? classErrorId : undefined}
            onChange={(e) => {
              setSelectedClassId(e.target.value);
              if (e.target.value) setClassError('');
            }}
            style={{ width: '100%', minHeight: '44px', borderColor: classError ? 'var(--color-danger)' : undefined }}
          >
            <option value="">— Select class cohort —</option>
            {classes.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} ({c.year})
              </option>
            ))}
          </select>
          {classError && (
            <p id={classErrorId} style={{ margin: '0.35rem 0 0', fontSize: '0.78rem', color: 'var(--color-danger)' }}>
              {classError}
            </p>
          )}
        </div>

        <div>
          <label htmlFor={expirySelectId} className="label">Link expires in</label>
          <select
            id={expirySelectId}
            className="select"
            value={expiresInHours}
            onChange={(e) => setExpiresInHours(Number(e.target.value))}
            style={{ width: '100%', minHeight: '44px' }}
          >
            {EXPIRY_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor={noteInputId} className="label">Note (optional)</label>
          <input
            id={noteInputId}
            type="text"
            className="input"
            maxLength={120}
            placeholder="e.g. BSSE Y2 elected rep"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            style={{ width: '100%', minHeight: '44px' }}
          />
        </div>

        <div>
          <button
            type="submit"
            className="btn-primary"
            disabled={creating}
            style={{ width: '100%', minHeight: '44px', justifyContent: 'center', gap: '0.5rem' }}
          >
            <Link2 size={16} strokeWidth={1.75} aria-hidden="true" />
            {creating ? 'Generating…' : 'Generate invite link'}
          </button>
        </div>
      </form>

      {submitError && (
        <div role="alert" style={{ padding: '0.75rem 1rem', borderRadius: '8px', background: 'var(--color-danger-bg)', color: 'var(--color-danger)', fontSize: '0.85rem' }}>
          {submitError}
        </div>
      )}

      {generatedInvite && (
        <div
          style={{
            padding: '1rem',
            borderRadius: '8px',
            background: 'var(--color-bg-surface-hover)',
            border: '1px solid var(--color-info)',
            display: 'flex',
            flexDirection: 'column',
            gap: '0.625rem',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
            <strong style={{ fontSize: '0.9rem', color: 'var(--color-text-primary)' }}>
              One-time link ready for {generatedInvite.className}
            </strong>
            <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.75rem', color: 'var(--color-text-secondary)' }}>
              Expires {new Date(generatedInvite.expiresAt).toLocaleString()}
            </span>
          </div>
          <p style={{ margin: 0, fontSize: '0.8125rem', color: 'var(--color-text-secondary)' }}>
            Copy and share this link now. For security, the full link is shown only once and cannot be retrieved again after leaving this view.
          </p>
          <div style={{ display: 'flex', gap: '0.625rem', alignItems: 'center', flexWrap: 'wrap' }}>
            <input
              id={generatedLinkId}
              type="text"
              readOnly
              aria-label="Generated class representative invite URL"
              value={generatedInvite.inviteUrl}
              className="input"
              style={{ flex: '1 1 260px', minHeight: '44px', fontFamily: 'var(--font-mono)', fontSize: '0.8125rem' }}
              onFocus={(e) => e.currentTarget.select()}
            />
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem' }}>
              <button
                type="button"
                className="btn-secondary"
                onClick={handleCopyLink}
                data-copied={copyState === 'copied' ? '' : undefined}
                data-failed={copyState === 'failed' ? '' : undefined}
                style={{
                  minHeight: '44px',
                  justifyContent: 'center',
                  gap: '0.45rem',
                  borderColor:
                    copyState === 'copied'
                      ? 'var(--color-success)'
                      : copyState === 'failed'
                        ? 'var(--color-danger)'
                        : undefined,
                }}
              >
                {copyState === 'copied' ? (
                  <Check size={16} strokeWidth={1.75} aria-hidden="true" style={{ color: 'var(--color-success)' }} />
                ) : (
                  <Copy size={16} strokeWidth={1.75} aria-hidden="true" />
                )}
                Copy link
              </button>
              <span
                role="status"
                style={{
                  fontSize: '0.78rem',
                  fontFamily: 'var(--font-mono)',
                  color: copyState === 'failed' ? 'var(--color-danger)' : 'var(--color-success)',
                  opacity: copyAnnouncement ? 1 : 0,
                  transition: 'opacity 0.15s ease',
                  minWidth: '4.5rem',
                }}
              >
                {copyAnnouncement}
              </span>
            </span>
          </div>
        </div>
      )}

      {loadError && (
        <div role="alert" style={{ padding: '0.75rem 1rem', borderRadius: '8px', background: 'var(--color-danger-bg)', color: 'var(--color-danger)', fontSize: '0.85rem' }}>
          {loadError}
        </div>
      )}

      <div style={{ overflowX: 'auto' }}>
        <table className="data-table" style={{ width: '100%' }}>
          <thead>
            <tr>
              <th>Class</th>
              <th>Status</th>
              <th>Note / Claimed by</th>
              <th>Expires</th>
              <th style={{ textAlign: 'right' }}>Actions</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={5} style={{ textAlign: 'center', padding: '1.25rem', color: 'var(--color-text-secondary)' }}>
                  Loading representative invites…
                </td>
              </tr>
            ) : invites.length === 0 ? (
              <tr>
                <td colSpan={5} style={{ textAlign: 'center', padding: '1.25rem', color: 'var(--color-text-secondary)' }}>
                  No representative invite links generated yet.
                </td>
              </tr>
            ) : (
              invites.map((invite) => (
                <tr key={invite.id}>
                  <td data-label="Class" style={{ color: 'var(--color-text-primary)', fontWeight: 500 }}>
                    {invite.className}{' '}
                    <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.78rem', color: 'var(--color-text-muted)' }}>
                      ({invite.classYear})
                    </span>
                  </td>
                  <td data-label="Status">
                    <span className="badge" style={statusBadgeStyle(invite.status)}>
                      {invite.status}
                    </span>
                  </td>
                  <td data-label="Note / Claimed by" style={{ color: 'var(--color-text-secondary)', fontSize: '0.85rem' }}>
                    {invite.claimedByName ? (
                      <span>Claimed by <strong>{invite.claimedByName}</strong></span>
                    ) : invite.note ? (
                      invite.note
                    ) : (
                      <span style={{ color: 'var(--color-text-muted)' }}>—</span>
                    )}
                  </td>
                  <td data-label="Expires" style={{ fontFamily: 'var(--font-mono)', fontSize: '0.78rem', color: 'var(--color-text-secondary)' }}>
                    {new Date(invite.expiresAt).toLocaleString()}
                  </td>
                  <td data-label="Actions" style={{ textAlign: 'right' }}>
                    {invite.status === 'ACTIVE' ? (
                      <button
                        type="button"
                        className="btn-ghost"
                        onClick={() => setPendingRevoke(invite)}
                        style={{ minHeight: '44px', color: 'var(--color-danger)', gap: '0.35rem', fontSize: '0.8rem' }}
                      >
                        <Trash2 size={14} strokeWidth={1.75} aria-hidden="true" />
                        Revoke
                      </button>
                    ) : (
                      <span style={{ fontSize: '0.78rem', color: 'var(--color-text-muted)' }}>—</span>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <ConfirmModal
        isOpen={pendingRevoke !== null}
        onClose={() => setPendingRevoke(null)}
        onConfirm={() => {
          if (pendingRevoke) {
            void handleRevoke(pendingRevoke);
          }
        }}
        title={pendingRevoke ? `Revoke invite for ${pendingRevoke.className}?` : 'Revoke invite?'}
        description="Anyone opening this link will no longer be able to claim the Class Representative role."
        confirmText="Revoke invite"
        destructive
      />
    </section>
  );
}
