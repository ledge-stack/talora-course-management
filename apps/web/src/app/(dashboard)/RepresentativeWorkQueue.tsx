'use client';

import { useEffect, useState } from 'react';
import { withOffering } from '@/lib/workspace-links';
import {
  formatWaitingDuration,
  type WorkQueueCount,
  type WorkQueueItem,
  type WorkQueueKind,
  type WorkQueueOfferingContext,
} from '@/lib/work-queue';

type Work = {
  enrollment: WorkQueueCount;
  groups: WorkQueueCount;
  issues: WorkQueueCount;
  context: WorkQueueOfferingContext | null;
  items: WorkQueueItem[];
  partialFailure: boolean;
};

type QueueFilter = 'all' | WorkQueueKind;

const categories = [
  {
    key: 'enrollment',
    title: 'Enrollment requests',
    description: 'Review students waiting to join.',
    href: '/roster?from=queue#enrollment-requests',
  },
  {
    key: 'groups',
    title: 'Group change requests',
    description: 'Review requests to join, leave, or change groups.',
    href: '/groups/requests?from=queue',
  },
  {
    key: 'issues',
    title: 'Unresolved issues',
    description: 'Follow up on open class issues.',
    href: '/issues?from=queue',
  },
] as const;

const FILTER_OPTIONS: ReadonlyArray<{ key: QueueFilter; label: string }> = [
  { key: 'all', label: 'All' },
  { key: 'enrollment', label: 'Enrollment' },
  { key: 'group', label: 'Groups' },
  { key: 'issue', label: 'Issues' },
];

const KIND_LABELS: Record<WorkQueueKind, string> = {
  enrollment: 'Enrollment',
  group: 'Group request',
  issue: 'Class issue',
};

function isValidCount(item: unknown): item is WorkQueueCount {
  if (!item || typeof item !== 'object') return false;
  const value = item as { status?: unknown; count?: unknown };
  return (
    (value.status === 'ready' && Number.isInteger(value.count) && (value.count as number) >= 0) ||
    (value.status === 'unavailable' && value.count === null)
  );
}

