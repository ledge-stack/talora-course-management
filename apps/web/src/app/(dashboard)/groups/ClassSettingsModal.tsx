'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Modal } from '@/components/ui/Modal';

export default function ClassSettingsModal({
  offeringId,
  currentMin,
  currentMax,
  onClose,
}: {
  offeringId: string;
  currentMin: number;
  currentMax: number;
  onClose: () => void;
}) {
  const router = useRouter();
  const [minGroupSize, setMinGroupSize] = useState(currentMin);
  const [maxGroupSize, setMaxGroupSize] = useState(currentMax);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (minGroupSize > maxGroupSize) {
      setError('Minimum group size cannot be greater than maximum group size.');
      return;
    }
    if (minGroupSize < 1) {
      setError('Minimum group size must be at least 1.');
      return;
    }

    setLoading(true);
    setError('');

    try {
      const res = await fetch(`/api/v1/offerings/${offeringId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ minGroupSize, maxGroupSize }),
      });

      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        throw new Error(data.message || data.error || 'Failed to update class settings');
      }

      router.refresh();
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to update class settings');
    } finally {
      setLoading(false);
    }
  };

  return (
    <Modal open onOpenChange={open => { if (!open && !loading) onClose(); }} title="Group size rules" className="max-w-md">
      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        {error && (
          <div role="alert" style={{ padding: '0.75rem', background: 'var(--color-danger-bg)', color: 'var(--color-danger)', borderRadius: 'var(--radius-md)', fontSize: '0.875rem' }}>
            {error}
          </div>
        )}

        <div>
          <label htmlFor="class-min-group-size" className="label">Minimum group size</label>
          <input
            id="class-min-group-size"
            type="number"
            className="input"
            value={minGroupSize}
            onChange={e => setMinGroupSize(parseInt(e.target.value, 10) || 1)}
            min={1}
            required
          />
        </div>

        <div>
          <label htmlFor="class-max-group-size" className="label">Maximum group size</label>
          <input
            id="class-max-group-size"
            type="number"
            className="input"
            value={maxGroupSize}
            onChange={e => setMaxGroupSize(parseInt(e.target.value, 10) || 1)}
            min={1}
            required
          />
        </div>

        <div className="flex justify-end gap-2.5 pt-2">
          <button type="button" onClick={onClose} className="btn-secondary" disabled={loading}>Cancel</button>
          <button type="submit" className="btn-primary" disabled={loading}>
            {loading ? 'Saving…' : 'Save rules'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
