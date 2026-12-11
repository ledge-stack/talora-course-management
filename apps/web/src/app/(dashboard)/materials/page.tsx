import { classWorkspaceHref } from '@/lib/workspace-links';
import { notFound } from 'next/navigation';
import { canManageOffering, loadCurrentScope } from '@/lib/authorization';
import { resolveAuthorizedOffering } from '@/lib/getActiveOffering';
import { logError, resolveRequestId } from '@talora/observability';
import { headers } from 'next/headers';
import Link from 'next/link';
import MaterialsClient from './MaterialsClient';
import './materials.css';

export const dynamic = 'force-dynamic';

export default async function MaterialsPage({ searchParams }: { searchParams?: Promise<{ offering?: string | string[]; from?: string }> }) {
  const params = await searchParams;
  const requested = params?.offering;
  const hdrs = await headers();
  const requestId = resolveRequestId(hdrs);
  const header = hdrs.get('x-user-scope');
  let offering: Awaited<ReturnType<typeof resolveAuthorizedOffering>> = null;
  let canManage = false;
  let loadFailed = false;

  try {
    const scope = header ? await loadCurrentScope(header) : null;
    offering = scope ? await resolveAuthorizedOffering(scope, requested) : null;
    canManage = scope && offering ? await canManageOffering(scope, offering.id) : false;
  } catch (error) {
    if (requested !== undefined) throw error;
    loadFailed = true;
    logError('Failed to load materials page scope', error, {
      module: 'Materials',
      action: 'PAGE_LOAD',
      requestId,
    });
  }

  if (requested !== undefined && !offering) notFound();

  return (
    <div className="materials-page">
      {params?.from === 'class-rep' && canManage && offering?.id && (
        <Link href={classWorkspaceHref(offering.id)} className="btn-secondary" style={{ width: 'fit-content' }}>Back to class rep tools</Link>
      )}
      <header className="page-header materials-heading">
        <h1 className="workspace-responsive-heading">Materials</h1>
        <p>
          {offering
            ? `${offering.unit.code} · ${offering.unit.title} · ${offering.term.name}`
            : 'Notes, slides, documents, and past papers for your courses.'}
        </p>
      </header>

      {loadFailed ? (
        <section className="ledger-panel materials-empty" role="alert">
          <h2>Materials unavailable</h2>
          <p>We could not load your current course context right now. Try again in a moment.</p>
          <Link className="btn-primary" href="/materials">
            Try again
          </Link>
        </section>
      ) : offering ? (
        <MaterialsClient offeringId={offering.id} canManage={canManage} />
      ) : (
        <section className="ledger-panel materials-empty">
          <h2>No course selected</h2>
          <p>Enroll in a course, then select it from the course switcher to see its materials.</p>
          <Link className="btn-primary" href="/enroll">
            Explore courses
          </Link>
        </section>
      )}
    </div>
  );
}
