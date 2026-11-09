'use client';

export default function DashboardSectionError({ reset }: { error: Error; reset: () => void }) {
  return (
    <div className="ledger-panel" role="alert" style={{ padding: '2rem', maxWidth: '34rem' }}>
      <h1 style={{ marginTop: 0 }}>Could not load this page</h1>
      <p style={{ color: 'var(--color-text-secondary)' }}>
        This information is temporarily unavailable. Try again to load the current records.
      </p>
      <button type="button" className="btn-primary" onClick={reset}>Try again</button>
    </div>
  );
}
