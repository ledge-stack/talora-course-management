import { canManageOffering, loadCurrentScope } from '@/lib/authorization';
import { resolveAuthorizedOffering } from '@/lib/getActiveOffering';
import { headers } from 'next/headers';
import Link from 'next/link';
import MaterialsClient from './MaterialsClient';
import './materials.css';

export const dynamic = 'force-dynamic';

export default async function MaterialsPage() {
  const header = (await headers()).get('x-user-scope');
  const scope = header ? await loadCurrentScope(header) : null;
  const offering = scope ? await resolveAuthorizedOffering(scope) : null;
  const canManage = scope && offering ? await canManageOffering(scope, offering.id) : false;
  return <div className="materials-page">
    <header className="page-header materials-heading"><div className="eyebrow">Course library</div><h1>Materials</h1>
      <p>{offering ? `${offering.unit.code} · ${offering.unit.title} · ${offering.term.name}` : 'Find notes, slides, and past papers for your courses.'}</p></header>
    {offering ? <MaterialsClient offeringId={offering.id} canManage={canManage} /> : <section className="ledger-panel materials-empty">
      <h2>No course selected</h2><p>Enroll in a course, then select it from the course switcher to see its materials.</p>
      <Link className="btn-primary" href="/enroll">Explore courses</Link>
    </section>}
  </div>;
}
