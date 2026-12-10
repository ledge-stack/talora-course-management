import Link from 'next/link';
import { coursePath, type StudentCourse } from '@/lib/student-courses';
import './courses.css';

export function CourseCards({ courses }: { courses: StudentCourse[] }) {
  return (
    <ul className="study-cards">
      {courses.map(({ offering, status }) => (
        <li key={offering.id}>
          <Link className="study-card" href={coursePath(offering.id)}>
            <span className="study-code">{offering.unit.code}</span>
            <h3>{offering.unit.title}</h3>
            <p>{offering.class.name}</p>
            <span className="study-card-status">{status === 'PENDING' ? 'Pending approval' : 'Enrolled'}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
