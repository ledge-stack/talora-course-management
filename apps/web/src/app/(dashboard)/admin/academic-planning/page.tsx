import { loadCurrentScope } from '@/lib/authorization';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import AcademicPlanningClient from './AcademicPlanningClient';

export const dynamic = 'force-dynamic';

export default async function AcademicPlanningPage() {
  const scopeHeader = (await headers()).get('x-user-scope');
  if (!scopeHeader) redirect('/login');

  const scope = await loadCurrentScope(scopeHeader);
  const isAdmin = scope.roles.some(role => role.role === 'PLATFORM_ADMIN');
  const isRep = scope.roles.some(role => role.role === 'CLASS_REPRESENTATIVE');

  if (!isAdmin && !isRep) {
    redirect('/');
  }

  if (!isAdmin) {
    return (
      <main style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem', maxWidth: '48rem' }}>
        <header className="page-header">
          <h1>Academic planning</h1>
          <p style={{ margin: 0, color: 'var(--color-text-secondary)' }}>
            Institution administrators manage program structures, preview academic years, and publish future offerings.
          </p>
        </header>
        <section className="ledger-panel" style={{ padding: '1.5rem' }} aria-label="Representative curriculum scope">
          <h2 style={{ marginTop: 0, fontSize: '1.125rem' }}>Submit curriculum suggestions for your assigned class</h2>
          <p style={{ color: 'var(--color-text-secondary)', lineHeight: 1.6 }}>
            As a class representative, you cannot publish institution-wide academic years directly. You can propose adding, removing, or moving course units for your assigned class cohort, and administrators review those proposals for future years.
          </p>
          <a
            href="/curriculum-suggestions"
            className="btn-primary"
            style={{ minHeight: '44px', display: 'inline-flex', alignItems: 'center', textDecoration: 'none', marginTop: '0.5rem' }}
          >
            Open curriculum suggestions
          </a>
        </section>
      </main>
    );
  }

  return <AcademicPlanningClient />;
}
