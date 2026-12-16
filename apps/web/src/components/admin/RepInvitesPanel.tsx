'use client';

import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Check, Copy, Link2, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { ConfirmModal } from '@/components/ui/Modals';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge, type BadgeProps } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { NativeSelect } from '@/components/ui/native-select';
import { Alert, AlertDescription } from '@/components/ui/alert';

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

  const statusBadgeVariant = (status: RepInviteItem['status']): BadgeProps['variant'] => {
    switch (status) {
      case 'ACTIVE':
        return 'info';
      case 'CLAIMED':
        return 'success';
      case 'REVOKED':
        return 'danger';
      case 'EXPIRED':
      default:
        return 'default';
    }
  };

  return (
    <Card>
      <CardContent className="flex flex-col gap-5 p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="eyebrow mb-1">Class representative onboarding</div>
            <h2 className="m-0 font-bold text-xl text-text-primary">
              Single-use class rep invite links
            </h2>
            <p className="mt-1 mb-0 text-[0.85rem] text-text-secondary">
              Generate an expiring link bound to one class cohort. Only one verified student in this institution can claim it.
            </p>
          </div>
        </div>

        <form onSubmit={handleGenerate} noValidate className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,210px),1fr))] items-end gap-3.5">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={classSelectId}>Class cohort</Label>
            <NativeSelect
              ref={classSelectRef}
              id={classSelectId}
              value={selectedClassId}
              aria-invalid={classError ? 'true' : 'false'}
              aria-describedby={classError ? classErrorId : undefined}
              onChange={(e) => {
                setSelectedClassId(e.target.value);
                if (e.target.value) setClassError('');
              }}
              className={classError ? 'border-danger' : undefined}
            >
              <option value="">— Select class cohort —</option>
              {classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.year})
                </option>
              ))}
            </NativeSelect>
            {classError && (
              <p id={classErrorId} className="mt-1 mb-0 text-[0.78rem] text-danger">
                {classError}
              </p>
            )}
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor={expirySelectId}>Link expires in</Label>
            <NativeSelect
              id={expirySelectId}
              value={expiresInHours}
              onChange={(e) => setExpiresInHours(Number(e.target.value))}
            >
              {EXPIRY_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </NativeSelect>
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor={noteInputId}>Note (optional)</Label>
            <Input
              id={noteInputId}
              type="text"
              maxLength={120}
              placeholder="e.g. BSSE Y2 elected rep"
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </div>

          <div>
            <Button
              type="submit"
              disabled={creating}
              className="w-full"
            >
              <Link2 size={16} strokeWidth={1.75} aria-hidden="true" />
              {creating ? 'Generating…' : 'Generate invite link'}
            </Button>
          </div>
        </form>

        {submitError && (
          <Alert role="alert" variant="destructive">
            <AlertDescription>{submitError}</AlertDescription>
          </Alert>
        )}

        {generatedInvite && (
          <div className="flex flex-col gap-2.5 rounded-[var(--radius-md)] border border-info bg-bg-surface-hover p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <strong className="text-[0.9rem] text-text-primary">
                One-time link ready for {generatedInvite.className}
              </strong>
              <span className="font-mono text-xs text-text-secondary">
                Expires {new Date(generatedInvite.expiresAt).toLocaleString()}
              </span>
            </div>
            <p className="m-0 text-[0.8125rem] text-text-secondary">
              Copy and share this link now. For security, the full link is shown only once and cannot be retrieved again after leaving this view.
            </p>
            <div className="flex flex-wrap items-center gap-2.5">
              <Input
                id={generatedLinkId}
                type="text"
                readOnly
                aria-label="Generated class representative invite URL"
                value={generatedInvite.inviteUrl}
                className="flex-[1_1_260px] font-mono text-[0.8125rem]"
                onFocus={(e) => e.currentTarget.select()}
              />
              <span className="inline-flex items-center gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  onClick={handleCopyLink}
                  data-copied={copyState === 'copied' ? '' : undefined}
                  data-failed={copyState === 'failed' ? '' : undefined}
                  className={
                    copyState === 'copied'
                      ? 'border-success'
                      : copyState === 'failed'
                        ? 'border-danger'
                        : undefined
                  }
                >
                  {copyState === 'copied' ? (
                    <Check size={16} strokeWidth={1.75} aria-hidden="true" className="text-success" />
                  ) : (
                    <Copy size={16} strokeWidth={1.75} aria-hidden="true" />
                  )}
                  Copy link
                </Button>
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
          <Alert role="alert" variant="destructive">
            <AlertDescription>{loadError}</AlertDescription>
          </Alert>
        )}

        <div className="overflow-x-auto">
          <table className="data-table w-full">
            <thead>
              <tr>
                <th>Class</th>
                <th>Status</th>
                <th>Note / Claimed by</th>
                <th>Expires</th>
                <th className="text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={5} className="p-5 text-center text-text-secondary">
                    Loading representative invites…
                  </td>
                </tr>
              ) : invites.length === 0 ? (
                <tr>
                  <td colSpan={5} className="p-5 text-center text-text-secondary">
                    No representative invite links generated yet.
                  </td>
                </tr>
              ) : (
                invites.map((invite) => (
                  <tr key={invite.id}>
                    <td data-label="Class" className="font-medium text-text-primary">
                      {invite.className}{' '}
                      <span className="font-mono text-xs text-text-muted">
                        ({invite.classYear})
                      </span>
                    </td>
                    <td data-label="Status">
                      <Badge variant={statusBadgeVariant(invite.status)}>
                        {invite.status}
                      </Badge>
                    </td>
                    <td data-label="Note / Claimed by" className="text-[0.85rem] text-text-secondary">
                      {invite.claimedByName ? (
                        <span>Claimed by <strong>{invite.claimedByName}</strong></span>
                      ) : invite.note ? (
                        invite.note
                      ) : (
                        <span className="text-text-muted">—</span>
                      )}
                    </td>
                    <td data-label="Expires" className="font-mono text-xs text-text-secondary">
                      {new Date(invite.expiresAt).toLocaleString()}
                    </td>
                    <td data-label="Actions" className="text-right">
                      {invite.status === 'ACTIVE' ? (
                        <Button
                          type="button"
                          variant="ghost"
                          onClick={() => setPendingRevoke(invite)}
                          className="text-danger text-xs hover:bg-danger-bg"
                        >
                          <Trash2 size={14} strokeWidth={1.75} aria-hidden="true" />
                          Revoke
                        </Button>
                      ) : (
                        <span className="text-xs text-text-muted">—</span>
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
      </CardContent>
    </Card>
  );
}
