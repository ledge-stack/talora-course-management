import { db } from '@talora/database';
import { headers } from 'next/headers';
import { notFound, redirect } from 'next/navigation';
import Link from 'next/link';
import { loadCurrentScope } from '@/lib/authorization';
import '../courses/courses.css';

const tools = [
  { href: '/admin/institutions', title: 'Institution setup', description: 'Review the institution record and school webmail domains.' },
  { href: '/admin/academic-planning', title: 'Academic planning', description: 'Set up academic years, programs, and curriculum plans.' },
  { href: '/admin/users', title: 'People and roles', description: 'Review institution accounts and assign representatives.' },
  { href: '/admin/identifier-claims', title: 'Identifier review', description: 'Resolve duplicate student or registration number claims.' },
  { href: '/admin/enrollment', title: 'Enrollment policy', description: 'Set the institution’s default approval policy.' },
  { href: '/curriculum-suggestions', title: 'Curriculum suggestions', description: 'Review suggestions submitted by class representatives.' },
];

export default async function AdminWorkspace() {
  const header = (await headers()).get('x-user-scope');
  if (!header) redirect('/login');
  const scope = await loadCurrentScope(header);
  if (!scope.roles.some(role => role.role === 'PLATFORM_ADMIN')) notFound();
  const account = await db.user.findUnique({
    where: { id: scope.userId },
    select: { institution: { select: { name: true } } },
  });
  if (!account?.institution) notFound();

  return (
    <div className="study-workspace">
      <header className="study-heading">
        <div><h1>Admin tools</h1><p>{account.institution.name}</p></div>
        <Link href="/" className="btn-secondary">Back to Home</Link>
      </header>
      <nav aria-label="Institution management">
        <ul className="study-cards">
          {tools.map(tool => (
            <li key={tool.href}>
              <Link href={tool.href} className="study-card">
                <strong>{tool.title}</strong>
                <p>{tool.description}</p>
              </Link>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  );
}
