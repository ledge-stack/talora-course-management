'use client';

import { useRouter } from 'next/navigation';

export default function DashboardLoadError() {
  const router = useRouter();
  return (
    <div className="ledger-panel" role="alert" style={{ padding: '2rem', maxWidth: '34rem' }}>
      <h1 style={{ marginTop: 0 }}>Dashboard unavailable</h1>
      <p style={{ color: 'var(--color-text-secondary)' }}>
        We could not load this course’s current information. No counts are shown until the data is available.
      </p>
      <button type="button" className="btn-primary" onClick={() => router.refresh()}>
        Try again
      </button>
    </div>
  );
}
