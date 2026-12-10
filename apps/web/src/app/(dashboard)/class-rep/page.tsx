import { db } from '@talora/database';
import { headers } from 'next/headers';
import { notFound, redirect } from 'next/navigation';
import Link from 'next/link';
import { loadCurrentScope } from '@/lib/authorization';
import { withOffering } from '@/lib/workspace-links';
import RepresentativeWorkQueue from '../RepresentativeWorkQueue';
import '../courses/courses.css';

export default async function ClassWorkspace({ searchParams }: {
  searchParams: Promise<{ offering?: string | string[] }>;
}) {
  const header = (await headers()).get('x-user-scope');
  if (!header) redirect('/login');
  const [scope, { offering: requested }] = await Promise.all([loadCurrentScope(header), searchParams]);
  const classIds = scope.roles.flatMap(role => role.role === 'CLASS_REPRESENTATIVE' && role.classId ? [role.classId] : []);
  if (!scope.roles.some(role => role.role === 'STUDENT') || !classIds.length) notFound();

  const account = await db.user.findUnique({ where: { id: scope.userId }, select: { institutionId: true } });
  if (!account?.institutionId) notFound();
  const offerings = await db.courseOffering.findMany({
    where: { classId: { in: classIds }, term: { institutionId: account.institutionId } },
    select: {
      id: true,
      unit: { select: { code: true, title: true } },
      class: { select: { name: true } },
      term: { select: { name: true, startDate: true, endDate: true } },
    },
    orderBy: [{ term: { startDate: 'desc' } }, { unit: { code: 'asc' } }, { id: 'asc' }],
  });
  const now = new Date();
  const selected = requested === undefined
    ? offerings.find(item => item.term.startDate <= now && item.term.endDate >= now) ?? offerings[0]
    : offerings.find(item => item.id === requested);
  if (requested !== undefined && !selected) notFound();

  return (
    <div className="study-workspace">
      <header className="study-heading">
        <h1>Class rep tools</h1>
        <Link href="/" className="btn-secondary">Back to student Home</Link>
      </header>
      {selected ? (
        <>
          <form action="/class-rep" className="study-panel" aria-labelledby="managed-course-label">
            <label id="managed-course-label" htmlFor="managed-course">Course to manage</label>
            <div className="study-heading">
              <select id="managed-course" name="offering" className="input study-management-select" defaultValue={selected.id} key={selected.id}>
                {offerings.map(item => (
                  <option key={item.id} value={item.id}>{item.unit.code} · {item.unit.title} · {item.class.name} · {item.term.name}</option>
                ))}
              </select>
              <button className="btn-secondary" type="submit">Apply selection</button>
            </div>
          </form>
          <section className="study-section" aria-labelledby="class-course-sections">
            <h2 id="class-course-sections">Sections for {selected.unit.code}</h2>
            <p className="study-course-caption">{selected.unit.title} · {selected.class.name} · {selected.term.name}</p>
            <nav className="study-course-nav study-section-links" aria-label="Class management">
              <Link href={withOffering('/roster?from=class-rep', selected.id)}>Class roster</Link>
              <Link href={withOffering('/groups?from=class-rep', selected.id)}>Manage groups</Link>
              <Link href={withOffering('/timetable?view=class', selected.id)}>Class timetable</Link>
              <Link href={withOffering('/assignments?from=class-rep', selected.id)}>Assignments</Link>
              <Link href={withOffering('/materials?from=class-rep', selected.id)}>Study materials</Link>
              <Link href={withOffering('/announcements?from=class-rep', selected.id)}>Announcements</Link>
            </nav>
          </section>
          <RepresentativeWorkQueue
            key={selected.id}
            offeringId={selected.id}
            offeringLabel={`${selected.unit.code} · ${selected.unit.title} · ${selected.class.name} · ${selected.term.name}`}
          />
        </>
      ) : (
        <section className="study-panel">
          <h2>No class courses yet</h2>
          <p>Open these tools once a course is available for one of your assigned classes.</p>
        </section>
      )}
      <nav className="study-course-nav" aria-label="Course setup">
        <Link href="/offerings/new">Create offering</Link>
        <Link href="/curriculum-suggestions">Curriculum suggestions</Link>
      </nav>
    </div>
  );
}