export default function RepresentativeWorkQueue({
  offeringId,
  offeringLabel,
}: {
  offeringId: string;
  offeringLabel?: string;
}) {
  const [work, setWork] = useState<Work | null>(null);
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(true);
  const [attempt, setAttempt] = useState(0);
  const [filter, setFilter] = useState<QueueFilter>('all');

  const retry = () => setAttempt(value => value + 1);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(false);
    setWork(null);
    fetch(`/api/v1/offerings/${encodeURIComponent(offeringId)}/work-queue`, { signal: controller.signal })
      .then(async response => {
        if (!response.ok) throw new Error('Unable to load queue');
        const payload = await response.json();
        const data = payload?.data;
        if (!data || !isValidCount(data.enrollment) || !isValidCount(data.groups) || !isValidCount(data.issues)) {
          throw new Error('Invalid queue response');
        }
        return {
          enrollment: data.enrollment,
          groups: data.groups,
          issues: data.issues,
          context: data.context ?? null,
          items: Array.isArray(data.items) ? (data.items as WorkQueueItem[]) : [],
          partialFailure: Boolean(data.partialFailure),
        } as Work;
      })
      .then(data => {
        if (!controller.signal.aborted) setWork(data);
      })
      .catch(() => {
        if (!controller.signal.aborted) setError(true);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [offeringId, attempt]);

  const unavailable = Boolean(
    work &&
      (work.partialFailure ||
        work.enrollment.status === 'unavailable' ||
        work.groups.status === 'unavailable' ||
        work.issues.status === 'unavailable'),
  );
  const allReady = Boolean(
    work &&
      work.enrollment.status === 'ready' &&
      work.groups.status === 'ready' &&
      work.issues.status === 'ready',
  );
  const allZero = Boolean(
    allReady &&
      work &&
      work.enrollment.count === 0 &&
      work.groups.count === 0 &&
      work.issues.count === 0 &&
      work.items.length === 0,
  );
  const visibleItems = (work?.items ?? []).filter(item => filter === 'all' || item.kind === filter);
  const contextLabel = work?.context?.label || offeringLabel || 'Selected offering';

  return (
    <section id="work-queue" aria-labelledby="work-queue-title" className="ledger-panel" style={{ padding: '1.25rem' }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '0.75rem' }}>
        <div>
          <h2 id="work-queue-title" style={{ margin: 0, fontSize: '1.25rem', color: 'var(--color-text-primary)' }}>
            Work needing attention
          </h2>
          <p style={{ margin: '0.375rem 0 0', color: 'var(--color-text-secondary)', fontSize: '0.875rem' }}>
            {contextLabel}
          </p>
        </div>
        {(error || unavailable) && (
          <button type="button" className="btn-secondary" style={{ minHeight: '44px' }} onClick={retry}>
            Retry queue
          </button>
        )}
      </div>

      {loading && (
        <p role="status" aria-live="polite" style={{ marginTop: '0.875rem', color: 'var(--color-text-secondary)' }}>
          Loading work queue…
        </p>
      )}
      {error && (
        <p role="alert" style={{ marginTop: '0.875rem', color: 'var(--color-danger)' }}>
          Could not load work counts. Try again, or open a work area below.
        </p>
      )}
      {unavailable && !error && (
        <p role="status" aria-live="polite" style={{ marginTop: '0.875rem', color: 'var(--color-warning)' }}>
          Some queue counts or items are unavailable right now. You can still review loaded items, open work areas below, or retry.
        </p>
      )}

      <ul style={{ listStyle: 'none', margin: '1rem 0 0', padding: 0 }}>
        {categories.map(({ key, title, description, href }) => {
          const count = work?.[key];
          return (
            <li
              key={key}
              style={{
                borderTop: '1px solid var(--border-subtle)',
                padding: '0.75rem 0',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '0.75rem',
                flexWrap: 'wrap',
              }}
            >
              <div>
                <a
                  href={withOffering(href, offeringId)}
                  style={{
                    fontWeight: 600,
                    textDecoration: 'underline',
                    textUnderlineOffset: '0.2em',
                    minHeight: '44px',
                    display: 'inline-flex',
                    alignItems: 'center',
                  }}
                >
                  {title}
                </a>
                <p style={{ margin: '0.125rem 0 0', color: 'var(--color-text-secondary)', fontSize: '0.875rem' }}>
                  {description}
                </p>
              </div>
              <span style={{ color: 'var(--color-text-secondary)', fontSize: '0.875rem' }}>
                {loading
                  ? 'Loading…'
                  : count?.status === 'ready'
                    ? `${count.count} ${key === 'issues' ? 'unresolved' : 'pending'}`
                    : 'Count unavailable'}
              </span>
            </li>
          );
        })}
      </ul>

      {!loading && !error && work && (
        <div style={{ marginTop: '1.25rem', borderTop: '1px solid var(--border-subtle)', paddingTop: '1rem' }}>
          {allZero ? (
            <p role="status" style={{ margin: 0, color: 'var(--color-text-secondary)' }}>
              All caught up for {contextLabel}. No pending enrollment requests, group requests, or unresolved issues.
            </p>
          ) : work.items.length > 0 ? (
            <>
              <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '0.75rem' }}>
                <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: 600, color: 'var(--color-text-primary)' }}>
                  Prioritized items
                </h3>
                <div role="group" aria-label="Filter queue items by category" style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                  {FILTER_OPTIONS.map(option => (
                    <button
                      key={option.key}
                      type="button"
                      className={filter === option.key ? 'btn-primary' : 'btn-secondary'}
                      aria-pressed={filter === option.key}
                      onClick={() => setFilter(option.key)}
                      style={{ minHeight: '44px', padding: '0 0.875rem' }}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
              </div>

              {visibleItems.length === 0 ? (
                <p style={{ marginTop: '0.75rem', color: 'var(--color-text-secondary)' }}>
                  No queued items match this filter.
                </p>
              ) : (
                <ul style={{ listStyle: 'none', margin: '0.75rem 0 0', padding: 0, display: 'flex', flexDirection: 'column', gap: '0.625rem' }}>
                  {visibleItems.map(item => (
                    <li
                      key={item.id}
                      style={{
                        border: '1px solid var(--border-subtle)',
                        borderRadius: '10px',
                        padding: '0.875rem 1rem',
                        display: 'flex',
                        flexWrap: 'wrap',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '0.75rem',
                      }}
                    >
                      <div style={{ minWidth: 0, flex: '1 1 16rem' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap', marginBottom: '0.25rem' }}>
                          <span className={item.priority === 'high' ? 'badge badge-danger' : 'badge badge-warning'}>
                            {item.priority === 'high' ? 'High priority' : 'Pending'}
                          </span>
                          <span style={{ fontSize: '0.75rem', color: 'var(--color-text-secondary)' }}>
                            {KIND_LABELS[item.kind]} · {formatWaitingDuration(item.createdAt)}
                          </span>
                        </div>
                        <div style={{ fontWeight: 600, color: 'var(--color-text-primary)', overflowWrap: 'anywhere' }}>
                          {item.title}
                        </div>
                        <p style={{ margin: '0.25rem 0 0', fontSize: '0.875rem', color: 'var(--color-text-secondary)' }}>
                          {item.summary}
                        </p>
                      </div>
                      <a
                        href={withOffering(item.href, offeringId)}
                        className="btn-secondary"
                        style={{ minHeight: '44px', display: 'inline-flex', alignItems: 'center', textDecoration: 'none', flexShrink: 0 }}
                      >
                        Review item
                      </a>
                    </li>
                  ))}
                </ul>
              )}
            </>
          ) : null}
        </div>
      )}
    </section>
  );
}
