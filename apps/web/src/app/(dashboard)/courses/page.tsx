import { db } from '@talora/database';
import { headers } from 'next/headers';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { loadCurrentScope } from '@/lib/authorization';
import { loadStudentCourses, type StudentCourse } from '@/lib/student-courses';
import { CourseCards } from './CourseCards';

export default async function CoursesPage() {
  const header = (await headers()).get('x-user-scope');
  if (!header) redirect('/login');
  const scope = await loadCurrentScope(header);
  const viewer = await db.user.findUnique({ where: { id: scope.userId }, select: { institutionId: true } });
  const courses = viewer?.institutionId ? await loadStudentCourses(scope.userId, viewer.institutionId) : [];
  const terms = new Map<string, StudentCourse[]>();
  for (const course of courses) {
    const id = course.offering.term.id;
    const semester = terms.get(id);
    if (semester) semester.push(course);
    else terms.set(id, [course]);
  }

  return (
    <div className="study-workspace">
      <header className="study-heading">
        <h1 className="workspace-responsive-heading">Your courses</h1>
        <Link className="btn-secondary" href="/enroll">Find courses</Link>
      </header>
      {!courses.length && <section className="study-panel"><h2>No courses yet</h2><p>Find a course to enroll or request a place.</p></section>}
      {Array.from(terms.entries()).map(([id, items]) => (
        <section className="study-section" key={id}>
          <h2>{items[0].offering.term.name}</h2>
          <CourseCards courses={items} />
        </section>
      ))}
    </div>
  );
}
