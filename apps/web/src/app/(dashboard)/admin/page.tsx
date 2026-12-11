import { db } from '@talora/database';
import { headers } from 'next/headers';
import { notFound, redirect } from 'next/navigation';
import Link from 'next/link';
import { loadCurrentScope } from '@/lib/authorization';
import '../courses/courses.css';

const tools = [
  { badge: 'domains', href: '/admin/institutions', title: 'Institution setup', description: 'Review the institution record and school webmail domains.' },
  { badge: 'years', href: '/admin/academic-planning', title: 'Academic planning', description: 'Set up academic years, programs, and curriculum plans.' },
  { badge: 'people', href: '/admin/users', title: 'People and roles', description: 'Review institution accounts and assign representatives.' },
  { badge: 'claims', href: '/admin/identifier-claims', title: 'Identifier review', description: 'Resolve duplicate student or registration number claims.' },
  { badge: 'policy', href: '/admin/enrollment', title: 'Enrollment policy', description: 'Set the institution’s default approval policy.' },
  { badge: 'suggestions', href: '/curriculum-suggestions', title: 'Curriculum suggestions', description: 'Review suggestions submitted by class representatives.' },
] as const;

function summaryCount(result: PromiseSettledResult<number>) {
  return result.status === 'fulfilled' ? result.value : 'Unavailable';
}

function labelCount(count: number, noun: string) {
  return { text: `${count} ${noun}${count === 1 ? '' : 's'}`, urgent: false };
}

function countLabel(result: PromiseSettledResult<number>, noun: string) {
  return result.status === 'fulfilled' ? labelCount(result.value, noun) : { text: 'Count unavailable', urgent: false };
}

function pendingLabel(result: PromiseSettledResult<number>) {
  return result.status === 'fulfilled'
    ? { text: `${result.value} pending`, urgent: result.value > 0 }
    : { text: 'Count unavailable', urgent: false };
}

export default async function AdminWorkspace() {
  const header = (await headers()).get('x-user-scope');
  if (!header) redirect('/login');
  const scope = await loadCurrentScope(header);
  if (!scope.roles.some(role => role.role === 'PLATFORM_ADMIN')) notFound();
  const account = await db.user.findUnique({
    where: { id: scope.userId },
    select: { institution: { select: { id: true, name: true, schoolEmailDomains: true, enrollmentRequiresApproval: true } } },
  });
  if (!account?.institution) notFound();

  const institution = account.institution;
  const pending = { institutionId: institution.id, status: 'PENDING' } as const;
  const [years, people, claims, suggestions] = await Promise.allSettled([
    db.academicYear.count({ where: { institutionId: institution.id } }),
    db.user.count({ where: { institutionId: institution.id, isActive: true } }),
    db.identifierClaim.count({ where: pending }),
    db.curriculumSuggestion.count({ where: pending }),
  ]);
  const badges = {
    domains: labelCount(institution.schoolEmailDomains.length, 'webmail domain'),
    years: countLabel(years, 'academic year'),
    people: countLabel(people, 'active account'),
    claims: pendingLabel(claims),
    policy: { text: institution.enrollmentRequiresApproval ? 'Approval required' : 'Automatic by default', urgent: false },
    suggestions: pendingLabel(suggestions),
  };

  const summary = [
    { label: 'Active accounts', value: summaryCount(people) },
    { label: 'Academic years', value: summaryCount(years) },
    { label: 'Webmail domains', value: institution.schoolEmailDomains.length },
    { label: 'Pending reviews', value: claims.status === 'fulfilled' && suggestions.status === 'fulfilled'
      ? claims.value + suggestions.value : 'Unavailable' },
  ];

  return (
    <div className="study-workspace">
      <header className="study-heading">
        <div><h1 className="workspace-responsive-heading">Admin tools</h1><p>{institution.name}</p></div>
        <Link href="/" className="btn-secondary">Back to Home</Link>
      </header>
      <dl className="study-admin-summary" aria-label="Institution summary">
        {summary.map(item => (
          <div key={item.label} className="study-panel">
            <dt>{item.label}</dt><dd>{item.value}</dd>
          </div>
        ))}
      </dl>
      <div className="study-split study-admin-split">
        <nav aria-label="Institution management">
          <ul className="study-cards study-admin-tools">
            {tools.map(tool => (
              <li key={tool.href}>
                <Link href={tool.href} className="study-card">
                  <strong>{tool.title}</strong>
                  <p>{tool.description}</p>
                  <span className={badges[tool.badge].urgent ? "badge badge-warning" : "badge badge-subtle"}>{badges[tool.badge].text}</span>
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        <section className="study-panel study-admin-review" aria-labelledby="pending-review-title">
          <h2 id="pending-review-title">Pending approvals</h2>
          <Link href="/admin/identifier-claims"><span>Identifier review</span><strong>{badges.claims.text}</strong></Link>
          <Link href="/curriculum-suggestions"><span>Curriculum suggestions</span><strong>{badges.suggestions.text}</strong></Link>
        </section>
      </div>
    </div>
  );
}
