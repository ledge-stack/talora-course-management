'use client';

import React, { useId, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { NativeSelect } from '@/components/ui/native-select';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Card, CardContent } from '@/components/ui/card';

export default function CreateGroupModal({
  offeringId,
  onClose,
  nextGroupSequence,
  offeringLabel,
}: {
  offeringId: string;
  onClose: () => void;
  nextGroupSequence?: number;
  offeringLabel?: string;
}) {
  const router = useRouter();
  const displayNameId = useId();
  const visibilityId = useId();
  const [displayName, setDisplayName] = useState('');
  const [joinAccess, setJoinAccess] = useState<'open' | 'closed'>('open');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const assignedNumberLabel =
    typeof nextGroupSequence === 'number' && Number.isInteger(nextGroupSequence) && nextGroupSequence > 0
      ? `Group ${nextGroupSequence}`
      : 'Next sequential Group number';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');

    try {
      const res = await fetch(`/api/v1/offerings/${offeringId}/groups`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...(displayName.trim() ? { displayName: displayName.trim() } : {}),
          isOpen: joinAccess === 'open',
        }),
      });

      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        throw new Error(data.message || data.error || 'Failed to create group');
      }

      router.refresh();
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to create group');
    } finally {
      setLoading(false);
    }
  };

  return (
    <Modal
      open
      onOpenChange={open => {
        if (!open && !loading) onClose();
      }}
      title="Create a new group"
      description={
        offeringLabel
          ? `Create a group in ${offeringLabel}.`
          : 'Create a group in the active course offering.'
      }
      className="sm:max-w-md"
    >
      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        {error && (
          <Alert role="alert" variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}

        <Card className="border-border-strong rounded-[var(--radius-md)]">
          <CardContent className="p-3.5 sm:p-4">
            <div className="text-sm font-semibold text-text-primary">
              Assigned number: {assignedNumberLabel}
            </div>
            <p className="mt-1 mb-0 text-[0.8125rem] text-text-secondary leading-relaxed">
              Group numbers are assigned sequentially for this offering and are never reused, even if a group is archived.
            </p>
          </CardContent>
        </Card>

        <div className="flex flex-col gap-1.5">
          <Label htmlFor={displayNameId} className="text-text-primary">
            Display name (optional)
          </Label>
          <Input
            id={displayNameId}
            type="text"
            maxLength={60}
            value={displayName}
            onChange={event => setDisplayName(event.target.value)}
            placeholder={
              typeof nextGroupSequence === 'number'
                ? `Group ${nextGroupSequence} (optional)`
                : 'Optional group name'
            }
            disabled={loading}
          />
          <span className="text-xs text-text-secondary">
            Leave blank to keep {assignedNumberLabel} as the display name.
          </span>
        </div>

        <div className="flex flex-col gap-1.5">
          <Label htmlFor={visibilityId} className="text-text-primary">
            Join access
          </Label>
          <NativeSelect
            id={visibilityId}
            value={joinAccess}
            onChange={event => setJoinAccess(event.target.value as 'open' | 'closed')}
            disabled={loading}
          >
            <option value="open">Open — students can join without approval</option>
            <option value="closed">Closed · Request only — approval required</option>
          </NativeSelect>
        </div>

        <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2.5 pt-2">
          <Button type="button" variant="secondary" className="w-full sm:w-auto" onClick={onClose} disabled={loading}>
            Cancel
          </Button>
          <Button type="submit" className="w-full sm:w-auto" disabled={loading}>
            {loading ? 'Creating…' : 'Create group'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
