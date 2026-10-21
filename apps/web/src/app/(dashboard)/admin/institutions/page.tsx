import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { db } from '@talora/database';
import { loadCurrentScope } from '@/lib/authorization';

export default async function InstitutionsPage() {
  const scopeHeader = (await headers()).get('x-user-scope');
  if (!scopeHeader) redirect('/');

  const scope = await loadCurrentScope(scopeHeader);
  if (!scope.roles.some(role => role.role === 'PLATFORM_ADMIN')) redirect('/');

  const user = await db.user.findUnique({
    where: { id: scope.userId },
    select: { institutionId: true },
  });
  const institution = user
    ? await db.institution.findUnique({
        where: { id: user.institutionId },
        include: { _count: { select: { users: true, terms: true } } },
      })
    : null;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
      <header className="page-header">
        <div>
          <h1>Institution</h1>
          <p style={{ color: 'var(--color-text-secondary)', margin: 0, fontSize: '0.875rem' }}>
            Read-only organization details for the institution assigned to your administrator account. Institution settings cannot be changed from this screen.
          </p>
        </div>
      </header>

      {institution ? (
        <section className="ledger-panel" aria-labelledby="institution-details" style={{ overflowX: 'auto' }}>
          <h2 id="institution-details" style={{ padding: '1.25rem 1.25rem 0', margin: 0, fontSize: '1rem' }}>
            Institution details
          </h2>
          <table className="data-table" style={{ width: '100%' }}>
            <thead>
              <tr>
                <th>Code</th>
                <th>Name</th>
                <th>Accounts</th>
                <th>Academic terms</th>
                <th>Added</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td data-label="Code" className="reg-number">{institution.code}</td>
                <td data-label="Name" style={{ color: 'var(--color-text-primary)' }}>{institution.name}</td>
                <td data-label="Accounts">{institution._count.users.toLocaleString()}</td>
                <td data-label="Academic terms">{institution._count.terms.toLocaleString()}</td>
                <td data-label="Added">
                  {new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(institution.createdAt)}
                </td>
              </tr>
            </tbody>
          </table>
        </section>
      ) : (
        <div className="ledger-panel" role="status" style={{ padding: '1.5rem', color: 'var(--color-text-secondary)' }}>
          No institution is assigned to this administrator account.
        </div>
      )}
    </div>
  );
}
