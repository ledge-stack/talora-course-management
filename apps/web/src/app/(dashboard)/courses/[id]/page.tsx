import { db } from '@talora/database';
import { headers } from 'next/headers';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { loadCurrentScope } from '@/lib/authorization';
import { courseDate, courseSectionPath } from '@/lib/student-courses';
import '../courses.css';

export default async function CourseOverview({ params }: { params: Promise<{ id: string }> }) {
  const header = (await headers()).get('x-user-scope');
  if (!header) redirect('/login');
  const [{ id }, scope] = await Promise.all([params, loadCurrentScope(header)]);
  const enrollment = await db.enrollment.findUnique({
    where: { studentId_offeringId: { studentId: scope.userId, offeringId: id } },
    select: {
      status: true,
      student: { select: { institutionId: true, schoolEmailVerifiedAt: true, phoneVerifiedAt: true } },
      offering: { select: {
        unit: { select: { code: true, title: true } },
        class: { select: { name: true } },
        term: { select: { name: true, institutionId: true } },
      } },
    },
  });
  if (!enrollment || !['ACTIVE', 'PENDING'].includes(enrollment.status) ||
      enrollment.student.institutionId !== enrollment.offering.term.institutionId) notFound();

  const { student, offering, status } = enrollment;
  const title = (
    <header className="study-heading">
      <div><h1>{offering.unit.title}</h1><p><span className="study-code">{offering.unit.code}</span> · {offering.class.name} · {offering.term.name}</p></div>
      <Link className="btn-secondary" href="/courses">All courses</Link>
    </header>
  );

  if (status === 'PENDING' || !student.schoolEmailVerifiedAt || !student.phoneVerifiedAt) {
    return (
      <div className="study-workspace">
        {title}
        <section className="study-panel">
          {status === 'PENDING' ? (
            <><h2>Enrollment pending approval</h2><p>Check your enrollment for the latest decision.</p>
              <Link className="btn-secondary" href="/enroll">Manage enrollments</Link></>
          ) : (
            <><h2>Verify your account to open this course</h2><p>Coursework, group information, and updates are available after phone and school webmail verification.</p>
              <Link className="btn-primary" href={`/profile?course=${encodeURIComponent(id)}#school-webmail`}>Open verification</Link></>
          )}
        </section>
      </div>
    );
  }

  const [assignment, materials, membership, update] = await Promise.all([
    db.assignment.findFirst({
      where: { offeringId: id, dueDate: { gte: new Date() } },
      orderBy: [{ dueDate: 'asc' }, { id: 'asc' }],
      select: { id: true, title: true, dueDate: true },
    }),
    db.courseMaterial.findMany({
      where: { offeringId: id, status: 'APPROVED' }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 3, select: { id: true, title: true },
    }),
    db.groupMembership.findFirst({
      where: { offeringId: id, studentId: scope.userId, archivedAt: null, group: { status: { not: 'ARCHIVED' } } },
      select: { group: { select: { name: true } } },
    }),
    db.announcement.findFirst({
      where: { offeringId: id }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      select: { title: true, createdAt: true },
    }),
  ]);

  return (
    <div className="study-workspace">
      {title}
      <nav className="study-course-nav" aria-label="Course sections">
        <Link href={courseSectionPath('assignments', id)}>Assignments</Link>
        <Link href={courseSectionPath('materials', id)}>Study materials</Link>
        <Link href={courseSectionPath('groups', id)}>Groups</Link>
        <Link href={courseSectionPath('announcements', id)}>Updates</Link>
      </nav>
      <div className="study-overview-grid">
        <section className="study-panel">
          <h2>Next assignment</h2>
          {assignment ? <><Link href={`/assignments/${assignment.id}`}>{assignment.title}</Link><p>Due {courseDate.format(assignment.dueDate)} EAT</p></> : <p>No upcoming assignments.</p>}
        </section>
        <section className="study-panel">
          <h2>Study materials</h2>
          {materials.length ? <ul>{materials.map(item => <li key={item.id}>{item.title}</li>)}</ul> : <p>No published materials yet.</p>}
          <Link href={courseSectionPath('materials', id)}>Open study materials</Link>
        </section>
        <section className="study-panel">
          <h2>Your group</h2>
          <p>{membership?.group.name ?? 'You have not joined a group for this course.'}</p>
          <Link href={courseSectionPath('groups', id)}>Open groups</Link>
        </section>
        <section className="study-panel">
          <h2>Latest update</h2>
          {update ? <><p>{update.title}</p><p>{courseDate.format(update.createdAt)} EAT</p></> : <p>No announcements yet.</p>}
          <Link href={courseSectionPath('announcements', id)}>Open updates</Link>
        </section>
      </div>
    </div>
  );
}
