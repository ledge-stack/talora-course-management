'use client';

import { useEffect, useState } from 'react';

type Count = { status: 'ready'; count: number } | { status: 'unavailable'; count: null };
type Work = { enrollment: Count; groups: Count; issues: Count };
const categories = [
  { key: 'enrollment', title: 'Enrollment requests', description: 'Review students waiting to join.', href: '/roster#enrollment-requests' },
  { key: 'groups', title: 'Group change requests', description: 'Review requests to join, leave, or change groups.', href: '/groups/requests' },
  { key: 'issues', title: 'Unresolved issues', description: 'Follow up on open class issues.', href: '/issues' },
] as const;

export default function RepresentativeWorkQueue({ offeringId }: { offeringId: string }) {
  const [work, setWork] = useState<Work | null>(null);
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(true);
  const [attempt, setAttempt] = useState(0);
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
        const valid = (item: unknown): item is Count => {
          if (!item || typeof item !== 'object') return false;
          const value = item as { status?: unknown; count?: unknown };
          return (value.status === 'ready' && Number.isInteger(value.count) && (value.count as number) >= 0) || (value.status === 'unavailable' && value.count === null);
        };
        if (!data || !valid(data.enrollment) || !valid(data.groups) || !valid(data.issues)) throw new Error('Invalid queue response');
        return data as Work;
      })
      .then(data => { if (!controller.signal.aborted) setWork(data); })
      .catch(() => { if (!controller.signal.aborted) setError(true); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [offeringId, attempt]);

  const unavailable = work && Object.values(work).some(item => item.status === 'unavailable');
  return (
    <section aria-labelledby="work-queue-title" className="ledger-panel" style={{ padding: '1.5rem' }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', justifyContent: 'space-between', gap: '0.75rem' }}>
        <div>
          <h2 id="work-queue-title" style={{ margin: 0, fontSize: '1.25rem' }}>Work needing attention</h2>
          <p style={{ margin: '0.375rem 0 0', color: 'var(--color-text-secondary)' }}>For the selected offering shown above.</p>
        </div>
        {(error || unavailable) && <button type="button" className="btn-secondary" onClick={retry}>Retry counts</button>}
      </div>
      {loading && <p role="status">Loading work counts…</p>}
      {error && <p role="alert">Could not load work counts. Try again, or open a work area below.</p>}
      {unavailable && <p role="status">Some counts are unavailable. You can still open those work areas or retry.</p>}
      <ul style={{ listStyle: 'none', margin: '1rem 0 0', padding: 0 }}>
        {categories.map(({ key, title, description, href }) => {
          const count = work?.[key];
          return <li key={key} style={{ borderTop: '1px solid var(--border-subtle)', padding: '0.875rem 0', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '1rem', flexWrap: 'wrap' }}>
            <div><a href={href} style={{ fontWeight: 600, textDecoration: 'underline', textUnderlineOffset: '0.2em' }}>{title}</a><p style={{ margin: '0.25rem 0 0', color: 'var(--color-text-secondary)' }}>{description}</p></div>
            <span style={{ color: 'var(--color-text-secondary)' }}>{loading ? 'Loading…' : count?.status === 'ready' ? `${count.count} ${key === 'issues' ? 'unresolved' : 'pending'}` : 'Count unavailable'}</span>
          </li>;
        })}
      </ul>
    </section>
  );
}
