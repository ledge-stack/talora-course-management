import { db } from '@talora/database';

export const coursePath = (id: string) => `/courses/${encodeURIComponent(id)}`;
export const courseSectionPath = (section: 'assignments' | 'materials' | 'groups' | 'groups/mine' | 'announcements', id: string) =>
  `/${section}?offering=${encodeURIComponent(id)}`;

export const courseDate = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Africa/Kampala', dateStyle: 'medium', timeStyle: 'short',
});

export async function loadStudentCourses(studentId: string, institutionId: string) {
  return db.enrollment.findMany({
    where: {
      studentId, status: { in: ['ACTIVE', 'PENDING'] },
      offering: { term: { institutionId } },
    },
    select: {
      status: true,
      offering: { select: {
        id: true,
        unit: { select: { code: true, title: true } },
        class: { select: { name: true } },
        term: { select: { id: true, name: true, startDate: true, endDate: true } },
      } },
    },
    orderBy: [{ offering: { term: { startDate: 'desc' } } }, { offering: { unit: { code: 'asc' } } }, { id: 'asc' }],
  });
}

export type StudentCourse = Awaited<ReturnType<typeof loadStudentCourses>>[number];
