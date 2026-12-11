import Link from 'next/link';
import { BookOpen, ChevronRight } from 'lucide-react';
import { coursePath, type StudentCourse } from '@/lib/student-courses';
import './courses.css';

export function CourseCards({ courses, compactOnHome = false, details }: {
  courses: StudentCourse[];
  compactOnHome?: boolean;
  details?: ReadonlyMap<string, string>;
}) {
  return (
    <ul className={compactOnHome ? `study-cards home-course-cards home-course-count-${Math.min(courses.length, 3)}` : 'study-cards'}>
      {courses.map(({ offering, status }) => (
        <li key={offering.id}>
          <Link className="study-card" href={coursePath(offering.id)}>
            {compactOnHome && <BookOpen className="home-mobile-copy home-course-icon" size={18} aria-hidden="true" />}
            <span className="study-code">{offering.unit.code}{compactOnHome && <span className="home-mobile-copy"> · {offering.class.name.replace(/\s*\([^)]*intake[^)]*\)/i, '').replace(/\bYear\s+(\d+)/i, 'Y$1')}</span>}</span>
            <h3>{offering.unit.title}</h3>
            <p className={compactOnHome ? 'home-desktop-copy' : undefined}>{offering.class.name}</p>
            {(status === 'PENDING' || !compactOnHome) && <span className="study-card-status">
              {status === 'PENDING' ? 'Pending approval' : 'Enrolled'}
            </span>}
            {compactOnHome && details?.get(offering.id) && <span className="home-course-detail">{details.get(offering.id)}</span>}
            {compactOnHome && <ChevronRight className="home-mobile-copy home-course-arrow" size={16} aria-hidden="true" />}
          </Link>
        </li>
      ))}
    </ul>
  );
}
