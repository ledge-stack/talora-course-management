'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';

export default function IssueActionButtons({ issueId, currentStatus }: { issueId: string; currentStatus: string }) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);

  const handleAction = async (status: string) => {
    setLoading(true);
    try {
      const res = await fetch(`/api/v1/issues/${issueId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status, expectedStatus: currentStatus }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (res.status === 409) {
          toast.error(data.message || 'Issue status changed elsewhere. Refreshing…');
          router.refresh();
          return;
        }
        throw new Error(data.message || data.error || 'Failed to update issue');
      }

      toast.success(status === 'RESOLVED' ? 'Issue marked resolved.' : 'Issue marked triaged.');
      router.refresh();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to update issue');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div style={{ display: 'flex', gap: '0.5rem', justifyContent: 'flex-end' }}>
      {currentStatus === 'OPEN' && (
        <button
          type="button"
          onClick={() => handleAction('TRIAGED')}
          disabled={loading}
          className="btn-secondary"
          style={{ padding: '0.25rem 0.5rem', fontSize: '0.75rem' }}
        >
          Mark triaged
        </button>
      )}
      {currentStatus !== 'RESOLVED' && currentStatus !== 'REJECTED' && (
        <button
          type="button"
          onClick={() => handleAction('RESOLVED')}
          disabled={loading}
          className="btn-primary"
          style={{ padding: '0.25rem 0.5rem', background: 'var(--color-success)', fontSize: '0.75rem' }}
        >
          Resolve
        </button>
      )}
      {currentStatus === 'RESOLVED' && (
        <span style={{ fontSize: '0.75rem', color: 'var(--color-success)' }}>Resolved</span>
      )}
      {currentStatus === 'REJECTED' && (
        <span style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)' }}>Rejected</span>
      )}
    </div>
  );
}
