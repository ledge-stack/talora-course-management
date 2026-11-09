import { loadCurrentScope } from '@/lib/authorization';
import { db } from '@talora/database';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';

export default async function InstitutionsPage() {
  const scopeHeader = (await headers()).get('x-user-scope');
  if (!scopeHeader) redirect('/login');
  const scope = await loadCurrentScope(scopeHeader);
  if (!scope.roles.some(role => role.role === 'PLATFORM_ADMIN')) redirect('/');

  const account = await db.user.findUnique({
    where: { id: scope.userId },
    select: { institutionId: true },
  });
  if (!account) redirect('/login');

  const institutions = await db.institution.findMany({
    where: { id: account.institutionId },
    select: {
      id: true,
      code: true,
      name: true,
      schoolEmailDomains: true,
      _count: { select: { users: true } },
    },
  });

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
      <header className="page-header">
        <h1>Institution</h1>
        <p>Your institution record and configured school email domains.</p>
      </header>
      <div className="ledger-panel table-responsive-wrapper">
        {institutions.length === 0 ? (
          <p role="status" style={{ padding: '1.5rem', color: 'var(--color-text-secondary)' }}>
            No institution is linked to this account. Contact a platform administrator to correct the account setup.
          </p>
        ) : (
          <table className="data-table">
            <thead>
              <tr>
                <th>Code</th>
                <th>Name</th>
                <th>School email domains</th>
                <th>Accounts</th>
              </tr>
            </thead>
            <tbody>
              {institutions.map(institution => (
                <tr key={institution.id}>
                  <td data-label="Code" className="reg-number">{institution.code}</td>
                  <td data-label="Name">{institution.name}</td>
                  <td data-label="School email domains">
                    {institution.schoolEmailDomains.length > 0
                      ? institution.schoolEmailDomains.join(', ')
                      : 'None configured'}
                  </td>
                  <td data-label="Accounts">{institution._count.users.toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      <p style={{ color: 'var(--color-text-secondary)', fontSize: '0.875rem' }}>
        Institution onboarding and editing are not yet available in this workspace.
      </p>
    </div>
  );
}
